\set ON_ERROR_STOP on
-- A former salesperson retains their identity and receipts after a role change.
-- Both types of search must honor the current role and warehouse allocation.
begin;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000415551','صاحب كشف سابق',false,'admin_staff',
  '{"sale":true,"stock":true,"suppliers":true,"customers":true,"customerCreate":true}'),
 ('00000000-0000-0000-0000-000000415552','حساب مستقل',false,'admin_staff','{}');
insert into solar_private.warehouse_access(user_id,warehouse_ids)
 values ('00000000-0000-0000-0000-000000415551',array[1]::bigint[]);
insert into public.customers(id,name,customer_type,owner_id) values
 (-415551,'EX4155 السابق','wholesale','00000000-0000-0000-0000-000000415551'),
 (-415552,'EX4155 الآخر','wholesale','00000000-0000-0000-0000-000000415552');
insert into public.suppliers(id,name,account_currency) values(-415551,'EX4155 المورد','IQD');
insert into public.products(id,code,name,qty,cost) values
 (-415551,'EX4155','EX4155 وحدة',11,112),
 (-415552,'HIDDEN4155','مادة خارج النطاق',7,619);
update solar_private.warehouse_stocks set qty=5 where product_id=-415551 and warehouse_id=1;
update solar_private.warehouse_stocks set qty=0 where product_id=-415552 and warehouse_id=1;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
 values (2,-415551,6),(2,-415552,7);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled) values(-415551,167,true);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled) values(-415551,215,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415551',true);
select public.solar_invoice_save(gen_random_uuid(),'{"kind":"sale","party":"EX4155 السابق","partyId":-415551,"mode":"credit","warehouseId":1,"items":[{"id":-415551,"qty":1,"price":379}]}');
do $$
declare reply jsonb:=public.solar_quick_search('EX4155','all');
begin
 assert reply#>>'{products,0,lastSale,amount}' is not null and (reply#>>'{products,0,lastSale,amount}')::numeric=379;
 assert jsonb_array_length(reply->'customers')=1 and jsonb_array_length(reply->'suppliers')=1;
end;
$$;
reset role;
update public.profiles set permissions=permissions||'{"salesOffice":true}' where id=auth.uid();
set local role authenticated;
do $$
declare reply jsonb:=public.solar_quick_search('EX4155','all'); matched jsonb:=reply#>'{products,0}';
begin
 assert jsonb_array_length(reply->'customers')=1 and (reply#>>'{customers,0,id}')::bigint=-415551;
 assert reply->'suppliers'='[]'::jsonb and not(reply->'available' ? 'suppliers');
 assert (matched->>'wholesalePrice')::numeric=167 and (matched->>'retailPrice')::numeric=215;
 assert not(matched ?| array['cost','lastSale']);
end;
$$;
reset role;
do $$
declare
 viewer text; mode text; reply jsonb; matched jsonb;
 payload jsonb:='{"stockCost":true,"stockWholesalePrice":true,"stockRetailPrice":true,
  "customerCreate":true,"customers":true,"suppliers":true,"sale":true,"system":true}';
begin
 foreach viewer in array array['retailViewer','wholesaleViewer'] loop
  update public.profiles set permissions=payload||jsonb_build_object(viewer,true) where id=auth.uid();
  set local role authenticated;
  foreach mode in array array['all','products','customers','suppliers'] loop
   reply:=public.solar_quick_search('EX4155',mode);
   assert reply->'available'='["products"]'::jsonb;
   assert reply->'customers'='[]'::jsonb and reply->'suppliers'='[]'::jsonb;
   assert not(reply->'more' ?| array['suppliers','customers']);
   if mode in('customers','suppliers') then
    assert reply->'products'='[]'::jsonb;
    continue;
   end if;
   matched:=reply#>'{products,0}';
   assert (matched->>'qty')::numeric=4 and jsonb_array_length(matched->'warehouses')=1;
   assert not(matched ?| array['cost','bookCost','cost_basis','companyQty','lastSale','materialPrice','salePrice']);
   assert not (matched ?| array['bookQty','reserved','wholesalePriceSource','retailPriceSource']);
   assert not ((matched#>'{warehouses,0}') ?| array['bookQty','reserved']);
   if viewer='retailViewer' then
    assert (matched->>'retailPrice')::numeric=215 and not(matched ?| array['wholesalePrice','wholesalePriceSource']);
   else
    assert (matched->>'wholesalePrice')::numeric=167 and not(matched ?| array['retailPrice','retailPriceSource']);
   end if;
   assert public.solar_quick_search('HIDDEN4155',mode)->'products'='[]'::jsonb;
  end loop;
  reset role;
 end loop;
end;
$$;
rollback;
