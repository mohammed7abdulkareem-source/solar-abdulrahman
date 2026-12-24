-- Disposable test database only, with push dispatch stubbed.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
create function pg_temp.member(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-0000004400'||lpad(n::text,2,'0'))::uuid
$$;
create function pg_temp.login(n int) returns void language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.member(n)::text,true)
$$;
create function pg_temp.row_for(doc jsonb,product bigint default -440001) returns jsonb language sql as $$
 select i from jsonb_array_elements(doc->'products') i where (i->>'id')::bigint=product
$$;
create function pg_temp.sale(person int,price numeric,product int default -440001,wh bigint default 1)
returns jsonb language sql as $$
 select jsonb_build_object('kind','sale','partyId',-440100-person,'party','عميل اختبار القوائم '||person,
  'warehouseId',wh,'mode','credit','items',jsonb_build_array(jsonb_build_object('id',product,'qty',1,'price',price)))
$$;
create function pg_temp.assign_access(n int,role_name text,settings jsonb,scope jsonb default null) returns jsonb language sql as $$
 select public.solar_admin_user_wizard(pg_temp.member(1),'finalize',gen_random_uuid(),
  jsonb_build_object('user_id',pg_temp.member(n),'token',solar_private.staff_wizard_user(pg_temp.member(n))->>'token',
   'active',true,'role',role_name,'warehouse',scope,'permissions',settings))->'user'
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions)
 select pg_temp.member(i),'موظف اختبار القوائم '||i,'admin_staff',i=1,true,'{}' from generate_series(1,11) i;
insert into public.customers(id,name,customer_type,owner_id)
 select -440100-i,'عميل اختبار القوائم '||i,'wholesale',pg_temp.member(i) from generate_series(1,11) i;
insert into public.products(id,code,name,qty,cost,cost_basis) values
 (-440001,'WP440A','WP440A بطارية',40,100,'{}'),
 (-440002,'WP440B','WP440B لوح',10,200,'{"currencyComponents":{"usd":0.1,"iqd":100}}'),
 (-440003,'WP440C','WP440C جهاز',5,300,'{}');
update solar_private.exchange_settings set rate=1100,revision=revision+1 where id;
update solar_private.wholesale_pricing_control set enabled=true,scope_mode='all',scope_configured=true where id;
insert into solar_private.warehouses(id,name,code) overriding system value values(-440010,'مخزن إضافي','W440');
update solar_private.warehouse_stocks set qty=30 where product_id=-440001 and warehouse_id=1;
update solar_private.warehouse_stocks set qty=0 where product_id=-440003 and warehouse_id=1;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
 values (-440010,-440001,10),(-440010,-440003,5);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled,revision)
 values(-440001,130,true,1),(-440002,999,true,1);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled,revision)
 values(-440001,170,true,1),(-440002,899,true,1);

do $accounts$
declare
 relation text;
 p jsonb;
 stock jsonb:='{"stockViewConfigured":true,"stockWholesalePrice":true,"stockRetailPrice":false,"tradeWholesale":true}';
 scope jsonb:='{"all":false,"ids":[1],"transferDirections":{"fromPrimary":false,"toPrimary":false,"other":false}}';
