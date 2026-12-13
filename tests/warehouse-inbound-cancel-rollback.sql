-- Disposable local database only. Exercises the public RPC and canonical financial posting.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,phone,active,permissions) values
 ('00000000-0000-0000-0000-000000419901','مدير اختبار الوارد',true,'admin_staff','07700414901',true,'{}'),
 ('00000000-0000-0000-0000-000000419902','مسؤول استلام تجربة',false,'warehouse','07700414902',true,'{}'),
 ('00000000-0000-0000-0000-000000419903','مسؤول تجهيز آخر',false,'warehouse','07700414903',true,'{}'),
 ('00000000-0000-0000-0000-000000419904','مستخدم شراء تجربة',false,'admin_staff','07700414904',true,'{"purchase":true,"cash":true,"exchangeRateEdit":true}');
insert into solar_private.inbound_managers values(solar_private.primary_warehouse(),'00000000-0000-0000-0000-000000419902')
 on conflict (warehouse_id) do update set manager_id=excluded.manager_id;
insert into suppliers(id,name,account_currency,admin_only) values
 (-419901,'مورد عادي 4149','IQD',false),(-419902,'مورد دولار 4149','USD',false),(-419903,'ABDULRAHMAN','IQD',true);
insert into products(id,code,name,qty,cost)
 select -419900-n,'INTAKE-4149-'||n,'مادة استلام 4149 '||n,3,100 from generate_series(1,8)n;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000419901',true);
select public.solar_exchange_rate_set(1500,(public.solar_exchange_rate_get()->>'revision')::bigint);
select public.solar_cash_save(gen_random_uuid(),'{"ownerId":"00000000-0000-0000-0000-000000419904","mode":"deposit","currency":"IQD","amount":1000000,"note":"رصيد معزول"}');
select public.solar_cash_save(gen_random_uuid(),'{"ownerId":"00000000-0000-0000-0000-000000419904","mode":"deposit","currency":"USD","amount":1000,"rate":1500,"note":"دولار معزول"}');
do $test$
declare
 wid bigint:=solar_private.primary_warehouse();
 admin_id uuid:='00000000-0000-0000-0000-000000419901';
 manager uuid:='00000000-0000-0000-0000-000000419902';
 other_user uuid:='00000000-0000-0000-0000-000000419903';
 buyer uuid:='00000000-0000-0000-0000-000000419904';
 caller uuid; doc jsonb; item jsonb; ack jsonb; list jsonb; preview jsonb; res jsonb;
 rid uuid; tx bigint; old_rev bigint; rev bigint; before_cash numeric; before_usd jsonb; material bigint;
