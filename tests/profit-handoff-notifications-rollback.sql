-- Isolated test database only. Verify inbox and service push projection without
-- dispatching any messages (the local worker is disabled; all writes roll back).
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,user_type,permissions) values
 ('00000000-0000-0000-0000-000000451001','notify451s','مرسل الإشعار','admin_staff','{"profit":true}'),
 ('00000000-0000-0000-0000-000000451002','notify451r','مستلم الإشعار','admin_staff','{"profitSettlement":true}'),
 ('00000000-0000-0000-0000-000000451003','notify451u','حساب آخر','admin_staff','{"profit":true}');
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 select 'https://fixture.invalid/'||id,id,'test','test' from public.profiles where username like 'notify451%';
insert into solar_private.profit_handoff_requests(id,invoice_id,receipt_no,sender_id,recipient_id,amount,owner_revision,note)
 values ('00000000-0000-0000-0000-000000451011',-70125,914912,'00000000-0000-0000-0000-000000451001','00000000-0000-0000-0000-000000451002',12500,0,'خصوصي');
do $inbox$
declare claims jsonb; notice jsonb;
begin
 claims:=public.solar_push_claim();
 select value->'notification' into strict notice from jsonb_array_elements(claims)
 where value#>>'{notification,profitTransferRequestId}'='00000000-0000-0000-0000-000000451011';
 assert notice->>'userId'='00000000-0000-0000-0000-000000451002' and notice->>'event'='profit_transfer_requested';
 assert notice->>'jobId' is null and notice::text not like '%914912%' and notice::text not like '%خصوصي%';
 assert notice->>'body' like '%مرسل الإشعار%';
end $inbox$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000451003',true);
do $other$ begin
 assert not exists(select from public.solar_notifications where profit_transfer_request_id='00000000-0000-0000-0000-000000451011');
end $other$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000451002',true);
do $recipient$ begin
 assert (select count(*)=1 from public.solar_notifications where profit_transfer_request_id='00000000-0000-0000-0000-000000451011' and read_at is null);
end $recipient$;
reset role;
-- Simulate an expired push lease: an old request push must not follow a decision.
update solar_private.push_deliveries set lease_until=now()-interval '1 minute'
 where notification_id in(select id from public.solar_notifications where profit_transfer_request_id='00000000-0000-0000-0000-000000451011');
update solar_private.profit_handoff_requests set status='declined',decided_at=now() where id='00000000-0000-0000-0000-000000451011';
do $decision$
declare claims jsonb; notice jsonb;
begin
 assert (select count(*)=1 from public.solar_notifications where profit_transfer_request_id='00000000-0000-0000-0000-000000451011' and event='profit_transfer_requested' and read_at is not null);
 claims:=public.solar_push_claim();
 select value->'notification' into strict notice from jsonb_array_elements(claims)
 where value#>>'{notification,profitTransferRequestId}'='00000000-0000-0000-0000-000000451011';
 assert notice->>'userId'='00000000-0000-0000-0000-000000451001' and notice->>'event'='profit_transfer_decided';
 assert notice->>'body' like '%مستلم الإشعار%' and notice::text not like '%914912%';
end $decision$;
set constraints all immediate;
rollback;
