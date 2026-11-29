-- The provider publishes one headline quotation per city, in IQD per single USD.
-- A source timestamp belongs to that quotation. The feed's checkedAt is only the fetch time.
create function solar_private.bourse_city_quote(body text, city text, checked_at timestamptz)
returns table(rate numeric, quoted_at timestamptz)
language plpgsql stable set search_path='' as $$
declare feed jsonb; quote jsonb;
begin
 if city is null or city not in ('baghdad','kirkuk','erbil','basra') or checked_at is null
    or body is null or octet_length(body)>262144 then return; end if;
 feed:=body::jsonb;
 if feed->'schemaVersion' is distinct from '1'::jsonb or feed->>'timezone' is distinct from 'Asia/Baghdad'
    or jsonb_typeof(feed->'cities') is distinct from 'array' then return; end if;
 select item into strict quote from jsonb_array_elements(feed->'cities') item where item->>'slug'=city;
 if quote->>'unit' is distinct from 'IQD_PER_1_USD' or quote->>'status' is distinct from 'available'
    or quote->'stale' is distinct from 'false'::jsonb or quote->'retained' is distinct from 'false'::jsonb
    or coalesce(quote->>'priceType','') not in ('market','midpoint','buy','sell')
    or jsonb_typeof(quote->'pricePerUsd') is distinct from 'number'
    or coalesce(quote->>'priceAsOf','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$'
 then return; end if;
 rate:=(quote->>'pricePerUsd')::numeric;
 quoted_at:=(quote->>'priceAsOf')::timestamptz;
 if rate>0 and rate<=1000000 and quoted_at between checked_at-interval '12 hours' and checked_at then
  return next;
 end if;
exception when no_data_found or too_many_rows or data_exception then return;
end $$;

create table solar_private.bourse_rate_requests(
 attempt_id uuid primary key,
 request_id bigint not null unique,
 auto_revision bigint not null,
 city text not null check(city in ('baghdad','kirkuk','erbil','basra')),
 queued_at timestamptz not null default clock_timestamp()
);
alter table solar_private.bourse_rate_requests enable row level security;
revoke all on solar_private.bourse_rate_requests from public,anon,authenticated;

create function solar_private.enqueue_bourse_rate() returns void
language plpgsql security definer set search_path='' as $$
declare claim jsonb; revision bigint; attempt uuid; request bigint;
begin
 claim:=solar_private.exchange_sync_begin();
 if claim is null or claim='null'::jsonb then return; end if;
 revision:=(claim->>'autoRevision')::bigint;
 attempt:=(claim->>'attemptId')::uuid;
 if claim->>'sourceKey' is distinct from 'azm-alsharq-bourse-v1'
    or coalesce(claim->>'sourceCity','') not in ('baghdad','kirkuk','erbil','basra') then
  perform solar_private.exchange_sync_finish(revision,attempt,null,null);
  return;
 end if;
 begin
  request:=net.http_get(
   url:='https://azm-alsharq-bourse.glossy-civet-9932.chatgpt.site/api/v1/rates',
   headers:=jsonb_build_object('Accept','application/json','User-Agent','Solar-Abdulrahman/4.1 (Azm exchange-rate sync)'),
   timeout_milliseconds:=15000
  );
  insert into solar_private.bourse_rate_requests(attempt_id,request_id,auto_revision,city)
   values(attempt,request,revision,claim->>'sourceCity');
 exception when others then
  -- Both the request and its tracking row roll back together on dispatch failure.
  perform solar_private.exchange_sync_finish(revision,attempt,null,null);
 end;
end $$;

create function solar_private.collect_bourse_rate() returns void
language plpgsql security definer set search_path='' as $$
declare job record; accepted_rate numeric; published_at timestamptz; checked_at timestamptz:=clock_timestamp();
begin
 for job in
  select q.*,r.status_code,r.content_type,r.headers,r.content,r.error_msg,r.timed_out
  from solar_private.bourse_rate_requests q left join net._http_response r on r.id=q.request_id
  where r.id is not null or q.queued_at<=checked_at-interval '3 minutes'
  order by q.queued_at limit 100 for update of q skip locked
 loop
  accepted_rate:=null; published_at:=null;
  if job.status_code=200 and not coalesce(job.timed_out,false) and job.error_msg is null
     and lower(trim(split_part(coalesce(job.content_type,job.headers->>'content-type',''),';',1)))='application/json' then
   select rate,quoted_at into accepted_rate,published_at
    from solar_private.bourse_city_quote(job.content,job.city,checked_at);
  end if;
  perform solar_private.exchange_sync_finish(job.auto_revision,job.attempt_id,accepted_rate,published_at);
  delete from solar_private.bourse_rate_requests where attempt_id=job.attempt_id;
 end loop;
end $$;

create function solar_private.start_enabled_bourse_rate() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform solar_private.enqueue_bourse_rate();
 return new;
end $$;
create trigger start_enabled_bourse_rate after update of auto_enabled,auto_revision on solar_private.exchange_settings
 for each row when(new.auto_enabled and (not old.auto_enabled or old.auto_revision is distinct from new.auto_revision))
 execute function solar_private.start_enabled_bourse_rate();

revoke all on function solar_private.bourse_city_quote(text,text,timestamptz),solar_private.enqueue_bourse_rate(),
 solar_private.collect_bourse_rate(),solar_private.start_enabled_bourse_rate() from public,anon,authenticated;

-- pg_net delivers asynchronously, including when all clients are closed.
select cron.schedule('solar-bourse-rate-every-quarter-hour','*/15 * * * *','select solar_private.enqueue_bourse_rate()');
select cron.schedule('solar-bourse-rate-responses','* * * * *','select solar_private.collect_bourse_rate()');
select solar_private.configure_exchange_source('azm-alsharq-bourse-v1','سعر البورصة',interval '12 hours');
