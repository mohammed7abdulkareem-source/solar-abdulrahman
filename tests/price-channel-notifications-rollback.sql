-- Run only on the disposable database with the push wake-up stubbed.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;

create function pg_temp.person(n integer) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-00000041520'||n)::uuid
$$;
create function pg_temp.login(n integer) returns void language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.person(n)::text,true)
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions) values
 (pg_temp.person(1),'إدارة البرنامج','admin_staff',true,true,'{}'),
 (pg_temp.person(2),'مسؤول الأسعار','admin_staff',false,true,'{"wholesalePricingManage":true}'),
 (pg_temp.person(3),'مسؤول الجملة','admin_staff',false,true,'{"sale":true}'),
 (pg_temp.person(4),'مسؤول المنظومات','admin_staff',false,true,'{"system":true}'),
 (pg_temp.person(5),'مسؤول المبيعات','admin_staff',false,true,'{"sale":true,"system":true,"profitUsesWholesalePrice":true}'),
 (pg_temp.person(6),'مسؤول الأرصدة','admin_staff',false,true,'{"stock":true}'),
 (pg_temp.person(7),'متوقف','admin_staff',true,false,'{"sale":true,"system":true}'),
 (pg_temp.person(8),'المخزن','warehouse',true,true,'{"sale":true,"system":true}'),
 (pg_temp.person(9),'التنصيب','installer',true,true,'{"sale":true,"system":true}');
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 select 'https://fcm.googleapis.com/fcm/send/test-channel-'||n,pg_temp.person(n),'local-key','local-auth'
 from generate_series(1,9) n;
insert into public.brands(id,name) values(-415201,'SUN');
insert into public.products(id,code,name,brand_id,category,qty,cost) values
 (-415201,'PRIVATE-001','620W',-415201,'ألواح',10,101234),
 (-415202,'PRIVATE-002','16KW',-415201,'بطارية',10,202345);

set local role authenticated;
do $save$
declare
 idempotency_key uuid:=gen_random_uuid();
 payload jsonb:='{"items":[
  {"productId":-415201,"expectedRevision":0,"minPrice":145000,"enabled":true,
   "systemPrice":{"expectedRevision":0,"minPrice":170000.25,"enabled":true}},
  {"productId":-415202,"systemPrice":{"expectedRevision":0,"minPrice":230000,"enabled":true}}]}';
 r jsonb;
begin
 perform pg_temp.login(4);
 begin
  perform public.solar_wholesale_pricing('save',idempotency_key,payload);
  raise exception 'A system seller issued price updates';
 exception when insufficient_privilege then null;end;
 perform pg_temp.login(2);
 r:=public.solar_wholesale_pricing('save',idempotency_key,payload);
 assert r->>'changedCount'='2' and (r->>'notifiedCount')::integer>=8;
 assert public.solar_wholesale_pricing('save',idempotency_key,payload)=r,'Changed replay';
 r:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415201,"minPrice":145000,"enabled":true,"expectedRevision":1,
     "systemPrice":{"minPrice":170000.25,"enabled":true,"expectedRevision":1}}]}');
 assert r @> '{"changedCount":0,"notifiedCount":0}','Unchanged pricing generated alerts';
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":-415201,"minPrice":149999,"enabled":true,"expectedRevision":1,
      "systemPrice":{"minPrice":159999,"enabled":true,"expectedRevision":0}}]}');
  raise exception 'Stale mixed update succeeded';
 exception when sqlstate 'PT409' then null;end;
 -- A wholesale-only edit must not generate another system notification.
 perform pg_temp.login(1);
 r:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415201,"minPrice":148000,"enabled":true,"expectedRevision":1}]}');
 assert r->>'changedCount'='1' and (r->>'notifiedCount')::integer>=4;
 -- The automatic price is never sent, even if a manual draft is retained.
 payload:='{"items":[
  {"productId":-415201,"systemPrice":{"expectedRevision":1,"minPrice":175000,"enabled":true}},
  {"productId":-415202,"systemPrice":{"expectedRevision":1,"minPrice":277777,"enabled":false}}]}';
 idempotency_key:=gen_random_uuid();
 r:=public.solar_wholesale_pricing('save',idempotency_key,payload);
 assert r->>'changedCount'='2' and (r->>'notifiedCount')::integer>=4;
 assert public.solar_wholesale_pricing('save',idempotency_key,payload)=r;
 r:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415202,"systemPrice":{"expectedRevision":2,"minPrice":288888,"enabled":false}}]}');
 assert r->>'changedCount'='1' and (r->>'notifiedCount')::integer>=4;
 -- Retired operations must neither change a list nor send a notification.
 begin
 perform public.solar_wholesale_pricing('configure',gen_random_uuid(),jsonb_build_object(
  'expectedRevision',r->'revision','enabled',true,'mode','selected','userIds',jsonb_build_array(pg_temp.person(3))));
 raise exception 'Obsolete pricing operation accepted';
 exception when invalid_parameter_value then null;end;
