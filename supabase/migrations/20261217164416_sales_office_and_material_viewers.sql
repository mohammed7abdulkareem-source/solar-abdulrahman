-- Preserve office identities, the staff wizard and its grants. No existing
-- profile, warehouse assignment, price or receipt is rewritten on upgrade.
do $patch$
declare
 f regprocedure;
 source text;
 anchor text;
begin
 f:='solar_private.enforce_own_user_scope()'::regprocedure;
 if (select md5(prosrc) from pg_proc where oid=f)<>'5f57e15ba751c636b3532530ca462b4e' then
  raise exception 'Unexpected account permission trigger';
 end if;
 execute $trigger$
 create or replace function solar_private.enforce_own_user_scope()
 returns trigger language plpgsql set search_path='' as $fn$
 declare
  roles constant text[]:=array['wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer'];
  selected_role text;
  selected_count integer;
  sells_wholesale boolean;
  sells_retail boolean;
 begin
  if exists(select from unnest(roles||array['stockCost','stockWholesalePrice','stockRetailPrice']) k
            where new.permissions ? k and jsonb_typeof(new.permissions->k) is distinct from 'boolean') then
   raise exception 'قيمة صلاحية الحساب أو سعر المخزون غير صحيحة.' using errcode='22023';
  end if;
  select min(k),count(*) into selected_role,selected_count
  from unnest(roles) k where new.permissions->k='true'::jsonb;
  if selected_count>0 then
   if new.is_admin or new.user_type<>'admin_staff' or selected_count<>1 then
    raise exception 'اختر صفة واحدة للحساب.' using errcode='22023';
   end if;
   sells_wholesale:=selected_role in ('wholesaleRep','salesOffice');
   sells_retail:=selected_role in ('retailRep','salesOffice');
   -- Derive each capability from the role, never from a previous role or
   -- the editable permission switches. Keep the two legacy rep keys stable.
   new.permissions:=jsonb_build_object(
    'wholesaleRep',selected_role='wholesaleRep','retailRep',selected_role='retailRep',
    'sale',sells_wholesale,'system',sells_retail,
    'stock',true,'stockCost',false,'profitUsesWholesalePrice',true,
    'stockWholesalePrice',sells_wholesale or selected_role='wholesaleViewer',
    'stockRetailPrice',sells_retail or selected_role='retailViewer',
    'salesHistory',sells_wholesale or sells_retail,'customerCreate',sells_wholesale or sells_retail,
    'salesDeleteOwn',false,'installations',false,'tahseel',false,'warranty',false,'layoutCustomize',false);
   if selected_role not in ('wholesaleRep','retailRep') then
    new.permissions:=new.permissions||jsonb_build_object(selected_role,true);
   end if;
  elsif not new.is_admin and new.permissions @> '{"profitUsesWholesalePrice":true,"stockCost":true}' then
   new.permissions:=new.permissions||'{"stockCost":false}'::jsonb;
  end if;
  if not new.is_admin and new.user_type not in('installer','warehouse') then
   new.permissions:=(coalesce(new.permissions,'{}'::jsonb)-'all')||jsonb_build_object(
    'ownCustomers',true,'ownSales',true,'ownPayments',true,'ownProfit',true,
    'installations',coalesce(new.permissions->>'installations','false')='true' or coalesce(new.permissions->>'installationsAll','false')='true',
    'salesDeleteOwn',coalesce(new.permissions->>'salesDeleteOwn','false')='true' or coalesce(new.permissions->>'salesDeleteAll','false')='true',
    'installationsAll',false,'salesDeleteAll',false);
  end if;
  return new;
 end
 $fn$
 $trigger$;

 f:='public.solar_admin_user_wizard(uuid,text,uuid,jsonb)'::regprocedure;
 source:=pg_get_functiondef(f);
 anchor:=$old$  if role_name='user' then
   if target.user_type='admin_staff' and not target.is_admin then
    if not (requested_grants ?| array['wholesaleRep','retailRep']) then$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'60f35d3a06e0e148b6a7e559343bcfd2' or strpos(source,anchor)=0 then
  raise exception 'Unexpected staff wizard';
 end if;
 source:=replace(source,anchor,$new$  -- The old editor only understands the two representative flags. A
  -- status edit from it must not promote a price viewer to a seller.
  -- Switching a new role requires a form that declares all five choices.
  if solar_private.any_feature(target.permissions,'salesOffice','wholesaleViewer','retailViewer')
     and not (requested_grants ?& array['wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer']) then
   if role_name<>'user' or exists(
     select from unnest(array['wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer']) k
     where requested_grants ? k and (requested_grants->k) is distinct from coalesce(target.permissions->k,'false'::jsonb)
   ) then
    raise exception 'حدّث البرنامج وأعد فتح الحساب قبل تغيير صفته.' using errcode='PT409';
   end if;
   requested_grants:=target.permissions;
  end if;
  if role_name='user' then
   if target.user_type='admin_staff' and not target.is_admin then
    if not (requested_grants ?| array['wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer']) then$new$);
 anchor:=$old$   if requested_grants @> '{"wholesaleRep":true}' or requested_grants @> '{"retailRep":true}' then$old$;
 if strpos(source,anchor)=0 then raise exception 'Unexpected transfer permission branch';end if;
 execute replace(source,anchor,$new$   if solar_private.any_feature(requested_grants,'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer') then$new$);

 -- Keep all fixed accounts out of both the list of editable pricing bases
 -- and its validated change set, before recording an administrative edit.
 foreach f in array array['solar_private.profit_basis_user_state()'::regprocedure,
                         'solar_private.profit_basis_users(text,uuid,jsonb)'::regprocedure] loop
  source:=pg_get_functiondef(f);
  anchor:=$old$and not solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')$old$;
  if (select md5(prosrc) from pg_proc where oid=f) not in
    ('408a4b2913984f6c4170e2224f4112d6','d33606f94eea98eed6c29d5c689a788d') or strpos(source,anchor)=0 then
   raise exception 'Unexpected profit basis function %',f;
  end if;
  execute replace(source,anchor,$new$and not solar_private.any_feature(p.permissions,'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer')$new$);
 end loop;
