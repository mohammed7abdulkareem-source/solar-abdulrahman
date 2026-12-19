-- Run against the disposable local database only.
\set ON_ERROR_STOP on
begin;

create function pg_temp.member(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415600+n)::text,12,'0'))::uuid
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions) values
 (pg_temp.member(1),'مدير الفرق','admin',true,true,'{}'),
 (pg_temp.member(2),'موظف النظام','admin_staff',false,true,'{"system":true}'),
 (pg_temp.member(3),'مهندس أول','installer',false,true,'{"installations":true}'),
 (pg_temp.member(4),'مهندس ثان','installer',false,true,'{"installations":true}'),
 (pg_temp.member(5),'مهندس متوقف','installer',false,false,'{"installations":true}'),
 (pg_temp.member(6),'فريق المخزن','warehouse',false,true,'{}'),
 (pg_temp.member(7),'مندوب مستقل','admin_staff',false,true,'{"retailRep":true}');

create function pg_temp.assign_role(n int,role_name text,changes jsonb,access_scope jsonb default null)
returns jsonb language sql as $$
 select public.solar_admin_user_wizard(pg_temp.member(1),'finalize',gen_random_uuid(),
  jsonb_build_object('user_id',pg_temp.member(n),'token',solar_private.staff_wizard_user(pg_temp.member(n))->>'token',
   'active',true,'role',role_name,'warehouse',access_scope,'permissions',changes))->'user'
$$;

do $wizard$
declare
 person jsonb;
 granted jsonb;
 bad jsonb;
 flags jsonb:='{"salesOffice":false,"wholesaleRep":false,"retailRep":false,"wholesaleViewer":false,"retailViewer":false}';
 chosen jsonb:=jsonb_build_object('installerIds',jsonb_build_array(pg_temp.member(3)));
 prices jsonb:='{"stockViewConfigured":true,"stockWholesalePrice":true,"stockRetailPrice":false}';
 scope jsonb:='{"ids":[2],"all":false,"transferDirections":{"fromPrimary":true,"toPrimary":false,"other":true}}';
