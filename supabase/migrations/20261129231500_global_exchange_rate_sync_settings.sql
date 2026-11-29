-- The accounting rate remains the existing singleton. Fetches and mode changes
-- have a separate revision so checking a quotation never invalidates an invoice.
alter table solar_private.exchange_settings
 add column auto_enabled boolean not null default false,
 add column auto_revision bigint not null default 0,
 add column auto_source_key text,
 add column auto_source_label text,
 add column auto_max_quote_age interval,
 add column auto_city text not null default 'baghdad'
  check(auto_city in ('baghdad','kirkuk','erbil','basra')),
 add column auto_check_bucket timestamptz,
 add column auto_attempt_id uuid,
 add column auto_last_checked_at timestamptz,
 add column auto_last_success_at timestamptz,
 add column auto_quote_at timestamptz,
 add column auto_quote_rate numeric,
 add column auto_status text not null default 'waiting' check(auto_status in ('waiting','ok','error')),
 add constraint exchange_auto_source_complete check (
  (auto_source_key is null and auto_source_label is null and auto_max_quote_age is null and not auto_enabled)
  or (auto_source_key is not null and auto_source_label is not null and auto_max_quote_age is not null
      and isfinite(auto_max_quote_age) and auto_max_quote_age>interval '0')
 );

alter table solar_private.exchange_history
 alter column changed_by drop not null,
 add column source text not null default 'manual',
 add column source_key text,
 add column source_city text,
 add column quoted_at timestamptz,
 add constraint exchange_history_origin check (
  (source='manual' and changed_by is not null and source_key is null and source_city is null and quoted_at is null)
  or (source='market' and changed_by is null and source_key is not null and source_city is not null and quoted_at is not null)
 );

create table solar_private.exchange_auto_policy_history(
 revision bigint primary key,
 changed_at timestamptz not null default now(),
 changed_by uuid,
 enabled boolean not null,
 source_key text,
 source_city text not null
);
alter table solar_private.exchange_auto_policy_history enable row level security;
revoke all on solar_private.exchange_auto_policy_history from public,anon,authenticated;

create function solar_private.exchange_source_label(label text,city text) returns text
language sql immutable strict security invoker set search_path='' as $$
 select label||' · '||case city when 'baghdad' then 'بغداد' when 'kirkuk' then 'كركوك'
  when 'erbil' then 'أربيل' when 'basra' then 'البصرة' end
$$;
revoke all on function solar_private.exchange_source_label(text,text) from public,anon,authenticated;

-- Extend the current reader without changing its complete permission matrix,
-- and preserve the established manual write and audit path for existing apps.
do $patch$
declare definition text; anchor text; replacement text;
begin
 definition:=pg_get_functiondef('solar_private.exchange_get()'::regprocedure);
 anchor:=$old$return jsonb_build_object('rate',s.rate,'revision',s.revision,'updatedAt',s.updated_at);$old$;
 replacement:=$new$return jsonb_build_object('rate',s.rate,'revision',s.revision,'updatedAt',s.updated_at,
  'autoEnabled',s.auto_enabled,'autoRevision',s.auto_revision,'sourceReady',s.auto_source_key is not null,
  'sourceCity',s.auto_city,'sourceQuoteLabel',solar_private.exchange_source_label(s.auto_source_label,s.auto_city),
  'lastCheckedAt',s.auto_last_checked_at,'lastSuccessAt',s.auto_last_success_at,
  'sourceQuotedAt',s.auto_quote_at,'sourceRate',s.auto_quote_rate,'syncStatus',s.auto_status);$new$;
 if strpos(definition,anchor)=0 then raise exception 'Review current exchange_get definition';end if;
 execute replace(definition,anchor,replacement);
 definition:=pg_get_functiondef('solar_private.exchange_set(numeric,bigint)'::regprocedure);
 anchor:='select * into s from solar_private.exchange_settings where id for update;';
 if strpos(definition,anchor)=0 then raise exception 'Review current exchange_set locking';end if;
 execute replace(definition,anchor,anchor||$new$
  if s.auto_enabled then raise exception 'أوقف التحديث التلقائي قبل إدخال السعر اليدوي' using errcode='PT409';end if;$new$);
end $patch$;