end
$patch$;
-- The price-only roles can read the assigned materials without inheriting
-- invoice, transfer, valuation or approval capabilities from the stock page.
do $scope$
declare
 f regprocedure; src text; anchor text;
begin
 f:='solar_private.inventory(text,uuid,jsonb)'::regprocedure;
 src:=pg_get_functiondef(f);
 if (select md5(prosrc) from pg_proc where oid=f)<>'d2141c791bda9f0851f2ea53b433ca5f' then
  raise exception 'Unexpected inventory function';
 end if;
 anchor:=$old$ if solar_private.any_feature(person.permissions,'wholesaleRep','retailRep') and
    action not in ('catalog','context','stock') then
  raise exception 'تقتصر صلاحية المندوب في المخزون على عرض الأرصدة.' using errcode='42501';
 end if;$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing stock permission check';end if;
 src:=replace(src,anchor,$new$ if solar_private.any_feature(person.permissions,'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer')
    and (action is null or action not in ('catalog','context','stock')) then
  raise exception 'تقتصر صلاحية هذا الحساب في المخزون على عرض الأرصدة.' using errcode='42501';
 end if;
 if action='stock' and solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer') then
  -- Even a legacy picker or a caller requesting an invoice gets exactly
  -- the authorized unit price, never a different channel or a cost field.
  payload:=coalesce(payload,'{}'::jsonb)||'{"balancePrices":true}'::jsonb;
 end if;$new$);
 anchor:=$old$  dirs:=case when person.is_admin and person.user_type<>'warehouse' then$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing stock metadata';end if;
 src:=replace(src,anchor,$new$  if solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer') then
   if result ? 'warehouseBalances' then
    result:=jsonb_set(result,'{warehouseBalances}',(select coalesce(
     jsonb_agg(w-array['reservedQty','bookQty'] order by n),'[]'::jsonb)
     from jsonb_array_elements(result->'warehouseBalances') with ordinality as balances(w,n)));
   end if;
   return result||jsonb_build_object('showCost',false,'canManage',false,'canAdjust',false,'canTransfer',false,'canPrepareTransfers',false);
  end if;
$new$||anchor);
 anchor:=$old$'qty',item->'qty','reservedQty',item->'reservedQty','bookQty',item->'bookQty')$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing stock quantity projection';end if;
 src:=replace(src,anchor,$new$'qty',item->'qty')
      ||case when solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer') then '{}'::jsonb
        else jsonb_build_object('reservedQty',item->'reservedQty','bookQty',item->'bookQty') end$new$);
 src:=replace(src,'||solar_private.stock_price_fields(p,rights) order by position',
  $new$||case when solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer') then
         solar_private.stock_price_fields(p,rights)-array['wholesalePriceSource','retailPriceSource']
        else solar_private.stock_price_fields(p,rights) end order by position$new$);
 anchor:=$old$       when p.permissions @> '{"retailRep":true}' then 'retail' end$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing warehouse access role';end if;
 src:=replace(src,anchor,$new$       when p.permissions @> '{"retailRep":true}' then 'retail'
       when p.permissions @> '{"salesOffice":true}' then 'salesOffice'
       when p.permissions @> '{"wholesaleViewer":true}' then 'wholesaleViewer'
       when p.permissions @> '{"retailViewer":true}' then 'retailViewer' end$new$);
 anchor:=$old$solar_private.any_feature(target.permissions,'wholesaleRep','retailRep')$old$;
 if strpos(src,anchor)=0 then raise exception 'Missing warehouse transfer check';end if;
 src:=replace(src,anchor,$new$solar_private.any_feature(target.permissions,'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer')$new$);
 execute replace(src,'لا يملك مندوب المبيعات صلاحية النقل بين المخازن.','لا يتيح نوع هذا الحساب النقل بين المخازن.');

 -- The generic catalogue is used on startup. Omit all financial metadata
 -- for viewers. The scoped price projection above and quick search use the
 -- same authoritative prices and live cost fallback.
 f:='solar_private.inventory_catalog(bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$case when p.user_type='warehouse' then '{}'::jsonb when (select solar_private.viewer_uses_personal_prices())$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'d119797fd454a55541fe4cfd378040ee' or strpos(src,anchor)=0 then
  raise exception 'Unexpected inventory catalogue';
 end if;
 src:=replace(src,$old$'category',m.category,$old$,$new$'category',m.category)||
 case when solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer') then '{}'::jsonb else jsonb_build_object($new$);
 src:=replace(src,$old$),'qty',coalesce((select sum(s.qty)$old$,$new$)) end||
 jsonb_build_object('qty',coalesce((select sum(s.qty)$new$);
 execute replace(src,anchor,$new$case when p.user_type='warehouse' or solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer')
      then '{}'::jsonb when (select solar_private.viewer_uses_personal_prices())$new$);

 -- The search also returns a quantity per warehouse. For read-only
 -- accounts return availability without disclosing transfer reservations.
 f:='solar_private.quick_material_results(public.profiles,text,integer)'::regprocedure;
 src:=pg_get_functiondef(f);
 if (select md5(prosrc) from pg_proc where oid=f)<>'c2d9f7138feda2d9b518d9a1c0f65630' then
  raise exception 'Unexpected material search';
 end if;
 src:=replace(src,'|| m.prices',$new$|| case when viewer then
     m.prices-array['wholesalePriceSource','retailPriceSource'] else m.prices end$new$);
 src:=replace(src,' rights jsonb:=',$new$ viewer boolean:=solar_private.any_feature(person.permissions,'wholesaleViewer','retailViewer');
 rights jsonb:=$new$);
 src:=replace(src,$old$'qty',m.qty,'reserved',m.reserved,'bookQty',m.qty+m.reserved,$old$,
   $new$'qty',m.qty) || case when viewer then '{}'::jsonb else
    jsonb_build_object('reserved',m.reserved,'bookQty',m.qty+m.reserved) end || jsonb_build_object($new$);
 execute replace(src,$old$'qty',coalesce(s.qty,0),'reserved',coalesce(s.reserved_qty,0),'bookQty',coalesce(s.qty,0)+coalesce(s.reserved_qty,0))$old$,
   $new$'qty',coalesce(s.qty,0)) || case when viewer then '{}'::jsonb else
      jsonb_build_object('reserved',coalesce(s.reserved_qty,0),'bookQty',coalesce(s.qty,0)+coalesce(s.reserved_qty,0)) end$new$);

 f:='solar_private.stock_price_permissions(public.profiles)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$  elsif grants @> '{"wholesaleRep":true}' or grants @> '{"retailRep":true}' then$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'a13b264329cb3ec42c45d2ad3385a4de' or strpos(src,anchor)=0 then
  raise exception 'Unexpected price permission function';
 end if;
 execute replace(src,anchor,$new$  elsif grants @> '{"salesOffice":true}' then
   wholesale:=true; retail:=true;
  elsif grants @> '{"wholesaleViewer":true}' or grants @> '{"retailViewer":true}' then
   wholesale:=grants @> '{"wholesaleViewer":true}' and not grants @> '{"retailViewer":true}';
   retail:=grants @> '{"retailViewer":true}' and not grants @> '{"wholesaleViewer":true}';
$new$||anchor);

 -- Apply the same channel to the notification producer and the inbox.
 -- Stock alone must not subscribe a read-only account to purchase receipts.
 f:='solar_private.material_notice_recipient_allowed(uuid,text,bigint)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ ((notice_event='wholesale_prices_updated'$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'8dddbb63eab1ea2513b11bfb77a8181e' or strpos(src,anchor)=0 then
  raise exception 'Unexpected material notice scope';
 end if;
 src:=replace(src,anchor,$new$ case
  when p.permissions @> '{"wholesaleViewer":true}' then notice_event='wholesale_prices_updated'
  when p.permissions @> '{"retailViewer":true}' then notice_event='system_prices_updated'
  else ((notice_event='wholesale_prices_updated'$new$);
 execute replace(src,$old$p.permissions->>'wholesalePricingManage'='true'))))$old$,
   $new$p.permissions->>'wholesalePricingManage'='true'))) end)$new$);

 f:='solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure;
 src:=pg_get_functiondef(f);
 anchor:=$old$ select coalesce(p.active and case$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'3a845bfc2f6360a17c0d2ba4f065074b' or strpos(src,anchor)=0 then
  raise exception 'Unexpected notification scope';
 end if;
 execute replace(src,anchor,anchor||$new$
  when p.permissions @> '{"wholesaleViewer":true}' then notice_event in ('wholesale_prices_updated','admin_message','test')
  when p.permissions @> '{"retailViewer":true}' then notice_event in ('system_prices_updated','admin_message','test')$new$);
end
$scope$;
-- Preserve existing office workflows and role checks. The dual-channel
-- sales office follows both representative workflows, with the same limits
-- on opening balances, payment archives, deletions and job management.
do $operations$
declare
 edit record;
 body text;
 rep_check constant text:=$old$solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')$old$;
 fixed_check constant text:=$new$solar_private.any_feature(p.permissions,'wholesaleRep','retailRep','salesOffice','wholesaleViewer','retailViewer')$new$;
begin
 for edit in select * from (values
  ('solar_private.can_delete_sale(uuid)'::regprocedure,'bef2957be0115857eb8c6f308d44b9b4',rep_check,fixed_check),
  ('solar_private.reconcile(text,uuid,jsonb)'::regprocedure,'52a9556f6c2971811f406322064d990f',rep_check,fixed_check),
  ('solar_private.installation_jobs()'::regprocedure,'6bf447df51c80d34782c8049a487cd9a',rep_check,fixed_check),
  ('solar_private.payment_history(text,jsonb)'::regprocedure,'3a6933f3024898ef5e2a887de26b61bb',rep_check,fixed_check),
  -- A user who previously issued receipts may now have a read-only price
  -- role. Ownership alone no longer grants access to those documents.
  ('solar_private.can_access_invoice(uuid,boolean)'::regprocedure,'6b014f8ca4bab47087397c2ae8f4b59a',
   $old$p.user_type not in('installer','warehouse') and p.id=owner_id$old$,
   $new$p.user_type not in('installer','warehouse') and p.id=owner_id
    and not solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer')$new$),
  -- Verify the current role before serving a saved warranty response.
  ('solar_private.warranty_manage(text,uuid,jsonb)'::regprocedure,'41e0c903d96cc6093b24a4201378c82e',
   $old$if p.id is null or p.user_type in('installer','warehouse') then$old$,
   $new$if p.id is null or p.user_type in('installer','warehouse')
    or solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer') then$new$),
  -- stock=true qualifies viewers for the material catalogue only. The
  -- server still applies the current rate when computing automatic prices.
  ('solar_private.exchange_get()'::regprocedure,'76beb069df732c741aa2dd2d3b6b33e5',
   $old$if p.id is null or p.user_type in ('warehouse','installer') or not($old$,
   $new$if p.id is null or p.user_type in ('warehouse','installer')
    or solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer') or not($new$)
 ) as edits(fn,expected,anchor,replacement)
 loop
  body:=pg_get_functiondef(edit.fn);
  if (select md5(prosrc) from pg_proc where oid=edit.fn) is distinct from edit.expected
     or length(body)-length(replace(body,edit.anchor,''))<>length(edit.anchor) then
   raise exception 'Unexpected price viewer operation definition for %',edit.fn;
  end if;
  execute replace(body,edit.anchor,edit.replacement);
 end loop;
end
$operations$;
