-- Seed a fresh local browser database with dates on opposite sides of midnight in Baghdad.
\set ON_ERROR_STOP on
begin;
do $$begin
 if current_database() not in ('solar_v4144_profit_browser','solar_v4150_profit_browser') or exists(select from public.transactions) then
  raise exception 'Use an empty, isolated profit browser fixture database';
 end if;
end$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,phone,permissions) values
 ('00000000-0000-0000-0000-000000400101','إدارة التقارير','admin_staff',true,true,'07700000101','{}'),
 ('00000000-0000-0000-0000-000000400102','بائع التسعير المحدد','admin_staff',false,true,'07700000102','{"sale":true,"profit":true,"profitSettlement":true,"profitUsesWholesalePrice":true,"customers":true}'),
 ('00000000-0000-0000-0000-000000400103','بائع الكلفة الأصلية','admin_staff',false,true,'07700000103','{"sale":true,"profit":true,"profitSettlement":true,"customers":true}')
on conflict(id) do update set display_name=excluded.display_name,permissions=excluded.permissions,phone=excluded.phone;
insert into public.products(id,code,name,qty,cost) values(-414411,'PROFIT-PERIOD','لوح مراجعة الأرباح',20,1000);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-414411,20) on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-414411,true,1400);
insert into public.customers(id,name,customer_type,owner_id) values
 (-414411,'عميل الفترة الأولى','wholesale','00000000-0000-0000-0000-000000400102'),
 (-414412,'عميل الفترة الثانية','wholesale','00000000-0000-0000-0000-000000400103');
do $$
declare
 admin_id constant uuid:='00000000-0000-0000-0000-000000400101';
 user_a constant uuid:='00000000-0000-0000-0000-000000400102';
 user_b constant uuid:='00000000-0000-0000-0000-000000400103';
 sale jsonb:='{"kind":"sale","mode":"credit","warehouseId":1}';
 saved jsonb;
begin
 perform set_config('request.jwt.claim.sub',user_b::text,true);
 saved:=public.solar_invoice_save(gen_random_uuid(),sale||jsonb_build_object('partyId',-414412,'party','عميل الفترة الثانية','items','[{"id":-414411,"qty":1,"price":2000}]'::jsonb));
 update public.transactions set created_at='2025-11-30 20:59:00Z' where id=(saved->>'id')::bigint;
 perform set_config('request.jwt.claim.sub',user_a::text,true);
 saved:=public.solar_invoice_save(gen_random_uuid(),sale||jsonb_build_object('partyId',-414411,'party','عميل الفترة الأولى','items','[{"id":-414411,"qty":2,"price":3000}]'::jsonb));
 update public.transactions set created_at='2025-11-30 21:00:00Z' where id=(saved->>'id')::bigint;
 perform set_config('request.jwt.claim.sub',user_b::text,true);
 saved:=public.solar_invoice_save(gen_random_uuid(),sale||jsonb_build_object('partyId',-414412,'party','عميل الفترة الثانية','items','[{"id":-414411,"qty":1,"price":1500}]'::jsonb));
 update public.transactions set created_at='2025-12-01 18:00:00Z' where id=(saved->>'id')::bigint;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 saved:=public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',user_b,'mode','external_profit','currency','IQD','amount',700,'note','أجر خدمة للفترة'));
 update public.transactions set created_at='2025-12-01 17:55:00Z' where id=(saved->>'id')::bigint;
 saved:=public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',user_b,'mode','expense','currency','IQD','amount',100,'note','مصروف الفترة'));
 update public.transactions set created_at='2025-12-01 20:59:59Z' where id=(saved->>'id')::bigint;
end$$;
insert into public.suppliers(id,name,account_currency) values(-414411,'مورد تسوية الفترة','IQD');
do $$
declare
 earlier jsonb:='{"from":"2025-11-30","to":"2025-11-30"}';
 owner_id constant uuid:='00000000-0000-0000-0000-000000400103';
 admin_id constant uuid:='00000000-0000-0000-0000-000000400101';
 overview jsonb; request jsonb; entry jsonb; supplier jsonb;
begin
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 overview:=public.solar_profit_workspace('overview',null,earlier);
 assert (overview->>'available')::numeric=1000,'Expected prior-day profit';
 request:=public.solar_profit_workspace('request',gen_random_uuid(),earlier||jsonb_build_object('expectedToken',overview->>'token'));
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 overview:=public.solar_profit_workspace('overview');
 select value into strict entry from jsonb_array_elements(overview->'requests') where value->>'id'=request->>'id';
 select value into strict supplier from jsonb_array_elements(overview->'suppliers') where (value->>'id')::bigint=-414411;
 perform public.solar_profit_workspace('approve',gen_random_uuid(),jsonb_build_object(
  'id',request->>'id','expectedToken',entry->>'token','share',250,'collectionConfirmed',true,
  'settlementModel','owner_debit_supplier_charge','supplierId',-414411,'supplierToken',supplier->>'token','supplierRate',supplier->'rate'));
 update solar_private.profit_settlements set created_at='2025-12-01 16:00Z',decided_at='2025-12-01 16:30Z' where id=(request->>'id')::uuid;
end$$;
-- Existing seeded local test profiles can require phone onboarding.
update public.profiles set phone='07700'||right(id::text,6)
 where id::text like '00000000-0000-0000-0000-00000040010%' and coalesce(phone,'')='';
set constraints all immediate;
commit;
