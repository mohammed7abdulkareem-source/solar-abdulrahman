-- The owner-only helper is deliberately unchanged. A fixed sales role may
-- cancel a specific, still unprepared receipt, never an entire user's archive.
create function solar_private.pending_sale_author(t public.transactions)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists (
  select 1 from public.profiles p
  where p.id=auth.uid() and p.active and p.user_type not in ('installer','warehouse')
   and p.id=(t).created_by and (t).kind in ('sale','system')
   and (p.is_admin or solar_private.delete_kind_feature(p.permissions,(t).kind))
   and solar_private.receipt_responsible((t).id,(t).created_by)=p.id
   and solar_private.warehouse_access_allowed(p.id,(t).warehouse_id)
   and (t).warehouse_status='pending' and (t).warehouse_revision=0
   and (t).warehouse_prepared_by is null and (t).warehouse_prepared_at is null
   and (t).installation_status=case when (t).kind='system' then 'pending' else 'none' end
 );
$fn$;
revoke all on function solar_private.pending_sale_author(public.transactions) from public,anon,authenticated;

-- The existing direct dispatcher locks the invoice, repeats the context check,
-- verifies the confirmation token and calls the audited stock/cash reversal.
-- Preserve that single execution path, including idempotent retries.
do $patch$
declare
 f regprocedure;
 src text;
 anchor text;
 permitted text:='(solar_private.can_delete_sale(t.created_by) or solar_private.pending_sale_author(t))';
begin
 f:='solar_private.sale_delete_data(bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:='solar_private.can_delete_sale(t.created_by)';
 if (select md5(prosrc) from pg_proc where oid=f)<>'996cdede9ab674edf10863aabf5a1365' or strpos(src,anchor)=0 then
  raise exception 'Unexpected sale deletion projection';
 end if;
 execute replace(src,anchor,permitted);

 f:='solar_private.customer_account_actions(bigint,boolean)'::regprocedure;
 src:=pg_get_functiondef(f);
 if (select md5(prosrc) from pg_proc where oid=f)<>'b9af7a7dc04d921cad41ba33a70dba00' or strpos(src,anchor)=0 then
  raise exception 'Unexpected customer receipt actions';
 end if;
 execute replace(src,anchor,permitted);

 f:='solar_private.sales_work_history(text,text,date,date,text,integer,uuid,boolean)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$'canDelete',solar_private.can_delete_sale(t.created_by) and(p.is_admin or solar_private.any_feature(p.permissions,t.kind))$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'f74356d09e7cea764d8265deae78666e' or strpos(src,anchor)=0 then
  raise exception 'Unexpected sales history';
 end if;
 -- Check eligibility only for the visible page, never an assigned receipt.
 execute replace(src,anchor,$new$'canDelete',case
   when p.is_admin then true
   when t.created_by is distinct from p.id or not solar_private.delete_kind_feature(p.permissions,t.kind) then false
   when solar_private.any_feature(p.permissions,'deletionRequests') and solar_private.can_delete_sale(t.created_by) then true
   when t.warehouse_status='pending' and t.warehouse_revision=0 then
    coalesce((solar_private.receipt_direct_eligibility(t.id)->>'directEligible')::boolean,false)
   else false end$new$);

 f:='solar_private.receipt_direct_eligibility(bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:='elsif not solar_private.can_delete_sale(t.created_by) then';
 if (select md5(prosrc) from pg_proc where oid=f)<>'39d83f3de2349ba3abc990df92fb6d18' or strpos(src,anchor)=0 then
  raise exception 'Unexpected direct receipt eligibility';
 end if;
 src:=replace(src,anchor,'elsif not '||permitted||' then');
 -- A salesperson editing their own pending invoice also increments the
 -- installation revision. Validate that history against the saved revisions
 -- below, independently of the actual field and accounting safeguards.
 src:=replace(src,$old$or t.installation_revision<>0$old$,'');
 anchor:=$old$ elsif exists(select 1 from solar_private.receipt_change_audit a where a.transaction_id=t.id)$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing invoice revision check';end if;
 src:=replace(src,anchor,$new$ elsif not p.is_admin and solar_private.receipt_responsible(t.id,t.created_by) is distinct from p.id then
  reason:='انتقلت مسؤولية الوصل إلى مستخدم آخر. راجع الإدارة.';
 elsif exists(select 1 from solar_private.profit_settlements s where s.status='pending'
    and s.snapshot @> jsonb_build_array(jsonb_build_object('key','tx:'||t.id)))
   or exists(select 1 from solar_private.profit_handoff_requests h where h.invoice_id=t.id and h.status='pending') then
  reason:='يوجد طلب تسوية أو تحويل أرباح قيد المراجعة.';
 elsif solar_private.pending_sale_author(t)
   and exists(select from solar_private.invoice_requests r where r.result->>'id'=t.id::text
     and r.user_id=p.id and nullif(r.payload->>'invoiceId','') is null and r.result->>'pricingRevision' is not null)
   and exists(select from solar_private.receipt_change_audit a where a.transaction_id=t.id
     and a.after_row->>'pricing_revision'=t.pricing_revision::text
     and a.after_row->>'installation_revision'=t.installation_revision::text)
   and not exists(
    select from solar_private.receipt_change_audit a
     left join solar_private.invoice_requests r on r.request_id=a.request_id
    where a.transaction_id=t.id and (
     a.action is distinct from 'invoice_edit' or a.actor_id is distinct from p.id or r.user_id is distinct from p.id
     or r.payload->>'invoiceId' is distinct from t.id::text or r.result->>'id' is distinct from t.id::text
     or r.result->>'pricingRevision' is distinct from a.after_row->>'pricing_revision'))
   and not exists(
    select from solar_private.invoice_requests r where r.payload->>'invoiceId'=t.id::text and
     not exists(select from solar_private.receipt_change_audit a where a.request_id=r.request_id and a.transaction_id=t.id))
   and t.installation_revision=(case when t.kind='system' then
    (select count(*) from solar_private.receipt_change_audit a where a.transaction_id=t.id) else 0 end) then
  reason:=null;
 elsif t.installation_revision<>0 or exists(select 1 from solar_private.receipt_change_audit a where a.transaction_id=t.id)$new$);
 execute src;
