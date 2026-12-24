-- Exercise role transitions on the same owner, with real receipts issued
-- under the old grant. Everything in this script is rolled back.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,user_type,permissions,is_admin,phone) values
 ('00000000-0000-0000-0000-000000415551','scope_both','موظف اختبار البيع','admin_staff','{"salesOffice":true}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415552','scope_engineer','مهندس اختبار البيع','installer','{}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415553','scope_manager','إدارة اختبار البيع','admin_staff','{}',true,'07700000000');
insert into public.products(id,code,name,qty,cost) values(-415551,'OFFICE-55','مادة اختبار المكتب',10,100);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-415551,10)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-415551,true,160);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-415551,true,200);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415551',true);
do $office$
declare
 setup record;
 body jsonb;
 invoice jsonb;
 result jsonb;
begin
 for setup in select * from (values
  ('wholesale','sale','زبون جملة المكتب',-415551,440),
  ('system','system','زبون مفرد المكتب',-415552,400)
 ) as channels(customer_type,kind,party,party_id,margin)
 loop
  body:=jsonb_build_object('id',setup.party_id,'customerType',setup.customer_type,'name',setup.party,
    'ownerId','00000000-0000-0000-0000-000000415553');
  begin
   perform public.solar_customer_save('create',gen_random_uuid(),body||'{"openingBalance":9000}');
   raise exception 'Sales office created an opening balance';
  exception when insufficient_privilege then null;end;
  result:=public.solar_customer_save('create',gen_random_uuid(),body);
  assert result->>'ownerId'=auth.uid()::text and (result->>'balance')::numeric=0;
  invoice:=jsonb_build_object('kind',setup.kind,'mode','credit','partyId',setup.party_id,'party',setup.party,
   'warehouseId',1,'items',jsonb_build_array(jsonb_build_object(
    'id',-415551,'qty',1,'price',case setup.kind when 'sale' then 600 else 0 end)));
  if setup.kind='system' then
   perform public.solar_installation_schedule(current_date,current_date+1,'00000000-0000-0000-0000-000000415552');
   invoice:=invoice||'{"installerId":"00000000-0000-0000-0000-000000415552","total":600,"customerAddress":"موقع اختبار"}';
  end if;
  result:=public.solar_invoice_save(gen_random_uuid(),invoice);
  assert result->>'id' is not null and (result->>'profit')::numeric=setup.margin,'Incorrect margin on dual-channel sale';
  perform set_config('test.'||setup.kind||'_id',result->>'id',true);
  perform set_config('test.'||setup.kind||'_body',invoice::text,true);
  begin
   perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),jsonb_build_object('invoiceId',result->'id'));
   raise exception 'Owner deleted a receipt without a confirmation token';
  exception when sqlstate 'PT409' then null;end;
 end loop;
 assert jsonb_array_length(public.solar_customer_directory())=2;
 result:=public.solar_sales_history();
 assert result->>'ownerId'=auth.uid()::text and result->>'count'='2';
 assert result->'rows' @> '[{"kind":"sale","canDelete":true},{"kind":"system","canDelete":true}]';
 result:=public.solar_installation_jobs();
 assert jsonb_array_length(result)=1 and result->0 @> jsonb_build_object(
  'id',current_setting('test.system_id')::bigint,'canManage',true,'canCloseFile',false,'canReopen',false,
  'canClearExpenses',false,'cost',200,'profit',400,'personalPriceBasis',true);
 begin
  perform public.solar_payment_history('list');
  raise exception 'Sales office inherited the payment archive';
 exception when insufficient_privilege then null;end;
 perform public.solar_exchange_rate_get();
end $office$;

reset role;
create function pg_temp.check_price_viewer() returns void language plpgsql as $viewer$
declare
 prev_sale bigint:=current_setting('test.sale_id')::bigint;
 prev_system bigint:=current_setting('test.system_id')::bigint;
 blocked text;
begin
 assert not solar_private.can_access_invoice(auth.uid(),false);
 assert not solar_private.can_delete_sale(auth.uid());
 assert not exists(select 1 from public.transactions where id in(prev_sale,prev_system));
 assert not exists(select 1 from public.transaction_items where transaction_id in(prev_sale,prev_system));
 assert not exists(select 1 from public.customers where id in(-415551,-415552));
 assert public.solar_personal_receipt_snapshot(0,array['sale','system'])='[]'::jsonb;
 assert public.solar_warehouse_statuses(array[prev_sale,prev_system])='[]'::jsonb;
 assert public.solar_installation_jobs()='[]'::jsonb;
 assert public.solar_staff_directory()='[]'::jsonb;
 foreach blocked in array array[
  'select public.solar_sales_history()',
  'select public.solar_sales_period()',
  'select public.solar_cash_read_balances()',
  'select public.solar_payment_history(''list'')',
  'select public.solar_exchange_rate_get()',
  'select public.solar_customer_directory()',
  'select public.solar_customer_get(-415551)',
  'select public.solar_customer_save(''create'',gen_random_uuid(),''{"id":-415553,"name":"زبون غير مصرح","customerType":"wholesale"}'')',
  'select public.solar_stock_movements()',
  'select public.solar_invoice_save(gen_random_uuid(),current_setting(''test.sale_body'')::jsonb)',
  'select public.solar_invoice_save(gen_random_uuid(),current_setting(''test.system_body'')::jsonb)',
  'select public.solar_warranty_manage(''get'',null,jsonb_build_object(''id'',current_setting(''test.sale_id'')))',
  'select public.solar_sale_delete_preview(current_setting(''test.sale_id'')::bigint)',
  'select public.solar_receipt_delete_requests(''context'',null,jsonb_build_object(''invoiceId'',current_setting(''test.sale_id'')))',
  'select public.solar_system_material_prices(array[-415551::bigint],current_setting(''test.system_id'')::bigint)'
 ] loop
  begin
   execute blocked;
   raise exception 'Viewer still has access to %',blocked;
  exception when insufficient_privilege then null;end;
 end loop;
end $viewer$;

update public.profiles set permissions='{"wholesaleViewer":true,"system":true,"sale":true,"customerCreate":true}'
 where id='00000000-0000-0000-0000-000000415551';
set local role authenticated;
select pg_temp.check_price_viewer();
reset role;
update public.profiles set permissions='{"retailViewer":true,"salesHistory":true,"paymentHistory":true}'
 where id='00000000-0000-0000-0000-000000415551';
set local role authenticated;
select pg_temp.check_price_viewer();
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415553',true);
do $admin$
begin
 assert public.solar_sales_history('المكتب')->'rows' @> jsonb_build_array(
  jsonb_build_object('id',current_setting('test.sale_id')::bigint,'kind','sale'),
  jsonb_build_object('id',current_setting('test.system_id')::bigint,'kind','system')
 ),'Role change modified existing sales';
 assert jsonb_array_length(public.solar_installation_jobs())>0;
end $admin$;
rollback;
