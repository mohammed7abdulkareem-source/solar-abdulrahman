-- Role grants are set by the profile trigger. Exercise the same customer,
-- sale, history and booking endpoints used by each representative.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,user_type,permissions,is_admin,phone) values
 ('00000000-0000-0000-0000-000000415461','rep_scope_sale','مندوب اختبار الجملة','admin_staff','{"wholesaleRep":true}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415462','rep_scope_system','مندوب اختبار المفرد','admin_staff','{"retailRep":true}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415463','rep_scope_engineer','مهندس اختبار المندوب','installer','{}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415465','rep_scope_staff','موظف مبيعات','admin_staff','{"customerCreate":true,"sale":true}',false,'07700000000'),
 ('00000000-0000-0000-0000-000000415464','rep_scope_admin','إدارة اختبار المندوب','admin_staff','{}',true,'07700000000');
insert into public.products(id,code,name,qty,cost) values(-415461,'R54-S','مادة اختبار المندوب',20,100);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-415461,20)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-415461,true,160);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-415461,true,200);
set local role authenticated;
do $check$
declare
 member record;
 body jsonb;
 result jsonb;
 invoice jsonb;
 req uuid;
 sale_id bigint;
begin
 for member in select * from (values
  ('00000000-0000-0000-0000-000000415461','wholesale','sale','system','زبون اختبار مندوب الجملة',-415461,440),
  ('00000000-0000-0000-0000-000000415462','system','system','wholesale','زبون اختبار مندوب المفرد',-415462,400)
 ) as rep(uid,customer_type,sale_kind,other_type,party,customer_id,margin)
 loop
  perform set_config('request.jwt.claim.sub',member.uid,true);
  body:=jsonb_build_object('id',member.customer_id,'customerType',member.customer_type,'name',member.party,
    'ownerId','00000000-0000-0000-0000-000000415464');
  begin
   perform public.solar_customer_save('create',gen_random_uuid(),body||jsonb_build_object('customerType',member.other_type));
   raise exception 'Accepted a customer outside the representative channel';
  exception when insufficient_privilege then null;end;
  begin
   insert into public.customers(id,name,customer_type,owner_id) values(member.customer_id,member.party,member.other_type,member.uid::uuid);
   raise exception 'Direct customer insert accepted another channel';
  exception when insufficient_privilege then null;end;
  begin
   perform public.solar_customer_save('create',gen_random_uuid(),body||'{"openingBalance":5000}');
   raise exception 'Accepted an opening customer debt';
  exception when insufficient_privilege then null;end;
  begin
   perform public.solar_reconcile('create_customer',gen_random_uuid(),body||'{"openingBalance":0}');
   raise exception 'Accepted an opening ledger entry via reconciliation';
  exception when insufficient_privilege then null;end;
  req:=gen_random_uuid();
  result:=public.solar_customer_save('create',req,body);
  assert result->>'ownerId'=member.uid and (result->>'balance')::numeric=0;
  assert result=public.solar_customer_save('create',req,body),'Customer creation replay changed the result';
  assert jsonb_array_length(public.solar_customer_directory())=1;
  begin
   perform public.solar_payment_history('list');
   raise exception 'Creation-only role inherited access to the payment archive';
  exception when insufficient_privilege then null;end;
  invoice:=jsonb_build_object('kind',member.sale_kind,'mode','credit','partyId',member.customer_id,
    'party',member.party,'warehouseId',1,'items',jsonb_build_array(jsonb_build_object(
     'id',-415461,'qty',1,'price',case member.sale_kind when 'sale' then 600 else 0 end)));
  if member.sale_kind='system' then
   perform public.solar_installation_schedule(current_date,current_date+1,'00000000-0000-0000-0000-000000415463');
   invoice:=invoice||'{"installerId":"00000000-0000-0000-0000-000000415463","total":600,"customerAddress":"موقع اختبار"}';
  end if;
  begin
   perform public.solar_invoice_save(gen_random_uuid(),invoice||jsonb_build_object('kind',
    case member.sale_kind when 'sale' then 'system' else 'sale' end));
   raise exception 'Accepted a sale in the other channel';
  exception when insufficient_privilege then null;end;
  result:=public.solar_invoice_save(gen_random_uuid(),invoice);
  sale_id:=(result->>'id')::bigint;
  assert sale_id is not null and (result->>'profit')::numeric=member.margin,'Wrong channel price';
  result:=public.solar_sales_history();
  assert result->>'ownerId'=member.uid and result->>'count'='1' and result#>>'{rows,0,kind}'=member.sale_kind;
  assert result#>'{rows,0,canDelete}'='true'::jsonb,'Missing owner cancellation before preparation';
  if member.sale_kind='system' then
   result:=public.solar_installation_jobs();
   assert jsonb_array_length(result)=1 and result->0 @> jsonb_build_object(
     'id',sale_id,'canManage',true,'canCloseFile',false,'canReopen',false,'canClearExpenses',false,
     'cost',200,'profit',member.margin,'personalPriceBasis',true);
  else
   assert public.solar_installation_jobs()='[]'::jsonb;
  end if;
  begin
   perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),jsonb_build_object('invoiceId',sale_id));
   raise exception 'Owner deleted a receipt without a confirmation token';
  exception when sqlstate 'PT409' then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415464',true);
 assert jsonb_array_length(public.solar_installation_jobs())>0,'Admin lost access to the new installation';
 assert (public.solar_sales_history()->>'count')::integer>=2;
 -- A custom seller is not a representative and keeps the existing behavior.
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415465',true);
 result:=public.solar_customer_save('create',gen_random_uuid(),
   '{"id":-415465,"customerType":"wholesale","name":"زبون موظف مبيعات","openingBalance":200}');
 assert (result->>'balance')::numeric=200;
 perform public.solar_invoice_save(gen_random_uuid(),
   '{"kind":"sale","mode":"credit","partyId":-415465,"party":"زبون موظف مبيعات","warehouseId":1,
     "items":[{"id":-415461,"qty":1,"price":600}]}');
 assert public.solar_sales_history()#>'{rows,0,canDelete}'='true'::jsonb,'Ordinary seller lost deletion access';
 perform public.solar_payment_history('list');
end $check$;
rollback;
