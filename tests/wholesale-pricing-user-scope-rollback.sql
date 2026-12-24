\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,phone,active,permissions)values
('00000000-0000-0000-0000-000000411001','مدير نطاق الأسعار',true,'admin_staff','07700411001',true,'{}'),
('00000000-0000-0000-0000-000000411002','بائع مشمول',false,'admin_staff','07700411002',true,'{"sale":true,"warehouse":true}'),
('00000000-0000-0000-0000-000000411003','بائع بصلاحية حرة',false,'admin_staff','07700411003',true,'{"sale":true,"wholesaleFreePricing":true}'),
('00000000-0000-0000-0000-000000411004','مسؤول أسعار',false,'admin_staff','07700411004',true,'{"sale":true,"wholesalePricingManage":true}'),
('00000000-0000-0000-0000-000000411005','بائع خارج النطاق',false,'admin_staff','07700411005',true,'{"sale":true}'),
('00000000-0000-0000-0000-000000411006','مخزن بصلاحية قديمة',true,'warehouse','07700411006',true,'{"wholesalePricingManage":true,"wholesaleFreePricing":true}'),
('00000000-0000-0000-0000-000000411007','مهندس بصلاحية قديمة',true,'installer','07700411007',true,'{"wholesalePricingManage":true,"wholesaleFreePricing":true}'),
('00000000-0000-0000-0000-000000411008','حساب معطل',true,'admin_staff','07700411008',false,'{"sale":true,"wholesalePricingManage":true}'),
('00000000-0000-0000-0000-000000411009','حساب بلا بيع',false,'admin_staff','07700411009',true,'{}'),
('00000000-0000-0000-0000-000000411010','مدير أسعار بلا بيع',false,'admin_staff','07700411010',true,'{"wholesalePricingManage":true}');
insert into public.products(id,code,name,qty,cost)values(-411001,'SCOPE-A','مادة نطاق الأسعار',1000,100);
insert into public.customers(id,name,customer_type,owner_id)
select -411000-n,'عميل نطاق '||n,'wholesale',('00000000-0000-0000-0000-00000041100'||n)::uuid from generate_series(1,5)n;
create function pg_temp.scope_actor(n integer)returns void language sql as $$select set_config('request.jwt.claim.sub',('00000000-0000-0000-0000-'||lpad((411000+n)::text,12,'0')),true)::text::void$$;
create function pg_temp.scope_payload(price numeric,invoice_id bigint default null,quantity numeric default 1)returns jsonb language plpgsql security definer as $$
declare c public.customers;t public.transactions;begin
 if invoice_id is not null then select * into t from transactions where id=invoice_id;select * into c from customers where id=t.party_id;
 else select * into c from customers where owner_id=auth.uid()and id between -411005 and -411001 limit 1;end if;
 return jsonb_build_object('kind','sale','mode','credit','partyId',c.id,'party',c.name,'notes','نطاق الأسعار',
 'items',jsonb_build_array(jsonb_build_object('id',-411001,'qty',quantity,'price',price)),
 'wholesalePricingRevision',public.solar_wholesale_pricing('state')->'revision')||case when invoice_id is null then'{}'::jsonb else jsonb_build_object('invoiceId',t.id,'expectedRevision',t.pricing_revision,'warehouseId',t.warehouse_id)end;
end$$;
create function pg_temp.scope_hash()returns text language sql security definer as $$select md5(jsonb_build_array(
 (select jsonb_agg(to_jsonb(t)order by id)from public.transactions t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.transaction_items t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.products t),
 (select jsonb_agg(to_jsonb(t)order by warehouse_id,product_id)from solar_private.warehouse_stocks t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.solar_cash_entries t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.profiles t))::text)$$;
-- Old scope membership and exemptions neither constrain a sale nor grant other access.
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled) values(-411001,1000,true);
set local role authenticated;
do $$declare u int;state jsonb;r jsonb;in_id bigint;before_hash text;begin
 for u in 1..5 loop
  perform pg_temp.scope_actor(u);
  state:=public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');
  assert state @> '{"enabled":false,"referenceOnly":true,"wholesaleTier":"wholesale","canOverride":false}';
  assert state->'products' @> '[{"id":-411001,"effectiveMinPrice":1000}]';
  assert (state->>'canManage')::boolean=(u in(1,4));
  r:=public.solar_invoice_save(gen_random_uuid(),pg_temp.scope_payload(900));
  assert r @> '{"total":900,"cost":100,"profit":800}',r::text;
  if u=2 then in_id:=(r->>'id')::bigint;end if;
 end loop;
 perform pg_temp.scope_actor(3);
 before_hash:=pg_temp.scope_hash();
 begin perform public.solar_wholesale_pricing('state',null,jsonb_build_object('invoiceId',in_id));
  raise exception 'Another seller can view the invoice';
 exception when insufficient_privilege then null;end;
 assert pg_temp.scope_hash()=before_hash;
 perform pg_temp.scope_actor(1);
 state:=public.solar_wholesale_pricing('state',null,jsonb_build_object('invoiceId',in_id));
 assert state->>'pricingSubjectId'='00000000-0000-0000-0000-000000411002';
 perform pg_temp.scope_actor(2);
 r:=public.solar_invoice_save(gen_random_uuid(),pg_temp.scope_payload(800,in_id,2));
 assert r @> '{"total":1600,"cost":200,"profit":1400}',r::text;
 for u in 6..10 loop
  perform pg_temp.scope_actor(u);
  begin perform public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');
   raise exception 'Sale price privilege granted to %',u;
  exception when insufficient_privilege then null;end;
  begin perform public.solar_invoice_save(gen_random_uuid(),pg_temp.scope_payload(950));
   raise exception 'Sale privilege granted to %',u;
  exception when insufficient_privilege then null;end;
 end loop;
end$$;
reset role;
set constraints all immediate;
do $$declare invoice bigint;begin
 select id into invoice from public.transactions where party_id=-411002 and kind='sale';
 assert exists(select from solar_private.wholesale_invoice_pricing where invoice_id=invoice and not enforced and not override_used);
 begin update public.transactions set created_by='00000000-0000-0000-0000-000000411001' where id=invoice;
  raise exception 'Reassignment changed the original sale owner';
 exception when insufficient_privilege then null;end;
end$$;
rollback;
