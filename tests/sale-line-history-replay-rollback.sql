-- An older sale loses its USD-backed line after an IQD purchase changed the
-- moving average. The later purchase must still support an independent correction.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,phone,active,permissions) values
 ('00000000-0000-0000-0000-000000414341','Historic sale admin',true,'admin','07700014341',true,'{}'),
 ('00000000-0000-0000-0000-000000414342','Historic sale owner',false,'admin_staff','07700014342',true,'{"sale":true,"profit":true,"profitUsesWholesalePrice":true}');
insert into public.customers(id,name,customer_type,owner_id) values
 (-414341,'Historic sale customer','wholesale','00000000-0000-0000-0000-000000414342');
insert into public.suppliers(id,name,account_currency) values(-414341,'Historic sale supplier','IQD');
insert into public.products(id,code,name,qty,cost,cost_basis) values
 (-414341,'HS4143-A','USD-backed material',10,1000,'{"currencyComponents":{"usd":1,"iqd":0}}'),
 (-414342,'HS4143-B','IQD material',10,150,'{"currencyComponents":{"usd":0,"iqd":150}}');
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
 values (solar_private.primary_warehouse(),-414341,10),(solar_private.primary_warehouse(),-414342,10)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-414341,true,1900);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414341',true);
select public.solar_exchange_rate_set(1200,(public.solar_exchange_rate_get()->>'revision')::bigint);

do $test$
declare
 owner_uuid constant text:='00000000-0000-0000-0000-000000414342';
 admin_uuid constant text:='00000000-0000-0000-0000-000000414341';
 sale_body jsonb:=jsonb_build_object('kind','sale','mode','credit','warehouseId',solar_private.primary_warehouse(),
  'partyId',-414341,'party','Historic sale customer','items','[{"id":-414341,"qty":2,"price":10000},{"id":-414342,"qty":1,"price":1000}]'::jsonb);
 purchase_body jsonb:=jsonb_build_object('kind','purchase','mode','credit','warehouseId',solar_private.primary_warehouse(),
  'partyId',-414341,'party','Historic sale supplier','sourceCurrency','IQD','cashCurrency','IQD','marketRate',1200,'exchangeRate',1,'accountRevision',0,
  'items','[{"id":-414341,"qty":4,"price":2000}]'::jsonb);
 req uuid; sale_id bigint; purchase_id bigint; purchase public.transactions; sale public.transactions;
 edited jsonb; preview jsonb; applied jsonb; history jsonb; initial_basis jsonb;