end
$patch$;
-- Extend the staff wizard in place. Legacy accounts retain their original
-- warehouse and installer scope. No receipts or accounts are migrated.
do $staff_scope$
declare
 f regprocedure;
 src text;
 anchor text;
begin
 -- Warehouse accounts pass through this trigger before own-user scope.
 -- Preserve just the two warehouse price choices, never additional grants.
 f:='solar_private.normalize_warehouse_profile()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'0cbdd8b4140ade1969266646b9b8885d' then
  raise exception 'Unexpected warehouse role normalizer';
 end if;
 execute $trigger$
 create or replace function solar_private.normalize_warehouse_profile()
 returns trigger language plpgsql set search_path='' as $fn$
 begin
  if new.user_type='warehouse' then
   new.is_admin:=false;
   new.permissions:='{"warehouse":true,"stock":true,"stockMovement":true}'::jsonb
    ||jsonb_build_object('layoutCustomize',coalesce(new.permissions->>'layoutCustomize','false')='true')
    ||case when new.permissions @> '{"stockViewConfigured":true}' then
      jsonb_build_object('stockViewConfigured',true,'stockCost',false,
       'stockWholesalePrice',new.permissions @> '{"stockWholesalePrice":true}',
       'stockRetailPrice',new.permissions @> '{"stockRetailPrice":true}')
      else '{}'::jsonb end;
  end if;
  return new;
 end
 $fn$
 $trigger$;

 f:='solar_private.enforce_own_user_scope()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'4ca60a387914f84fcc57333235e2f61a' then
  raise exception 'Unexpected account permission trigger';
 end if;
 src:=pg_get_functiondef(f);
 src:=replace(src,'  selected_role text;', $new$  submitted jsonb:=coalesce(new.permissions,'{}'::jsonb);
  selected_role text;$new$);
 src:=replace(src,$old$roles||array['stockCost'$old$,$new$roles||array['stockViewConfigured','stockCost'$new$);
 anchor:=$old$  if not new.is_admin and new.user_type not in('installer','warehouse') then$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing staff scope branch';end if;
 src:=replace(src,anchor,$new$  -- Inventory prices never change a seller's invoice channel or profit basis.
  if submitted @> '{"stockViewConfigured":true}' and
    (selected_role in ('wholesaleRep','retailRep','salesOffice') or new.user_type='installer') then
   new.permissions:=new.permissions||jsonb_build_object('stockViewConfigured',true,'stock',true,'stockCost',false,
    'stockWholesalePrice',submitted @> '{"stockWholesalePrice":true}',
    'stockRetailPrice',submitted @> '{"stockRetailPrice":true}');
  end if;
  if submitted ? 'installerIds' then
   if jsonb_typeof(submitted->'installerIds') is distinct from 'array' then
    raise exception 'قائمة مهندسي التنصيب غير صحيحة.' using errcode='22023';
   end if;
   if exists(select from jsonb_array_elements(submitted->'installerIds') i
      where jsonb_typeof(i)<>'string' or i#>>'{}' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then
    raise exception 'تحقق من معرّفات مهندسي التنصيب.' using errcode='22023';
   end if;
   new.permissions:=new.permissions-'installerIds';
   if not new.is_admin and new.user_type='admin_staff'
     and solar_private.any_feature(new.permissions,'system','installations','installationsAll') then
    new.permissions:=new.permissions||jsonb_build_object('installerIds',submitted->'installerIds');
   end if;
  end if;
$new$||anchor);
 execute src;

 -- The wizard is the sole administrator entry point for assigning teams.
 -- Omitting a field in an older client retains the previous restriction.
 -- An explicit null grants access to all installers. [] grants access to none.
 f:='public.solar_admin_user_wizard(uuid,text,uuid,jsonb)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'abefc8e33cca8da7f9197a7e0320ba2f' then
  raise exception 'Unexpected staff wizard';
 end if;
 src:=pg_get_functiondef(f);
 src:=replace(src,'visible_scope jsonb;','visible_scope jsonb;field_prices jsonb;');
 src:=replace(src,$old$jsonb_each(requested_grants) e where jsonb_typeof(e.value)<>'boolean'$old$,
  $new$jsonb_each(requested_grants) e where e.key<>'installerIds' and jsonb_typeof(e.value)<>'boolean'$new$);
 anchor:=$old$  if role_name='user' then
   if target.user_type='admin_staff' and not target.is_admin then$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing wizard user scope';end if;
 src:=replace(src,anchor,$new$  if role_name='user' then
   if not (requested_grants ? 'installerIds') and target.permissions ? 'installerIds' then
    requested_grants:=requested_grants||jsonb_build_object('installerIds',target.permissions->'installerIds');
   end if;
   if requested_grants->'installerIds'='null'::jsonb then
    requested_grants:=requested_grants-'installerIds';
   elsif requested_grants ? 'installerIds' then
    if jsonb_typeof(requested_grants->'installerIds') is distinct from 'array' then
     raise exception 'اختر قائمة صحيحة من مهندسي التنصيب.' using errcode='22023';
    end if;
    -- A formerly assigned engineer may have been disabled. Retain their ID
    -- on unrelated edits but never authorize a booking while inactive.
    if exists(select from jsonb_array_elements_text(requested_grants->'installerIds') ids(v)
      where v is null or (not coalesce((target.permissions->'installerIds') ? v,false) and
       not exists(select from public.profiles e where e.id::text=v and e.active
         and e.user_type='installer' and e.id<>uid)))
      or exists(select from jsonb_array_elements_text(requested_grants->'installerIds') ids(v)
         group by v having count(*)>1) then
     raise exception 'اختر مهندسي تنصيب فعّالين دون تكرار.' using errcode='22023';
    end if;
   end if;
  end if;
  if target.permissions @> '{"stockViewConfigured":true}' and not (requested_grants ? 'stockViewConfigured')
     and ((target.user_type=role_name and role_name in ('installer','warehouse')) or
      (role_name='user' and exists(select from unnest(array['wholesaleRep','retailRep','salesOffice']) k
        where target.permissions->k='true' and requested_grants->k='true'))) then
   requested_grants:=requested_grants||jsonb_build_object('stockViewConfigured',true,
      'stockWholesalePrice',target.permissions->'stockWholesalePrice',
      'stockRetailPrice',target.permissions->'stockRetailPrice');
  end if;
  field_prices:='{}'::jsonb;
  if requested_grants @> '{"stockViewConfigured":true}' then
   if exists(select from unnest(array['stockWholesalePrice','stockRetailPrice']) k
      where jsonb_typeof(requested_grants->k) is distinct from 'boolean') then
    raise exception 'اختر صلاحية عرض كل من سعر الجملة وسعر المفرد.' using errcode='22023';
   end if;
   field_prices:=jsonb_build_object('stockViewConfigured',true,'stock',true,'stockCost',false,
    'stockWholesalePrice',requested_grants->'stockWholesalePrice','stockRetailPrice',requested_grants->'stockRetailPrice');
  end if;
  if role_name='installer' then
   scope:=jsonb_set(coalesce(scope,current_profile->'warehouse'),'{transferDirections}',
     '{"fromPrimary":false,"toPrimary":false,"other":false}');
  end if;
$new$||anchor);
 src:=replace(src,$old$scope_changed:=visible_scope is distinct from current_profile->'warehouse';$old$,
  $new$scope_changed:=visible_scope is distinct from current_profile->'warehouse'
      or (role_name='installer' and field_prices<>'{}'::jsonb and before_scope.user_id is null);$new$);
 src:=replace(src,$old$when 'installer' then jsonb_build_object('installations'$old$,
  $new$when 'installer' then field_prices||jsonb_build_object('installations'$new$);
 src:=replace(src,$old$when 'warehouse' then jsonb_build_object('warehouse'$old$,
  $new$when 'warehouse' then field_prices||jsonb_build_object('warehouse'$new$);
 execute src;
end
$staff_scope$;

-- Apply the same assignment boundary to the sales picker, calendar, and
-- transaction itself, including sales saved without a scheduled date.
do $engineer_scope$
declare
 f regprocedure;
 src text;
 anchor text;
begin
 f:='solar_private.staff_directory()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'af29c2addd512fe2c7c1f922fcc650bd' then
  raise exception 'Unexpected sales directory';
 end if;
 src:=pg_get_functiondef(f);
 execute replace(src,$old$x.user_type='installer' and (p.permissions$old$,
   $new$x.user_type='installer' and
    (not (p.permissions ? 'installerIds') or (p.permissions->'installerIds') ? x.id::text)
    and (p.permissions$new$);

 f:='solar_private.installation_schedule(date,date,uuid,bigint)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'325a76fc3aac08135f0fdac33d89f3ee' then
  raise exception 'Unexpected installation calendar';
 end if;
 src:=pg_get_functiondef(f);
 src:=replace(src,'excluded public.transactions;begin','excluded public.transactions;allowed uuid[];begin');
 anchor:=' if exclude_invoice_id is not null then';
 if strpos(src,anchor)=0 then raise exception 'Missing schedule permission branch';end if;
 src:=replace(src,anchor,$new$ if not p.is_admin and p.user_type<>'installer' and p.permissions ? 'installerIds' then
  allowed:=array(select e.id from public.profiles e where e.active and e.user_type='installer'
   and (p.permissions->'installerIds') ? e.id::text);
  if installer_id is not null and not installer_id=any(allowed) then
   raise exception 'المهندس غير متاح ضمن فريق التنصيب المسموح لهذا الحساب.' using errcode='42501';
  end if;
 end if;
$new$||anchor);
 src:=replace(src,$old$e.user_type='installer' and(p.user_type<>'installer'$old$,
   $new$e.user_type='installer' and (allowed is null or e.id=any(allowed)) and(p.user_type<>'installer'$new$);
 -- Both the open backlog and all scheduled slots (even anonymous busy
 -- slots) must be filtered. A request without a selected engineer also
 -- uses this boundary.
 anchor:='(installer_id is null or t.installer_id=installer_id)';
 if length(src)-length(replace(src,anchor,''))<>2*length(anchor) then
  raise exception 'Unexpected installation schedule collections';
 end if;
 execute replace(src,anchor,'(allowed is null or t.installer_id=any(allowed)) and '||anchor);

 f:='solar_private.installation_booking_guard()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'1aad938b99f2fa51c213309990162dfd' then
  raise exception 'Unexpected booking guard';
 end if;
 src:=pg_get_functiondef(f);
 anchor:=' if (new.install_date is null)<>(new.install_time is null) then';
 if strpos(src,anchor)=0 then raise exception 'Missing booking validation';end if;
 -- Preserve historical assignments when editing unrelated fields. Any
 -- change to the engineer or date is a new booking, checked under the same
 -- transaction lock used by the account wizard and invoice writer.
 src:=replace(src,' perform pg_advisory_xact_lock(7311,1);','');
 execute replace(src,anchor,$new$ perform pg_advisory_xact_lock(7311,1);
 if exists(select from public.profiles p where p.id=coalesce(auth.uid(),new.created_by)
    and not p.is_admin and p.permissions ? 'installerIds'
    and not exists(select from public.profiles e where e.id=new.installer_id and e.active
      and e.user_type='installer' and (p.permissions->'installerIds') ? e.id::text)) then
  raise exception 'اختر مهندسًا من فريق التنصيب المسموح لهذا الحساب.' using errcode='42501';
 end if;
$new$||anchor);
end
$engineer_scope$;
-- Engineer inventory is read-only. Keep warehouse_access_allowed unchanged:
-- it authorizes stock movements, receipts and dispatches in other workflows.
create or replace function solar_private.installer_stock_warehouses(person public.profiles)
returns bigint[] language sql stable set search_path='' as $$
 select array(
  select w.id from solar_private.warehouse_access a
  join solar_private.warehouses w on w.active and (a.all_warehouses or w.id=any(a.warehouse_ids))
  where person.active and person.user_type='installer' and a.user_id=person.id
    and person.permissions @> '{"stockViewConfigured":true,"stock":true}'
  order by w.is_primary desc,w.id
 )
$$;
revoke all on function solar_private.installer_stock_warehouses(public.profiles) from public,anon,authenticated;

create or replace function solar_private.installer_stock(person public.profiles,action text,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 ids bigint[]:=solar_private.installer_stock_warehouses(person);
 location bigint;
 rights jsonb:=solar_private.stock_price_permissions(person);
 result jsonb;
 items jsonb;
begin
 if person.id is distinct from auth.uid() or cardinality(ids)=0 or action is null
    or action not in('context','catalog','stock') or payload->'adminSalePrices'='true'::jsonb then
  raise exception 'لا تملك صلاحية هذه العملية في المخزون' using errcode='42501';
 end if;
 location:=nullif(payload->>'warehouseId','')::bigint;
 if location is not null and not(location=any(ids)) then
  raise exception 'لا تملك صلاحية هذا المخزن' using errcode='42501';
 end if;
 result:=jsonb_build_object(
  'warehouses',(select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'code',w.code,
    'primary',w.is_primary,'active',w.active) order by w.is_primary desc,w.id)
    from solar_private.warehouses w where w.id=any(ids)),
  'products','[]'::jsonb,'showCost',false,'canManage',false,'canAdjust',false,
  'canTransfer',false,'canPrepareTransfers',false,'pricePermissions',rights);
 if action='context' then return result;end if;

 -- All response formats are built from the same explicit warehouse scope.
 -- No cost or reservation details, even when an invoice picker was requested.
 if location is not null then ids:=array[location];end if;
 with totals as (
  select s.product_id,sum(s.qty) qty from solar_private.warehouse_stocks s
  where s.warehouse_id=any(ids) group by s.product_id
 )
 select coalesce(jsonb_agg(
  jsonb_build_object('id',p.id,'code',p.code,'name',p.name,'brand_id',p.brand_id,
    'brand',b.name,'category',p.category,'qty',t.qty)||
  case when action='stock' then
   solar_private.stock_price_fields(p,rights)-array['wholesalePriceSource','retailPriceSource']
  else '{}'::jsonb end order by p.name,p.id),'[]'::jsonb) into items
 from totals t join public.products p on p.id=t.product_id left join public.brands b on b.id=p.brand_id;
 if action='catalog' then return items;end if;
 if payload->'byWarehouse'='true'::jsonb then
  result:=result||jsonb_build_object('warehouseBalances',(
   select coalesce(jsonb_agg(jsonb_build_object('warehouseId',s.warehouse_id,'productId',s.product_id,'qty',s.qty)
     order by s.warehouse_id,s.product_id),'[]'::jsonb)
   from solar_private.warehouse_stocks s where s.warehouse_id=any(ids) and s.qty<>0));
 end if;
 return result||jsonb_build_object('products',items);
end $$;
revoke all on function solar_private.installer_stock(public.profiles,text,jsonb) from public,anon,authenticated;

do $stock$
declare
 f regprocedure;
 src text;
 anchor text;
begin
 -- Visibility affects the balance screen and search only. Fixed roles and
 -- field personnel can never opt into company cost by choosing a stock price.
 f:='solar_private.stock_price_permissions(public.profiles)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ if p.active is true and p.user_type not in ('installer','warehouse') then$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'4f5fa93cbd4c9d32594daed5735fd732' or strpos(src,anchor)=0 then
  raise exception 'Unexpected stock price permissions';
 end if;
 execute replace(src,anchor,$new$ if p.active is true and grants @> '{"stockViewConfigured":true,"stock":true}'
    and (p.user_type in ('warehouse','installer') or
     (not p.is_admin and solar_private.any_feature(grants,'wholesaleRep','retailRep','salesOffice'))) then
  wholesale:=grants @> '{"stockWholesalePrice":true}';
  retail:=grants @> '{"stockRetailPrice":true}';
 elsif p.active is true and p.user_type not in ('installer','warehouse') then$new$);

 -- The internal catalog also supplies the wholesale invoice calculator.
 -- Never substitute the selected balance channel for the actual sale basis.
 f:='solar_private.inventory_catalog(bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$      when p.permissions @> '{"retailRep":true}' or$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'afdbcf1c0f8fe6d5df864ae9f45fee76' or strpos(src,anchor)=0 then
  raise exception 'Unexpected inventory catalog';
 end if;
 execute replace(src,anchor,$new$      when solar_private.any_feature(p.permissions,'wholesaleRep','salesOffice')
       then solar_private.personal_product_price(m.id)
$new$||anchor);

 f:='solar_private.inventory(text,uuid,jsonb)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ select * into person from public.profiles where id=auth.uid() and active and user_type<>'installer';$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'37b976ea1d87701ac23649ecbb8d4601' or strpos(src,anchor)=0 then
  raise exception 'Unexpected inventory entry point';
 end if;
 src:=replace(src,anchor,$new$ select * into person from public.profiles where id=auth.uid() and active;
 if person.user_type='installer' then
  return solar_private.installer_stock(person,action,payload);
 end if;$new$);
 anchor:=$old$ if action='stock' and solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer') then$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing balance price scope';end if;
 src:=replace(src,anchor,$new$ if person.permissions @> '{"stockViewConfigured":true}' and
    solar_private.any_feature(person.permissions,'wholesaleRep','retailRep','salesOffice') then
  if action='catalog' then
   return (select coalesce(jsonb_agg(item-array['cost','bookCost','cost_basis','companyQty','personalPriceBasis']
      order by n),'[]'::jsonb)
    from jsonb_array_elements(solar_private.inventory_catalog(nullif(payload->>'warehouseId','')::bigint))
     with ordinality as products(item,n));
  elsif action='stock' then
   if coalesce(jsonb_typeof(payload),'object')<>'object' then
    raise exception 'طلب أرصدة المخزون غير صحيح' using errcode='22023';
   end if;
   if payload->'inventoryMaterialPrices'='true'::jsonb or not coalesce(
     payload->>'invoiceKind' in('sale','system') and solar_private.any_feature(person.permissions,payload->>'invoiceKind'),false) then
    payload:=coalesce(payload,'{}'::jsonb)||'{"balancePrices":true}'::jsonb;
   end if;
  end if;
 end if;
$new$||anchor);
 anchor:=$old$  rights:=solar_private.stock_price_permissions(person);$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing invoice basis scope';end if;
 execute replace(src,anchor,anchor||$new$
  if action='stock' and payload->>'invoiceKind'='system'
     and person.permissions @> '{"salesOffice":true,"stockViewConfigured":true,"system":true}'
     and payload->'balancePrices' is distinct from 'true'::jsonb then
   result:=jsonb_set(result,'{products}',(select coalesce(jsonb_agg(
    item||jsonb_build_object('cost',solar_private.system_product_price((item->>'id')::bigint))
    order by n),'[]'::jsonb)
    from jsonb_array_elements(result->'products') with ordinality as products(item,n)));
  end if;$new$);

 f:='solar_private.quick_search(text,text)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ stock_allowed:=p.user_type<>'installer' and($old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'763e19ffdcf90b43f65b69eeda0e5389' or strpos(src,anchor)=0 then
  raise exception 'Unexpected quick search';
 end if;
 execute replace(src,anchor,$new$ stock_allowed:=(p.user_type='installer' and cardinality(solar_private.installer_stock_warehouses(p))>0)
   or p.user_type<>'installer' and($new$);

 f:='solar_private.quick_material_results(public.profiles,text,integer)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ viewer boolean:=solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer');$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'86d858672e150377da8496d8d3e6dc47' or strpos(src,anchor)=0 then
  raise exception 'Unexpected quick material result';
 end if;
 src:=replace(src,anchor,$new$ viewer boolean:=person.user_type='installer' or solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer');
 installer_ids bigint[]:=case when person.user_type='installer' then solar_private.installer_stock_warehouses(person) end;$new$);
 src:=replace(src,' legacy boolean:=not (person.permissions',' legacy boolean:=not viewer and not (person.permissions');
 src:=replace(src,'    when person.is_admin and m.prices','    when person.is_admin and not viewer and m.prices');
 anchor:=$old$from solar_private.warehouses w where solar_private.warehouse_access_allowed(person.id,w.id)$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing search warehouse scope';end if;
 execute replace(src,anchor,$new$from solar_private.warehouses w where case when person.user_type='installer'
    then w.id=any(installer_ids) else solar_private.warehouse_access_allowed(person.id,w.id) end$new$);

 -- Both the sender and the inbox honor current price choices after a role
 -- change. Operational notifications retain their existing checks.
 f:='solar_private.material_notice_recipient_allowed(uuid,text,bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$p.id=recipient and p.active and p.user_type<>'installer'and
 case$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'b36bf7d6e96fd45c9c9ff4cf5a243887' or strpos(src,anchor)=0 then
  raise exception 'Unexpected material notice recipients';
 end if;
 execute replace(src,anchor,$new$p.id=recipient and p.active and
 case
  when notice_event in('wholesale_prices_updated','system_prices_updated')
   and p.permissions @> '{"stockViewConfigured":true}' then
   (p.user_type<>'installer' or cardinality(solar_private.installer_stock_warehouses(p))>0) and
   solar_private.stock_price_permissions(p) @> jsonb_build_object(
    case when notice_event='wholesale_prices_updated' then 'wholesale' else 'retail' end,true)
  when p.user_type='installer' then false$new$);

 f:='solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ select coalesce(p.active and case$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'26d9be263c7e2f33ba68c337d47c90c4' or strpos(src,anchor)=0 then
  raise exception 'Unexpected notification feature scope';
 end if;
 execute replace(src,anchor,anchor||$new$
  when notice_event in('wholesale_prices_updated','system_prices_updated')
     and p.permissions @> '{"stockViewConfigured":true}' then
   p.permissions @> jsonb_build_object('stock',true,
    case when notice_event='wholesale_prices_updated' then 'stockWholesalePrice' else 'stockRetailPrice' end,true)$new$);
end
$stock$;
-- A system seller reviews the job for the current operational owner, not
-- the invoice author, profit beneficiary, or other sellers on the same team.
-- Keep the existing account permissions and receipt history intact.
create or replace function solar_private.installation_review_allowed(person uuid,engineer uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select from public.profiles p
  where p.id=person and p.active and p.user_type not in ('installer','warehouse')
   and (p.is_admin or (
    solar_private.any_feature(p.permissions,'system','installations')
    and (not (p.permissions ? 'installerIds') or (p.permissions->'installerIds') ? engineer::text)
    and (
     -- Historical supervisors retain their unscheduled, unassigned files.
     (p.permissions @> '{"installations":true}' and not (p.permissions ? 'installerIds'))
     or exists(select from public.profiles e where e.id=engineer and e.active and e.user_type='installer')
    )
   ))
 )
$$;
revoke all on function solar_private.installation_review_allowed(uuid,uuid) from public,anon,authenticated;

do $review$
declare
 f regprocedure;
 src text;
 anchor text;
begin
 f:='solar_private.installation_jobs()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'0561aa271996b3d5ec77ed99a3dafba9' then
  raise exception 'Unexpected installation queue';
 end if;
 src:=pg_get_functiondef(f);
 src:=replace(src,'declare p public.profiles; result jsonb;',
   'declare p public.profiles; result jsonb; supervisor boolean; show_cost boolean;');
 src:=replace(src,$old$'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer'$old$,
    $new$'wholesaleRep','wholesaleViewer','retailViewer'$new$);
 src:=replace(src,' select coalesce(jsonb_agg(jsonb_build_object(',
  $new$ supervisor:=p.user_type<>'installer' and (p.is_admin or p.permissions @> '{"installations":true}');
 show_cost:=p.is_admin or solar_private.stock_price_permissions(p) @> '{"cost":true}' or
   (supervisor and not (p.permissions ? 'stockCost') and not (p.permissions @> '{"profitUsesWholesalePrice":true}'));
 select coalesce(jsonb_agg(jsonb_build_object($new$);
 src:=replace(src,'solar_private.installation_reviewer_enabled(manager.id)',
   'solar_private.installation_review_allowed(manager.id,t.installer_id)');
 anchor:=$old$ (case when p.user_type='installer' then t.installer_id=p.id else p.is_admin or coalesce(custody.owner_id,t.created_by)=p.id end);$old$;
 if strpos(src,anchor)=0 then raise exception 'Installation owner filter missing';end if;
 src:=replace(src,anchor,$new$ (case when p.user_type='installer' then t.installer_id=p.id else p.is_admin or
    (coalesce(custody.owner_id,t.created_by)=p.id and solar_private.installation_review_allowed(p.id,t.installer_id)) end);$new$);
 -- The row predicate above leaves only admins, the eligible owner, and the
 -- assigned engineer. The engineer gets no financial projection.
 src:=replace(src,'solar_private.can_close_installation(coalesce(custody.owner_id,t.created_by))',
    $new$(p.user_type<>'installer')$new$);
 src:=replace(src,$old$'canManage',(p.user_type<>'installer'),$old$,
    $new$'canManage',(p.user_type<>'installer'),'canReopen',supervisor,'canClearExpenses',supervisor,$new$);
 src:=replace(src,$old$and (t.installation_status='completed' or (t.installer_id is null and t.installation_status in ('pending','in_progress')))$old$,
   $new$and ((t.installation_status='completed' and
       (supervisor or (nullif(t.installation_report->>'submittedAt','') is not null and
        t.installation_report->>'submittedBy'=t.installer_id::text)))
      or (supervisor and t.installer_id is null and t.installation_status in ('pending','in_progress')))$new$);
 src:=replace(src,$old$'canReturnReport',(p.user_type<>'installer')$old$,
   $new$'canReturnReport',(p.user_type<>'installer') and (supervisor or t.warehouse_status='ready')$new$);
 -- The new right to approve expenses is independent of the right to see
 -- costs. A historical receipt with no captured personal prices must not
 -- expose the company's margin through the new review screen.
 src:=replace(src,'solar_private.sale_financial_projection(t,p.id)',
   $new$case when show_cost then solar_private.sale_financial_projection(t,p.id)
     when solar_private.personal_receipt_priced(t.id) then
      -- A captured automatic price still earns the seller's booked margin.
      -- Omit the cost whenever any line fell back to company pricing,
      -- including on a handoff to a reviewer without a personal price role.
      jsonb_build_object('personalPriceBasis',true,
       'cost',case when not exists(select from public.transaction_items i where i.transaction_id=t.id
          and not solar_private.personal_line_has_price(t.id,i.product_id))
        then solar_private.personal_material_cost(t.id,t.cost) end,
       'profit',solar_private.receipt_profit_on_basis(t,true))
     else '{}'::jsonb end$new$);
 execute src;

 f:='solar_private.installation_action(bigint,bigint,text,jsonb)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'975e952d1cd0595b7169032407e1abb2' then
  raise exception 'Unexpected installation action';
 end if;
 src:=pg_get_functiondef(f);
 anchor:=$old$  if not (solar_private.can_close_installation(solar_private.receipt_responsible(j.id,j.created_by))) or action not in ('close','reopen','clear_expenses','return_report') then raise exception 'Not permitted' using errcode='42501'; end if;$old$;
 if strpos(src,anchor)=0 then raise exception 'Installation action authority missing';end if;
 execute replace(src,anchor,$new$  if action is null or action not in ('close','reopen','clear_expenses','return_report') or
     not p.is_admin and (
      solar_private.receipt_responsible(j.id,j.created_by) is distinct from p.id or
      not solar_private.installation_review_allowed(p.id,j.installer_id) or
      (action in ('reopen','clear_expenses') and not (p.permissions @> '{"installations":true}'))
     ) then raise exception 'لا تملك صلاحية تنفيذ هذا الإجراء على ملف التنصيب.' using errcode='42501';end if;
  if not p.is_admin and not (p.permissions @> '{"installations":true}') then
   if j.warehouse_status is distinct from 'ready' then
    raise exception 'يجب تجهيز المواد قبل مراجعة تقرير التنصيب.' using errcode='PT409';end if;
   if action='close' and (j.installation_status is distinct from 'completed'
       or nullif(j.installation_report->>'submittedAt','') is null
       or j.installation_report->>'submittedBy' is distinct from j.installer_id::text) then
    raise exception 'بانتظار تقرير المهندس المكلّف قبل اعتماد المصاريف وإغلاق الملف.' using errcode='PT409';end if;
  end if;$new$);

 -- A sales-only reviewer can approve expenses through the workflow only.
 -- Editing an invoice does not acquire the pre-existing supervisor override.
 f:='solar_private.invoice_save(uuid,jsonb)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'d5d0330f6ce918866fa6b4f14278fdbc' then
  raise exception 'Unexpected invoice expense guard';
 end if;
 src:=pg_get_functiondef(f);
 anchor:='if expense_change and not coalesce(solar_private.can_close_installation(solar_private.receipt_responsible(before_row.id,before_row.created_by)),false)';
 if strpos(src,anchor)=0 then raise exception 'Missing expense approval';end if;
 execute replace(src,anchor,$new$if expense_change and not (
    coalesce(solar_private.can_close_installation(solar_private.receipt_responsible(before_row.id,before_row.created_by)),false)
    and solar_private.installation_review_allowed(auth.uid(),before_row.installer_id))$new$);

 -- The same decision drives dispatch, inbox visibility and push delivery.
 -- For a transfer outside the new owner's team, route the review to admins.
 f:='solar_private.installation_request_review(public.transactions,text)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'c3f24ad5fc43c606d1c894219130c1d4' then
  raise exception 'Unexpected review dispatcher';
 end if;
 execute replace(pg_get_functiondef(f),'solar_private.installation_reviewer_enabled(owner)',
  'solar_private.installation_review_allowed(owner,job.installer_id)');
 f:='solar_private.field_review_notice_allowed(uuid,bigint)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'f941de713c651ab26804c2df1bef7110' then
  raise exception 'Unexpected review notification visibility';
 end if;
 execute replace(pg_get_functiondef(f),'solar_private.installation_reviewer_enabled(coalesce(h.owner_id,t.created_by))',
  'solar_private.installation_review_allowed(coalesce(h.owner_id,t.created_by),t.installer_id)');
 f:='solar_private.installation_update_notice(uuid,public.transactions)'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'4ef078f093da35263c03cdf92674ce30' then
  raise exception 'Unexpected progress notification';
 end if;
 execute replace(pg_get_functiondef(f),' heading:=case invoice.installation_status',
  $new$ if recipient is distinct from invoice.installer_id and
    not solar_private.installation_review_allowed(recipient,invoice.installer_id) then return;end if;
 heading:=case invoice.installation_status$new$);
end
$review$;
-- One announcement for each new production version. The server polls the
-- same public version file as the app. There is no client-callable sender.
create table solar_private.app_release_log (
 version text primary key,
 published_at timestamptz not null default now(),
 features jsonb not null,
 recipients integer not null default 0,
 devices integer not null default 0
);
create table solar_private.app_release_check (
 singleton boolean primary key default true check(singleton),
 version text not null,
 last_request bigint,
 requested_at timestamptz,
 checked_at timestamptz
);
insert into solar_private.app_release_check(version) values('4.1.55');
revoke all on solar_private.app_release_log,solar_private.app_release_check from public,anon,authenticated;

create function solar_private.publish_app_release(manifest jsonb)
returns boolean language plpgsql security definer set search_path='' as $release$
declare
 v text:=manifest->>'version';
 notes jsonb:=manifest#>'{releaseNotes,features}';
 previous text;
 message text;
 audience integer;
 endpoints integer;
begin
 if v is null or v !~ '^(0|[1-9][0-9]{0,5})[.](0|[1-9][0-9]{0,5})[.](0|[1-9][0-9]{0,5})$'
  or manifest#>>'{releaseNotes,version}' is distinct from v
  or jsonb_typeof(notes) is distinct from 'array' then return false;end if;
 if jsonb_array_length(notes) not between 1 and 8 or exists(
  select from jsonb_array_elements(notes) f
  where jsonb_typeof(f)<>'string' or length(trim(f#>>'{}')) not between 5 and 200
    or (f#>>'{}') ~ '[[:cntrl:]<>]' or (f#>>'{}') ~* '(https?://|www[.])'
 ) then return false;end if;
 select version into strict previous from solar_private.app_release_check where singleton for update;
 if string_to_array(v,'.')::integer[]<=string_to_array(previous,'.')::integer[] then return false;end if;
 select string_agg('• '||trim(content),chr(10) order by n) into message
 from jsonb_array_elements_text(notes) with ordinality as f(content,n);
 if length(message)>650 then return false;end if;
 insert into solar_private.app_release_log(version,features) values (v,notes) on conflict do nothing;
 if not found then return false;end if;
 with notices as (
  insert into public.solar_notifications(user_id,event,title,body)
   select id,'admin_message','تحديث عبدالرحمن سولار '||v,message from public.profiles where active
   returning id,user_id
 ), deliveries as (
  insert into solar_private.push_deliveries(notification_id,endpoint)
   select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id
   returning notification_id
 )
 select (select count(*) from notices),(select count(*) from deliveries) into audience,endpoints;
 update solar_private.app_release_log set recipients=audience,devices=endpoints where version=v;
 update solar_private.app_release_check set version=v where singleton;
 if endpoints>0 then perform solar_private.wake_push();end if;
 return true;
end
$release$;
revoke all on function solar_private.publish_app_release(jsonb) from public,anon,authenticated;

-- The fetch runs after commit via pg_net. A missing response expires and
-- is retried on the next check. Invalid responses never advance the version.
create function solar_private.check_app_release()
returns void language plpgsql security definer set search_path='' as $check$
declare
 state solar_private.app_release_check;
 reply record;
 data jsonb;
 req bigint;
begin
 select * into state from solar_private.app_release_check where singleton for update skip locked;
 if not found then return;end if;
 if state.last_request is not null then
  select * into reply from net._http_response where id=state.last_request;
  if not found then
   if state.requested_at>now()-interval '5 minutes' then return;end if;
  elsif reply.status_code=200 and not coalesce(reply.timed_out,false) and reply.error_msg is null
    and lower(trim(split_part(coalesce(reply.content_type,reply.headers->>'content-type',''),';',1)))='application/json'
    and octet_length(reply.content) between 2 and 16000 then
   begin
    data:=reply.content::jsonb;
   exception when data_exception then
    data:=null;
   end;
   if data is not null then perform solar_private.publish_app_release(data);end if;
  end if;
  update solar_private.app_release_check set last_request=null,checked_at=now() where singleton;
 end if;
 if state.requested_at is null or state.requested_at<=now()-interval '5 minutes' then
  req:=net.http_get(url:='https://solar-abdulrahman.vercel.app/version.json',
    params:=jsonb_build_object('check',extract(epoch from now())::bigint::text),
    headers:='{"Accept":"application/json","Cache-Control":"no-cache"}'::jsonb,timeout_milliseconds:=10000);
  update solar_private.app_release_check set last_request=req,requested_at=now() where singleton;
 end if;
end
$check$;
revoke all on function solar_private.check_app_release() from public,anon,authenticated;
select cron.schedule('solar-production-release-announcements','* * * * *','select solar_private.check_app_release()');
