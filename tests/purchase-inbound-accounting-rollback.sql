\set ON_ERROR_STOP on
-- Isolated rollback regression for the normal purchase, cancellation, and correction APIs.
begin;
insert into public.profiles(id,display_name,is_admin,user_type,phone,active,permissions) values
 ('00000000-0000-0000-0000-000000418801','مدير اختبار الوارد',true,'admin_staff','07700414201',true,'{}'),
 ('00000000-0000-0000-0000-000000418802','مسؤول استلام تجربة',false,'warehouse','07700414202',true,'{}');
insert into solar_private.inbound_managers values(solar_private.primary_warehouse(),'00000000-0000-0000-0000-000000418802') on conflict (warehouse_id) do update set manager_id=excluded.manager_id;
insert into suppliers(id,name,account_currency) values(-418801,'مورد ٤١٤٢','IQD');
insert into products(id,code,name,qty,cost) values(-418801,'INTAKE-4142','مادة ٤١٤٢',0,0);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000418801',true);
do $$
declare bid jsonb:=jsonb_build_object('kind','purchase','mode','credit','partyId',-418801,'party','مورد ٤١٤٢','warehouseId',solar_private.primary_warehouse(),'sourceCurrency','IQD','cashCurrency','IQD','exchangeRate',1,'marketRate',1500,'accountRevision',0,'expenses',0,'items','[{"id":-418801,"qty":4.5,"price":100}]'::jsonb);
 r jsonb; pr jsonb; edit jsonb; fresh jsonb; rid uuid; tx bigint; nonce uuid:=gen_random_uuid();wid bigint:=solar_private.primary_warehouse();
begin
 r:=public.solar_invoice_save(nonce,bid);
 tx:=(r->>'id')::bigint; rid:=(r->'inboundReceipt'->>'id')::uuid;
 assert r->'inboundReceipt'->>'status'='pending' and rid is not null, r::text;
 assert public.solar_invoice_save(nonce,bid)->'inboundReceipt'=r->'inboundReceipt';
 assert public.solar_invoice_attempt_resolve(nonce,bid)->'invoice'->'inboundReceipt'->>'id'=rid::text;
 assert (select qty=0 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=-418801);
 assert (select qty=4.5 from products where id=-418801);
 set constraints all immediate;set constraints all deferred;
 assert (select sum(delta)<>0 from solar_private.supplier_fx_entries where supplier_id=-418801);
 -- Pending cancellation must unwind the supplier/financial entry without needing any on-hand qty.
 pr:=public.solar_receipt_delete_requests('context',null,jsonb_build_object('invoiceId',tx));
 perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),jsonb_build_object('invoiceId',tx,'expectedToken',pr->>'token'));
 assert (select status='cancelled' from solar_private.inbound_receipts where id=rid);
 assert (select coalesce(sum(delta),0)=0 and coalesce(sum(book_delta),0)=0 from solar_private.supplier_fx_entries where supplier_id=-418801);
 assert (select qty=0 from products where id=-418801);
 assert (select qty=0 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=-418801);
 set constraints all immediate;set constraints all deferred;
 r:=public.solar_invoice_save(gen_random_uuid(),bid);
 tx:=(r->>'id')::bigint; rid:=(r->'inboundReceipt'->>'id')::uuid;
 edit:=bid||jsonb_build_object('invoiceId',tx,'expectedRevision',(r->>'pricingRevision')::bigint,'items','[{"id":-418801,"qty":3,"price":130}]'::jsonb);
 pr:=public.solar_purchase_correction_preview(edit);
 fresh:=public.solar_invoice_save(gen_random_uuid(),edit||jsonb_build_object('purchaseCorrectionToken',pr->>'token'));
 assert (fresh->'inboundReceipt'->'items'->0->>'qty')::numeric=3,fresh::text;
 assert (select qty=0 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=-418801);
 begin perform public.solar_inbound_receipts('accept',rid,null,(fresh->'inboundReceipt'->>'revision')::bigint);
  raise exception 'admin accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000418802',true);
 assert (public.solar_inbound_receipts('list')->>'pendingCount')::int=1;
 begin perform public.solar_inbound_receipts('accept',rid,null,(r->'inboundReceipt'->>'revision')::bigint);
  raise exception 'stale approval';exception when sqlstate 'PT409' then null;end;
 pr:=public.solar_inbound_receipts('accept',rid,null,(fresh->'inboundReceipt'->>'revision')::bigint);
 assert pr->'receipt'->>'status'='accepted' and pr->'receipt'->>'responsibleId'='00000000-0000-0000-0000-000000418802';
 perform public.solar_inbound_receipts('accept',rid,null,(fresh->'inboundReceipt'->>'revision')::bigint);
 assert (select qty=3 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=-418801);
 set constraints all immediate;set constraints all deferred;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000418801',true);
 edit:=bid||jsonb_build_object('invoiceId',tx,'expectedRevision',(fresh->>'pricingRevision')::bigint);
 begin perform public.solar_invoice_save(gen_random_uuid(),edit);raise exception 'approved quantity increased';exception when sqlstate 'PT409' then null;end;
 r:=public.solar_invoice_save(gen_random_uuid(),bid||'{"directInbound":true}'::jsonb);
 assert r->'inboundReceipt'->>'status'='direct' and r->'inboundReceipt'->>'responsibleId'='00000000-0000-0000-0000-000000418801',r::text;
 assert (select qty=7.5 from solar_private.warehouse_stocks where warehouse_id=wid and product_id=-418801);
 set constraints all immediate;
end$$;
rollback;