begin
 assert not has_function_privilege('authenticated','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 assert not has_function_privilege('anon','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');

 -- An engineer may see quantities without either price, with one price or both.
 -- Neither stock access nor a switch from another role permits transfers.
 foreach prices in array array[
  '{"stockViewConfigured":true,"stockWholesalePrice":false,"stockRetailPrice":false}'::jsonb,
  '{"stockViewConfigured":true,"stockWholesalePrice":true,"stockRetailPrice":true}'::jsonb,
  '{"stockViewConfigured":true,"stockWholesalePrice":false,"stockRetailPrice":true}'::jsonb,
  '{"stockViewConfigured":true,"stockWholesalePrice":true,"stockRetailPrice":false}'::jsonb] loop
  person:=pg_temp.assign_role(3,'installer',prices||'{"stockCost":true,"cash":true,"sale":true}',scope);
  granted:=person->'permissions';
  assert granted @> prices and granted @> '{"stockCost":false,"installations":true,"stock":true}';
  assert not(granted ?| array['cash','sale','stockAdjust','warehouse']);
  assert person->'warehouse'='{"ids":[2],"all":false,"transferDirections":{"fromPrimary":false,"toPrimary":false,"other":false}}';
  assert exists(select from solar_private.warehouse_access where user_id=pg_temp.member(3)
   and warehouse_ids=array[2]::bigint[] and not can_transfer and not all_warehouses);
  person:=pg_temp.assign_role(6,'warehouse',prices||'{"stockCost":true,"purchase":true}',scope);
  assert person->'permissions' @> prices and person->'permissions' @> '{"stockCost":false,"stockMovement":true,"warehouse":true}';
  assert not(person->'permissions' ? 'purchase');
  assert person->'warehouse'=scope;
  person:=pg_temp.assign_role(7,'user',flags||'{"retailRep":true}'||prices||chosen);
  granted:=person->'permissions';
  assert granted @> prices and granted @> chosen;
  assert granted @> '{"stockCost":false,"sale":false,"system":true,"profitUsesWholesalePrice":true}';
 end loop;
 -- Older clients can edit the status without inadvertently dropping the team.
 person:=pg_temp.assign_role(7,'user','{"retailRep":true,"wholesaleRep":false}');
 assert person->'permissions' @> chosen and person->'permissions' @> prices;
 person:=pg_temp.assign_role(3,'installer','{}');
 assert person->'permissions' @> prices;
 person:=pg_temp.assign_role(3,'installer','{"stockViewConfigured":false}');
 assert person->'permissions' @> '{"installations":true}' and not(person->'permissions' ? 'stock');
 person:=pg_temp.assign_role(3,'installer',prices);
 assert person->'permissions' @> prices;
 -- Warehouse grants are materialized even for the default primary warehouse.
 person:=pg_temp.assign_role(4,'installer',prices);
 assert exists(select from solar_private.warehouse_access a where a.user_id=pg_temp.member(4)
  and a.warehouse_ids=array[solar_private.primary_warehouse()] and not a.can_transfer);

 -- Editing a selection validates identities before recording any change.
 foreach bad in array array['"bad"'::jsonb,'true'::jsonb,'[null]'::jsonb,'["not-an-id"]'::jsonb,
  jsonb_build_array(pg_temp.member(1)),jsonb_build_array(pg_temp.member(5)),jsonb_build_array(pg_temp.member(6)),
  jsonb_build_array(pg_temp.member(4),pg_temp.member(4))] loop
  begin
   perform pg_temp.assign_role(2,'user',flags||'{"system":true}'||jsonb_build_object('installerIds',bad));
   raise exception 'Invalid installer grant %',bad;
  exception when invalid_parameter_value then null;end;
 end loop;
 person:=pg_temp.assign_role(2,'user',flags||'{"system":true}'||chosen);
 assert person->'permissions' @> chosen;
 person:=pg_temp.assign_role(2,'user',flags||'{"system":true,"installerIds":null}');
 assert not(person->'permissions' ? 'installerIds');
 person:=pg_temp.assign_role(2,'user',flags||'{"salesOffice":true,"installerIds":[]}'||prices);
 assert person->'permissions' @> '{"installerIds":[],"salesOffice":true,"sale":true,"system":true}';
 assert person->'permissions' @> prices;
 perform set_config('request.jwt.claim.sub',pg_temp.member(2)::text,true);
 assert public.solar_staff_directory()='[]'::jsonb;
 assert public.solar_installation_schedule(current_date,current_date+1) @> '{"engineers":[],"slots":[],"backlog":[]}';
 person:=pg_temp.assign_role(2,'user',flags||'{"salesOffice":true,"installerIds":null}'||prices);
 assert not(person->'permissions' ? 'installerIds');
 assert public.solar_staff_directory() @> jsonb_build_array(jsonb_build_object('id',pg_temp.member(4)));
end
$wizard$;

insert into public.customers(id,name,customer_type,owner_id) values
 (-415601,'زبون الفريق','system',pg_temp.member(2));
insert into public.products(id,code,name,qty,cost) values(-415601,'TEAM-4156','مادة الفريق',50,100);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-415601,50)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-415601,true,125);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-415601,true,210);

create function pg_temp.system_invoice(n int,at_time text default null,receipt_id bigint default null)
returns jsonb language plpgsql as $$
declare body jsonb; j jsonb;
begin
 body:=jsonb_build_object('kind','system','mode','credit','partyId',-415601,'party','زبون الفريق',
  'total',600,'customerAddress','موقع الاختبار','installerId',pg_temp.member(n),'warehouseId',1,
  'installDate',case when at_time is not null then current_date::text else '' end,
  'installTime',coalesce(at_time,''),'items','[{"id":-415601,"qty":1,"price":0}]'::jsonb);
 if receipt_id is not null then
  select item into strict j from jsonb_array_elements(public.solar_sales_history()->'rows') item
   where (item->>'id')::bigint=receipt_id;
  body:=body||jsonb_build_object('invoiceId',receipt_id,'expectedRevision',j->'pricing_revision',
   'expectedInstallationRevision',j->'installation_revision','notes','تعديل الملاحظات');
 end if;
 return public.solar_invoice_save(gen_random_uuid(),body);