begin
 assert not has_function_privilege('anon','public.solar_inbound_cancel(uuid,bigint,text)','execute');
 assert not has_function_privilege('authenticated','solar_private.inbound_purchase_execution(bigint)','execute');
 assert not has_function_privilege('authenticated','solar_private.cancel_transfer_inbound(uuid,text)','execute');
 before_cash:=solar_private.cash_balance(buyer);
 before_usd:=solar_private.usd_wallet(buyer);
 -- Credit, IQD cash, USD cash, amended credit, direct, accepted, protected supplier.
 for n in 1..7 loop
  perform set_config('request.jwt.claim.sub',case when n=7 then admin_id else buyer end::text,true);
  material:=-419900-n;
  item:=jsonb_build_object('id',material,'qty',2.5,'price',120);
  doc:=jsonb_build_object('kind','purchase','mode',case when n in(2,3) then 'cash' else 'credit' end,
   'partyId',case when n=3 then -419902 when n=7 then -419903 else -419901 end,
   'party',case when n=3 then 'مورد دولار 4149' when n=7 then 'ABDULRAHMAN' else 'مورد عادي 4149' end,
   'warehouseId',wid,'sourceCurrency',case when n=3 then 'USD' else 'IQD' end,
   'cashCurrency',case when n=3 then 'USD' else 'IQD' end,'exchangeRate',case when n=3 then 1500 else 1 end,
   'marketRate',1500,'accountRevision',0,'expenses',0,'items',jsonb_build_array(item),'directInbound',n=5);
  ack:=public.solar_invoice_save(gen_random_uuid(),doc);
  tx:=(ack->>'id')::bigint;rid:=(ack#>>'{inboundReceipt,id}')::uuid;rev:=(ack#>>'{inboundReceipt,revision}')::bigint;
  assert (ack#>>'{inboundReceipt,canCancel}')::boolean=false;
  if n=4 then
   old_rev:=rev;
   doc:=(doc-'directInbound')||jsonb_build_object('invoiceId',tx,'expectedRevision',ack->'pricingRevision','items',jsonb_build_array(item||'{"qty":5,"price":140}'));
   preview:=public.solar_purchase_correction_preview(doc);
   ack:=public.solar_invoice_save(gen_random_uuid(),doc||jsonb_build_object('purchaseCorrectionToken',preview->>'token'));
   rev:=(ack#>>'{inboundReceipt,revision}')::bigint;
   assert rev>old_rev;
   old_rev:=rev;
   doc:=doc||jsonb_build_object('expectedRevision',ack->'pricingRevision','items',jsonb_build_array(item||'{"qty":5,"price":145}'));
   preview:=public.solar_purchase_correction_preview(doc);
   ack:=public.solar_invoice_save(gen_random_uuid(),doc||jsonb_build_object('purchaseCorrectionToken',preview->>'token'));
   rev:=(ack#>>'{inboundReceipt,revision}')::bigint;
   assert rev>old_rev,'price-only correction must invalidate open confirmation';
  end if;
  set constraints all immediate;set constraints all deferred;
  foreach caller in array array[buyer,admin_id,other_user] loop
   perform set_config('request.jwt.claim.sub',caller::text,true);
   begin perform public.solar_inbound_cancel(rid,rev,'غير مخوّل');raise exception 'unauthorized cancellation';
    exception when insufficient_privilege then null;end;
  end loop;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  if n=6 then perform public.solar_inbound_receipts('accept',rid,null,rev);end if;
  if n in(5,6,7)then
   assert public.solar_inbound_receipts('get',rid)#>>'{receipt,canCancel}'='false';
   begin perform public.solar_inbound_cancel(rid,rev,'وصل مقيد');raise exception 'accepted, direct or protected cancellation';
    exception when insufficient_privilege or sqlstate 'PT409' then null;end;
   assert exists(select from public.transactions where id=tx);
   assert (select qty from solar_private.warehouse_stocks where warehouse_id=wid and product_id=material)=case when n=7 then 3 else 5.5 end;
   continue;
  end if;
  list:=public.solar_inbound_receipts('list');
  assert exists(select 1 from jsonb_array_elements(list->'rows') v where v->>'id'=rid::text and v->>'canCancel'='true');
  begin perform public.solar_inbound_cancel(rid,rev,E' \t ');raise exception 'empty reason';
   exception when invalid_parameter_value then null;end;
  begin perform public.solar_inbound_cancel(rid,rev-1,'نسخة قديمة');raise exception 'stale revision';
   exception when sqlstate 'PT409' then null;end;
  begin perform public.solar_purchase_delete(tx,(ack->>'pricingRevision')::bigint);raise exception 'manager used finance RPC';
   exception when insufficient_privilege then null;end;
  if n=2 then assert solar_private.cash_balance(buyer)=before_cash-300;end if;
  if n=3 then assert solar_private.usd_wallet(buyer)<>before_usd;end if;
  res:=public.solar_inbound_cancel(rid,rev,'لم تصل المواد');
  assert res=jsonb_build_object('id',rid,'status','cancelled');
  assert public.solar_inbound_cancel(rid,rev,'لم تصل المواد')=res;
  begin perform public.solar_inbound_cancel(rid,rev,'سبب مختلف');raise exception 'mismatched retry';
   exception when sqlstate 'PT409' then null;end;
  begin perform public.solar_inbound_receipts('accept',rid,null,rev);raise exception 'accepted cancelled receipt';
   exception when sqlstate 'PT409' then null;end;
  assert exists(select from solar_private.inbound_receipts where id=rid and status='cancelled' and cancelled_by=manager and cancellation_reason='لم تصل المواد');
  assert not exists(select from public.transactions where id=tx);
  assert not exists(select from public.transaction_items where transaction_id=tx);
  assert exists(select from solar_private.deleted_sales where invoice_id=tx and deleted_by=manager);
  assert not solar_private.inbound_purchase_execution(tx);
  assert (select qty=3 and cost=100 from public.products where id=material);
  assert (select qty=3 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=material);
  assert (select coalesce(sum(delta),0)=0 and coalesce(sum(book_delta),0)=0 from solar_private.supplier_fx_entries where supplier_id in (-419901,-419902));
  assert solar_private.cash_balance(buyer)=before_cash;
  assert solar_private.usd_wallet(buyer)=before_usd;
  set constraints all immediate;set constraints all deferred;
  assert not exists(select from public.solar_notifications where inbound_receipt_id=rid);
  assert (select count(*) from public.solar_notifications where user_id=buyer and event='invoice_deleted')=n;
 end loop;
end $test$;

-- The destination keeper may reject one awaited delivery without having
-- access to the source warehouse, or receiving stock at the destination.
do $test$
declare
 src bigint; dest bigint:=solar_private.primary_warehouse();
 owner_id uuid:='00000000-0000-0000-0000-000000419901';
 recipient uuid:='00000000-0000-0000-0000-000000419902';
 preparer uuid:='00000000-0000-0000-0000-000000419903';
 tid uuid:=gen_random_uuid(); inbound solar_private.inbound_receipts; rev bigint; reply jsonb;
begin
 select id into strict src from solar_private.warehouses where code='SAYADA';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values(recipient,array[dest]),(preparer,array[src]);
 update solar_private.warehouse_stocks set qty=0 where product_id=-419908;
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(src,-419908,3) on conflict (warehouse_id,product_id) do update set qty=3;
 select revision into rev from solar_private.warehouse_stocks where warehouse_id=src and product_id=-419908;
 perform public.solar_inventory('transfer',tid,jsonb_build_object('fromId',src,'toId',dest,
  'items',jsonb_build_array(jsonb_build_object('productId',-419908,'qty',1.5,'revision',rev))));
 perform set_config('request.jwt.claim.sub',preparer::text,true);
 perform public.solar_inventory('prepare_transfer',gen_random_uuid(),jsonb_build_object('id',tid,'expectedRevision',0));
 select * into strict inbound from solar_private.inbound_receipts where source_type='transfer' and source_id=tid::text;
 assert (select qty=1.5 and reserved_qty=1.5 from solar_private.warehouse_stocks where warehouse_id=src and product_id=-419908);
 perform set_config('request.jwt.claim.sub',recipient::text,true);
 assert public.solar_inbound_receipts('get',inbound.id)#>>'{receipt,canCancel}'='true';
 reply:=public.solar_inbound_cancel(inbound.id,inbound.revision,'أعيدت المواد إلى المصدر');
 assert reply->>'status'='cancelled';
 assert (select status='cancelled' and cancelled_by=recipient from solar_private.stock_transfers where id=tid);
 assert (select qty=3 and reserved_qty=0 from solar_private.warehouse_stocks where warehouse_id=src and product_id=-419908);
 assert (select qty=0 and reserved_qty=0 from solar_private.warehouse_stocks where warehouse_id=dest and product_id=-419908);
 assert public.solar_inbound_cancel(inbound.id,inbound.revision,'أعيدت المواد إلى المصدر')=reply;
end $test$;
set constraints all immediate;
rollback;
