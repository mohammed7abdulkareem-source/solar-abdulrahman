-- Representatives use the existing office identity and warehouse scope. Do
-- not change existing profiles or issue any real accounts during this upgrade.
do $patch$
declare
 f regprocedure;
 source text;
 anchor text;
begin
 -- The existing profile trigger runs after warehouse/staging normalization.
 -- Build an allowlist here as well as in the wizard, so that neither a former
 -- role nor a subsequent edit can broaden a representative's privileges.
 f:='solar_private.enforce_own_user_scope()'::regprocedure;
 source:=pg_get_functiondef(f);
 anchor:=$old$ if not new.is_admin and new.user_type not in('installer','warehouse') then$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'9ca299ffe0eb6a0bec956bce5a944ce6' or strpos(source,anchor)=0 then
  raise exception 'Unexpected profile scope trigger';
 end if;
 execute replace(source,anchor,$new$
 if exists(select 1 from unnest(array['wholesaleRep','retailRep','stockCost','stockWholesalePrice','stockRetailPrice']) k
           where new.permissions ? k and jsonb_typeof(new.permissions->k) is distinct from 'boolean') then
  raise exception 'قيمة صلاحية المندوب أو أسعار المخزون غير صحيحة.' using errcode='22023';
 end if;
 if new.permissions @> '{"wholesaleRep":true}' or new.permissions @> '{"retailRep":true}' then
  if new.is_admin or new.user_type<>'admin_staff' or new.permissions @> '{"wholesaleRep":true,"retailRep":true}' then
   raise exception 'اختر نوع بيع واحدًا للمندوب.' using errcode='22023';
  end if;
  new.permissions:=jsonb_build_object(
   'wholesaleRep',new.permissions @> '{"wholesaleRep":true}','retailRep',new.permissions @> '{"retailRep":true}',
   'sale',new.permissions @> '{"wholesaleRep":true}','system',new.permissions @> '{"retailRep":true}',
   'stock',true,'stockCost',false,'stockWholesalePrice',new.permissions @> '{"wholesaleRep":true}',
   'stockRetailPrice',new.permissions @> '{"retailRep":true}','profitUsesWholesalePrice',true,
   'salesHistory',true,'customerCreate',true,'salesDeleteOwn',false,'installations',false,
   'tahseel',false,'warranty',false,'layoutCustomize',false);
 elsif not new.is_admin and new.permissions @> '{"profitUsesWholesalePrice":true,"stockCost":true}' then
  new.permissions:=new.permissions||'{"stockCost":false}'::jsonb;
 end if;
$new$||anchor);

 -- Older clients may omit the new controls when editing an ordinary account
 -- or toggling active status. Preserve the stored choices within the same
 -- account type. New clients send explicit false values to leave a rep role.
 f:='public.solar_admin_user_wizard(uuid,text,uuid,jsonb)'::regprocedure;
 source:=pg_get_functiondef(f);
 anchor:=$old$  if role_name='user' and not (requested_grants ? 'profitUsesWholesalePrice')$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'ae7b60d893f0d8936c8fba63cee65f99' or strpos(source,anchor)=0 then
  raise exception 'Unexpected staff wizard';
 end if;
 execute replace(source,anchor,$new$  if role_name='user' then
   if target.user_type='admin_staff' and not target.is_admin then
    if not (requested_grants ?| array['wholesaleRep','retailRep']) then
     requested_grants:=requested_grants||jsonb_strip_nulls(jsonb_build_object(
      'wholesaleRep',target.permissions->'wholesaleRep','retailRep',target.permissions->'retailRep'));
    end if;
    requested_grants:=jsonb_strip_nulls(jsonb_build_object('stockCost',target.permissions->'stockCost',
     'stockWholesalePrice',target.permissions->'stockWholesalePrice','stockRetailPrice',target.permissions->'stockRetailPrice'))||requested_grants;
   end if;
   if requested_grants @> '{"wholesaleRep":true}' or requested_grants @> '{"retailRep":true}' then
    -- A conversion must clear old transfer rights even if no locations
    -- changed. Route through the existing revision and audit machinery.
    scope:=jsonb_set(coalesce(scope,current_profile->'warehouse'),'{transferDirections}',
     '{"fromPrimary":false,"toPrimary":false,"other":false}');
   end if;
  end if;
$new$||anchor);

 -- The representative's basis is fixed. Use the same eligibility predicate
 -- both for the editable list and the validated change set, before auditing.
 foreach f in array array['solar_private.profit_basis_user_state()'::regprocedure,
                         'solar_private.profit_basis_users(text,uuid,jsonb)'::regprocedure] loop
  source:=pg_get_functiondef(f);
  anchor:=$old$where not p.is_admin and p.user_type not in ('installer','warehouse')$old$;
  if (select md5(prosrc) from pg_proc where oid=f) not in
    ('1902656b25a012d87c81fb54b9024a9d','228cfe43a0cc1688f383511a526742c2') or strpos(source,anchor)=0 then
   raise exception 'Unexpected profit basis function %',f;
  end if;
  execute replace(source,anchor,anchor||$new$
   and not solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')$new$);
 end loop;
end
$patch$;

-- The server-side staff wizard remains the only creation path. End users
-- must go through the administrator-checked Edge function.
revoke execute on function public.solar_admin_user_wizard(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.solar_admin_user_wizard(uuid,text,uuid,jsonb) to service_role;
-- Price visibility is independent of warehouse scope. Report callers first
-- authorize the warehouse and the page, then project only the permitted fields.
create function solar_private.stock_price_permissions(p public.profiles)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
 grants jsonb:=coalesce(p.permissions,'{}'::jsonb);
 personal boolean:=grants @> '{"profitUsesWholesalePrice":true}';
 stock boolean:=grants @> '{"stock":true}';
 sale boolean:=grants @> '{"sale":true}';
 systems boolean:=grants @> '{"system":true}';
 costs boolean:=false;
 wholesale boolean:=false;
 retail boolean:=false;
begin
 if p.active is true and p.user_type not in ('installer','warehouse') then
  if p.is_admin then
   costs:=true; wholesale:=true; retail:=true;
  elsif grants @> '{"wholesaleRep":true}' or grants @> '{"retailRep":true}' then
   wholesale:=grants @> '{"wholesaleRep":true}' and not grants @> '{"retailRep":true}';
   retail:=grants @> '{"retailRep":true}' and not grants @> '{"wholesaleRep":true}';
  elsif grants ?| array['stockCost','stockWholesalePrice','stockRetailPrice'] then
   costs:=not personal and grants @> '{"stockCost":true}';
   wholesale:=grants @> '{"stockWholesalePrice":true}';
   retail:=grants @> '{"stockRetailPrice":true}';
  else
   -- Existing staff keep their current basis. A caller without the stock
   -- page may have a right to search for an invoice in their own channel.
   costs:=not personal and (stock or grants @> '{"purchase":true}');
   wholesale:=case when stock then personal and (sale or not systems) else not costs and sale end;
   retail:=not costs and systems;
  end if;
 end if;
 return jsonb_build_object('cost',costs,'wholesale',wholesale,'retail',retail);
end $$;

create function solar_private.stock_price_fields(product public.products, rights jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 costs boolean:=rights @> '{"cost":true}';
 wholesale boolean:=rights @> '{"wholesale":true}';
 retail boolean:=rights @> '{"retail":true}';
 wholesale_price numeric;
 retail_price numeric;
 actual numeric;
 result jsonb:='{}';
begin
 if wholesale then wholesale_price:=solar_private.personal_product_price(product.id);end if;
 if retail then retail_price:=solar_private.system_product_price(product.id);end if;
 if costs or (wholesale and wholesale_price is null) or (retail and retail_price is null) then
  actual:=solar_private.current_unit_cost(product.id,product.cost_basis,product.cost);
 end if;
 if costs then result:=jsonb_build_object('cost',actual);end if;
 if wholesale then
  result:=result||jsonb_build_object('wholesalePrice',coalesce(wholesale_price,actual),
    'wholesalePriceSource',case when wholesale_price is null then 'cost' else 'configured' end);
 end if;
 if retail then
  result:=result||jsonb_build_object('retailPrice',coalesce(retail_price,actual),
    'retailPriceSource',case when retail_price is null then 'cost' else 'configured' end);
 end if;
 return result;
end $$;
revoke all on function solar_private.stock_price_permissions(public.profiles),
 solar_private.stock_price_fields(public.products,jsonb) from public,anon,authenticated,service_role;

-- Direct product rows also contain the accounting cost and currency
-- breakdown. Keep the existing access of product and purchase managers,
-- who maintain those fields. Other explicitly restricted viewers use the
-- scoped catalogue instead. This policy never adds access to a row.
create policy stock_balance_raw_cost on public.products as restrictive for select to authenticated
using ((select solar_private.role_name())='admin' or
 not ((select solar_private.office_features()) ?| array['stockCost','stockWholesalePrice','stockRetailPrice']) or
 (select solar_private.any_feature(solar_private.office_features(),'stockCost','products','purchase')));

do $patch$
declare f regprocedure; source text; anchor text;
begin
 -- Existing invoice code uses the personal catalogue's cost slot for an
 -- approved reference price. Never put a wholesale quote in a retail rep's
 -- catalogue. Unconfigured invoice lines are quoted by the invoice RPC.
 f:='solar_private.inventory_catalog(bigint)'::regprocedure;
 source:=pg_get_functiondef(f);
 anchor:=$old$'personalPriceBasis',true,'cost',solar_private.personal_product_price(m.id),$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'eb7bbac7754d60600fbef1778db9015f' or strpos(source,anchor)=0 then
  raise exception 'Unexpected inventory_catalog definition';
 end if;
 source:=replace(source,anchor,$new$'personalPriceBasis',true,'cost',case
      when p.permissions @> '{"retailRep":true}' or
       (p.permissions @> '{"stock":true,"system":true}' and not p.permissions @> '{"sale":true}'
        and not (p.permissions ?| array['stockCost','stockWholesalePrice','stockRetailPrice']))
       then solar_private.system_product_price(m.id)
      when p.permissions ?| array['stockWholesalePrice','stockRetailPrice','stockCost']
       and not p.permissions @> '{"stockWholesalePrice":true}' then
        case when p.permissions @> '{"stockRetailPrice":true}' then solar_private.system_product_price(m.id) end
      else solar_private.personal_product_price(m.id) end,$new$);
 -- Office accounts with only inventory access cannot recover a hidden
 -- valuation by loading the plain product catalogue. Existing invoice and
 -- capital workflows continue to use their own authorized valuation basis.
 anchor:=$old$    else jsonb_build_object('cost',solar_private.current_unit_cost(m.id,m.cost_basis,m.cost),$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing inventory catalogue valuation';end if;
 execute replace(source,anchor,$new$    when not p.is_admin and p.permissions ?| array['stockCost','stockWholesalePrice','stockRetailPrice']
       and not solar_private.any_feature(p.permissions,'stockCost','purchase','sale','system','products','capital','tahseelFull','wholesalePricingManage')
      then '{}'::jsonb
$new$||anchor);

 f:='solar_private.inventory(text,uuid,jsonb)'::regprocedure;
 source:=pg_get_functiondef(f);
 if (select md5(prosrc) from pg_proc where oid=f)<>'8d3844b5c06067d77f209a980346cd5c' then
  raise exception 'Unexpected inventory definition';
 end if;
 source:=replace(source,'declare person public.profiles;', 'declare rights jsonb; person public.profiles;');
 anchor:=$old$ location:=nullif(payload->>'warehouseId','')::bigint;$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing actor check';end if;
 source:=replace(source,anchor,$new$
 if solar_private.any_feature(person.permissions,'wholesaleRep','retailRep') and
    action not in ('catalog','context','stock') then
  raise exception 'تقتصر صلاحية المندوب في المخزون على عرض الأرصدة.' using errcode='42501';
 end if;
$new$||anchor);
 anchor:=$old$  result:=solar_private.inventory_v350(action,request_id,payload);
  if action='stock' and payload->'adminSalePrices'='true'::jsonb then$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing stock projection';end if;
 source:=replace(source,anchor,$new$  if action='stock' and payload->'balancePrices'='true'::jsonb and
     not(person.is_admin or person.user_type='warehouse' or solar_private.any_feature(person.permissions,'stock')) then
   raise exception 'لا تملك صلاحية كشف أرصدة المخازن' using errcode='42501';
  end if;
  result:=solar_private.inventory_v350(action,request_id,payload);
  rights:=solar_private.stock_price_permissions(person);
  if action='stock' and payload->'balancePrices'='true'::jsonb then
   -- Rebuild from an allowlist, even if a legacy display option was also
   -- supplied. Keep a single set of warehouse quantities for all prices.
   result:=result||jsonb_build_object('pricePermissions',rights,'showCost',rights->'cost','products',(
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'code',p.code,
      'brand',item->'brand','brand_id',p.brand_id,'category',p.category,
      'qty',item->'qty','reservedQty',item->'reservedQty','bookQty',item->'bookQty')
      ||solar_private.stock_price_fields(p,rights) order by position),'[]'::jsonb)
    from jsonb_array_elements(result->'products') with ordinality as rows(item,position)
    join public.products p on p.id=(item->>'id')::bigint
   ));
  elsif action='stock' and payload->'adminSalePrices'='true'::jsonb then$new$);

 -- The raw stock picker is shared by purchase and both sale editors. Only
 -- an authorized editor can request its own valuation basis. Do not include
 -- hidden accounting costs in an ordinary quantity or transfer lookup.
 anchor:=$old$  dirs:=case when person.is_admin and person.user_type<>'warehouse' then$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing stock context';end if;
 source:=replace(source,anchor,$new$  if action='stock' and not (result ? 'pricePermissions') and not person.is_admin
   and person.permissions ?| array['stockCost','stockWholesalePrice','stockRetailPrice']
   and not (rights @> '{"cost":true}') and not solar_private.viewer_uses_personal_prices()
   and not (coalesce(payload->>'invoiceKind','') in ('sale','system','purchase')
            and solar_private.any_feature(person.permissions,payload->>'invoiceKind')) then
   result:=result||jsonb_build_object('showCost',false,'products',(
    select coalesce(jsonb_agg(item-array['cost','bookCost','cost_basis'] order by position),'[]'::jsonb)
    from jsonb_array_elements(result->'products') with ordinality as rows(item,position)
   ));
  end if;
$new$||anchor);
 anchor:=$old$  return jsonb_set(result,'{users}',coalesce((select jsonb_agg(x.value||jsonb_build_object('transferDirections',$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing warehouse user projection';end if;
 source:=replace(source,anchor,$new$  return jsonb_set(result,'{users}',coalesce((select jsonb_agg(x.value||jsonb_build_object(
    'representative',(select case when p.permissions @> '{"wholesaleRep":true}' then 'wholesale'
       when p.permissions @> '{"retailRep":true}' then 'retail' end from public.profiles p where p.id=(x.value->>'id')::uuid),
    'transferDirections',$new$);
 anchor:=$old$     result->'showCost'='true'::jsonb and solar_private.viewer_uses_personal_prices() then$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing old balance projection';end if;
 source:=replace(source,anchor,$new$     not result ? 'pricePermissions' and (rights @> '{"wholesale":true}' or rights @> '{"retail":true}')
     and result->'showCost'='true'::jsonb and solar_private.viewer_uses_personal_prices() then$new$);
 anchor:=$old$  insert into solar_private.warehouse_access(user_id,all_warehouses,warehouse_ids,can_transfer,transfer_from_primary,transfer_to_primary,transfer_other,revision,updated_by)$old$;
 if strpos(source,anchor)=0 then raise exception 'Missing warehouse scope write';end if;
 execute replace(source,anchor,$new$  if (from_primary or to_primary or between_other) and solar_private.any_feature(target.permissions,'wholesaleRep','retailRep') then
   raise exception 'لا يملك مندوب المبيعات صلاحية النقل بين المخازن.' using errcode='42501';
  end if;
$new$||anchor);

 f:='solar_private.transfer_json(uuid)'::regprocedure;
 source:=pg_get_functiondef(f);
 anchor:=$old$p.user_type='warehouse' or solar_private.viewer_uses_personal_prices()$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'4430ca048fea3ecf2861bb34e3e4cbc3' or strpos(source,anchor)=0 then
  raise exception 'Unexpected transfer projection';
 end if;
 execute replace(source,anchor,$new$not (solar_private.stock_price_permissions(p) @> '{"cost":true}')$new$);
end
$patch$;
-- A quick search uses the same warehouse scope and price permissions as the
-- stock report. Compute live prices only for the (at most twenty) returned
-- matches. A hidden warehouse or a fully reserved item cannot occupy a slot.
create or replace function solar_private.quick_material_results(person public.profiles, term text, page_size integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 rights jsonb:=solar_private.stock_price_permissions(person);
 legacy boolean:=not (person.permissions ?| array['stockCost','stockWholesalePrice','stockRetailPrice','wholesaleRep','retailRep']);
 personal boolean:=solar_private.personal_price_enabled(person.id);
 result jsonb;
begin
 with locations as materialized (
  select w.id,w.name,w.active,w.is_primary
  from solar_private.warehouses w where solar_private.warehouse_access_allowed(person.id,w.id)
 ), available as (
  select s.product_id,sum(s.qty) qty,sum(s.reserved_qty) reserved
  from solar_private.warehouse_stocks s join locations w on w.id=s.warehouse_id
  group by s.product_id having sum(s.qty)>0
 ), ranked as materialized (
  select p.id,p.name,b.name brand,a.qty,a.reserved,
   solar_private.material_search_rank(p.name,p.code,b.name,p.category,term) as rank
  from available a join public.products p on p.id=a.product_id
  left join public.brands b on b.id=p.brand_id
 ), matches as materialized (
  select * from ranked where rank is not null order by rank,name,id limit page_size+1
 ), priced as materialized (
  select m.*,p.code,p.category,solar_private.stock_price_fields(p,rights) as prices
  from (select * from matches order by rank,name,id limit page_size) m
  join public.products p on p.id=m.id
 )
 select jsonb_build_object('more',(select count(*)>page_size from matches),'rows',coalesce(jsonb_agg(
  jsonb_build_object('id',m.id,'name',m.name,'code',m.code,'brand',m.brand,'category',m.category,
   'qty',m.qty,'reserved',m.reserved,'bookQty',m.qty+m.reserved,
   'warehouses',(select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'active',w.active,
     'qty',coalesce(s.qty,0),'reserved',coalesce(s.reserved_qty,0),'bookQty',coalesce(s.qty,0)+coalesce(s.reserved_qty,0))
     order by w.is_primary desc,w.id)
     from locations w left join solar_private.warehouse_stocks s on s.warehouse_id=w.id and s.product_id=m.id))
  || m.prices
  -- Old clients used a single generic price. Offer that alias only when
  -- unambiguous. Do not put an approved price into the actual cost field.
  || case
    when person.is_admin and m.prices ? 'wholesalePrice' then
     jsonb_build_object('salePrice',m.prices->'wholesalePrice','salePriceSource',m.prices->'wholesalePriceSource')
    when legacy and not (m.prices ? 'cost') and (m.prices ? 'wholesalePrice')<>(m.prices ? 'retailPrice') then
     jsonb_build_object('materialPrice',coalesce(m.prices->'wholesalePrice',m.prices->'retailPrice'),
      'priceSource',coalesce(m.prices->'wholesalePriceSource',m.prices->'retailPriceSource'))
     ||case when personal then jsonb_build_object('personalPriceBasis',true) else '{}'::jsonb end
    else '{}'::jsonb end
  -- Keep the historical sale field for legacy viewers with actual cost access.
  -- It is never a source for either channel's approved price.
  || case when legacy and m.prices ? 'cost' then jsonb_build_object('lastSale',(
     select jsonb_build_object('amount',i.price,'date',t.created_at,'currency','IQD')
     from public.transaction_items i join public.transactions t on t.id=i.transaction_id
     where i.product_id=m.id and i.qty>0 and (t.kind='sale' or (t.kind='system' and i.price>0))
       and (person.is_admin or t.created_by=person.id) and solar_private.invoice_read_allowed(t.id)
       and solar_private.warehouse_access_allowed(person.id,t.warehouse_id)
     order by t.created_at desc,t.id desc,i.id desc limit 1))
    else '{}'::jsonb end
  order by rank,name,id),'[]'::jsonb))
 into result from priced m;
 return result;
end;
$$;
revoke all on function solar_private.quick_material_results(public.profiles,text,integer) from public,anon,authenticated,service_role;
-- Keep sale representatives on their assigned sales channel. Reuse the
-- existing owner checks, customer writer, and receipt deletion rules.
do $migration$
declare
 change record;
 body text;
begin
 for change in select * from (values
  -- This predicate is shared by history, account actions and actual deletion.
  ('solar_private.can_delete_sale(uuid)'::regprocedure,'ac280607948206aa6788ec18e2808641',
   $old$and(p.is_admin or p.id=owner_id)$old$,
   $new$and(p.is_admin or (p.id=owner_id and not solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')))$new$),
  -- Check the type at insert for both direct and RPC-created customers.
  ('solar_private.customer_guard()'::regprocedure,'b1225f6b4e6bd790c7e264e2c4d0d74d',
   $old$  if not p.is_admin then$old$,
   $new$  if not p.is_admin then
   if tg_op='INSERT' and (
      (p.permissions->'wholesaleRep'='true'::jsonb and new.customer_type is distinct from 'wholesale')
      or (p.permissions->'retailRep'='true'::jsonb and new.customer_type is distinct from 'system')) then
    raise exception 'تقتصر إضافة الزبائن على نوع البيع المخصّص للمندوب.' using errcode='42501';
   end if;$new$),
  -- customer_save and solar_reconcile both create the initial ledger entry
  -- here. An explicit zero would still create a payment, so omit the field.
  ('solar_private.reconcile(text,uuid,jsonb)'::regprocedure,'820d9dee2c422cdfa7abe828e2a03ef2',
   $old$  if action='create_customer' then$old$,
   $new$  if action='create_customer' then
   if not p.is_admin and solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')
      and payload->>'openingBalance' is not null then
    raise exception 'إضافة رصيد افتتاحي للزبون تتطلب مراجعة الإدارة.' using errcode='42501';
   end if;$new$),
  -- Sales staff can still book installation slots on a system invoice. The
  -- engineer's jobs and expense approval remain in their own workspace.
  ('solar_private.installation_jobs()'::regprocedure,'3b352b3e7bca4246cd5bfa9dd6b787bb',
   $old$ if p.user_type<>'installer' and not p.is_admin and not ($old$,
   $new$ if not p.is_admin and solar_private.any_feature(p.permissions,'wholesaleRep','retailRep') then return '[]'::jsonb;end if;
 if p.user_type<>'installer' and not p.is_admin and not ($new$),
  -- Normal customer managers retain the existing payment history rights.
  ('solar_private.payment_history(text,jsonb)'::regprocedure,'bf8970c573d9b28bd5852969ee4c529d',
   $old$ if p.id is null then raise exception 'لا تملك صلاحية سجل التسديدات'$old$,
   $new$ if p.id is null or (not p.is_admin and solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')) then
  raise exception 'لا تملك صلاحية سجل التسديدات'$new$)
 ) as edits(fn,expected,anchor,replacement)
 loop
  select pg_get_functiondef(change.fn) into body;
  if (select md5(prosrc) from pg_proc where oid=change.fn) is distinct from change.expected
     or length(body)-length(replace(body,change.anchor,''))<>length(change.anchor) then
   raise exception 'Unexpected representative scope definition for %',change.fn;
  end if;
  execute replace(body,change.anchor,change.replacement);
 end loop;
end
$migration$;
