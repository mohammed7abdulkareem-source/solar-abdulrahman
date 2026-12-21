\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,phone,active,permissions) values
 ('00000000-0000-0000-0000-000000423011','مسجّل الشراء',true,'admin_staff','07700423011',true,'{}'),
 ('00000000-0000-0000-0000-000000423012','مدير الاستلام',false,'warehouse','07700423012',true,'{}');
insert into solar_private.inbound_managers values(solar_private.primary_warehouse(),'00000000-0000-0000-0000-000000423012')
 on conflict (warehouse_id) do update set manager_id=excluded.manager_id;
insert into public.suppliers(id,name,account_currency) values(-42311,'مورد محجوب للتجربة','IQD');
insert into public.products(id,code,name,qty,cost) values(-42311,'PRIVATE-42311','مادة التجربة',0,0);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000423011',true);
do $$
declare bid jsonb:=jsonb_build_object('kind','purchase','mode','credit','partyId',-42311,'party','مورد محجوب للتجربة',
 'warehouseId',solar_private.primary_warehouse(),'sourceCurrency','IQD','cashCurrency','IQD','exchangeRate',1,'marketRate',1500,
 'accountRevision',0,'expenses',0,'items','[{"id":-42311,"qty":4,"price":875500}]'::jsonb);
 r jsonb;rid uuid;tx bigint;nonce uuid;direct boolean;n public.solar_notifications;
begin
 foreach direct in array array[false,true] loop
  nonce:=gen_random_uuid();
  bid:=bid||jsonb_build_object('directInbound',direct);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000423011',true);
  r:=public.solar_invoice_save(nonce,bid);
  tx:=(r->>'id')::bigint;rid:=(r->'inboundReceipt'->>'id')::uuid;
  perform public.solar_invoice_save(nonce,bid);
  set constraints all immediate;set constraints all deferred;
  if not direct then
   assert (select body like '%مسجّل الشراء%' from public.solar_notifications where inbound_receipt_id=rid);
   assert not exists(select from solar_private.purchase_notice_recipients where invoice_id=tx);
   perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000423012',true);
   perform public.solar_inbound_receipts('accept',rid,null,(r->'inboundReceipt'->>'revision')::bigint);
   set constraints all immediate;set constraints all deferred;
  end if;
  assert not exists(select from public.solar_notifications where inbound_receipt_id=rid);
  select m.* into strict n from public.solar_notifications m
   join solar_private.purchase_notice_recipients x on x.notification_id=m.id
   where x.invoice_id=tx and m.user_id='00000000-0000-0000-0000-000000423011';
  assert n.details->>'buyerName'='مسجّل الشراء' and n.body like '%مسجّل الشراء%';
  assert n.details->'items'->0->>'qty'='4' or (n.details->'items'->0->>'qty')::numeric=4;
  assert (n.body||n.details::text)!~'PRIVATE|875500|مورد محجوب|07700423011|مدير الاستلام|created_by|cost|price';
  assert not exists(select from solar_private.purchase_notice_recipients where invoice_id=tx and user_id='00000000-0000-0000-0000-000000423012');
 end loop;
end $$;
rollback;
