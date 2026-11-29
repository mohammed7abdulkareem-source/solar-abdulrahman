-- Use the same scoped stock snapshot for eligibility and display. Its qty is
-- already available after reservation, while bookQty includes reserved stock.
do $patch$
declare
 definition text:=pg_get_functiondef('solar_private.quick_material_results(public.profiles,text,integer)'::regprocedure);
 first integer:=strpos(definition,' -- Keep search order (including ties)');
 following integer:=strpos(definition,' if not administrator and (sale_allowed or system_allowed)');
begin
 if first=0 or following<=first then
  raise exception 'Review current material search before changing availability';
 end if;
 execute overlay(definition placing $new$ stock:=solar_private.inventory('stock',null,jsonb_build_object('byWarehouse',balances_allowed,
  'inventoryMaterialPrices',personal and balances_allowed,'adminSalePrices',administrator));
 with ranked as materialized (
  select m.id,m.name,solar_private.material_search_rank(m.name,m.code,m.brand,m.category,term) as rank
  from jsonb_to_recordset(stock->'products') as m(id bigint,name text,code text,brand text,category text,qty numeric)
  where m.qty>0
 ), page as (
  select * from ranked where rank is not null order by rank,name,id limit page_size+1
 )
 select array_agg(id order by rank,name,id) into ids from page;
 if ids is null then return jsonb_build_object('rows','[]'::jsonb,'more',false);end if;
 more:=cardinality(ids)>page_size;
 ids:=ids[1:page_size];

$new$ from first for following-first);
end;
$patch$;
