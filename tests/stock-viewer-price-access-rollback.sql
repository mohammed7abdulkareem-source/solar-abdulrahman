\set ON_ERROR_STOP on
begin;
create function pg_temp.price_user(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415500+n)::text,12,'0'))::uuid
$$;
create function pg_temp.item(rows jsonb, pid bigint) returns jsonb language sql immutable as $$
 select v from jsonb_array_elements(rows) v where (v->>'id')::bigint=pid
$$;
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions) values
 (pg_temp.price_user(1),'مدير البرنامج',true,true,'admin','{}'),
 (pg_temp.price_user(2),'عرض الجملة',false,true,'admin_staff','{"wholesaleViewer":true,"stockCost":true,"sale":true}'),
 (pg_temp.price_user(3),'عرض المفرد',false,true,'admin_staff','{"retailViewer":true,"stockWholesalePrice":true,"purchase":true}'),
 (pg_temp.price_user(4),'إداري مبيعات',false,true,'admin_staff','{"salesOffice":true,"stockCost":true}');
insert into solar_private.warehouse_access(user_id,warehouse_ids)
 select pg_temp.price_user(i),array[1]::bigint[] from generate_series(2,4)i;
insert into public.products(id,code,name,qty,cost) values
 (-415501,'VIEW55A','سعران مختلفان',11,125.5),(-415502,'VIEW55B','سعر تلقائي',2,170.25);
update solar_private.warehouse_stocks set qty=3,reserved_qty=2 where product_id=-415501 and warehouse_id=1;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(2,-415501,6);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled) values(-415501,141,true);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled) values(-415501,155,true),(-415502,900,false);

do $$
declare p public.profiles; event text; permitted boolean;
begin
 for actor in 2..4 loop
  select * into strict p from public.profiles where id=pg_temp.price_user(actor);
  foreach event in array array['wholesale_prices_updated','system_prices_updated','purchase_received'] loop
   permitted:=actor=4 or (actor=2 and event='wholesale_prices_updated') or (actor=3 and event='system_prices_updated');
   assert solar_private.material_notice_recipient_allowed(p.id,event,1)=permitted;
   assert solar_private.notification_feature_allowed(p,event,'')=permitted;
  end loop;
  if actor<>4 then
   assert not solar_private.notification_feature_allowed(p,'stock_transfer_pending','');
   assert not solar_private.notification_feature_allowed(p,'inbound_receipt_pending','');
   assert solar_private.notification_feature_allowed(p,'admin_message','');
  end if;
 end loop;
end $$;
set local role authenticated;
do $$
declare s jsonb; item jsonb; fallback jsonb; users jsonb; u jsonb; action text; opts jsonb;
begin
 for actor in 2..4 loop
  perform set_config('request.jwt.claim.sub',pg_temp.price_user(actor)::text,true);
  opts:='{"warehouseId":1,"byWarehouse":true,"invoiceKind":"system","inventoryMaterialPrices":true,"pricePermissions":{"cost":true}}';
  s:=public.solar_inventory('stock',null,opts||jsonb_build_object('balancePrices',actor=4));
  assert s->'pricePermissions'=jsonb_build_object('cost',false,'wholesale',actor<>3,'retail',actor<>2);
  assert jsonb_array_length(s->'warehouses')=1;
  item:=pg_temp.item(s->'products',-415501);
  fallback:=pg_temp.item(s->'products',-415502);
  assert item @> '{"qty":3}' and not(item ?| array['cost','bookCost','companyQty','materialPrice','salePrice']);
  assert (item?'wholesalePrice')=(actor<>3) and (item?'retailPrice')=(actor<>2);
  if actor<>3 then assert item @> '{"wholesalePrice":141}' and fallback @> '{"wholesalePrice":170.25}';end if;
  if actor<>2 then assert item @> '{"retailPrice":155}' and fallback @> '{"retailPrice":170.25}';end if;
  if actor<>4 then
   assert not(item ?| array['reservedQty','bookQty','wholesalePriceSource','retailPriceSource']);
   assert not(fallback ?| array['wholesalePriceSource','retailPriceSource']);
   assert not exists(select from jsonb_array_elements(s->'warehouseBalances') b where b ?| array['reservedQty','bookQty']);
   assert s @> '{"showCost":false,"canManage":false,"canAdjust":false,"canTransfer":false,"canPrepareTransfers":false}';
   assert not(s ?| array['valuationRate','valuationRevision','pendingTransferCount']);
   item:=pg_temp.item(public.solar_inventory('catalog'),-415501);
   assert item @> '{"qty":3}' and not(item ?| array['cost','bookCost','companyQty','bookQty','reservedQty','stockRevision','cost_basis']);
   assert not exists(select from public.products where id=-415501);
  end if;
  begin perform public.solar_inventory('stock',null,'{"warehouseId":2}');
   raise exception 'Other warehouse visible';exception when insufficient_privilege then null;end;
  foreach action in array array['transfers','movements','material_report','manage'] loop
   begin perform public.solar_inventory(action);raise exception 'Unexpected inventory access %',action;
    exception when insufficient_privilege then null;end;
  end loop;
 end loop;
 perform set_config('request.jwt.claim.sub',pg_temp.price_user(1)::text,true);
 users:=public.solar_inventory('manage')->'users';
 for actor in 2..4 loop
  select a into strict u from jsonb_array_elements(users) a where a->>'id'=pg_temp.price_user(actor)::text;
  assert u->>'representative'=(array['wholesaleViewer','retailViewer','salesOffice'])[actor-1];
  begin
   perform public.solar_inventory('access_save',gen_random_uuid(),jsonb_build_object('userId',u->'id',
    'ids',jsonb_build_array(1),'revision',u->'revision','transferDirections',jsonb_build_object('fromPrimary',true)));
   raise exception 'Role was granted transfers';
  exception when insufficient_privilege then null;end;
 end loop;
end $$;
rollback;
