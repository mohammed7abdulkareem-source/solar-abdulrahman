-- Isolated, transactional staff-wizard and permissions regression.
\set ON_ERROR_STOP on
begin;
do $test$
declare
 admin_id uuid:=gen_random_uuid(); person uuid; request uuid; primary_id bigint:=solar_private.primary_warehouse();
 whole boolean; staged jsonb; settings jsonb; response jsonb; permission_set jsonb; state jsonb; target jsonb;
begin
 assert has_function_privilege('service_role','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 assert not has_function_privilege('anon','public.solar_admin_user_wizard(uuid,text,uuid,jsonb)','execute');
 insert into public.profiles(id,display_name,user_type,is_admin) values(admin_id,'إدارة تجريبية','admin',true);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);

 foreach whole in array array[true,false] loop
  person:=gen_random_uuid();
  staged:=jsonb_build_object('user_id',person,'creating',true,'username',case when whole then 'rep_wholesale' else 'rep_retail' end,
    'display_name','مندوب تجريبي','phone','07700000000');
  perform public.solar_admin_user_wizard(admin_id,'check_create',person,staged);
  insert into public.profiles(id,display_name) values(person,'حساب قيد الإعداد');
  response:=public.solar_admin_user_wizard(admin_id,'save_details',person,staged);
  assert response#>'{user,active}'='false'::jsonb and not solar_private.warehouse_access_allowed(person,primary_id);

  -- Deliberately include incompatible grants. The saved profile, not just
  -- the form, must restrict the representative to the selected channel.
  settings:=jsonb_build_object('user_id',person,'token',response#>>'{user,token}','role','user','active',true,
   'permissions',jsonb_build_object('wholesaleRep',whole,'retailRep',not whole,
    'sale',true,'system',true,'stockCost',true,'stockWholesalePrice',true,'stockRetailPrice',true,
    'purchase',true,'wholesaleFreePricing',true,'wholesalePricingManage',true,'profitUsesWholesalePrice',false,
    'tahseel',true,'installationsAll',true,'salesDeleteAll',true,'cash',true,'supplierPayment',true,'legacyGrant',true),
   'warehouse',jsonb_build_object('all',false,'ids',jsonb_build_array(primary_id),
     'transferDirections',jsonb_build_object('fromPrimary',true,'toPrimary',true,'other',true)));
  request:=gen_random_uuid();
  response:=public.solar_admin_user_wizard(admin_id,'finalize',request,settings);
  assert public.solar_admin_user_wizard(admin_id,'finalize',request,settings)=response;
  assert response->'user'=solar_private.staff_wizard_user(person);
  assert response->'user' @> '{"user_type":"admin_staff","active":true,"is_admin":false}';
  permission_set:=response#>'{user,permissions}';
  assert permission_set=jsonb_build_object(
   'wholesaleRep',whole,'retailRep',not whole,'sale',whole,'system',not whole,'stockCost',false,
   'stockWholesalePrice',whole,'stockRetailPrice',not whole,'stock',true,'salesHistory',true,
   'profitUsesWholesalePrice',true,'customerCreate',true,'ownCustomers',true,'ownPayments',true,'ownProfit',true,
   'ownSales',true,'salesDeleteOwn',false,'salesDeleteAll',false,'installations',false,'installationsAll',false,
   'warranty',false,'tahseel',false,'layoutCustomize',false), 'Unexpected grants '||permission_set::text;
  assert solar_private.personal_price_enabled(person);
  assert solar_private.receipt_feature(permission_set,'sale',true)=whole;
  assert solar_private.receipt_feature(permission_set,'system',true)=not whole;
  assert solar_private.history_feature(permission_set,'sale')=whole;
  assert solar_private.history_feature(permission_set,'system')=not whole;
  assert not solar_private.receipt_feature(permission_set,'purchase',true);
  assert solar_private.warehouse_access_allowed(person,primary_id);
  assert exists(select from solar_private.warehouse_access where user_id=person and not all_warehouses and not can_transfer
    and not transfer_from_primary and not transfer_to_primary and not transfer_other);
  begin
   perform public.solar_admin_user_wizard(person,'directory');
   raise exception 'A representative cannot administer users';
  exception when insufficient_privilege then null;
  end;

  -- Omitted flags on a legacy client editing status must not remove the
  -- selected channel or change the price basis. A direct editing attempt in
  -- the separate pricing page cannot switch a representative to real cost.
  settings:=jsonb_build_object('user_id',person,'token',response#>>'{user,token}','role','user','active',false,
    'permissions','{"purchase":true,"sale":true,"system":true}'::jsonb);
  response:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
  assert response#>'{user,permissions}'=permission_set and response#>'{user,active}'='false'::jsonb;
  settings:=settings||jsonb_build_object('active',true,'token',response#>>'{user,token}');
  response:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
  assert response#>'{user,permissions}'=permission_set and solar_private.personal_price_enabled(person);
  state:=public.solar_profit_basis_users('state');
  assert not exists(select from jsonb_array_elements(state->'users') u where u->>'id'=person::text);
  begin
   perform public.solar_profit_basis_users('save',gen_random_uuid(),jsonb_build_object('token',state->>'token',
     'changes',jsonb_build_array(jsonb_build_object('id',person,'enabled',false))));
   raise exception 'A representative cannot use actual cost for profit';
  exception when invalid_parameter_value then null;
  end;
  assert solar_private.personal_price_enabled(person);
  begin
   perform public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),
    settings||jsonb_build_object('token',response#>>'{user,token}','permissions','{"wholesaleRep":true,"retailRep":true}'::jsonb));
   raise exception 'Conflicting representative channels accepted';
  exception when invalid_parameter_value then null;
  end;
 end loop;

 -- Returning to a custom office account requires an explicit role choice.
 -- A normal user's three stock grants are independent of their invoice rights.
 settings:=settings||jsonb_build_object('token',response#>>'{user,token}','permissions',
   '{"wholesaleRep":false,"retailRep":false,"profitUsesWholesalePrice":false,"stock":true,
     "stockCost":true,"stockWholesalePrice":false,"stockRetailPrice":true}'::jsonb,
   'warehouse',jsonb_build_object('all',true,'ids','[]'::jsonb,
    'transferDirections',jsonb_build_object('fromPrimary',true,'toPrimary',false,'other',false)));
 response:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
 assert not solar_private.personal_price_enabled(person);
 assert response#>'{user,permissions}' @> (settings->'permissions');
 assert not solar_private.any_feature(response#>'{user,permissions}','sale','system');
 assert exists(select from solar_private.warehouse_access where user_id=person and can_transfer);
 settings:=settings||jsonb_build_object('token',response#>>'{user,token}','permissions','{"stock":true}'::jsonb,'warehouse',null);
 response:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
 assert response#>'{user,permissions}' @> '{"stockCost":true,"stockWholesalePrice":false,"stockRetailPrice":true}';
 state:=public.solar_profit_basis_users('state');
 assert exists(select from jsonb_array_elements(state->'users') u where u->>'id'=person::text);
 perform public.solar_profit_basis_users('save',gen_random_uuid(),jsonb_build_object('token',state->>'token',
   'changes',jsonb_build_array(jsonb_build_object('id',person,'enabled',true))));
 target:=solar_private.staff_wizard_user(person);
 assert target->'permissions' @> '{"stockCost":false,"stockRetailPrice":true,"profitUsesWholesalePrice":true}';
 -- Converting a previous staff member clears existing transfer rights while
 -- retaining the exact set of warehouses, even if the scope is not re-sent.
 settings:=settings||jsonb_build_object('token',target->>'token','permissions','{"wholesaleRep":true}'::jsonb);
 response:=public.solar_admin_user_wizard(admin_id,'finalize',gen_random_uuid(),settings);
 assert response#>'{user,permissions}' @> '{"wholesaleRep":true,"stockWholesalePrice":true,"stockRetailPrice":false,"stockCost":false}';
 assert exists(select from solar_private.warehouse_access where user_id=person and all_warehouses and not can_transfer);
end
$test$;
rollback;
\echo PASS representative roles, channel checks, pricing, warehouse scope and legacy updates