end $save$;
reset role;

do $check$
declare wholesale jsonb; retail jsonb; n_id uuid;
begin
 assert not has_function_privilege('authenticated','solar_private.notify_price_changes(uuid,uuid)','execute'),
  'Client can bypass the pricing workflow to issue notices';
 assert not has_table_privilege('authenticated','solar_private.price_change_history','select'),
  'Client can query unrestricted audit data';
 assert not has_column_privilege('authenticated','public.solar_notifications','details','update'),
  'Client can alter the price history';
 for n in 1..9 loop
  select jsonb_agg(details) filter(where event='wholesale_prices_updated'),
         jsonb_agg(details) filter(where event='system_prices_updated')
    into wholesale,retail from public.solar_notifications where user_id=pg_temp.person(n);
  assert coalesce(jsonb_array_length(wholesale),0)=(case when n in(1,2,3,5) then 2 else 0 end),
   format('Incorrect wholesale notices for profile %s',n);
  assert coalesce(jsonb_array_length(retail),0)=(case when n in(1,2,4,5) then 3 else 0 end),
   format('Incorrect system notices for profile %s',n);
  if wholesale is not null then
   assert wholesale @> '[
    {"type":"wholesale_prices_updated","currency":"IQD","updatedByName":"مسؤول الأسعار","items":[
     {"name":"620W","brand":"SUN","category":"ألواح","minPrice":145000,"enabled":true,"oldEnabled":false}]},
    {"type":"wholesale_prices_updated","updatedByName":"إدارة الشركة","items":[
     {"name":"620W","minPrice":148000,"oldEnabled":true,"oldMinPrice":145000}]}]';
   assert not exists(select from jsonb_array_elements(wholesale) r where jsonb_array_length(r->'items')<>1);
   assert wholesale::text !~ '170000|175000|230000|16KW','Wholesale notification contains system prices';
  end if;
  if retail is not null then
   assert retail @> '[
    {"type":"system_prices_updated","currency":"IQD","updatedByName":"مسؤول الأسعار","items":[
     {"name":"620W","brand":"SUN","category":"ألواح","minPrice":170000.25,"enabled":true,"oldEnabled":false},
     {"name":"16KW","brand":"SUN","category":"بطارية","minPrice":230000,"enabled":true}]},
    {"type":"system_prices_updated","updatedByName":"إدارة الشركة","items":[
     {"name":"620W","minPrice":175000,"oldEnabled":true,"oldMinPrice":170000.25},
     {"name":"16KW","enabled":false,"oldEnabled":true,"minPrice":null,"oldMinPrice":230000}]},
    {"type":"system_prices_updated","items":[{"name":"16KW","enabled":false,"oldEnabled":false,"minPrice":null}]}]';
   assert (select sum(jsonb_array_length(r->'items')) from jsonb_array_elements(retail) r)=5;
   assert retail::text !~ '145000|148000','System notification contains wholesale prices';
  end if;
 end loop;
 assert not exists(
  select from public.solar_notifications n cross join lateral jsonb_array_elements(n.details->'items') i
   where n.event in ('wholesale_prices_updated','system_prices_updated') and n.user_id between pg_temp.person(1) and pg_temp.person(9)
    and (i ?| array['code','model','cost','supplier'] or i::text ~ '101234|202345|277777|288888|PRIVATE'
      or (i->>'oldEnabled'='false' and i->>'oldMinPrice' is not null)
      or (i->>'enabled'='false' and i->>'minPrice' is not null))
 ),'Private information leaked into price notices';
 assert not exists(
  select from public.solar_notifications
   where user_id between pg_temp.person(1) and pg_temp.person(9)
   and ((event='system_prices_updated' and title not like '%المفرد%')
        or (event='wholesale_prices_updated' and title not like '%الجملة%'))
 ),'A price notification is missing its channel name';
 assert (select count(*) from solar_private.push_deliveries d join public.solar_notifications n on n.id=d.notification_id
  where n.user_id between pg_temp.person(1) and pg_temp.person(9) and n.event in ('wholesale_prices_updated','system_prices_updated'))=20,
  'Missing or duplicate price pushes';
 select id into strict n_id from public.solar_notifications where event='system_prices_updated'
  and user_id=pg_temp.person(4) and jsonb_array_length(details->'items')=1;
 begin
  update public.solar_notifications set details=jsonb_set(details,'{items,0,cost}','101234') where id=n_id;
  raise exception 'Private fields bypassed the notification whitelist';
 exception when check_violation then null;end;
