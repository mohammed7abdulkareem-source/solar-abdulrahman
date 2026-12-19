\set ON_ERROR_STOP on
begin;
create function pg_temp.member(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415610+n)::text,12,'0'))::uuid
$$;
create function pg_temp.material(rows jsonb,pid bigint) returns jsonb language sql immutable as $$
 select x from jsonb_array_elements(rows) x where (x->>'id')::bigint=pid
$$;
insert into public.profiles(id,display_name,user_type,permissions) values
 (pg_temp.member(1),'مهندس تنصيب','installer','{}'),
 (pg_temp.member(2),'مخزن','warehouse','{}'),
 (pg_temp.member(3),'مندوب جملة','admin_staff','{"wholesaleRep":true}'),
 (pg_temp.member(4),'مندوب مفرد','admin_staff','{"retailRep":true}'),
 (pg_temp.member(5),'إداري مبيعات','admin_staff','{"salesOffice":true}'),
 (pg_temp.member(6),'مهندس دون عرض','installer','{"stock":true}'),
 (pg_temp.member(7),'مهندس دون مخزن','installer','{"stockViewConfigured":true,"stockWholesalePrice":true}');
insert into solar_private.warehouse_access(user_id,warehouse_ids)
 select pg_temp.member(i),array[2]::bigint[] from generate_series(1,6)i;
insert into public.products(id,code,name,qty,cost) values
 (-415611,'T4156A','سعران مختلفان',16,150),
 (-415612,'T4156B','سعران تلقائيان',10,175.25),
 (-415613,'MASK4156','في الرئيسي فقط',100,3333);
update solar_private.warehouse_stocks set qty=10 where warehouse_id=1 and product_id=-415611;
update solar_private.warehouse_stocks set qty=7 where warehouse_id=1 and product_id=-415612;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty,reserved_qty)
 values (2,-415611,5,1),(2,-415612,3,0);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled) values(-415611,215,true);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled) values(-415611,280,true),(-415612,1055,false);

do $$
declare
 settings jsonb; rights jsonb; p public.profiles; wholesale boolean; retail boolean;
 s jsonb; m jsonb; search jsonb; prices jsonb; fallback jsonb; kind text; event text;
