-- Only the disposable version4 browser fixture. Compare real RLS reads
-- with their predecessors using the same roles, data and ordering.
begin;
do $$
begin
 if current_database() !~ '^solar_[a-z0-9_]+_browser$' then
  raise exception 'Use only the local browser fixture';
 end if;
 if has_function_privilege('anon','public.solar_invoice_stock(text)','execute')
    or has_function_privilege('anon','public.solar_notification_badge()','execute')
    or exists(select 1 from pg_proc where oid in ('public.solar_invoice_stock(text)'::regprocedure,
       'public.solar_notification_badge()'::regprocedure) and prosecdef) then
  raise exception 'Unexpected elevated access';
 end if;
end $$;

insert into public.solar_notifications(user_id,event,title,body,created_at,read_at)
select ('00000000-0000-0000-0000-00000040010'||(1+i%3))::uuid,'admin_message','اختبار','نص',
 now()-(i/15)*interval '1 minute', case when i%5=0 then now() end
from generate_series(1,210) i;
update solar_private.warehouse_access set all_warehouses=false,warehouse_ids=array[2]::bigint[]
 where user_id='00000000-0000-0000-0000-000000400102';

set local role authenticated;
do $$
declare
 actor uuid;
 kind text;
 old jsonb;
 stock jsonb;
 badge jsonb;
 expected jsonb;
 chosen bigint;
 permitted boolean;
begin
 for u in 1..6 loop
  actor:=('00000000-0000-0000-0000-00000040010'||u)::uuid;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
  if auth.uid() is distinct from actor then raise exception 'Fixture identity mismatch';end if;
  badge:=public.solar_notification_badge();
  select jsonb_build_object(
    'viewer',actor,
    'rows',coalesce((select jsonb_agg(to_jsonb(n)) from (
      select id,read_at from public.solar_notifications where user_id=actor
      order by created_at desc,id desc limit 30) n),'[]'::jsonb),
    'unread',(select count(*) from public.solar_notifications where user_id=actor and read_at is null))
   into expected;
  if badge is distinct from expected or (u=1 and (badge->>'unread')::int<=30) then
   raise exception 'Incorrect badge for role %',u;
  end if;
  if u in (1,4) then
   old:=public.solar_inventory('stock',null,'{"replacementQueue":true}');
   stock:=public.solar_inventory('context',null,'{"replacementQueue":true}');
   if stock-'products' is distinct from old-'products'
      or jsonb_array_length(coalesce(stock->'products','[]'::jsonb))<>0 then
    raise exception 'Warehouse queue metadata mismatch for role %',u;
   end if;
  end if;
  foreach kind in array array['sale','system','purchase'] loop
   select exists(select 1 from public.profiles p where p.id=actor and p.active
    and p.user_type not in ('warehouse','installer') and (p.is_admin or p.permissions @> jsonb_build_object(kind,true))) into permitted;
   begin
    stock:=public.solar_invoice_stock(kind);
    if not permitted then raise exception 'Role % accessed %',u,kind; end if;
   exception when insufficient_privilege then
    if permitted then raise; end if;
    continue;
   end;
   old:=public.solar_inventory('context',null,jsonb_build_object('invoiceKind',kind));
   select (w->>'id')::bigint into chosen from jsonb_array_elements(old->'warehouses') with ordinality as t(w,n)
    where (w->>'active')::boolean order by n limit 1;
   if chosen is null or (u=2 and chosen<>2) then raise exception 'Bad test assignment'; end if;
   expected:=public.solar_inventory('stock',null,jsonb_build_object('invoiceKind',kind,'warehouseId',chosen));
   if stock is distinct from (expected||jsonb_build_object('selectedWarehouseId',chosen)) then
    raise exception 'Stock, price or visibility changed for %, %',u,kind;
   end if;
  end loop;
 end loop;
 begin
  perform public.solar_invoice_stock('stock');
  raise exception 'Invalid type accepted';
 exception when invalid_parameter_value then null;
 end;
end $$;

reset role;
update solar_private.warehouse_access set warehouse_ids='{}' where user_id='00000000-0000-0000-0000-000000400102';
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000400102';
set local request.jwt.claims='{"role":"authenticated","sub":"00000000-0000-0000-0000-000000400102"}';
do $$
declare stock jsonb;
begin
 stock:=public.solar_invoice_stock('sale');
 if stock->'selectedWarehouseId' is distinct from 'null'::jsonb
    or stock->'products' is distinct from '[]'::jsonb then
  raise exception 'Empty access must never return aggregate stock';
 end if;
end $$;
rollback;
