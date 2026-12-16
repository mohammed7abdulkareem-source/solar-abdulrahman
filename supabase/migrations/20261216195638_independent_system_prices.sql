-- Independent system (retail) prices. Start with no overrides. Do not
-- copy wholesale prices or rewrite saved invoices, profits or settlements.
do $guard$
declare v record;
begin
 for v in select * from (values
   ('solar_private.wholesale_pricing_v410_notices(text,uuid,jsonb)'::regprocedure, '2120b57de7200643a19971c4a7db9cfa'),
   ('solar_private.wholesale_pricing_state_v410_notices()'::regprocedure, '140c28afef8b9ba165f5a6ee6d245021'),
   ('solar_private.capture_personal_price_item()'::regprocedure, '93e10ec8963bd1f4fd5b9385fc1bdf29'),
   ('solar_private.capture_transfer_item_price()'::regprocedure, 'fec068d5f96b09c22da6cfe330469dc3'),
   ('solar_private.system_material_prices(bigint[],bigint)'::regprocedure, 'a9d7b89fb4c84d3e8192180a8ce25eaa'),
   ('solar_private.check_system_material_prices(bigint,jsonb,jsonb,boolean)'::regprocedure, '4efc2fa79af7e0634b7b2ac23eb6f87c'),
   ('solar_private.invoice_save(uuid,jsonb)'::regprocedure, '5bc89a8554b85a64af990e2834d352a4'),
   ('solar_private.prepare_limited_quote(jsonb)'::regprocedure, '9d580dc99c76db6781b2f2b5b0005df0'),
   ('solar_private.prepare_all_in_one_quote(jsonb)'::regprocedure, '86da0bc08292dee200c5d491fe8322dd'),
   ('solar_private.inventory(text,uuid,jsonb)'::regprocedure, 'a55eed419725d5a9a2060d8473b62889'),
   ('solar_private.inventory_catalog(bigint)'::regprocedure, '4b0cbbc9188747d52fde0b8f22b2c8ae'),
   ('solar_private.lock_reset_tables()'::regprocedure, 'eb8c462d8dbe6f11804bd100119aea51'),
   ('solar_private.reset_snapshot()'::regprocedure, '17f1d3832c44e81b96738543345d48dd')
 ) expected(fn, digest) loop
  if (select md5(prosrc) from pg_proc where oid=v.fn) is distinct from v.digest then
   raise exception 'Review the changed definition of % before separating prices', v.fn;
  end if;
 end loop;
end $guard$;

create table solar_private.system_product_prices(
 product_id bigint primary key references public.products(id) on delete cascade,
 minimum_price numeric,
 enabled boolean not null default false,
 revision bigint not null default 0,
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id) on delete set null,
 check (minimum_price is null or (minimum_price between 0 and 1000000000000 and round(minimum_price,2)=minimum_price)),
 check (not enabled or (minimum_price is not null and minimum_price>0))
);
alter table solar_private.system_product_prices enable row level security;
revoke all on solar_private.system_product_prices from public, anon, authenticated, service_role;

-- A null reference means use the actual line cost captured at posting.
-- The company cost itself is never replaced by either selling price.
CREATE OR REPLACE FUNCTION solar_private.system_product_price(product_id bigint)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select p.minimum_price from solar_private.system_product_prices p
 where p.product_id=$1 and p.enabled and p.minimum_price>0
$function$;

create function solar_private.receipt_reference_price(invoice_id bigint, product_id bigint)
returns numeric language sql stable set search_path=''
as $$
 select case t.kind
  when 'system' then solar_private.system_product_price($2)
  when 'sale' then solar_private.personal_product_price($2)
 end from public.transactions t where t.id=$1
$$;

