-- Called only by the existing authenticated quick search after its live profile
-- check. Keep the public response small and never forward the raw stock catalog.
create function solar_private.quick_material_results(person public.profiles,term text,page_size integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 ids bigint[]; more boolean; stock jsonb; floors jsonb:='{}'; result jsonb;
 office boolean:=person.user_type not in('warehouse','installer');
 administrator boolean:=office and person.is_admin is true;
 balances_allowed boolean:=administrator or person.user_type='warehouse' or solar_private.any_feature(person.permissions,'stock');
 personal boolean:=office and solar_private.viewer_uses_personal_prices();
 cost_allowed boolean:=office and (administrator or solar_private.any_feature(person.permissions,'stock','purchase'));
 sale_allowed boolean:=office and solar_private.any_feature(person.permissions,'sale');
 system_allowed boolean:=office and solar_private.any_feature(person.permissions,'system');
begin
 -- Keep search order (including ties) before applying the global/category cap.
 with ranked as materialized (
  select m.id,m.name,solar_private.material_search_rank(m.name,m.code,b.name,m.category,term) as rank
  from public.products m left join public.brands b on b.id=m.brand_id
  where exists(select from solar_private.warehouses w where solar_private.warehouse_access_allowed(person.id,w.id))
 ), page as (
  select * from ranked where rank is not null order by rank,name,id limit page_size+1
 )
 select array_agg(id order by rank,name,id) into ids from page;
 if ids is null then return jsonb_build_object('rows','[]'::jsonb,'more',false);end if;
 more:=cardinality(ids)>page_size;
 ids:=ids[1:page_size];

 -- Includes each location's actual unreserved quantity, reservations, and
 -- the same live valuation and personal-price policy as the inventory screen.
 stock:=solar_private.inventory('stock',null,jsonb_build_object('byWarehouse',balances_allowed,
  'inventoryMaterialPrices',personal and balances_allowed,'adminSalePrices',administrator));

 if not administrator and (sale_allowed or system_allowed) and (personal or not cost_allowed)
    and not(personal and balances_allowed) then
  -- These are the same floor snapshots used by wholesale and system invoices.
  -- Personal wholesale issuers may see a configured price; cost-based quotes
  -- for that user and all system-only quotes require a visible stock record.
  floors:=solar_private.wholesale_floor_snapshot(array(
   select id from unnest(ids) m(id)
   where (sale_allowed and (not personal or solar_private.personal_product_price(m.id) is not null))
     or solar_private.can_read_global_stock()
     or exists(select from solar_private.warehouse_stocks s where s.product_id=m.id
               and solar_private.warehouse_access_allowed(person.id,s.warehouse_id))
  ));
 end if;

 with locations as materialized (
  select (w->>'id')::bigint id,w->'name' name,w->'active' active,pos
  from jsonb_array_elements(stock->'warehouses') with ordinality v(w,pos)
 ), balances as materialized (
  select (v->>'warehouseId')::bigint location,(v->>'productId')::bigint product,
   (v->>'qty')::numeric qty,(v->>'reservedQty')::numeric reserved
  from jsonb_array_elements(stock->'warehouseBalances') v where (v->>'productId')::bigint=any(ids)
  union all
  -- Delegated sale/preparation roles could already read their allowed
  -- locations in quick search. The full balance-report option requires stock.
  select s.warehouse_id,s.product_id,s.qty,s.reserved_qty from solar_private.warehouse_stocks s
  join locations w on w.id=s.warehouse_id where not balances_allowed and s.product_id=any(ids)
 ), materials as (
  select p.value item,m.id,m.pos,floors->m.id::text floor
  from unnest(ids) with ordinality m(id,pos)
  join jsonb_array_elements(stock->'products') p on (p.value->>'id')::bigint=m.id
 )
 select jsonb_agg(jsonb_build_object('id',id,'name',item->'name','code',item->'code','brand',item->'brand',
  'category',item->'category','qty',item->'qty','reserved',item->'reservedQty','bookQty',item->'bookQty',
  'warehouses',(select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'active',w.active,
    'qty',coalesce(s.qty,0),'reserved',coalesce(s.reserved,0),'bookQty',coalesce(s.qty,0)+coalesce(s.reserved,0))
    order by w.pos),'[]'::jsonb) from locations w left join balances s on s.location=w.id and s.product=m.id))
  || case when cost_allowed and not personal then jsonb_build_object('cost',item->'cost',
       -- Historical field for older clients. It is never used to set a material price.
       'lastSale',(select jsonb_build_object('amount',i.price,'date',t.created_at,'currency','IQD')
         from public.transaction_items i join public.transactions t on t.id=i.transaction_id
         where i.product_id=m.id and i.qty>0 and (t.kind='sale' or (t.kind='system' and i.price>0))
           and (administrator or t.created_by=person.id) and solar_private.invoice_read_allowed(t.id)
           and solar_private.warehouse_access_allowed(person.id,t.warehouse_id)
         order by t.created_at desc,t.id desc,i.id desc limit 1))
     when personal and (cost_allowed or sale_allowed or system_allowed) then
      -- Preserve the old redaction for clients that still interpret "cost".
      jsonb_build_object('personalPriceBasis',true,'cost',solar_private.personal_product_price(m.id))
     else '{}'::jsonb end
  || case when administrator then jsonb_build_object('salePrice',item->'salePrice','salePriceSource',item->'salePriceSource')
     when personal and balances_allowed then jsonb_build_object('materialPrice',item->'cost','priceSource',item->'floorSource')
     when floor is not null then jsonb_build_object('materialPrice',floor->'effectiveMinPrice','priceSource',floor->'floorSource')
     else '{}'::jsonb end order by pos) into result from materials m;
 return jsonb_build_object('rows',coalesce(result,'[]'::jsonb),'more',more);
end;
$$;
revoke all on function solar_private.quick_material_results(public.profiles,text,integer) from public,anon,authenticated,service_role;

-- Preserve the existing private customer/supplier branches and all role guards.
do $patch$
declare definition text:=pg_get_functiondef('solar_private.quick_search(text,text)'::regprocedure);
 first integer; following integer;
begin
 first:=strpos(definition,$old$ if stock_allowed and category in('all','products') then$old$);
 following:=strpos(definition,$old$ if supplier_allowed and category in('all','suppliers') then$old$);
 if first=0 or following<=first then raise exception 'Review scoped quick search before editing product branch';end if;
 definition:=overlay(definition placing $new$ if stock_allowed and category in('all','products') then
  products:=solar_private.quick_material_results(p,term,n);
  more:=more||jsonb_build_object('products',products->'more');
  products:=products->'rows';
 end if;
$new$ from first for following-first);
 if strpos(definition,'''more'',more,''available'',allowed')=0 then raise exception 'Review search response';end if;
 execute replace(definition,'''more'',more,''available'',allowed','''more'',more,''available'',allowed,''viewerId'',p.id');
end $patch$;