begin
 foreach relation in array array['profiles','products','brands','suppliers','customers','cash_ledger','transactions','transaction_items'] loop
  assert not has_table_privilege('anon','public.'||relation,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES');
  assert not has_table_privilege('authenticated','public.'||relation,'TRUNCATE, TRIGGER, REFERENCES');
 end loop;
 if to_regclass('public.simple_users') is not null then
  assert not has_table_privilege('authenticated','public.simple_users','SELECT, INSERT, UPDATE, DELETE');
 end if;
 if to_regprocedure('public.simple_login(text,text)') is not null then
  assert not has_function_privilege('anon','public.simple_login(text,text)','execute');
  assert not has_function_privilege('authenticated','public.simple_login(text,text)','execute');
 end if;
 assert has_function_privilege('anon','public.solar_warranty_verify(uuid)','execute');
 assert not has_table_privilege('authenticated','public.profiles','update');
 assert not has_table_privilege('authenticated','solar_private.trade_product_prices','select');
 assert not has_function_privilege('authenticated','solar_private.sale_list_snapshot(bigint[],text)','execute');
 assert not has_function_privilege('authenticated','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 p:=pg_temp.assign_access(2,'user','{"salesOffice":true,"tradeWholesale":true}',scope);
 assert p->'permissions' @> '{"sale":true,"system":true,"tradeWholesale":true,"profitUsesWholesalePrice":true}';
 assert p#>'{warehouse,ids}'='[1]'::jsonb;
 p:=pg_temp.assign_access(3,'user','{"wholesaleRep":true}',scope);
 assert p->'permissions' @> '{"sale":true,"system":false}' and not p->'permissions' @> '{"tradeWholesale":true}';
 p:=pg_temp.assign_access(4,'user','{"retailRep":true}',scope);
 assert p->'permissions' @> '{"sale":false,"system":true}';
 p:=pg_temp.assign_access(5,'user','{"wholesaleViewer":true,"tradeWholesale":true}',scope);
 assert p->'permissions' @> '{"sale":false,"system":false,"tradeWholesale":true}';
 p:=pg_temp.assign_access(6,'warehouse',stock,scope);
 assert p->'permissions' @> stock;
 p:=pg_temp.assign_access(7,'installer',stock,scope);
 assert p->'permissions' @> stock;
 p:=pg_temp.assign_access(8,'user','{"sale":true,"stock":true,"stockWholesalePrice":true,"tradeWholesale":true,"profitUsesWholesalePrice":true,"profit":true}',scope);
 p:=pg_temp.assign_access(9,'user','{"stock":true,"stockCost":false,"stockWholesalePrice":false,"stockRetailPrice":false}',scope);
 p:=pg_temp.assign_access(10,'user','{"stock":true,"stockWholesalePrice":true,"tradeWholesale":true}',scope);
 p:=pg_temp.assign_access(11,'user','{"stock":true,"stockRetailPrice":true}',scope);
 p:=pg_temp.assign_access(1,'admin','{"tradeWholesale":true}');
 assert p->'permissions' @> '{"tradeWholesale":true}';
end $accounts$;

set local role authenticated;
do $lists$
declare
 idempotency_key uuid:=gen_random_uuid();
 payload jsonb:='{"items":[{"productId":-440001,"minPrice":135,"enabled":true,"expectedRevision":1,
  "tradePrice":{"minPrice":155,"enabled":true,"expectedRevision":0},
  "systemPrice":{"minPrice":175,"enabled":true,"expectedRevision":1}}]}';
 state jsonb; item jsonb; sale jsonb; price jsonb; row_data jsonb; i int;