-- A wholesale token cannot confirm a system sale, even at the same cost.
CREATE OR REPLACE FUNCTION solar_private.system_floor_snapshot(product_ids bigint[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with quotes as materialized (
  select p.id,r.minimum_price,coalesce(r.enabled,false) as enabled,coalesce(r.revision,0) as revision,
   case when r.enabled and r.minimum_price>0 then 'configured' else 'cost' end as source,
   case when r.enabled and r.minimum_price>0 then r.minimum_price
        else solar_private.current_unit_cost(p.id,p.cost_basis,p.cost) end as floor
  from public.products p left join solar_private.system_product_prices r on r.product_id=p.id
  where p.id=any(product_ids)
 )
 select coalesce(jsonb_object_agg(q.id,jsonb_build_object(
  'productId',q.id,'minPrice',q.minimum_price,'enabled',q.enabled,'revision',q.revision,
  'floorSource',q.source,'effectiveMinPrice',q.floor,'floorToken',
  encode(sha256(convert_to(concat_ws('|','system',q.id,q.source,trim_scale(q.floor),k.secret),'UTF8')),'hex')
 )),'{}'::jsonb)
 from quotes q cross join solar_private.wholesale_floor_token_key k
$function$;

revoke all on function solar_private.system_product_price(bigint),
 solar_private.receipt_reference_price(bigint,bigint),
 solar_private.system_floor_snapshot(bigint[]) from public, anon, authenticated, service_role;

-- Preserve first-write snapshots for the seller and for a later profit
-- recipient even when the original seller uses actual company costs.
CREATE OR REPLACE FUNCTION solar_private.capture_personal_price_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 -- Invoice edits can replace every item row. The first decision for each
 -- product (including an absent reference) survives this delete/insert cycle.
 if solar_private.personal_receipt_priced(new.transaction_id) then
  insert into solar_private.personal_price_items(invoice_id,product_id,reference_price)
  values(new.transaction_id,new.product_id,solar_private.receipt_reference_price(new.transaction_id,new.product_id))
  on conflict(invoice_id,product_id) do nothing;
 end if;
 return null;
end$function$;

CREATE OR REPLACE FUNCTION solar_private.capture_transfer_item_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 update solar_private.invoice_transfer_price_basis b
 set prices=b.prices||jsonb_build_object(new.product_id::text,solar_private.receipt_reference_price(new.transaction_id,new.product_id))
 where b.invoice_id=new.transaction_id and not b.prices ? new.product_id::text;
 return null;
end $function$;

-- Change only the system branch and new quotes. Preserve archived prices,
-- actual-cost users, wholesale enforcement and stock valuation. Full Tahseel
-- pickers get configured system prices only, without new access to costs.
-- Include the new private table in reset backups.
do $patch$
declare v record; definition text;
begin
 for v in select * from (values
   ('solar_private.invoice_save(uuid,jsonb)'::regprocedure,
    $old$system_floors:=solar_private.wholesale_floor_snapshot(ids);$old$,
    $new$system_floors:=solar_private.system_floor_snapshot(ids);$new$),
   ('solar_private.system_material_prices(bigint[],bigint)'::regprocedure,
    $old$solar_private.wholesale_floor_snapshot($old$,
    $new$solar_private.system_floor_snapshot($new$),
   ('solar_private.check_system_material_prices(bigint,jsonb,jsonb,boolean)'::regprocedure,
    $old$solar_private.wholesale_floor_snapshot(ids)$old$,
    $new$solar_private.system_floor_snapshot(ids)$new$),
   ('solar_private.lock_reset_tables()'::regprocedure,
    $old$solar_private.system_receipt_material_prices$old$,
    $new$solar_private.system_product_prices,solar_private.system_receipt_material_prices$new$),
   ('solar_private.reset_snapshot()'::regprocedure,
    $old$'solar_private.system_receipt_material_prices'$old$,
    $new$'solar_private.system_product_prices','solar_private.system_receipt_material_prices'$new$),
   ('solar_private.prepare_all_in_one_quote(jsonb)'::regprocedure,
    $old$coalesce(solar_private.personal_product_price(p.id),p.cost)$old$,
    $new$coalesce(solar_private.system_product_price(p.id),solar_private.current_unit_cost(p.id,p.cost_basis,p.cost))$new$),
   ('solar_private.prepare_limited_quote(jsonb)'::regprocedure,
    $old$coalesce(solar_private.personal_product_price(p.id),p.cost)$old$,
    $new$coalesce(solar_private.system_product_price(p.id),solar_private.current_unit_cost(p.id,p.cost_basis,p.cost))$new$),
   ('solar_private.inventory(text,uuid,jsonb)'::regprocedure,
    $old$jsonb_build_object('cost',solar_private.personal_product_price(m.id),'personalPriceBasis',true)$old$,
    $new$jsonb_build_object('cost',solar_private.personal_product_price(m.id),'personalPriceBasis',true,'systemMaterialPrice',solar_private.system_product_price(m.id))$new$),
   ('solar_private.inventory_catalog(bigint)'::regprocedure,
    $old$'costing_revision',m.costing_revision,'companyQty',case when solar_private.can_read_global_stock() then m.qty end)
    else$old$,
    $new$'costing_revision',m.costing_revision,'companyQty',case when solar_private.can_read_global_stock() then m.qty end)
    || case when solar_private.any_feature(p.permissions,'tahseelFull') and
      (case when p.permissions ? 'tahseel' then solar_private.any_feature(p.permissions,'tahseel') else solar_private.any_feature(p.permissions,'system') end)
      then jsonb_build_object('systemMaterialPrice',solar_private.system_product_price(m.id)) else '{}'::jsonb end
    else$new$)
 ) changes(fn, before_text, after_text) loop
  definition:=pg_get_functiondef(v.fn);
  if array_length(string_to_array(definition,v.before_text),1) is distinct from 2 then
   raise exception 'Ambiguous price integration in %', v.fn;
  end if;
  execute replace(definition,v.before_text,v.after_text);
 end loop;
end $patch$;

-- A regular wholesale seller does not receive retail values in this list.
CREATE OR REPLACE FUNCTION solar_private.wholesale_pricing_state_v410_notices()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor public.profiles;control solar_private.wholesale_pricing_control;catalog jsonb; floors jsonb; private_cost boolean;begin
 select * into actor from public.profiles where id=auth.uid()and active and user_type not in('warehouse','installer');
 if actor.id is null or not(actor.is_admin or coalesce(actor.permissions->>'sale','false')='true' or coalesce(actor.permissions->>'wholesalePricingManage','false')='true')then
  raise exception 'لا تملك صلاحية الاطلاع على أسعار بيع الجملة'using errcode='42501';end if;
 select * into control from solar_private.wholesale_pricing_control where id;
 -- Reuse the existing catalog's warehouse scope and cost visibility unchanged.

 catalog:=solar_private.inventory_catalog(null);
 private_cost:=solar_private.viewer_uses_personal_prices();
 floors:=solar_private.wholesale_floor_snapshot(array(select (v->>'id')::bigint from jsonb_array_elements(catalog)v));
 return jsonb_build_object('enabled',control.enabled,'revision',control.revision,'updatedAt',control.updated_at,
  'updatedByName',(select solar_private.user_name(p.display_name,p.username,p.honorific)from public.profiles p where p.id=control.updated_by),
  'currency','IQD','canManage',actor.is_admin or coalesce(actor.permissions->>'wholesalePricingManage','false')='true',
  'canOverride',actor.is_admin or coalesce(actor.permissions->>'wholesaleFreePricing','false')='true',
  'products',(select coalesce(jsonb_agg(jsonb_build_object('id',(item->>'id')::bigint,'code',item->>'code','name',item->>'name','brand',item->>'brand',
   'category',item->>'category','qty',item->'qty','cost',item->'cost','personalPriceBasis',coalesce(item->'personalPriceBasis','false'::jsonb),'minPrice',price.minimum_price,'enabled',coalesce(price.enabled,false),'revision',coalesce(price.revision,0),

   'floorSource',floors->(item->>'id')->'floorSource',
   'effectiveMinPrice',case when private_cost and floors->(item->>'id')->>'floorSource'='cost' then null else floors->(item->>'id')->'effectiveMinPrice' end,
   'floorToken',floors->(item->>'id')->'floorToken','updatedAt',price.updated_at,'updatedByName',(select solar_private.user_name(p.display_name,p.username,p.honorific)from public.profiles p where p.id=price.updated_by))
   || case when actor.is_admin or coalesce(actor.permissions->>'wholesalePricingManage','false')='true' then
     jsonb_build_object('systemPrice',jsonb_build_object(
      'minPrice',sp.minimum_price,'enabled',coalesce(sp.enabled,false),'revision',coalesce(sp.revision,0),
      'updatedAt',sp.updated_at,'updatedByName',solar_private.user_name(editor.display_name,editor.username,editor.honorific),
      'floorSource',case when sp.enabled then 'configured' else 'cost' end,
      'effectiveMinPrice',case when sp.enabled then sp.minimum_price when not private_cost then (item->>'cost')::numeric end
     )) else '{}'::jsonb end
   order by item->>'name',(item->>'id')::bigint),'[]')
   from jsonb_array_elements(catalog)item left join solar_private.wholesale_product_prices price on price.product_id=(item->>'id')::bigint
   left join solar_private.system_product_prices sp on sp.product_id=(item->>'id')::bigint
   left join public.profiles editor on editor.id=sp.updated_by));
end $function$;

-- Legacy fields update wholesale only. An optional systemPrice object
-- updates retail. A conflict in either rolls back the entire batch.
-- Count each product once. Notify only for actual wholesale changes.
CREATE OR REPLACE FUNCTION solar_private.wholesale_pricing_v410_notices(action text DEFAULT 'state'::text, request_id uuid DEFAULT NULL::uuid, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
#variable_conflict use_variable
declare actor public.profiles;prior solar_private.finance_requests;control solar_private.wholesale_pricing_control;old_price record;
 channel text; setting jsonb; product_changed boolean;
 entry jsonb;minimum numeric;checked boolean;target_product_id bigint;expected bigint;result jsonb;next_enabled boolean;changed_ids bigint[]:='{}';changed_count integer:=0;notified_count integer:=0;
begin
 select * into actor from public.profiles where id=auth.uid()and active and user_type not in('warehouse','installer');
 if actor.id is null then raise exception 'الدخول بحساب فعال مطلوب'using errcode='42501';end if;
 if action='state'then return solar_private.wholesale_pricing_state();end if;
 if action not in('save','toggle')or action is null or jsonb_typeof(payload)is distinct from'object' or request_id is null then raise exception 'طلب تسعير غير صحيح'using errcode='22023';end if;
 if not(actor.is_admin or coalesce(actor.permissions->>'wholesalePricingManage','false')='true')then raise exception 'تعديل أسعار بيع الجملة يحتاج صلاحية إدارة الأسعار'using errcode='42501';end if;
 perform pg_advisory_xact_lock(7311,1);
 select * into prior from solar_private.finance_requests f where f.request_id=wholesale_pricing_v410_notices.request_id;
 if found then
  if prior.actor_id=actor.id and prior.action='wholesale_pricing_'||action and prior.payload=payload then return prior.response;end if;
  raise exception 'طلب مكرر ببيانات مختلفة'using errcode='PT409';
 end if;
 select * into control from solar_private.wholesale_pricing_control where id for update;
 if action='toggle'then
  if jsonb_typeof(payload->'enabled')is distinct from'boolean' or jsonb_typeof(payload->'expectedRevision')is distinct from'number' then raise exception 'حدد حالة أسعار بيع الجملة'using errcode='22023';end if;
  if (payload->>'expectedRevision')::numeric<0 or trunc((payload->>'expectedRevision')::numeric)<>(payload->>'expectedRevision')::numeric then raise exception 'إصدار التسعير غير صحيح'using errcode='22023';end if;
  if control.revision is distinct from(payload->>'expectedRevision')::bigint then raise exception 'تغيّرت أسعار الجملة؛ حدّث الصفحة وأعد التأكيد'using errcode='PT409';end if;
  next_enabled:=(payload->>'enabled')::boolean;
  if next_enabled is distinct from control.enabled then
   update solar_private.wholesale_pricing_control set enabled=next_enabled,revision=revision+1,updated_at=now(),updated_by=actor.id where id;
   insert into solar_private.wholesale_pricing_audit(request_id,actor_id,action,before_value,after_value)
   values(request_id,actor.id,'toggle',to_jsonb(control),jsonb_build_object('enabled',next_enabled,'revision',control.revision+1));
   with notices as(
    insert into public.solar_notifications(user_id,event,title,body)
    select p.id,case when next_enabled then'operation_paused'else'operation_resumed'end,
     case when next_enabled then'تفعيل الحد الأدنى لأسعار بيع الجملة'else'إيقاف الحد الأدنى لأسعار بيع الجملة'end,
     'المستخدم: '||solar_private.user_name(actor.display_name,actor.username,actor.honorific)||'. '||case when next_enabled then case when control.scope_configured then'تم تفعيل الحد الأدنى للمواد المحددة في بيع الجملة. الأسعار الأعلى مسموحة، ويُطبّق الإلزام بحسب نطاق المستخدمين المحفوظ واختيار هذا النطاق هو المعتمد.'else'تم تفعيل الحد الأدنى للمواد المحددة في بيع الجملة. الأسعار الأعلى مسموحة، وتبقى صلاحية البيع الحر مستقلة.'end else'تم إيقاف تطبيق الحد الأدنى لبيع الجملة مع الاحتفاظ بالأسعار والمواد المحددة.'end
    from public.profiles p where p.active and p.user_type not in('warehouse','installer')and(p.is_admin or coalesce(p.permissions->>'sale','false')='true' or coalesce(p.permissions->>'wholesalePricingManage','false')='true')returning id,user_id
   ), deliveries as(insert into solar_private.push_deliveries(notification_id,endpoint)select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id)select count(*)into notified_count from notices;
   changed_count:=1;
   perform solar_private.wake_push();
  end if;
 else
  if jsonb_typeof(payload->'items')is distinct from'array'or jsonb_array_length(payload->'items')not between 1 and 100 then raise exception 'حدد من مادة إلى 100 مادة للحفظ'using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(payload->'items')x group by x->'productId' having count(*)>1)then raise exception 'المادة مكررة في طلب التسعير'using errcode='22023';end if;
  for entry in select value from jsonb_array_elements(payload->'items')order by value->>'productId' loop
   if jsonb_typeof(entry) is distinct from 'object' or jsonb_typeof(entry->'productId') is distinct from 'number' then
    raise exception 'بيانات المادة غير صحيحة' using errcode='22023';
   end if;
   if trunc((entry->>'productId')::numeric)<>(entry->>'productId')::numeric then
    raise exception 'رقم المادة غير صحيح' using errcode='22023';
   end if;
   target_product_id:=(entry->>'productId')::bigint;
   if not exists(select from public.products where id=target_product_id) then
    raise exception 'إحدى المواد غير موجودة، حدّث القائمة' using errcode='PT409';
   end if;

   product_changed:=false;
   foreach channel in array array['wholesale','system'] loop
    if channel='system' then
     continue when not (entry ? 'systemPrice');
     setting:=entry->'systemPrice';
    else
     continue when entry ? 'systemPrice' and not (entry ?| array['enabled','minPrice','expectedRevision']);
     setting:=entry;
    end if;
    if jsonb_typeof(setting) is distinct from 'object' or jsonb_typeof(setting->'enabled') is distinct from 'boolean'
     or jsonb_typeof(setting->'expectedRevision') is distinct from 'number' or not(setting ? 'minPrice')
     or jsonb_typeof(setting->'minPrice') not in ('number','null') then
     raise exception 'بيانات سعر المادة غير صحيحة' using errcode='22023';
    end if;
    if (setting->>'expectedRevision')::numeric<0 or trunc((setting->>'expectedRevision')::numeric)<>(setting->>'expectedRevision')::numeric then
     raise exception 'إصدار السعر غير صحيح' using errcode='22023';
    end if;
    expected:=(setting->>'expectedRevision')::bigint;
    minimum:=(setting->>'minPrice')::numeric;
    checked:=(setting->>'enabled')::boolean;
    if minimum is not null and (minimum not between 0 and 1e12 or round(minimum,2)<>minimum) then
     raise exception 'أدخل سعرًا صحيحًا بمرتبتين عشريتين كحد أقصى' using errcode='PT422';
    end if;
    if checked and (minimum is null or minimum<=0) then
     raise exception 'حدد سعرًا موجبًا قبل تفعيله للمادة' using errcode='PT422';
    end if;

    if channel='system' then
     select * into old_price from solar_private.system_product_prices p where p.product_id=target_product_id for update;
    else
     select * into old_price from solar_private.wholesale_product_prices p where p.product_id=target_product_id for update;
    end if;
    if coalesce(old_price.revision,0)<>expected then
     raise exception 'تغيّر سعر %، حدّث القائمة وأعد المحاولة',case when channel='system' then 'المفرد' else 'الجملة' end using errcode='PT409';
    end if;
    continue when (old_price.minimum_price,coalesce(old_price.enabled,false)) is not distinct from (minimum,checked);
    if channel='system' then
     insert into solar_private.system_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
    else
     insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
     changed_ids:=array_append(changed_ids,target_product_id);
    end if;
    insert into solar_private.wholesale_pricing_audit(request_id,actor_id,action,product_id,before_value,after_value)
    values(request_id,actor.id,case when channel='system' then 'system_price' else 'product' end,target_product_id,
      case when old_price.product_id is not null then to_jsonb(old_price) end,
      jsonb_build_object('minPrice',minimum,'enabled',checked,'revision',expected+1));
    product_changed:=true;
   end loop;
   if product_changed then changed_count:=changed_count+1; end if;
  end loop;
  if cardinality(changed_ids)>0 then
   update solar_private.wholesale_pricing_control set revision=revision+1,updated_at=now(),updated_by=actor.id where id;
   notified_count:=solar_private.notify_wholesale_prices(changed_ids);
  end if;
 end if;
 result:=solar_private.wholesale_pricing_state()||jsonb_build_object('changedCount',changed_count,'notifiedCount',notified_count);
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)values(request_id,actor.id,'wholesale_pricing_'||action,payload,result);
 return result;
end $function$;