-- Only deployment/database operators can register a verified provider. Replacing
-- it invalidates in-flight work and requires explicit re-enablement.
create function solar_private.configure_exchange_source(source_key text,quote_label text,max_quote_age interval)
returns void language plpgsql security invoker set search_path='' as $$
declare s solar_private.exchange_settings;
begin
 if not ((source_key is null and quote_label is null and max_quote_age is null)
  or (source_key is not null and source_key ~ '^[a-z0-9][a-z0-9_.:-]{0,127}$'
      and quote_label is not null and length(trim(quote_label)) between 1 and 100
      and max_quote_age is not null and isfinite(max_quote_age) and max_quote_age>interval '0')) then
  raise exception 'Invalid exchange provider configuration' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(7311,1);
 select * into strict s from solar_private.exchange_settings where id for update;
 if (s.auto_source_key,s.auto_source_label,s.auto_max_quote_age) is not distinct from
    (source_key,trim(quote_label),max_quote_age) then return;end if;
 update solar_private.exchange_settings set auto_source_key=source_key,auto_source_label=trim(quote_label),
  auto_max_quote_age=max_quote_age,auto_enabled=false,auto_revision=auto_revision+1,auto_status='waiting',
  auto_attempt_id=null,auto_check_bucket=null,auto_last_checked_at=null,auto_last_success_at=null,
  auto_quote_at=null,auto_quote_rate=null where id returning * into strict s;
 insert into solar_private.exchange_auto_policy_history(revision,enabled,source_key,source_city)
 values(s.auto_revision,s.auto_enabled,s.auto_source_key,s.auto_city);
end;
$$;
revoke all on function solar_private.configure_exchange_source(text,text,interval) from public,anon,authenticated,service_role;

