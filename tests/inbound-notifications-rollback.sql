\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,active,user_type) values
 ('00000000-0000-0000-0000-000000414271','مسؤول استلام تجريبي',true,'warehouse'),
 ('00000000-0000-0000-0000-000000414272','مسؤول آخر تجريبي',true,'warehouse');
insert into solar_private.inbound_managers(warehouse_id,manager_id)
 values(solar_private.primary_warehouse(),'00000000-0000-0000-0000-000000414271')
 on conflict(warehouse_id) do update set manager_id=excluded.manager_id;
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 values('https://fcm.googleapis.com/inbound-manager-fixture','00000000-0000-0000-0000-000000414271','fixture','fixture');

select solar_private.create_inbound_receipt('transfer','c3eeddca-4553-4b91-8868-324ffb3d4271','424271',solar_private.primary_warehouse(),
 '00000000-0000-0000-0000-000000414272',false,'[{"id":42,"name":"مادة اختبار","qty":1}]');
select solar_private.create_inbound_receipt('transfer','c3eeddca-4553-4b91-8868-324ffb3d4272','424272',solar_private.primary_warehouse(),
 '00000000-0000-0000-0000-000000414272',true,'[{"id":42,"name":"مادة اختبار","qty":1}]');
set constraints solar_private.solar_inbound_receipt_notice immediate;
update solar_private.inbound_receipts set revision=revision+1 where source_id='c3eeddca-4553-4b91-8868-324ffb3d4271';
select set_config('solar_test.inbound_notice',(select id::text from solar_private.inbound_receipts where source_id='c3eeddca-4553-4b91-8868-324ffb3d4271'),true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414271',true);
do $$begin
 assert (select count(*) from public.solar_notifications where event='inbound_receipt_pending')=1,'Duplicate or missing manager notice';
 assert (select count(*) from public.solar_notifications where inbound_receipt_id=current_setting('solar_test.inbound_notice')::uuid and read_at is null)=1,'Wrong pending receipt target';
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414272',true);
do $$begin
 assert not exists(select 1 from public.solar_notifications where event='inbound_receipt_pending'),'Different warehouse user can see manager action';
end $$;
reset role;
do $$declare notice jsonb;begin
 select item->'notification' into strict notice from jsonb_array_elements(public.solar_push_claim()) item where item->>'endpoint'='https://fcm.googleapis.com/inbound-manager-fixture';
 assert notice->>'event'='inbound_receipt_pending' and notice->>'inboundReceiptId'=current_setting('solar_test.inbound_notice'),'Invalid device link';
end $$;
update solar_private.inbound_receipts set status='accepted',responsible_id=manager_id,accepted_at=now() where id=current_setting('solar_test.inbound_notice')::uuid;
do $$begin
 assert not exists(select 1 from public.solar_notifications where inbound_receipt_id=current_setting('solar_test.inbound_notice')::uuid),'Confirmed receipt is still in the inbox';
 assert not exists(select from solar_private.push_deliveries where endpoint='https://fcm.googleapis.com/inbound-manager-fixture'),'Obsolete delivery retained';
end $$;
rollback;
