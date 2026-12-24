\set ON_ERROR_STOP on
begin;
create function pg_temp.price_user(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415400+n)::text,12,'0'))::uuid
$$;
create function pg_temp.item(rows jsonb, pid bigint) returns jsonb language sql immutable as $$
 select v from jsonb_array_elements(rows) v where (v->>'id')::bigint=pid
$$;
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions) values
 (pg_temp.price_user(1),'إدارة',true,true,'admin','{}'),
 (pg_temp.price_user(2),'جملة',false,true,'admin_staff','{"wholesaleRep":true}'),
 (pg_temp.price_user(3),'مفرد',false,true,'admin_staff','{"retailRep":true}'),
 (pg_temp.price_user(4),'أرصدة فقط',false,true,'admin_staff','{"stock":true,"stockCost":false}'),
 (pg_temp.price_user(5),'تسعير',false,true,'admin_staff','{"stock":true,"stockWholesalePrice":true,"stockRetailPrice":true}'),
 (pg_temp.price_user(6),'عرض فقط',false,true,'admin_staff','{"sale":true,"stockWholesalePrice":true}'),
 (pg_temp.price_user(7),'مخزن',false,true,'warehouse','{}'),
 (pg_temp.price_user(8),'كلفة ومفرد',false,true,'admin_staff','{"stock":true,"stockCost":true,"stockRetailPrice":true}'),
 (pg_temp.price_user(9),'بيع مع رصيد الكميات',false,true,'admin_staff','{"stock":true,"sale":true,"stockCost":false}');

insert into solar_private.warehouses(id,name,code) overriding system value values
 (-415401,'المخزن الأول','SB54A'),(-415402,'المخزن الآخر','SB54B');
insert into solar_private.warehouse_access(user_id,warehouse_ids,all_warehouses)
 select pg_temp.price_user(i),array[-415401]::bigint[],i=4 from generate_series(2,9)i;
insert into public.products(id,code,name,qty,cost,cost_basis) values
 (-415401,'SB54A','سعران مستقلان',0,102.5,'{}'),
 (-415402,'SB54B','مفرد تلقائي',0,300,'{"currencyComponents":{"usd":0.6,"iqd":1}}'),
 (-415403,'SB54C','جملة تلقائية',0,70,'{}'),
 (-415404,'SB54D','بدون سعر',0,0,'{}');
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values
 (-415401,true,123.25),(-415402,true,1500),(-415403,false,7777);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values
 (-415401,true,160.50),(-415402,false,9999),(-415403,true,345);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty,reserved_qty) values
 (-415401,-415401,3,2),(-415402,-415401,100,0),(-415401,-415402,1,0);
update solar_private.exchange_settings set rate=1200,revision=revision+1 where id;
set local role authenticated;
do $checks$
declare s jsonb; data jsonb; item jsonb; kinds jsonb; ar jsonb; actor int;
begin
 assert not has_function_privilege('authenticated','solar_private.stock_price_permissions(public.profiles)','execute');
 assert not has_function_privilege('anon','solar_private.stock_price_fields(public.products,jsonb)','execute');
 for actor in 1..9 loop
  perform set_config('request.jwt.claim.sub',pg_temp.price_user(actor)::text,true);
  if actor=6 then
   begin perform public.solar_inventory('stock',null,'{"balancePrices":true}'); raise exception 'non-stock page allowed';
   exception when insufficient_privilege then null;end;
   continue;
  end if;
  s:=public.solar_inventory('stock',null,'{"balancePrices":true,"warehouseId":-415401,"byWarehouse":true,"inventoryMaterialPrices":true,"pricePermissions":{"cost":true}}');
  data:=s->'products';item:=pg_temp.item(data,-415401);kinds:=s->'pricePermissions';
  assert item @> '{"qty":3,"reservedQty":2,"bookQty":5}';
  assert not(item ?| array['cost_basis','bookCost','companyQty','systemMaterialPrice','personalPriceBasis','floorSource','salePrice']);
  assert coalesce((kinds->>'trade')::boolean,false)=(actor=1);
  assert (item?'tradePrice')=(actor=1) and (item?'tradePriceSource')=(actor=1);
  assert kinds-'trade'=jsonb_build_object('cost',actor in (1,8),'wholesale',actor in(1,2,5),'retail',actor in(1,3,5,8));
  assert (item?'cost')=(actor in(1,8));
  assert (item?'wholesalePrice')=(actor in(1,2,5)) and (item?'wholesalePriceSource')=(actor in(1,2,5));
  assert (item?'retailPrice')=(actor in(1,3,5,8)) and (item?'retailPriceSource')=(actor in(1,3,5,8));
  if actor in(1,8) then assert (item->>'cost')::numeric=102.5; end if;
  if actor in(1,2,5) then
   assert item @> '{"wholesalePrice":123.25,"wholesalePriceSource":"configured"}';
   assert pg_temp.item(data,-415403) @> '{"wholesalePrice":70,"wholesalePriceSource":"cost"}';
  end if;
  if actor in(1,3,5,8) then
   assert item @> '{"retailPrice":160.5,"retailPriceSource":"configured"}';
   assert pg_temp.item(data,-415402) @> '{"retailPrice":721,"retailPriceSource":"cost"}';
   assert pg_temp.item(data,-415404) @> '{"retailPrice":0,"retailPriceSource":"cost"}';
  end if;
  if actor in(2,3) then
   begin perform public.solar_inventory('stock',null,'{"warehouseId":-415402,"balancePrices":true}');
    raise exception 'Other warehouse visible'; exception when insufficient_privilege then null;end;
   begin perform public.solar_inventory('transfers'); raise exception 'Transfer history visible';
    exception when insufficient_privilege then null; end;
   ar:=pg_temp.item(public.solar_inventory('catalog'),-415401);
   assert ar @> '{"personalPriceBasis":true}' and not ar ? 'bookCost';
   assert (ar->>'cost')::numeric=case when actor=2 then 123.25 else 160.5 end;
  end if;
  if actor=4 then
   assert not exists(select 1 from public.products where id=-415401);
   assert not (pg_temp.item(public.solar_inventory('catalog'),-415401)?'cost');
  end if;
  if actor in(4,5,9) then
   assert not (pg_temp.item(public.solar_inventory('stock')->'products',-415401)?'cost');
   assert not (pg_temp.item(public.solar_inventory('stock',null,'{"invoiceKind":"system"}')->'products',-415401)?'cost');
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',pg_temp.price_user(1)::text,true);
 ar:=public.solar_inventory('manage')->'users';
 assert exists(select from jsonb_array_elements(ar) a where a->>'id'=pg_temp.price_user(2)::text and a->>'representative'='wholesale');
 begin
  perform public.solar_inventory('access_save',gen_random_uuid(),jsonb_build_object('userId',pg_temp.price_user(2),
    'ids',jsonb_build_array(-415401),'revision',(select a->'revision' from jsonb_array_elements(ar) a where a->>'id'=pg_temp.price_user(2)::text),
    'transferDirections',jsonb_build_object('fromPrimary',true)));
  raise exception 'A representative was granted transfers';
 exception when insufficient_privilege then null;end;
end $checks$;
reset role;
update solar_private.exchange_settings set rate=1500,revision=revision+1 where id;
set local role authenticated;
do $$declare data jsonb;begin
 perform set_config('request.jwt.claim.sub',pg_temp.price_user(1)::text,true);
 data:=public.solar_inventory('stock',null,'{"balancePrices":true}')->'products';
 assert pg_temp.item(data,-415402) @> '{"cost":901,"retailPrice":901,"wholesalePrice":1500}';
end $$;
rollback;