create function solar_private.exchange_auto_set(enabled boolean,expected_auto_revision bigint,source_city text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; s solar_private.exchange_settings; city text;
begin
 select * into p from public.profiles where id=auth.uid() and active;
 if p.id is null or p.user_type in ('warehouse','installer')
   or not(p.is_admin or coalesce(p.permissions->>'exchangeRateEdit','false')='true') then
  raise exception 'تعديل سعر الصرف غير مسموح لحسابك' using errcode='42501';
 end if;
 if enabled is null or (source_city is not null and source_city not in ('baghdad','kirkuk','erbil','basra')) then
  raise exception 'اختيار المزامنة أو المدينة غير صحيح' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(7311,1);
 select * into strict s from solar_private.exchange_settings where id for update;
 if s.auto_revision is distinct from expected_auto_revision then
  raise exception 'تغيّرت إعدادات المزامنة. حدّث البيانات وأعد المحاولة.' using errcode='PT409';
 end if;
 if enabled and s.auto_source_key is null then
  raise exception 'مصدر السعر غير جاهز للتحديث التلقائي' using errcode='22023';
 end if;
 city:=coalesce(source_city,s.auto_city);
 if (s.auto_enabled,s.auto_city) is distinct from (enabled,city) then
  update solar_private.exchange_settings set auto_enabled=enabled,auto_revision=auto_revision+1,auto_city=city,
   auto_attempt_id=null,auto_check_bucket=null,auto_status='waiting',
   auto_last_checked_at=case when city=auto_city then auto_last_checked_at end,
   auto_last_success_at=case when city=auto_city then auto_last_success_at end,
   auto_quote_at=case when city=auto_city then auto_quote_at end,
   auto_quote_rate=case when city=auto_city then auto_quote_rate end
   where id returning * into strict s;
  insert into solar_private.exchange_auto_policy_history(revision,changed_by,enabled,source_key,source_city)
   values(s.auto_revision,p.id,s.auto_enabled,s.auto_source_key,s.auto_city);
 end if;
 return solar_private.exchange_get();
end;
$$;
create function public.solar_exchange_rate_auto_set(enabled boolean,expected_auto_revision bigint,source_city text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select solar_private.exchange_auto_set(enabled,expected_auto_revision,source_city)
$$;
revoke all on function solar_private.exchange_auto_set(boolean,bigint,text),
 public.solar_exchange_rate_auto_set(boolean,bigint,text) from public,anon,authenticated;
grant execute on function solar_private.exchange_auto_set(boolean,bigint,text),
 public.solar_exchange_rate_auto_set(boolean,bigint,text) to authenticated;

create function solar_private.exchange_sync_begin() returns jsonb
language plpgsql security definer set search_path='' as $$
declare s solar_private.exchange_settings; bucket timestamptz; checked timestamptz;
begin
 perform pg_advisory_xact_lock(7311,1);
 select * into strict s from solar_private.exchange_settings where id for update;
 checked:=clock_timestamp();
 bucket:=date_bin(interval '15 minutes',checked,timestamptz '2000-01-01 00:00:00+00');
 if not s.auto_enabled or s.auto_source_key is null or s.auto_check_bucket=bucket then return null;end if;
 update solar_private.exchange_settings set auto_check_bucket=bucket,auto_attempt_id=gen_random_uuid(),
  auto_status='waiting',auto_last_checked_at=checked where id returning * into strict s;
 return jsonb_build_object('attemptId',s.auto_attempt_id,'autoRevision',s.auto_revision,'sourceKey',s.auto_source_key,
  'sourceCity',s.auto_city,'sourceQuoteLabel',solar_private.exchange_source_label(s.auto_source_label,s.auto_city));
end;
$$;

create function solar_private.exchange_sync_finish(expected_auto_revision bigint,attempt_id uuid,quote_rate numeric,quoted_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s solar_private.exchange_settings; checked timestamptz; changed boolean;
begin
 perform pg_advisory_xact_lock(7311,1);
 select * into strict s from solar_private.exchange_settings where id for update;
 if not s.auto_enabled or s.auto_revision is distinct from expected_auto_revision or attempt_id is null
    or s.auto_attempt_id is distinct from attempt_id then return jsonb_build_object('status','ignored');end if;
 checked:=clock_timestamp();
 if quote_rate is null or quote_rate::text in ('NaN','Infinity','-Infinity') or quote_rate<=0 or quote_rate>1000000
    or quoted_at is null or not isfinite(quoted_at) or quoted_at<checked-s.auto_max_quote_age
    or quoted_at>checked+interval '5 minutes' or quoted_at<s.auto_quote_at
    or (quoted_at=s.auto_quote_at and quote_rate is distinct from s.auto_quote_rate) then
  update solar_private.exchange_settings set auto_attempt_id=null,auto_status='error',auto_last_checked_at=checked where id;
  return jsonb_build_object('status','error');
 end if;
 changed:=s.rate is distinct from quote_rate;
 update solar_private.exchange_settings set auto_attempt_id=null,auto_status='ok',
  auto_last_checked_at=checked,auto_last_success_at=checked,auto_quote_at=quoted_at,auto_quote_rate=quote_rate,
  rate=quote_rate,revision=revision+case when changed then 1 else 0 end,
  updated_at=case when changed then checked else updated_at end,
  updated_by=case when changed then null else updated_by end where id;
 if changed then
  insert into solar_private.exchange_history(rate,changed_at,changed_by,source,source_key,source_city,quoted_at)
   values(quote_rate,checked,null,'market',s.auto_source_key,s.auto_city,exchange_sync_finish.quoted_at);
 end if;
 return jsonb_build_object('status','ok','changed',changed);
end;
$$;
-- Stored SQL bodies resolve only these private functions at definition time.
-- The worker needs EXECUTE on them, without schema-wide USAGE.
create function public.solar_exchange_sync_begin() returns jsonb language sql security invoker set search_path=''
return solar_private.exchange_sync_begin();
create function public.solar_exchange_sync_finish(expected_auto_revision bigint,attempt_id uuid,quote_rate numeric,quoted_at timestamptz)
returns jsonb language sql security invoker set search_path=''
return solar_private.exchange_sync_finish(expected_auto_revision,attempt_id,quote_rate,quoted_at);
revoke all on function solar_private.exchange_sync_begin(),public.solar_exchange_sync_begin(),
 solar_private.exchange_sync_finish(bigint,uuid,numeric,timestamptz),public.solar_exchange_sync_finish(bigint,uuid,numeric,timestamptz)
 from public,anon,authenticated;
grant execute on function solar_private.exchange_sync_begin(),public.solar_exchange_sync_begin(),
 solar_private.exchange_sync_finish(bigint,uuid,numeric,timestamptz),public.solar_exchange_sync_finish(bigint,uuid,numeric,timestamptz)
 to service_role;
