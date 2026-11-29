\set ON_ERROR_STOP on
begin;
-- pg_net sends requests after commit. This test supplies responses in the same
-- transaction, which is rolled back in full before any request can leave.
create function pg_temp.bourse_fixture(quoted_at timestamptz) returns jsonb
language sql as $$
 select jsonb_build_object('schemaVersion',1,'timezone','Asia/Baghdad','checkedAt',now(),
  'usd',jsonb_build_object('pricePerUsd',987654),
  'cities',jsonb_build_array(
   jsonb_build_object('slug','baghdad','status','available','unit','IQD_PER_1_USD','priceType','market',
    'stale',false,'retained',false,'pricePerUsd',1670.5,'sellPerUsd',1671,'buyPerUsd',1670,
    'priceAsOf',to_char(quoted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
   jsonb_build_object('slug','kirkuk','status','available','unit','IQD_PER_1_USD','priceType','midpoint',
    'stale',false,'retained',false,'pricePerUsd',1673.5,
    'priceAsOf',to_char(quoted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))));
$$;
do $$
declare checked timestamptz:='2026-11-29T23:10:00Z'; source_time timestamptz:='2026-11-29T20:30:00Z';
 feed jsonb; bad jsonb; result record;
begin
 feed:=pg_temp.bourse_fixture(source_time);
 select * into strict result from solar_private.bourse_city_quote(feed::text,'kirkuk',checked);
 if (result.rate,result.quoted_at) is distinct from (1673.5,source_time) then raise exception 'Wrong city, unit or timestamp';end if;
 for bad in
  select jsonb_set(feed,'{cities,0}',(feed->'cities'->0)||delta)
  from unnest(array['{"unit":"IQD_PER_100_USD"}','{"stale":true}','{"retained":true}',
   '{"priceAsOf":null}','{"priceAsOf":"2026-11-29T11:09:59Z"}','{"priceAsOf":"2026-11-30T01:00:00Z"}',
   '{"priceAsOf":"2026-11-32T12:00:00Z"}','{"priceAsOf":"2026-11-29 20:30"}','{"pricePerUsd":0}',
   '{"pricePerUsd":"1670.5"}','{"pricePerUsd":null}','{"priceType":"unknown"}','{"status":"unavailable"}',
   '{"stale":null}','{"retained":"false"}']::jsonb[]) delta
  union all select jsonb_set(feed,'{schemaVersion}','2')
  union all select jsonb_set(feed,'{timezone}','"UTC"')
  union all select jsonb_set(feed,'{cities}',(feed->'cities')||(feed->'cities'->0))
  union all select jsonb_set(feed,'{cities}','[]')
 loop
  if exists(select from solar_private.bourse_city_quote(bad::text,'baghdad',checked)) then raise exception 'Accepted invalid provider row: %',bad;end if;
 end loop;
 if exists(select from solar_private.bourse_city_quote('<html>unavailable</html>','baghdad',checked))
    or exists(select from solar_private.bourse_city_quote(feed::text,'erbil',checked)) then raise exception 'Missing or unreadable city was accepted';end if;
 if has_function_privilege('authenticated','solar_private.enqueue_bourse_rate()','execute')
    or has_function_privilege('anon','solar_private.collect_bourse_rate()','execute') then raise exception 'Unexpected client worker access';end if;
 if not exists(select from cron.job where jobname='solar-bourse-rate-every-quarter-hour'
    and schedule='*/15 * * * *' and command='select solar_private.enqueue_bourse_rate()')
    or not exists(select from cron.job where jobname='solar-bourse-rate-responses'
    and schedule='* * * * *' and command='select solar_private.collect_bourse_rate()')
    then raise exception 'Quarter-hour fetch or response collection is not scheduled';end if;
end $$;

insert into public.profiles(id,username,display_name,is_admin,user_type,active,phone,permissions)
 values('00000000-0000-4000-8000-000000004139','bourse-schedule-test','اختبار الجدولة',true,'admin_staff',true,'07700004139','{}');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004139',true);
do $$
declare old_request bigint; new_request bigint; revision bigint;
begin
 select auto_revision into strict revision from solar_private.exchange_settings;
 perform public.solar_exchange_rate_auto_set(true,revision,'baghdad');
 select request_id into strict old_request from solar_private.bourse_rate_requests where city='baghdad';
 perform solar_private.enqueue_bourse_rate();
 if (select count(*) from solar_private.bourse_rate_requests)<>1 then raise exception 'Double dispatch within one bucket';end if;
 select auto_revision into revision from solar_private.exchange_settings;
 perform public.solar_exchange_rate_auto_set(true,revision,'kirkuk');
 select request_id into strict new_request from solar_private.bourse_rate_requests where city='kirkuk';
 insert into net._http_response(id,status_code,content_type,content) values
  (old_request,200,'application/json',pg_temp.bourse_fixture(now()-interval '3 minutes')::text),
  (new_request,200,'application/json; charset=UTF-8',pg_temp.bourse_fixture(now()-interval '3 minutes')::text);
 perform solar_private.collect_bourse_rate();
 if (select rate=1673.5 and auto_status='ok' and auto_quote_at<now() from solar_private.exchange_settings) is not true
    or exists(select from solar_private.bourse_rate_requests) then raise exception 'Selected-city result not applied';end if;
 if not exists(select from solar_private.exchange_history where source='market' and source_city='kirkuk' and rate=1673.5)
   then raise exception 'Missing city-specific receipt in exchange history';end if;
 -- Simulate the next scheduled run and a failed provider without publishing a newer price.
 update solar_private.exchange_settings set auto_check_bucket=null;
 perform solar_private.enqueue_bourse_rate();
 insert into net._http_response(id,status_code,content_type,content)
  select request_id,503,'application/json',pg_temp.bourse_fixture(now())::text from solar_private.bourse_rate_requests;
 perform solar_private.collect_bourse_rate();
 if (select rate=1673.5 and auto_status='error' from solar_private.exchange_settings) is not true then raise exception 'Failed provider changed approved rate';end if;
 update solar_private.exchange_settings set auto_check_bucket=null;
 perform solar_private.enqueue_bourse_rate();
 update solar_private.bourse_rate_requests set queued_at=now()-interval '4 minutes';
 perform solar_private.collect_bourse_rate();
 if exists(select from solar_private.bourse_rate_requests) or (select auto_status from solar_private.exchange_settings)<>'error'
  then raise exception 'Lost network response stayed pending';end if;
 select auto_revision into revision from solar_private.exchange_settings;
 perform public.solar_exchange_rate_auto_set(false,revision,'kirkuk');
 perform solar_private.enqueue_bourse_rate();
 if exists(select from solar_private.bourse_rate_requests) then raise exception 'Disabled mode dispatched a request';end if;
end $$;
rollback;
