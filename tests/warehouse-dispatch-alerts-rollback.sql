-- Disposable local clone with a stubbed push dispatcher only.
\set ON_ERROR_STOP on
begin;
do $$
declare
 boss uuid:=gen_random_uuid(); keeper uuid:=gen_random_uuid(); other_keeper uuid:=gen_random_uuid();
 main bigint:=solar_private.primary_warehouse(); other bigint; main_name text;
 invoice bigint; stale bigint; request_key uuid:=gen_random_uuid(); payload jsonb; notices jsonb;
begin
 if current_database() !~ '^solar_[a-z0-9_]+$' then raise exception 'Use a local clone';end if;
 select id into strict other from solar_private.warehouses where code='SAYADA';
 select name into main_name from solar_private.warehouses where id=main;
 insert into public.profiles(id,display_name,is_admin,user_type,phone,permissions) values
 (boss,'إدارة التجربة',true,'admin_staff','07702001331','{}'),
 (keeper,'مسؤول المصدر',false,'warehouse','07702001332','{}'),
 (other_keeper,'مسؤول الوجهة',false,'warehouse','07702001333','{}');
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values(keeper,array[main]),(other_keeper,array[other]);
 insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key) values
 ('https://fcm.googleapis.com/wh-source-fixture',keeper,'fixture','fixture'),
 ('https://fcm.googleapis.com/wh-dest-fixture',other_keeper,'fixture','fixture');
 insert into public.products(id,code,name,qty,cost) values(-414913,'DISPATCH-414913','لوح اختبار',10,150),(-414914,'DISPATCH-414914','بطارية اختبار',8,100);
 insert into public.customers(id,name,customer_type,owner_id) values(-414913,'زبون تجهيز تجريبي','wholesale',boss);
 perform set_config('request.jwt.claim.sub',boss::text,true);
 payload:='{"kind":"sale","mode":"credit","party":"زبون تجهيز تجريبي","items":[{"id":-414913,"qty":1,"price":17833}]}';
 invoice:=(public.solar_invoice_save(gen_random_uuid(),payload)->>'id')::bigint;
 stale:=(public.solar_invoice_save(gen_random_uuid(),payload)->>'id')::bigint;
 perform public.solar_warehouse_action(stale,solar_private.warehouse_token(stale),'ready');
 payload:=jsonb_build_object('fromId',main,'toId',other,'items','[{"productId":-414914,"qty":2,"revision":0}]'::jsonb);
 perform public.solar_inventory('transfer',request_key,payload);
 perform public.solar_inventory('transfer',request_key,payload);
 if (select count(*) from public.solar_notifications n where n.user_id=keeper and
  ((n.event='warehouse_new' and n.job_id=invoice) or (n.event='stock_transfer_pending' and n.stock_transfer_id=request_key))
  and position(main_name in n.title)>0)<>2 then raise exception 'Missing, duplicated or unnamed warehouse alert';end if;
 if exists(select from public.solar_notifications where user_id=other_keeper and event in ('warehouse_new','stock_transfer_pending')) then
  raise exception 'Destination received a source alert';end if;
 notices:=public.solar_push_claim();
 if (select count(*) from jsonb_array_elements(notices) d where d->'notification'->>'userId'=keeper::text)<>2
   or notices::text like '%17833%' or not notices::text like '%'||request_key::text||'%'
   or not exists(select from jsonb_array_elements(notices) d where d->'notification'->>'jobId'=invoice::text)
   or exists(select from jsonb_array_elements(notices) d where d->'notification'->>'jobId'=stale::text) then
  raise exception 'Stale, sensitive or missing push notification';end if;
 update solar_private.warehouse_access set warehouse_ids=array[other] where user_id=keeper;
 update solar_private.push_deliveries set status='pending',available_at=now(),lease_until=null where endpoint='https://fcm.googleapis.com/wh-source-fixture';
 if exists(select from jsonb_array_elements(public.solar_push_claim()) d where d->'notification'->>'userId'=keeper::text)
  then raise exception 'Prior manager got a push after reassignment';end if;
 raise notice 'PASS source-only pending sales, transfers, push targets, idempotency, reassignment';
end$$;
rollback;