end $$;

set local role authenticated;
select set_config('test.team_previous',pg_temp.system_invoice(4,'08:00')->>'id',true);
select pg_temp.system_invoice(4)->>'id';
reset role;
do $$declare person jsonb;
begin
 person:=pg_temp.assign_role(2,'user',jsonb_build_object('installerIds',jsonb_build_array(pg_temp.member(3)))||
  '{"salesOffice":true,"wholesaleRep":false,"retailRep":false,"wholesaleViewer":false,"retailViewer":false}');
 assert person#>'{permissions,installerIds}'=jsonb_build_array(pg_temp.member(3));
 assert person->'permissions' @> '{"stockWholesalePrice":true,"stockRetailPrice":false}';
end $$;

set local role authenticated;
do $book$
declare previous bigint:=current_setting('test.team_previous')::bigint;
 r jsonb; schedule jsonb; at_time text;
begin
 assert public.solar_staff_directory() @> jsonb_build_array(jsonb_build_object('id',pg_temp.member(3)));
 assert jsonb_array_length(public.solar_staff_directory())=1;
 begin
  perform public.solar_installation_schedule(current_date,current_date+1,pg_temp.member(4));
  raise exception 'Unauthorized installer calendar exposed';
 exception when insufficient_privilege then null;end;
 foreach at_time in array array[null::text,'13:00'] loop
  begin
   perform pg_temp.system_invoice(4,at_time);
   raise exception 'Unauthorized installer booking created';
  exception when insufficient_privilege then null;end;
  r:=pg_temp.system_invoice(3,at_time);
  assert (r->>'profit')::numeric=390,'The display channel changed the system price basis';
  begin
   perform pg_temp.system_invoice(4,at_time,(r->>'id')::bigint);
   raise exception 'Unauthorized installer reassignment';
  exception when insufficient_privilege then null;end;
 end loop;
 -- A team change never rewrites an existing booking. A note-only edit can
 -- keep the original appointment. Changing it requires current permission.
 r:=pg_temp.system_invoice(4,'08:00',previous);
 assert (r->>'id')::bigint=previous;
 begin
  perform pg_temp.system_invoice(4,'16:00',previous);
  raise exception 'Unassigned installer was rescheduled';
 exception when insufficient_privilege then null;end;
 schedule:=public.solar_installation_schedule(current_date,current_date+1);
 assert jsonb_array_length(schedule->'engineers')=1;
 assert jsonb_array_length(schedule->'slots')=1;
 assert jsonb_array_length(schedule->'backlog')>=1;
 assert strpos(schedule::text,pg_temp.member(4)::text)=0;
 perform set_config('request.jwt.claim.sub',pg_temp.member(1)::text,true);
 assert jsonb_array_length(public.solar_installation_schedule(current_date,current_date+1)->'slots')>=2;
 perform set_config('request.jwt.claim.sub',pg_temp.member(4)::text,true);
 assert public.solar_installation_schedule(current_date,current_date+1)#>>'{slots,0,installerId}'=pg_temp.member(4)::text;
end
$book$;
reset role;

do $$declare person jsonb;
begin
 update public.profiles set active=false where id=pg_temp.member(3);
 person:=pg_temp.assign_role(2,'user',jsonb_build_object('installerIds',jsonb_build_array(pg_temp.member(3)))||
  '{"salesOffice":true,"wholesaleRep":false,"retailRep":false,"wholesaleViewer":false,"retailViewer":false}');
 assert person#>'{permissions,installerIds}'=jsonb_build_array(pg_temp.member(3));
 perform set_config('request.jwt.claim.sub',pg_temp.member(2)::text,true);
 assert public.solar_installation_schedule(current_date,current_date+1) @> '{"engineers":[],"slots":[],"backlog":[]}';
 assert public.solar_staff_directory()='[]'::jsonb;
end $$;
rollback;
\echo PASS staff warehouse grants, team selection, scoped scheduling and receipt edits