end $check$;

set local role authenticated;
do $read$
begin
 perform pg_temp.login(4);
 assert (select count(*) from public.solar_notifications where event='system_prices_updated')=3;
 assert not exists(select from public.solar_notifications where user_id<>auth.uid() or event='wholesale_prices_updated');
 update public.solar_notifications set read_at=now() where event='system_prices_updated';
 assert (select count(*) from public.solar_notifications where event='system_prices_updated' and read_at is not null)=3;
end $read$;
reset role;
update public.profiles set permissions='{"sale":true}' where id in (pg_temp.person(4),pg_temp.person(5));
update public.profiles set active=false where id=pg_temp.person(3);
set local role authenticated;
do $revoke$
begin
 for n in 3..5 loop
  perform pg_temp.login(n);
  assert not exists(select from public.solar_notifications where event='system_prices_updated'),
   'Revoked recipient still sees system prices';
  assert (select count(*) from public.solar_notifications where event='wholesale_prices_updated')=
   (case when n=5 then 2 else 0 end),'Wholesale visibility changed for an unrelated channel';
 end loop;
end $revoke$;
reset role;
-- The local claim API is the last authorization boundary before push delivery.
do $claims$
declare batch jsonb; msg jsonb; retail integer:=0; wholesale integer:=0;
begin
 for page in 1..20 loop
  batch:=public.solar_push_claim();
  exit when jsonb_array_length(batch)=0;
  for msg in select value->'notification' from jsonb_array_elements(batch) loop
   continue when (msg->>'userId')::uuid not between pg_temp.person(1) and pg_temp.person(9);
   continue when msg->>'event' not in ('wholesale_prices_updated','system_prices_updated');
   assert not (msg?'details') and concat(msg->>'title',msg->>'body') !~ '620W|16KW|145000|148000|170000|175000|230000|277777|288888|PRIVATE',
    'Lock screen push contains financial details';
   if msg->>'event'='system_prices_updated' then
    assert (msg->>'userId')::uuid in(pg_temp.person(1),pg_temp.person(2)),'Revoked system push delivered';
    retail:=retail+1;
   else
    assert (msg->>'userId')::uuid in(pg_temp.person(1),pg_temp.person(2),pg_temp.person(5)),'Revoked wholesale push delivered';
    wholesale:=wholesale+1;
   end if;
  end loop;
 end loop;
 assert retail=6 and wholesale=6,'Unexpected number of eligible price pushes';
end $claims$;
set constraints all immediate;
rollback;
