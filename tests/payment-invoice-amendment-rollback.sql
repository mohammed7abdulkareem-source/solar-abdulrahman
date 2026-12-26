-- End to end on the normal invoice save path, including a linked system.
-- Run on a local disposable database only.
\set ON_ERROR_STOP on
begin;
set local time zone 'Asia/Baghdad';
set local plpgsql.check_asserts=on;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000451101','مسؤول اختبار التعديل',true,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000451102','بائع اختبار التعديل',false,'admin_staff','{"cash":true,"sale":true,"system":true,"customerStatement":true,"customerPayment":true,"systemPayment":true}'),
 ('00000000-0000-0000-0000-000000451103','مهندس تجريبي',false,'installer','{}');
insert into public.customers(id,name,customer_type,owner_id) values
 (-451101,'تعديل عميل جملة','wholesale','00000000-0000-0000-0000-000000451102'),
 (-451102,'تعديل عميل منظومة','system','00000000-0000-0000-0000-000000451102');
insert into public.products(id,code,name,qty,cost) values(-451100,'PAY-451','بطارية اختبار التعديل',10,1000000);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-451100,10)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
set local role authenticated;
do $$
declare cid bigint; is_system boolean; args jsonb; receipt jsonb; invoice bigint; payment bigint; res jsonb; ctx jsonb; tid bigint;
 actor uuid:='00000000-0000-0000-0000-000000451102'; admin uuid:='00000000-0000-0000-0000-000000451101';
begin
 foreach cid in array array[-451101,-451102] loop
  is_system:=cid=-451102;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  args:=jsonb_build_object('mode','credit','warehouseId',1,'items',jsonb_build_array(jsonb_build_object(
   'id',-451100,'qty',1,'price',case when is_system then 0 else 2000000 end)))||
   case when is_system then '{"kind":"system","party":"تعديل عميل منظومة","total":2000000,"installerId":"00000000-0000-0000-0000-000000451103","customerAddress":"عنوان العميل"}'::jsonb
    else '{"kind":"sale","party":"تعديل عميل جملة","saleCustomerId":-451101}'::jsonb end;
  receipt:=public.solar_invoice_save(gen_random_uuid(),args);
  invoice:=(receipt->>'id')::bigint;
  ctx:=case when is_system then public.solar_system_payment_context(cid) else public.solar_customer_payment_context(cid) end;
  assert (ctx->>'balance')::numeric=2000000,'incorrect initial debt';
  res:=jsonb_build_object('customerId',cid,'mode','payment','amount',2000000,'expectedToken',ctx->>'token','invoiceId',case when is_system then invoice end);
  receipt:=case when is_system then public.solar_system_payment_save(gen_random_uuid(),res)
          else public.solar_customer_payment_save(gen_random_uuid(),res) end;
  payment:=(receipt->>'id')::bigint;
  assert (receipt->>'remaining')::numeric=0;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  ctx:=public.solar_statement_sale_for_edit(cid,invoice);
  args:=args||jsonb_build_object('invoiceId',invoice,'expectedRevision',ctx->'pricing_revision','expectedInstallationRevision',ctx->'installation_revision')||
    case when is_system then '{"total":1500000}'::jsonb else '{"items":[{"id":-451100,"qty":1,"price":1500000}]}'::jsonb end;
  perform public.solar_invoice_save(gen_random_uuid(),args);
  ctx:=case when is_system then public.solar_statement_system_payment('get',null,jsonb_build_object('id',payment))
      else public.solar_customer_payment_manage('get',null,jsonb_build_object('id',payment)) end;
  assert ctx @> '{"balance":-500000,"total":2000000,"cash":true}';
  args:=jsonb_build_object('id',payment,'expectedToken',ctx->>'token','amount',1500000,'reason','تعديل مبلغ البيع');
  res:=case when is_system then public.solar_statement_system_payment('update',gen_random_uuid(),args)
       else public.solar_customer_payment_manage('update',gen_random_uuid(),args) end;
  tid:=(res->>'movementId')::bigint;
  assert res @> '{"remaining":0,"delta":-500000,"total":1500000}';
  perform set_config('request.jwt.claim.sub',actor::text,true);
  assert public.solar_customer_movement(cid,tid)->'receipt' @> '{"mode":"payment_refund","total":-500000,"oldBalance":-500000,"remaining":0}';
  assert public.solar_customer_movement(cid,payment)->'receipt' @> '{"total":2000000,"originalTotal":2000000,"netTotal":1500000,"hasAdjustments":true}';
  assert (public.solar_customer_statement(cid)->>'balance')::numeric=0;
 end loop;
end $$;
reset role;
do $$begin
 assert solar_private.cash_balance('00000000-0000-0000-0000-000000451102')=3000000;
 assert solar_private.cash_balance('00000000-0000-0000-0000-000000451101')=0;
 assert (select count(*)=2 from public.transactions where party_id in (-451101,-451102) and kind in ('system','sale') and total=1500000);
 assert (select qty=8 from solar_private.warehouse_stocks where warehouse_id=1 and product_id=-451100);
end $$;
rollback;