begin
 perform pg_temp.login(1);
 state:=public.solar_wholesale_pricing('state');
 assert pg_temp.row_for(state) @> '{"minPrice":130,"systemPrice":{"minPrice":170},"tradePrice":{"enabled":false,"effectiveMinPrice":100}}';
 state:=public.solar_wholesale_pricing('save',idempotency_key,payload);
 assert state->>'changedCount'='1';
 assert pg_temp.row_for(state) @> '{"minPrice":135,"revision":2,"systemPrice":{"minPrice":175,"revision":2},"tradePrice":{"minPrice":155,"enabled":true,"revision":1}}';
 assert state=public.solar_wholesale_pricing('save',idempotency_key,payload);
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":-440001,"minPrice":145,"expectedRevision":2,"enabled":true,"tradePrice":{"minPrice":165,"expectedRevision":0,"enabled":true}}]}');
  raise exception 'Stale trade draft was not rejected atomically';
 exception when sqlstate 'PT409' then null;end;
 assert pg_temp.row_for(public.solar_wholesale_pricing('state'))->>'minPrice'='135';
 for i in 1..11 loop
  perform pg_temp.login(i);
  if i>1 then
   assert (select count(*)=1 from public.profiles),'Profile scope';
   begin perform public.solar_wholesale_pricing('save',gen_random_uuid(),payload);raise exception 'Cannot administer price lists';
   exception when insufficient_privilege then null;end;
  end if;
  if i in (1,2,3,8) then
   sale:=public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');
   item:=pg_temp.row_for(sale);
   assert not (item ?| array['tradePrice','systemPrice','updatedByName','updatedAt']) and not (sale ? 'eligibleUsers');
   assert sale->>'wholesaleTier'=case when i=3 then 'wholesale' else 'trade' end;
   assert (item->>'minPrice')::numeric=case when i=3 then 135 else 155 end;
   assert item->>'floorSource'='configured';
   if i<>1 then
    assert not(pg_temp.row_for(public.solar_wholesale_pricing('state')) ?| array['tradePrice','systemPrice']);
    assert (item->>'cost')::numeric=(item->>'minPrice')::numeric;
    assert (item->>'qty')::int=30;
   end if;
   if i in (2,8) then
    assert pg_temp.row_for(sale,-440002) @> '{"enabled":false,"minPrice":null,"effectiveMinPrice":210,"floorSource":"cost"}';
   end if;
  else
   begin perform public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');raise exception 'Non-seller entered wholesale';
   exception when insufficient_privilege then null;end;
  end if;
  if i>1 then
   price:=public.solar_inventory('stock',null,'{"warehouseId":1,"balancePrices":true}');
   item:=pg_temp.row_for(price);
   assert (item->>'qty')::integer=30 and not (item ? 'cost');
   assert (item?'wholesalePrice')=(i=3) and (item?'tradePrice')=(i in (2,5,6,7,8,10)) and (item?'retailPrice')=(i in(2,4,11));
   if i in(5,7) then assert not(item ?| array['tradePriceSource','wholesalePriceSource','retailPriceSource']);end if;
   begin perform public.solar_inventory('stock',null,'{"warehouseId":-440010,"balancePrices":true}');
    raise exception 'Unexpected access to a different warehouse';
   exception when insufficient_privilege then null;end;
   row_data:=public.solar_quick_search('WP440A','products')#>'{products,0}';
   assert row_data is not null and not(row_data ? 'cost');
   assert (row_data?'tradePrice')=(item?'tradePrice') and (row_data?'wholesalePrice')=(item?'wholesalePrice');
   assert public.solar_quick_search('WP440C','products')->'products'='[]'::jsonb;
  end if;
 end loop;
end $lists$;
reset role;

do $notices$
declare n int; types text[];
begin
 for n in 1..11 loop
  select coalesce(array_agg(event order by event),'{}') into types from public.solar_notifications
  where user_id=pg_temp.member(n) and event like '%_prices_updated';
  assert ('wholesale_prices_updated'=any(types))=(n in(1,3)), 'bulk audience '||n;
  assert ('trade_prices_updated'=any(types))=(n in(1,2,5,6,7,8,10)), 'trade audience '||n;
  assert ('system_prices_updated'=any(types))=(n in(1,2,4,11)), 'retail audience '||n;
 end loop;
 assert (select count(*)=3 from public.solar_notifications where user_id=pg_temp.member(1) and
  event like '%_prices_updated' and details->>'updatedByName'='إدارة الشركة');
 assert (select count(*)=1 from solar_private.price_change_history where actor_id=pg_temp.member(1)
  and code='WP440A' and channel='trade' and min_price=155);
 assert not exists(select from public.solar_notifications where user_id=pg_temp.member(5)
    and (details::text like '%135%' or details::text like '%175%'));
end $notices$;

