-- Local transaction only. The service-side staff wizard normally receives
-- these operations after the Edge function has verified the administrator.
\set ON_ERROR_STOP on
begin;
do $test$
declare
 admin_id uuid:=gen_random_uuid();
 person uuid;
 request uuid;
 location bigint:=solar_private.primary_warehouse();
 chosen text;
 other text;
 fixed constant text[]:=array['wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer'];
 clear_flags constant jsonb:='{"wholesaleRep":false,"retailRep":false,"salesOffice":false,"wholesaleViewer":false,"retailViewer":false}';
 staged jsonb;
 settings jsonb;
 saved jsonb;
 granted jsonb;
 current_basis jsonb;
 can_sell boolean;
 wholesale boolean;
 retail boolean;
begin
 assert has_function_privilege('service_role','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 assert not has_function_privilege('anon','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 insert into public.profiles(id,display_name,user_type,is_admin) values(admin_id,'إدارة تجريبية','admin',true);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);

 foreach chosen in array array['salesOffice','wholesaleViewer','retailViewer'] loop
  person:=gen_random_uuid();
  can_sell:=chosen='salesOffice';
  wholesale:=chosen<>'retailViewer';
  retail:=chosen<>'wholesaleViewer';
  staged:=jsonb_build_object('user_id',person,'creating',true,'username','qa_'||lower(chosen),
    'display_name','مراجعة الصلاحيات','phone','07700000000');
  perform public.solar_admin_user_wizard(admin_id,'check_create',person,staged);
  insert into public.profiles(id,display_name) values(person,'حساب غير مفعل');
  saved:=public.solar_admin_user_wizard(admin_id,'save_details',person,staged);
  assert saved#>'{user,active}'='false' and not solar_private.warehouse_access_allowed(person,location);

  -- The stored profile must ignore any unrelated grants from a prior role.
  settings:=jsonb_build_object('user_id',person,'token',saved#>>'{user,token}','role','user','active',true,
   'permissions',clear_flags||jsonb_build_object(chosen,true,
    'sale',true,'system',true,'stockCost',true,'stockWholesalePrice',true,'stockRetailPrice',true,
    'customerCreate',true,'customers',true,'purchase',true,'profitUsesWholesalePrice',false,
    'salesDeleteAll',true,'salesHistory',true,'wholesalePricingManage',true,'stockAdjust',true,
    'cash',true,'installation',true,'tahseel',true,'supplierPayment',true,'legacyOverride',true),
   'warehouse',jsonb_build_object('all',false,'ids',jsonb_build_array(location),
     'transferDirections',jsonb_build_object('fromPrimary',true,'toPrimary',true,'other',true)));
  request:=gen_random_uuid();
  saved:=public.solar_admin_user_wizard(admin_id,'finalize',request,settings);
  assert public.solar_admin_user_wizard(admin_id,'finalize',request,settings)=saved;
  assert saved->'user'=solar_private.staff_wizard_user(person);
  assert saved->'user' @> '{"user_type":"admin_staff","active":true,"is_admin":false}';
  granted:=saved#>'{user,permissions}';
  assert granted->chosen='true' and granted @> '{"stock":true,"stockCost":false,"profitUsesWholesalePrice":true,
   "ownCustomers":true,"ownPayments":true,"ownSales":true,"ownProfit":true,
   "salesDeleteAll":false,"salesDeleteOwn":false,"installations":false,"warranty":false,"tahseel":false}';
  assert not exists(select from jsonb_each(granted) e where e.value='true'
   and e.key<>all(array[chosen,'stock','stockWholesalePrice','stockRetailPrice','profitUsesWholesalePrice',
    'sale','system','salesHistory','customerCreate','ownCustomers','ownSales','ownProfit','ownPayments']));
  assert granted @> jsonb_build_object('sale',can_sell,'system',can_sell,'salesHistory',can_sell,
   'customerCreate',can_sell,'stockWholesalePrice',wholesale,'stockRetailPrice',retail);
  assert (select solar_private.stock_price_permissions(p) from public.profiles p where p.id=person)
      =jsonb_build_object('cost',false,'wholesale',wholesale,'retail',retail);
  assert solar_private.receipt_feature(granted,'sale',true)=can_sell;
  assert solar_private.receipt_feature(granted,'system',true)=can_sell;
  assert solar_private.history_feature(granted,'sale')=can_sell;
  assert solar_private.history_feature(granted,'system')=can_sell;
  assert not solar_private.receipt_feature(granted,'purchase',true);
  assert solar_private.warehouse_access_allowed(person,location);
  assert exists(select from solar_private.warehouse_access where user_id=person and not all_warehouses and not can_transfer
    and not transfer_from_primary and not transfer_to_primary and not transfer_other);

  -- Earlier forms send the old rep keys as false and may send obsolete grants
  -- while toggling status. Never convert a viewer to a salesperson implicitly.
  settings:=jsonb_build_object('user_id',person,'token',saved#>>'{user,token}','role','user','active',false,
    'permissions','{"wholesaleRep":false,"retailRep":false,"purchase":true,"sale":true,"system":true,"stockCost":true}'::jsonb);
  saved:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
  assert saved#>'{user,permissions}'=granted and saved#>'{user,active}'='false';
  assert not solar_private.warehouse_access_allowed(person,location);
  settings:=settings||jsonb_build_object('active',true,'token',saved#>>'{user,token}','permissions','{}'::jsonb);
  saved:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
  assert saved#>'{user,permissions}'=granted and solar_private.personal_price_enabled(person);
  settings:=settings||jsonb_build_object('token',saved#>>'{user,token}');
  begin
   perform public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings||
    jsonb_build_object('permissions','{"wholesaleRep":true,"retailRep":false}'::jsonb));
   raise exception 'Old editor switched a protected account';
  exception when sqlstate 'PT409' then null;
  end;
  assert saved->'user'=solar_private.staff_wizard_user(person);
  current_basis:=public.solar_profit_basis_users('state');
  assert not exists(select from jsonb_array_elements(current_basis->'users') u where u->>'id'=person::text);
  begin
   perform public.solar_profit_basis_users('save',gen_random_uuid(),jsonb_build_object('token',current_basis->>'token',
     'changes',jsonb_build_array(jsonb_build_object('id',person,'enabled',false))));
   raise exception 'A fixed account must use the approved price basis';
  exception when invalid_parameter_value then null;
  end;
  assert solar_private.personal_price_enabled(person);

  foreach other in array fixed loop
   continue when other=chosen;
   begin
    perform public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings||
     jsonb_build_object('permissions',clear_flags||jsonb_build_object(chosen,true,other,true)));
    raise exception 'Mixed roles % and % were accepted',chosen,other;
   exception when invalid_parameter_value then null;
   end;
  end loop;
 end loop;

 -- An explicit conversion can move in either direction across all fixed
 -- account types and return to a normal account with independent grants.
 foreach chosen in array fixed loop
  settings:=settings||jsonb_build_object('token',saved#>>'{user,token}',
    'permissions',clear_flags||jsonb_build_object(chosen,true));
  saved:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
  granted:=saved#>'{user,permissions}';
  assert granted->chosen='true';
  assert (select count(*) from unnest(fixed) k where granted->k='true')=1;
  assert granted @> jsonb_build_object('sale',chosen in ('salesOffice','wholesaleRep'),
     'system',chosen in ('salesOffice','retailRep'),'stockCost',false);
 end loop;
 settings:=settings||jsonb_build_object('token',saved#>>'{user,token}',
   'permissions',clear_flags||'{"stock":true,"stockCost":true,"profitUsesWholesalePrice":false}'::jsonb,
   'warehouse',jsonb_build_object('all',true,'ids','[]'::jsonb,
    'transferDirections',jsonb_build_object('fromPrimary',true,'toPrimary',false,'other',false)));
 saved:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
 assert saved#>'{user,permissions}' @> '{"stock":true,"stockCost":true,"profitUsesWholesalePrice":false}';
 assert not solar_private.personal_price_enabled(person);
 assert exists(select from solar_private.warehouse_access where user_id=person and can_transfer);
 settings:=settings||jsonb_build_object('token',saved#>>'{user,token}','warehouse',null,
   'permissions',clear_flags||'{"wholesaleViewer":true}'::jsonb);
 saved:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
 assert saved#>'{user,permissions}' @> '{"wholesaleViewer":true,"stockCost":false,"sale":false,"system":false}';
 assert exists(select from solar_private.warehouse_access where user_id=person and all_warehouses and not can_transfer);
end
$test$;
rollback;
\echo PASS sales office, read-only price roles, upgrades, stale forms and warehouse scope