begin
 perform set_config('request.jwt.claim.sub',owner_uuid,true);
 req:=gen_random_uuid();sale_id:=(public.solar_invoice_save(req,sale_body)->>'id')::bigint;
 update solar_private.invoice_requests set created_at='2026-12-01 09:01Z' where request_id=req;
 select cost_basis into strict initial_basis from public.transaction_items where transaction_id=sale_id and product_id=-414341;
 assert (initial_basis->>'bookUnitCost')::numeric=1000 and (initial_basis->>'valuationRate')::numeric=1200,'Incorrect initial sale-time FX and book snapshots';
 assert solar_private.personal_line_cost(sale_id,-414341,1200)=1900,'Personal basis not captured';

 perform set_config('request.jwt.claim.sub',admin_uuid,true);
 req:=gen_random_uuid();purchase_id:=(public.solar_invoice_save(req,purchase_body||'{"directInbound":true}'::jsonb)->>'id')::bigint;
 update solar_private.invoice_requests set created_at='2026-12-01 09:02Z' where request_id=req;
 select * into strict purchase from public.transactions where id=purchase_id;
 assert (select qty=12 and abs(cost-1333.333333)<.000001 from public.products where id=-414341),'Fixture did not change weighted inventory cost';
 update solar_private.wholesale_product_prices set minimum_price=2100 where product_id=-414341;
 perform public.solar_exchange_rate_set(1600,(public.solar_exchange_rate_get()->>'revision')::bigint);

 perform set_config('request.jwt.claim.sub',owner_uuid,true);
 select * into strict sale from public.transactions where id=sale_id;
 req:=gen_random_uuid();
 edited:=sale_body||jsonb_build_object('invoiceId',sale_id,'expectedRevision',sale.pricing_revision,'items',jsonb_set(sale_body->'items','{0,qty}','3'));
 applied:=public.solar_invoice_save(req,edited);
 assert public.solar_invoice_save(req,edited)=applied,'Duplicate sale increase reapplied';
 update solar_private.invoice_requests set created_at='2026-12-01 09:03Z' where request_id=req;
 assert (select qty=3 and cost=1200 and abs((cost_basis->>'bookUnitCost')::numeric-1111.111111)<.000001 from public.transaction_items where transaction_id=sale_id and product_id=-414341),'Sale increase lost the financial quote or historical book mix';
 assert solar_private.personal_line_cost(sale_id,-414341,1200)=1900,'Sale edit retroactively repriced the owner';
 select * into strict sale from public.transactions where id=sale_id;
 req:=gen_random_uuid();
 edited:=sale_body||jsonb_build_object('invoiceId',sale_id,'expectedRevision',sale.pricing_revision,'items',(sale_body->'items')-0);
 applied:=public.solar_invoice_save(req,edited);
 assert public.solar_invoice_save(req,edited)=applied,'Duplicate sale removal reapplied';
 update solar_private.invoice_requests set created_at='2026-12-01 09:04Z' where request_id=req;
 assert not exists(select 1 from public.transaction_items where transaction_id=sale_id and product_id=-414341),'Removed sale line still present';
 assert (select qty=14 and abs(cost-1285.714286)<.000002 from public.products where id=-414341),'Incorrect weighted value after historical return';

 perform set_config('request.jwt.claim.sub',admin_uuid,true);
 history:=solar_private.purchase_material_history(purchase,-414341);
 assert (history#>>array['seed','states',sale_id::text,'book'])::numeric=1000,'Lost historical book at purchase anchor';
 assert (history#>>array['seed','states',sale_id::text,'cost'])::numeric=1200,'Lost historical FX quote at purchase anchor';
 -- Older receipts may lack a creation request. A first trusted pre-edit
 -- image proves their original state. A later image across an unproven edit
 -- must never be substituted for the original.
 begin
  delete from solar_private.invoice_requests where result->>'id'=sale_id::text and payload->>'invoiceId' is null;
  update public.transactions set created_at='2026-12-01 09:01Z' where id=sale_id;
  history:=solar_private.purchase_material_history(purchase,-414341);
  assert (history#>>array['seed','states',sale_id::text,'qty'])::numeric=2,'Legacy receipt lost its proven original quantity';
  update solar_private.invoice_requests set sale_before_items=null where result->>'id'=sale_id::text and created_at='2026-12-01 09:03Z';
  begin
   perform solar_private.purchase_material_history(purchase,-414341);
   raise exception 'Unproven legacy quantity accepted from a subsequent sale edit';
  exception when sqlstate 'PT409' then
   assert sqlerrm like '%لا توجد لقطة كاملة%',sqlerrm;
  end;
  raise exception using errcode='Z4143',message='Restore synthetic legacy variant';
 exception when sqlstate 'Z4143' then null;
 end;
 assert not has_table_privilege('authenticated','solar_private.invoice_requests','select')
  and not has_function_privilege('authenticated','solar_private.sale_item_before_images(bigint)','execute'),
  'Private accounting history accessible to application users';
 purchase_body:=purchase_body||jsonb_build_object('invoiceId',purchase_id,'expectedRevision',purchase.pricing_revision,
  'accountRevision',purchase.account_revision,'items','[{"id":-414341,"qty":4,"price":2500}]'::jsonb);
 -- A removed USD-backed material can be added back after the FX rate
 -- changed. Only the new run of this line uses that edit's rate.
 begin
  perform set_config('request.jwt.claim.sub',owner_uuid,true);
  select * into strict sale from public.transactions where id=sale_id;
  req:=gen_random_uuid();
  edited:=sale_body||jsonb_build_object('invoiceId',sale_id,'expectedRevision',sale.pricing_revision,'items',jsonb_set(sale_body->'items','{0,qty}','1'));
  perform public.solar_invoice_save(req,edited);
  update solar_private.invoice_requests set created_at='2026-12-01 09:05Z' where request_id=req;
  assert (select (cost_basis->>'valuationRate')::numeric=1600 from public.transaction_items where transaction_id=sale_id and product_id=-414341),'Readded line lacks its own FX quote';
  assert (select sale_added_rates=jsonb_build_object('-414341',1600) from solar_private.invoice_requests where request_id=req),'Server did not record exactly the newly added material quote';
  begin
   -- A historical re-add without a recorded rate can use the current line
   -- or a trusted image before its next removal. Without either, refuse.
   update solar_private.invoice_requests set sale_added_rates=null where request_id=req;
   perform set_config('request.jwt.claim.sub',admin_uuid,true);
   preview:=public.solar_purchase_correction_preview(purchase_body);
   assert (preview->>'canApply')::boolean,coalesce(preview->>'blockedReason','Current re-add quote ignored');
   perform set_config('request.jwt.claim.sub',owner_uuid,true);
   select * into strict sale from public.transactions where id=sale_id;
   req:=gen_random_uuid();
   perform public.solar_invoice_save(req,sale_body||jsonb_build_object('invoiceId',sale_id,'expectedRevision',sale.pricing_revision,'items',(sale_body->'items')-0));
   update solar_private.invoice_requests set created_at='2026-12-01 09:06Z' where request_id=req;
   perform set_config('request.jwt.claim.sub',admin_uuid,true);
   preview:=public.solar_purchase_correction_preview(purchase_body);
   assert (preview->>'canApply')::boolean,coalesce(preview->>'blockedReason','Proven pre-removal quote ignored');
   update solar_private.invoice_requests set sale_before_items=null where request_id=req;
   preview:=public.solar_purchase_correction_preview(purchase_body);
   assert not (preview->>'canApply')::boolean and preview->>'blockedReason' like '%لم تُحفظ لقطة تثبت سعر صرف%',coalesce(preview->>'blockedReason','Unproven historical re-add rate accepted');
   raise exception using errcode='Z4143',message='Restore historical re-add variant';
  exception when sqlstate 'Z4143' then null;
  end;
  perform set_config('request.jwt.claim.sub',admin_uuid,true);
  preview:=public.solar_purchase_correction_preview(purchase_body);
  assert (preview->>'canApply')::boolean,coalesce(preview->>'blockedReason','Readded material prevented purchase correction');
  perform public.solar_invoice_save(gen_random_uuid(),purchase_body||jsonb_build_object('purchaseCorrectionToken',preview->>'token'));
  assert (select abs(cost-1857.142857)<.000002 and (cost_basis->>'valuationRate')::numeric=1600 from public.transaction_items where transaction_id=sale_id and product_id=-414341),'Readded material incorrectly replayed under its previous FX rate';
  raise exception using errcode='Z4143',message='Restore removed line variant';
 exception when sqlstate 'Z4143' then null;
 end;
 preview:=public.solar_purchase_correction_preview(purchase_body);
 assert (preview->>'canApply')::boolean,coalesce(preview->>'blockedReason','Purchase correction blocked');
 req:=gen_random_uuid();
 purchase_body:=purchase_body||jsonb_build_object('purchaseCorrectionToken',preview->>'token');
 applied:=public.solar_invoice_save(req,purchase_body);
 assert public.solar_invoice_save(req,purchase_body)=applied,'Correction replay reapplied';
 assert (select qty=14 and abs(cost-1428.571429)<.000002
   and abs(14*(cost_basis#>>'{currencyComponents,usd}')::numeric-10)<.000001
   and abs(14*(cost_basis#>>'{currencyComponents,iqd}')::numeric-10000)<.00001
   from public.products where id=-414341),'Independent purchase correction lost stock or currency value';
 assert (select total=1000 and cost=150 and profit=850 from public.transactions where id=sale_id),'Purchase correction changed the remaining unrelated line';
end $test$;
set constraints all immediate;
rollback;