set local role authenticated;
do $sales$
declare q jsonb; body jsonb; saved jsonb; token uuid; inv_id bigint; policy jsonb:='{"saleMaterialPrices":true}';
begin
 perform pg_temp.login(1);
 saved:=public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(1,260));
 assert saved @> '{"wholesaleTier":"trade","profit":160}';
 perform set_config('test.admin_id',saved->>'id',true);
 perform pg_temp.login(3);
 q:=pg_temp.row_for(public.solar_wholesale_pricing('state',null,policy));
 body:=pg_temp.sale(3,150);
 saved:=public.solar_invoice_save(gen_random_uuid(),body);
 assert saved @> '{"wholesaleTier":"wholesale","profit":15}';
 perform set_config('test.bulk_id',saved->>'id',true);

 perform pg_temp.login(2);
 assert public.solar_system_material_prices(array[-440001])#>'{items,0,materialPrice}'='175'::jsonb;
 token:=gen_random_uuid();
 body:=pg_temp.sale(2,250)||'{"wholesaleTier":"trade"}';
 begin perform public.solar_invoice_save(token,body||'{"wholesaleTier":"wholesale"}');
  raise exception 'An outdated price list was accepted';
 exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_invoice_save(token,body||jsonb_build_object('wholesaleFloorTokens',jsonb_build_object('-440001',q->>'floorToken')));
  raise exception 'The original list token was used for the trade list';
 exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_invoice_save(token,pg_temp.sale(2,154));
  raise exception 'Below the trade floor';
 exception when sqlstate 'PT422' then null;end;
 begin perform public.solar_invoice_save(token,pg_temp.sale(2,250,-440001,-440010));
  raise exception 'Used a different warehouse';
 exception when insufficient_privilege then null;end;
 q:=pg_temp.row_for(public.solar_wholesale_pricing('state',null,policy));
 body:=body||jsonb_build_object('wholesaleFloorTokens',jsonb_build_object('-440001',q->>'floorToken'));
 saved:=public.solar_invoice_save(token,body);
 assert saved @> '{"wholesaleTier":"trade","profit":95}';
 assert saved->'id'=public.solar_invoice_save(token,body)->'id';
 perform set_config('test.trade_id',saved->>'id',true);

 perform pg_temp.login(8);
 begin perform public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(8,209,-440002));raise exception 'Below the current cost';
 exception when sqlstate 'PT422' then null;end;
 saved:=public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(8,300,-440002));
 assert saved @> '{"wholesaleTier":"trade","profit":90}';
 inv_id:=(saved->>'id')::bigint;
 perform set_config('test.auto_id',inv_id::text,true);
 q:=public.solar_profit_workspace('balance',null,'{"includeReceipts":true,"includePriceList":true}');
 assert q->'rows' @> '[{"value":90,"receipt":{"wholesaleTier":"trade"}}]';
 assert not exists(select from jsonb_array_elements(q->'rows') r where
    (r->'receipt')-array['party','partyId','wholesaleTier']<>'{}'::jsonb);
 q:=public.solar_profit_workspace('balance',null,'{"includeReceipts":true}');
 assert not exists(select from jsonb_array_elements(q->'rows') r where r->'receipt'?'wholesaleTier');
 perform pg_temp.login(4);
 begin perform public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(4,999));
  raise exception 'Retail seller made a wholesale sale';
 exception when insufficient_privilege then null;end;
 perform pg_temp.login(5);
 begin perform public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(5,999));
  raise exception 'Price viewer made a sale';
 exception when insufficient_privilege then null;end;
end $sales$;
reset role;

do $accounting$
declare t public.transactions; account jsonb;
begin
 perform pg_temp.login(1);
 select * into t from public.transactions where id=current_setting('test.trade_id')::bigint;
 assert t.wholesale_tier='trade' and t.profit=150 and t.cost=100;
 assert solar_private.personal_material_cost(t.id,t.cost)=155;
 assert solar_private.ledger_receipt_profit(t,false)=150 and solar_private.ledger_receipt_profit(t,true)=95;
 assert (select reference_price=155 from solar_private.personal_price_items where invoice_id=t.id and product_id=-440001);
 assert (select (prices->>'-440001')::numeric=155 from solar_private.invoice_transfer_price_basis where invoice_id=current_setting('test.admin_id')::bigint);
 select * into t from public.transactions where id=current_setting('test.bulk_id')::bigint;
 assert t.wholesale_tier='wholesale' and solar_private.personal_material_cost(t.id,t.cost)=135;
 select * into t from public.transactions where id=current_setting('test.auto_id')::bigint;
 assert t.cost=210 and solar_private.personal_material_cost(t.id,t.cost)=210;
 -- A legacy edit that omits the new key must leave the selected list intact.
 account:=pg_temp.assign_access(2,'user','{"salesOffice":true,"wholesaleRep":false,"retailRep":false,"wholesaleViewer":false,"retailViewer":false}');
 assert account->'permissions' @> '{"tradeWholesale":true}';
 account:=pg_temp.assign_access(2,'user','{"salesOffice":true,"tradeWholesale":false,"wholesaleRep":false,"retailRep":false,"wholesaleViewer":false,"retailViewer":false}');
 assert not account->'permissions' @> '{"tradeWholesale":true}';
 begin
  update public.transactions set wholesale_tier='wholesale' where id=t.id;
  raise exception 'Changed an existing invoice list';
 exception when insufficient_privilege then null;end;
