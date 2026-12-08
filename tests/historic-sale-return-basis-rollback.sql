-- A later IQD purchase changes the weighted stock mix of a USD/IQD item.
-- Growing an old sale and then removing that item must return both components.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,active,is_admin,user_type,permissions)
 values('00000000-0000-0000-0000-000000414301','إدارة اختبار تعديل البيع',true,true,'admin_staff','{}');
insert into public.suppliers(id,name,account_currency) values(-414301,'مورد اختبار كلفة الإرجاع','IQD');
insert into public.customers(id,name,customer_type,owner_id)
 values(-414301,'زبون اختبار كلفة الإرجاع','wholesale','00000000-0000-0000-0000-000000414301');
insert into public.products(id,name,code,qty,cost,cost_basis) values
 (-414301,'مادة ثنائية العملة','HISTORIC-MIX',12,120,'{"currencyComponents":{"usd":0.05,"iqd":20}}'),
 (-414302,'مادة تبقى في الوصل','HISTORIC-KEEP',2,7,'{}');
update solar_private.exchange_settings set rate=1600 where id;
update solar_private.wholesale_pricing_control set enabled=false where id;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414301',true);
set local role authenticated;
do $case$
declare result jsonb; sale jsonb:=jsonb_build_object(
 'kind','sale','mode','credit','party','زبون اختبار كلفة الإرجاع','items',
 '[{"id":-414301,"qty":4,"price":250},{"id":-414302,"qty":1,"price":10}]'::jsonb);
begin
 result:=public.solar_invoice_save(gen_random_uuid(),sale);
 assert (result->>'cost')::numeric=407,'Initial financial cost must use the sale-time FX rate';
 perform public.solar_invoice_save(gen_random_uuid(),jsonb_build_object(
  'kind','purchase','mode','credit','directInbound',true,'sourceCurrency','IQD','exchangeRate',1,
  'marketRate',1600,'accountRevision',0,'partyId',-414301,'party','مورد اختبار كلفة الإرجاع',
  'items','[{"id":-414301,"qty":8,"price":200}]'::jsonb));
 sale:=sale||jsonb_build_object('invoiceId',result->'id','expectedRevision',result->'pricingRevision',
  'items','[{"id":-414301,"qty":8,"price":250},{"id":-414302,"qty":1,"price":10}]'::jsonb);
 result:=public.solar_invoice_save(gen_random_uuid(),sale);
 assert (result->>'cost')::numeric=807 and (result->>'profit')::numeric=1203,'Existing financial cost must remain frozen after increasing quantity';
 perform set_config('sale_change_test.saved',result::text,true);
 perform set_config('sale_change_test.payload',sale::text,true);
end;
$case$;
reset role;
do $check$
declare line public.transaction_items; stock public.products;
begin
 select * into strict line from public.transaction_items where transaction_id=(current_setting('sale_change_test.saved')::jsonb->>'id')::bigint and product_id=-414301;
 assert (line.cost_basis->>'bookUnitCost')::numeric=140 and line.cost=100;
 assert (line.cost_basis->'currencyComponents'->>'usd')::numeric=0.0375 and (line.cost_basis->'currencyComponents'->>'iqd')::numeric=65;
 select * into strict stock from public.products where id=-414301;
 assert stock.qty=12 and stock.cost=160;
end;
$check$;
set local role authenticated;
do $remove$
declare result jsonb; sale jsonb:=current_setting('sale_change_test.payload')::jsonb;
begin
 sale:=sale||jsonb_build_object('expectedRevision',current_setting('sale_change_test.saved')::jsonb->'pricingRevision',
  'items','[{"id":-414302,"qty":1,"price":10}]'::jsonb);
 result:=public.solar_invoice_save(gen_random_uuid(),sale);
 assert (result->>'total')::numeric=10 and (result->>'cost')::numeric=7 and (result->>'profit')::numeric=3;
end;
$remove$;
reset role;
do $restored$
declare stock public.products;
begin
 select * into strict stock from public.products where id=-414301;
 assert stock.qty=20 and stock.cost=152;
 assert (stock.cost_basis->'currencyComponents'->>'usd')::numeric=0.03 and (stock.cost_basis->'currencyComponents'->>'iqd')::numeric=92;
 assert (select qty from solar_private.warehouse_stocks where product_id=stock.id and warehouse_id=solar_private.primary_warehouse())=20;
end;
$restored$;
set constraints all immediate;
rollback;
