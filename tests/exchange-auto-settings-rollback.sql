\set ON_ERROR_STOP on
-- Run on an isolated database with the exchange settings migration. One
-- transaction keeps all test profiles, prices, audit rows and jobs reversible.
begin;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000413991','اختبار تسعير',false,'admin_staff','{"exchangeRateEdit":true}'),
 ('00000000-0000-0000-0000-000000413992','اختبار قراءة',false,'admin_staff','{"exchangeRate":true}'),
 ('00000000-0000-0000-0000-000000413993','اختبار مخزن',false,'warehouse','{"exchangeRateEdit":true}');

do $$
declare editor uuid:='00000000-0000-0000-0000-000000413991'; viewer uuid:='00000000-0000-0000-0000-000000413992';
 warehouse uuid:='00000000-0000-0000-0000-000000413993'; config jsonb; result jsonb; claim jsonb; when_quoted timestamptz:=now();
 prior_revision bigint; prior_attempt uuid; market_rows bigint;
begin
 assert not has_table_privilege('authenticated','solar_private.exchange_history','SELECT');
 assert not has_table_privilege('authenticated','solar_private.exchange_auto_policy_history','SELECT');
 assert not has_function_privilege('authenticated','public.solar_exchange_sync_begin()','EXECUTE');
 assert not has_function_privilege('authenticated','solar_private.exchange_sync_finish(bigint,uuid,numeric,timestamptz)','EXECUTE');
 assert not has_function_privilege('anon','public.solar_exchange_rate_auto_set(boolean,bigint,text)','EXECUTE');
 assert not has_function_privilege('service_role','solar_private.configure_exchange_source(text,text,interval)','EXECUTE');

 perform solar_private.configure_exchange_source(null,null,null);
 perform set_config('request.jwt.claim.sub',editor::text,true);
 config:=public.solar_exchange_rate_get();
 begin
  perform public.solar_exchange_rate_auto_set(true,(config->>'autoRevision')::bigint);
  assert false,'must reject enabling without an approved source';
 exception when invalid_parameter_value then null;end;
 config:=public.solar_exchange_rate_set(1500,(config->>'revision')::bigint);
 prior_revision:=(config->>'revision')::bigint;
 perform solar_private.configure_exchange_source('azm-alsharq-bourse-v1','سعر البورصة',interval '12 hours');
 config:=public.solar_exchange_rate_get();
 assert config->>'sourceReady'='true' and config->>'autoEnabled'='false';
 perform set_config('request.jwt.claim.sub',viewer::text,true);
 assert public.solar_exchange_rate_get()->>'rate'='1500';
 begin
  perform public.solar_exchange_rate_auto_set(true,(config->>'autoRevision')::bigint);
  assert false,'view permission must not permit editing';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',warehouse::text,true);
 begin
  perform public.solar_exchange_rate_get();assert false,'warehouse reader must remain blocked';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',editor::text,true);
 config:=public.solar_exchange_rate_auto_set(true,(config->>'autoRevision')::bigint,'erbil');
 assert config->>'sourceQuoteLabel'='سعر البورصة · أربيل' and (config->>'revision')::bigint=prior_revision;
 begin
  perform public.solar_exchange_rate_set(1650,prior_revision);assert false,'legacy client overwrote market mode';
 exception when sqlstate 'PT409' then null;end;
 begin
  perform public.solar_exchange_rate_auto_set(false,(config->>'autoRevision')::bigint-1);
  assert false,'stale mode edit accepted';
 exception when sqlstate 'PT409' then null;end;

 -- A scheduler may already have claimed the enable tick in this transaction.
 claim:=public.solar_exchange_sync_begin();
 select auto_attempt_id into strict prior_attempt from solar_private.exchange_settings where id;
 assert prior_attempt is not null and public.solar_exchange_sync_begin() is null;
 if claim is not null then assert claim->>'sourceCity'='erbil';end if;
 result:=public.solar_exchange_sync_finish((config->>'autoRevision')::bigint,prior_attempt,1550,when_quoted);
 assert result='{"status":"ok","changed":true}'::jsonb;
 config:=public.solar_exchange_rate_get();
 assert (config->>'revision')::bigint=prior_revision+1 and config->>'rate'='1550' and config->>'sourceRate'='1550';
 assert exists(select from solar_private.exchange_history where source='market' and changed_by is null
  and source_key='azm-alsharq-bourse-v1' and source_city='erbil' and quoted_at=when_quoted and rate=1550);
 select count(*) into market_rows from solar_private.exchange_history where source='market';
 update solar_private.exchange_settings set auto_check_bucket=null where id;
 claim:=public.solar_exchange_sync_begin();
 result:=public.solar_exchange_sync_finish((claim->>'autoRevision')::bigint,(claim->>'attemptId')::uuid,1550,when_quoted);
 assert result='{"status":"ok","changed":false}'::jsonb;
 assert (select count(*)=market_rows from solar_private.exchange_history where source='market');
 assert (public.solar_exchange_rate_get()->>'revision')::bigint=prior_revision+1;
 update solar_private.exchange_settings set auto_check_bucket=null where id;
 claim:=public.solar_exchange_sync_begin();
 result:=public.solar_exchange_sync_finish((claim->>'autoRevision')::bigint,(claim->>'attemptId')::uuid,1399,when_quoted-interval '13 hours');
 assert result->>'status'='error' and public.solar_exchange_rate_get()->>'rate'='1550';
 assert public.solar_exchange_rate_get()->>'lastSuccessAt' is not null;

 update solar_private.exchange_settings set auto_check_bucket=null where id;
 claim:=public.solar_exchange_sync_begin();
 config:=public.solar_exchange_rate_auto_set(true,(config->>'autoRevision')::bigint,'basra');
 assert config->>'sourceRate' is null and config->>'lastSuccessAt' is null and config->>'rate'='1550';
 assert public.solar_exchange_sync_finish((claim->>'autoRevision')::bigint,(claim->>'attemptId')::uuid,999,when_quoted)->>'status'='ignored';
 perform public.solar_exchange_sync_begin();
 select auto_attempt_id into strict prior_attempt from solar_private.exchange_settings where id;
 config:=public.solar_exchange_rate_auto_set(false,(config->>'autoRevision')::bigint);
 perform public.solar_exchange_rate_set(1501,prior_revision+1);
 assert public.solar_exchange_sync_finish((config->>'autoRevision')::bigint-1,prior_attempt,null,null)->>'status'='ignored';
 assert public.solar_exchange_rate_get()->>'rate'='1501' and public.solar_exchange_sync_begin() is null;
 assert exists(select from solar_private.exchange_history where source='manual' and changed_by=editor and rate=1501);
end;
$$;
set local role service_role;
select public.solar_exchange_sync_begin() is null as service_checks_disabled_mode;
rollback;