end $accounting$;

set local role authenticated;
do $revoke$
declare id bigint:=current_setting('test.trade_id')::bigint; state jsonb; result jsonb; line jsonb;
begin
 perform pg_temp.login(2);
 assert public.solar_wholesale_pricing('state')->>'wholesaleTier'='wholesale';
 assert not exists(select from public.solar_notifications where event='trade_prices_updated');
 begin
  perform public.solar_wholesale_pricing('state',null,jsonb_build_object('invoiceId',id,'saleMaterialPrices',true));
  raise exception 'A user read a list after reassignment';
 exception when insufficient_privilege then null;end;
 begin
  perform public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(2,268)||jsonb_build_object('invoiceId',id));
  raise exception 'A user edited under a revoked list';
 exception when insufficient_privilege then null;end;
 perform pg_temp.login(1);
 result:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-440001,"tradePrice":{"enabled":false,"minPrice":12345,"expectedRevision":1}}]}');
 assert result->>'changedCount'='1';
 assert pg_temp.row_for(result) @> '{"minPrice":135,"revision":2,"systemPrice":{"minPrice":175,"revision":2},
  "tradePrice":{"revision":2,"enabled":false,"effectiveMinPrice":100,"minPrice":12345}}';
 state:=public.solar_profit_workspace('balance',null,jsonb_build_object(
  'ownerId',pg_temp.member(2),'includeReceipts',true,'includePriceList',true));
 assert state->'rows' @> '[{"value":95,"personalMaterialCost":155,"companyReceiptProfit":150,"receipt":{"wholesaleTier":"trade"}}]';
 state:=public.solar_user_activity(jsonb_build_object('ownerId',pg_temp.member(2)));
 assert state->'invoices' @> '[{"wholesaleTier":"trade","beneficiaryProfitIQD":95,"companyProfitIQD":150}]';
 perform pg_temp.login(8);
 line:=pg_temp.row_for(public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}'));
 assert line @> '{"enabled":false,"minPrice":null,"effectiveMinPrice":100,"floorSource":"cost"}' and line::text not like '%12345%';
 line:=pg_temp.row_for(public.solar_inventory('stock',null,'{"balancePrices":true}'));
 assert line @> '{"tradePrice":100,"tradePriceSource":"cost"}' and not(line ?| array['wholesalePrice','retailPrice','cost']);
 result:=public.solar_invoice_save(gen_random_uuid(),pg_temp.sale(8,195));
 assert result @> '{"wholesaleTier":"trade","profit":95}';
end $revoke$;
reset role;

-- A manager editing another account's sale uses its saved list.
do $manager$
declare id bigint:=current_setting('test.trade_id')::bigint; result jsonb; q jsonb;
begin
 perform pg_temp.login(1);
 perform pg_temp.assign_access(1,'admin','{"tradeWholesale":false}');
 result:=public.solar_wholesale_pricing('state',null,jsonb_build_object('saleMaterialPrices',true,'invoiceId',id));
 assert result->>'wholesaleTier'='trade' and pg_temp.row_for(result)->>'floorSource'='cost';
 q:=pg_temp.sale(2,270)||jsonb_build_object('invoiceId',id,'wholesaleTier','trade',
   'expectedRevision',(select t.pricing_revision from public.transactions t where t.id=current_setting('test.trade_id')::bigint));
 result:=public.solar_invoice_save(gen_random_uuid(),q);
 assert (select t.wholesale_tier='trade' and t.profit=170 and solar_private.ledger_receipt_profit(t,true)=115
  from public.transactions t where t.id=current_setting('test.trade_id')::bigint);
end $manager$;
set constraints all immediate;
rollback;
