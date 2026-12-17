\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000415431','الإدارة',true,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000415432','مندوب الجملة',false,'admin_staff','{"wholesaleRep":true}'),
 ('00000000-0000-0000-0000-000000415433','مندوب المفرد',false,'admin_staff','{"retailRep":true}'),
 ('00000000-0000-0000-0000-000000415434','صلاحيتان',false,'admin_staff','{"stock":true,"stockCost":false,"stockWholesalePrice":true,"stockRetailPrice":true}'),
 ('00000000-0000-0000-0000-000000415435','الكمية فقط',false,'admin_staff','{"stock":true,"sale":true,"system":true,"stockCost":false,"stockWholesalePrice":false,"stockRetailPrice":false}'),
 ('00000000-0000-0000-0000-000000415436','الكلفة والمفرد',false,'admin_staff','{"stock":true,"stockCost":true,"stockWholesalePrice":false,"stockRetailPrice":true}');
insert into solar_private.warehouse_access(user_id,warehouse_ids)
 select id,array[1]::bigint[] from public.profiles where id between '00000000-0000-0000-0000-000000415432' and '00000000-0000-0000-0000-000000415436';
insert into public.products(id,code,name,qty,cost) values
 (-415431,'PQS541','PQS541',6,72500.25),
 (-415432,'PQS542','PQS542',4,81250.5),
 (-415433,'PQS543','PQS543',4,90000);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled)
 values(-415431,92000,true),(-415432,124500,true),(-415433,150000,false);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled)
 values(-415431,103500,true),(-415432,125000,false),(-415433,145000,true);
set local role authenticated;
do $$
declare
 u integer; mode text; row_data jsonb; stock jsonb; fields jsonb;
 keys text[]:=array['cost','wholesalePrice','wholesalePriceSource','retailPrice','retailPriceSource'];
begin
 for u in 1..6 loop
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000041543'||u,true);
  stock:=public.solar_inventory('stock',null,'{"balancePrices":true}');
  foreach mode in array array['products','all'] loop
   row_data:=public.solar_quick_search('PQS541',mode)->'products'->0;
   assert row_data->>'qty'='6';
   assert not(row_data ?| array['cost_basis','bookCost','companyQty','systemMaterialPrice']);
   select jsonb_object_agg(key,value) into fields from jsonb_each(row_data) where key=any(keys);
   assert fields is not distinct from
      (select jsonb_object_agg(v.key,v.value) from jsonb_array_elements(stock->'products') p
        cross join lateral jsonb_each(p) v(key,value) where p->>'id'='-415431' and key=any(keys)),
      'Search prices must agree with balances';
   assert (row_data ? 'cost')=(u in (1,6));
   assert (row_data ? 'wholesalePrice')=(u in (1,2,4)) and (row_data ? 'wholesalePriceSource')=(u in (1,2,4));
   assert (row_data ? 'retailPrice')=(u in (1,3,4,6)) and (row_data ? 'retailPriceSource')=(u in (1,3,4,6));
   if u<>1 then
    assert not(row_data ?| array['salePrice','salePriceSource','materialPrice','priceSource','lastSale']);
   end if;
   if u in(1,2,4) then
    assert (row_data->>'wholesalePrice')::numeric=92000;
    assert (public.solar_quick_search('PQS543',mode)#>>'{products,0,wholesalePrice}')::numeric=90000;
   end if;
   if u in(1,3,4,6) then
    assert (row_data->>'retailPrice')::numeric=103500;
    assert (public.solar_quick_search('PQS542',mode)#>>'{products,0,retailPrice}')::numeric=81250.5;
   end if;
  end loop;
 end loop;
end;
$$;
rollback;
