\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000414101','فاحص مخزن واحد',false,'admin_staff','{"stock":true}'),
 ('00000000-0000-0000-0000-000000414102','فاحص جميع المخازن',true,'admin_staff','{}');
insert into solar_private.warehouse_access(user_id,warehouse_ids)
 values('00000000-0000-0000-0000-000000414101',array[1]::bigint[]);
insert into public.brands(id,name) values(-414100,'اختباروفرحصري');
-- The first 50 matches sort before every stocked item. #51 is all reserved,
-- #52 is available only in a different warehouse, and #53 is fractional.
insert into public.products(id,code,name,brand_id,qty,cost)
select -414100-i,'AVQZ-'||lpad(i::text,4,'0'),lpad(i::text,3,'0')||' '||case i
 when 51 then 'محجوزحصري' when 52 then 'خارجيحصري' else 'وحدة تجريبية' end,-414100,
 case when i<=50 then 0 when i=51 then 4 when i=52 then 8 when i=53 then 0.125 else 1 end,20
from generate_series(1,73) i;
update solar_private.warehouse_stocks set qty=0,reserved_qty=4 where warehouse_id=1 and product_id=-414151;
update solar_private.warehouse_stocks set qty=0 where warehouse_id=1 and product_id=-414152;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(2,-414152,8);

set local role authenticated;
do $$
declare r jsonb; inventory jsonb; row_data jsonb; mode text; expected integer;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414101',true);
 inventory:=public.solar_inventory('stock',null,'{}')->'products';
 assert exists(select from jsonb_array_elements(inventory) p where (p->>'id')::bigint=-414151
  and (p->>'qty')::numeric=0 and (p->>'bookQty')::numeric=4),'fixture needs a fully reserved item';
 foreach mode in array array['all','products'] loop
  expected:=case when mode='all' then 6 else 20 end;
  r:=public.solar_quick_search('اختباروفرحصري',mode);
  assert jsonb_array_length(r->'products')=expected and r->'more'->'products'='true'::jsonb;
  assert (r->'products'->0->>'id')::bigint=-414153,'zero or out-of-scope matches displaced available units';
  assert (r->'products'->0->>'qty')::numeric=0.125,'positive fractional stock must remain searchable';
  for row_data in select value from jsonb_array_elements(r->'products') loop
   assert (row_data->>'qty')::numeric>0;
   assert exists(select from jsonb_array_elements(inventory) p where p->'id'=row_data->'id' and p->'qty'=row_data->'qty');
   assert not exists(select from jsonb_array_elements(row_data->'warehouses') w where (w->>'id')::bigint<>1);
  end loop;
  r:=public.solar_quick_search('محجوزحصري',mode);
  assert r->'products'='[]'::jsonb and r->'more'->'products'='false'::jsonb;
  r:=public.solar_quick_search('خارجيحصري',mode);
  assert r->'products'='[]'::jsonb and r->'more'->'products'='false'::jsonb;
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414102',true);
 r:=public.solar_quick_search('خارجيحصري','products');
 assert jsonb_array_length(r->'products')=1 and (r->'products'->0->>'qty')::numeric=8;
end;
$$;
reset role;
-- Only 20 authorized positive matches remain. Hidden matches cannot set more.
update solar_private.warehouse_stocks set reserved_qty=reserved_qty+qty,qty=0 where product_id=-414173 and warehouse_id=1;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414101',true);
do $$
declare r jsonb:=public.solar_quick_search('اختباروفرحصري','products');
begin assert jsonb_array_length(r->'products')=20 and r->'more'->'products'='false'::jsonb;end;
$$;
reset role;
-- The same edge case applies to the six-row mixed search used by the home UI.
update solar_private.warehouse_stocks set reserved_qty=reserved_qty+qty,qty=0
 where product_id between -414172 and -414159 and warehouse_id=1;
set local role authenticated;
do $$
declare r jsonb:=public.solar_quick_search('اختباروفرحصري','all');
begin assert jsonb_array_length(r->'products')=6 and r->'more'->'products'='false'::jsonb;end;
$$;
rollback;