begin
 assert not has_function_privilege('authenticated','solar_private.installer_stock(public.profiles,text,jsonb)','execute');
 assert not has_function_privilege('anon','solar_private.installer_stock_warehouses(public.profiles)','execute');
 for actor in 1..5 loop
  for mask in 0..3 loop
   wholesale:=mask in (1,3);retail:=mask in (2,3);
   settings:=jsonb_build_object('stockViewConfigured',true,'stockWholesalePrice',wholesale,'stockRetailPrice',retail,'stockCost',true);
   rights:=jsonb_build_object('cost',false,'wholesale',wholesale,'retail',retail);
   update public.profiles set permissions=permissions||settings where id=pg_temp.member(actor) returning * into p;
   assert solar_private.stock_price_permissions(p)=rights;
   foreach event in array array['wholesale_prices_updated','system_prices_updated'] loop
    assert solar_private.material_notice_recipient_allowed(p.id,event,null)=
      (case event when 'wholesale_prices_updated' then wholesale else retail end);
    assert solar_private.notification_feature_allowed(p,event,'')=
      (case event when 'wholesale_prices_updated' then wholesale else retail end);
   end loop;
   if actor=1 then
    assert solar_private.notification_feature_allowed(p,'assigned','');
    assert not solar_private.material_notice_recipient_allowed(p.id,'purchase_received',2);
    assert not solar_private.warehouse_access_allowed(p.id,2);
   end if;
   if actor=2 then assert solar_private.notification_feature_allowed(p,'warehouse_new','');end if;

   perform set_config('request.jwt.claim.sub',p.id::text,true);
   set local role authenticated;
   s:=public.solar_inventory('stock',null,'{"balancePrices":true,"byWarehouse":true,"pricePermissions":{"cost":true}}');
   assert s->'pricePermissions'=rights and s @> '{"showCost":false}';
   assert jsonb_array_length(s->'warehouses')=1 and s#>>'{warehouses,0,id}'='2';
   assert not exists(select from jsonb_array_elements(s->'warehouseBalances') b where b->>'warehouseId'<>'2');
   m:=pg_temp.material(s->'products',-415611);
   search:=public.solar_quick_search('T4156A','all');
   prices:=pg_temp.material(search->'products',-415611);
   fallback:=pg_temp.material(s->'products',-415612);
   assert m @> '{"qty":5}' and prices @> '{"qty":5}';
   assert not(m ?| array['cost','bookCost','companyQty','cost_basis','materialPrice','personalPriceBasis','salePrice']);
   assert not(prices ?| array['cost','bookCost','companyQty','lastSale','cost_basis','materialPrice','salePrice']);
   assert (m?'wholesalePrice')=wholesale and (m?'retailPrice')=retail;
   assert (prices?'wholesalePrice')=wholesale and (prices?'retailPrice')=retail;
   if wholesale then
    assert m @> '{"wholesalePrice":215}' and prices @> '{"wholesalePrice":215}' and fallback @> '{"wholesalePrice":175.25}';
   end if;
   if retail then
    assert m @> '{"retailPrice":280}' and prices @> '{"retailPrice":280}' and fallback @> '{"retailPrice":175.25}';
   end if;
   assert public.solar_quick_search('MASK4156','all')->'products'='[]'::jsonb;
   assert not exists(select from public.products where id=-415611);
   begin perform public.solar_inventory('stock',null,'{"warehouseId":1}');
    raise exception 'Other warehouse visible';exception when insufficient_privilege then null;end;
   if actor=1 then
    assert s @> '{"canManage":false,"canAdjust":false,"canTransfer":false,"canPrepareTransfers":false}';
    assert not(s ?| array['valuationRate','valuationRevision','pendingTransferCount']);
    assert search->'available'='["products"]'::jsonb and search->'suppliers'='[]'::jsonb and search->'customers'='[]'::jsonb;
    assert not(m ?| array['wholesalePriceSource','retailPriceSource','reservedQty','bookQty']);
    assert not(prices ?| array['wholesalePriceSource','retailPriceSource','reserved','bookQty']);
    assert not exists(select from jsonb_array_elements(s->'warehouseBalances') b where b ?| array['reservedQty','bookQty']);
    assert pg_temp.material(s->'products',-415613) is null;
    foreach kind in array array['movements','transfer','transfers','transfer_queue','orders','prepare_transfer','manage','adjust','access_save','material_report'] loop
     begin perform public.solar_inventory(kind);raise exception 'Engineer inventory action % allowed',kind;
      exception when insufficient_privilege then null;end;
    end loop;
    begin perform public.solar_system_material_prices(array[-415611]::bigint[]);
     raise exception 'System invoice prices visible';exception when insufficient_privilege then null;end;
   end if;
   if actor=2 then assert s @> '{"canPrepareTransfers":true}';end if;
   m:=pg_temp.material(public.solar_inventory('catalog'),-415611);
   assert m @> '{"qty":5}' and not(m ?| array['cost','bookCost','companyQty','cost_basis']);
   foreach kind in array array['sale','system'] loop
    if actor in(3,4,5) then
     s:=public.solar_inventory('stock',null,jsonb_build_object('warehouseId',2,'invoiceKind',kind,'inventoryMaterialPrices',true));
     assert s->'pricePermissions'=rights;
     assert not(pg_temp.material(s->'products',-415612) ?| array['cost','bookCost','personalPriceBasis']);
    end if;
    s:=public.solar_inventory('stock',null,jsonb_build_object('warehouseId',2,'invoiceKind',kind));
    m:=pg_temp.material(s->'products',-415611);
    if (kind='sale' and actor in (3,5)) or (kind='system' and actor in (4,5)) then
     assert m @> '{"personalPriceBasis":true}' and (m->>'cost')::numeric=(case when kind='sale' then 215 else 280 end);
    else
     assert not (m ?| array['cost','bookCost','companyQty','cost_basis']);
    end if;
   end loop;
   reset role;
  end loop;
 end loop;
 for actor in 6..7 loop
  perform set_config('request.jwt.claim.sub',pg_temp.member(actor)::text,true);
  set local role authenticated;
  assert public.solar_quick_search('T4156A','all')->'products'='[]'::jsonb;
  begin perform public.solar_inventory('stock');
   raise exception 'Unconfigured or unassigned engineer allowed';exception when insufficient_privilege then null;end;
  reset role;
 end loop;
 update solar_private.warehouse_access set all_warehouses=true where user_id=pg_temp.member(1);
 perform set_config('request.jwt.claim.sub',pg_temp.member(1)::text,true);
 set local role authenticated;
 s:=public.solar_inventory('stock');
 assert pg_temp.material(s->'products',-415611) @> '{"qty":15}';
 assert pg_temp.material(public.solar_quick_search('T4156A')->'products',-415611) @> '{"qty":15}';
 s:=public.solar_inventory('stock',null,'{"warehouseId":1,"byWarehouse":true}');
 assert pg_temp.material(s->'products',-415611) @> '{"qty":10}';
end $$;
reset role;
-- Exercise the notification writer and the user's inbox on this disposable fixture.
insert into public.profiles(id,display_name,user_type,is_admin,permissions)
 values(pg_temp.member(8),'مدير الاختبار','admin',true,'{}');
update public.profiles set permissions=permissions||'{"stockRetailPrice":false}' where id=pg_temp.member(1);
update public.profiles set permissions=permissions||'{"stockWholesalePrice":false}' where id=pg_temp.member(2);
insert into public.products(id,code,name,qty,cost) values(-415614,'NEWS4156','إشعار الأسعار',1,500);
set local role authenticated;
do $inbox$
begin
 perform set_config('request.jwt.claim.sub',pg_temp.member(8)::text,true);
 perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415614,"expectedRevision":0,"minPrice":650,"enabled":true,
    "systemPrice":{"expectedRevision":0,"minPrice":750,"enabled":true}}]}');
 perform set_config('request.jwt.claim.sub',pg_temp.member(1)::text,true);
 assert exists(select from public.solar_notifications where event='wholesale_prices_updated');
 assert not exists(select from public.solar_notifications where event='system_prices_updated');
 perform set_config('request.jwt.claim.sub',pg_temp.member(2)::text,true);
 assert exists(select from public.solar_notifications where event='system_prices_updated');
 assert not exists(select from public.solar_notifications where event='wholesale_prices_updated');
end $inbox$;
reset role;
update public.profiles set permissions=permissions||'{"stockWholesalePrice":false}' where id=pg_temp.member(1);
set local role authenticated;
do $revoked$
begin
 perform set_config('request.jwt.claim.sub',pg_temp.member(1)::text,true);
 assert not exists(select from public.solar_notifications where event='wholesale_prices_updated');
end $revoked$;
rollback;
