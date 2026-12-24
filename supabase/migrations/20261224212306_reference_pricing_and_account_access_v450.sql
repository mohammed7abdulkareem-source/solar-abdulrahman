-- The three independent price lists remain the basis for new receipts.
-- Retire the wholesale minimum, retaining historical audit records and
-- revision checks for old clients. The separate system policy is untouched.
set local lock_timeout='5s';
select pg_advisory_xact_lock(7311,1);
update solar_private.wholesale_pricing_control set enabled=false,revision=revision+1,
 updated_at=clock_timestamp() where id and enabled;
alter table solar_private.wholesale_pricing_control
 add constraint wholesale_reference_only check (enabled is false);

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.guard_wholesale_scope_owner()'::regprocedure) is distinct from 'f3dd40e97ab148542bbdc98406083421' then
  raise exception 'Review changed guard_wholesale_scope_owner before updating';
 end if;
end $guard$;

CREATE OR REPLACE FUNCTION solar_private.guard_wholesale_scope_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if old.kind='sale' and new.created_by is distinct from old.created_by then
  raise exception 'صاحب فاتورة الجملة ثابت. استخدم إجراء نقل الأرباح المخصّص.' using errcode='42501';
 end if;
 return new;
end
$function$;

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.wholesale_scope_effective(uuid, uuid)'::regprocedure) is distinct from 'a84f89e073f13ce12f9416574f52ab19' then
  raise exception 'Review changed wholesale_scope_effective before updating';
 end if;
end $guard$;

CREATE OR REPLACE FUNCTION solar_private.wholesale_scope_effective(subject_id uuid, actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 -- Compatibility only. Never evaluate legacy exemptions or selected users.
 return '{"scopeMode":"all","scopeConfigured":false,"appliesToSubject":false,
 "canOverride":false,"legacyCanOverride":false,"effectiveEnforced":false,"reason":"disabled"}'::jsonb;
end
$function$;

do $patch$
declare fn regprocedure:='solar_private.wholesale_pricing_state_v410_notices()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '8cf4c7e85475e815eca521e1f4d6abd2' then
  raise exception 'Review changed wholesale_pricing_state_v410_notices before updating';
 end if;
 src:=replace(src,$old$'enabled',control.enabled$old$,$new$'enabled',false$new$);
 src:=replace(src,$old$'canOverride',actor.is_admin or coalesce(actor.permissions->>'wholesaleFreePricing','false')='true'$old$,$new$'canOverride',false$new$);
 execute src;
end $patch$;

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.wholesale_pricing_state()'::regprocedure) is distinct from '05ff76233d73f8df3fd26bee8fbe89d8' then
  raise exception 'Review changed wholesale_pricing_state before updating';
 end if;
end $guard$;

CREATE OR REPLACE FUNCTION solar_private.wholesale_pricing_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 return solar_private.wholesale_pricing_state_v410_notices()
  || jsonb_build_object('referenceOnly',true,'pricingSubjectId',auth.uid(),
    'pricingSubjectName',(select solar_private.user_name(display_name,username,honorific)
       from public.profiles where id=auth.uid()));
end
$function$;

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.wholesale_pricing(text, uuid, jsonb)'::regprocedure) is distinct from 'f2d045dc3756ba1911c5a5d6c4d63866' then
  raise exception 'Review changed wholesale_pricing before updating';
 end if;
end $guard$;

CREATE OR REPLACE FUNCTION solar_private.wholesale_pricing(action text DEFAULT 'state'::text, request_id uuid DEFAULT NULL::uuid, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare actor public.profiles; t public.transactions; result jsonb;
begin
 if action is null or jsonb_typeof(payload) is distinct from 'object' then
  raise exception 'طلب تسعير غير صحيح' using errcode='22023';
 end if;
 if action='state'then
  result:=case when payload->'saleMaterialPrices'='true'::jsonb then solar_private.wholesale_sale_price_state()
   else solar_private.wholesale_pricing_state() end;
  if nullif(payload->>'invoiceId','')is not null then
   select * into t from public.transactions where id=(payload->>'invoiceId')::bigint and kind='sale';
   if t.id is null or not solar_private.can_access_invoice(t.created_by,false)then raise exception 'وصل الجملة غير متاح ضمن صلاحياتك'using errcode='42501';end if;
   result:=result||jsonb_build_object('pricingSubjectId',t.created_by,
    'pricingSubjectName',(select solar_private.user_name(display_name,username,honorific)from public.profiles where id=t.created_by));
  end if;
  if t.id is not null or payload->'saleMaterialPrices'='true'::jsonb or not (result @> '{"canManage":true}') then
   select * into actor from public.profiles where id=auth.uid() and active;
   if t.id is not null and not solar_private.warehouse_access_allowed(actor.id,t.warehouse_id) then
    raise exception 'لا تملك صلاحية مخزن الفاتورة' using errcode='42501';
   end if;
   result:=solar_private.project_wholesale_list(result,
     solar_private.invoice_list(actor,t,payload->>'wholesaleTier'),coalesce(payload->'saleMaterialPrices'='true'::jsonb,false));
  end if;
  return result;
 end if;
 if action is distinct from 'save' then
  raise exception 'هذا الإعداد لم يعد متاحاً. حدّث البرنامج لاستخدام قوائم الأسعار.' using errcode='22023';
 end if;
 return solar_private.wholesale_pricing_v410_notices(action,request_id,payload);
end
$function$;

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.wholesale_pricing_v410_notices(text, uuid, jsonb)'::regprocedure) is distinct from '08e02ee197bc7308c1af823511d5044d' then
  raise exception 'Review changed wholesale_pricing_v410_notices before updating';
 end if;
end $guard$;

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
 entry jsonb;minimum numeric;checked boolean;target_product_id bigint;expected bigint;result jsonb;changed_ids bigint[]:='{}';changed_count integer:=0;notified_count integer:=0;
begin
 perform pg_advisory_xact_lock(7311,1);
 select * into actor from public.profiles where id=auth.uid()and active and user_type not in('warehouse','installer');
 if actor.id is null then raise exception 'الدخول بحساب فعال مطلوب'using errcode='42501';end if;
 if action='state'then return solar_private.wholesale_pricing_state();end if;
 if action is distinct from 'save' or jsonb_typeof(payload)is distinct from'object' or request_id is null then raise exception 'طلب تسعير غير صحيح'using errcode='22023';end if;
 if not(actor.is_admin or coalesce(actor.permissions->>'wholesalePricingManage','false')='true')then raise exception 'يتطلب تعديل أسعار المواد صلاحية إدارة الأسعار'using errcode='42501';end if;
 select * into prior from solar_private.finance_requests f where f.request_id=wholesale_pricing_v410_notices.request_id;
 if found then
  if prior.actor_id=actor.id and prior.action='wholesale_pricing_'||action and prior.payload=payload then
   -- Do not replay a catalog captured before a change of access.
   return solar_private.wholesale_pricing_state()||jsonb_build_object(
    'changedCount',prior.response->'changedCount','notifiedCount',prior.response->'notifiedCount');
  end if;
  raise exception 'طلب مكرر ببيانات مختلفة'using errcode='PT409';
 end if;
 select * into control from solar_private.wholesale_pricing_control where id for update;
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

   if not actor.is_admin and not solar_private.can_read_global_stock() and not exists(
     select from solar_private.warehouse_stocks stock where stock.product_id=target_product_id
       and solar_private.warehouse_access_allowed(actor.id,stock.warehouse_id)) then
    raise exception 'هذه المادة خارج نطاق مخازنك المسموحة.' using errcode='42501';
   end if;
   product_changed:=false;
   foreach channel in array array['wholesale','trade','system'] loop
    if channel='system' then
     continue when not (entry ? 'systemPrice');
     setting:=entry->'systemPrice';
    elsif channel='trade' then
     continue when not (entry ? 'tradePrice');
     setting:=entry->'tradePrice';
    else
     continue when entry ?| array['systemPrice','tradePrice'] and not (entry ?| array['enabled','minPrice','expectedRevision']);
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
    elsif channel='trade' then
     select * into old_price from solar_private.trade_product_prices p where p.product_id=target_product_id for update;
    else
     select * into old_price from solar_private.wholesale_product_prices p where p.product_id=target_product_id for update;
    end if;
    if coalesce(old_price.revision,0)<>expected then
     raise exception 'تغيّر سعر %، حدّث القائمة وأعد المحاولة',case channel when 'system' then 'المفرد' when 'trade' then 'الجملة' else 'جملة الجملة' end using errcode='PT409';
    end if;
    continue when (old_price.minimum_price,coalesce(old_price.enabled,false)) is not distinct from (minimum,checked);
    if channel='system' then
     insert into solar_private.system_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
    elsif channel='trade' then
     insert into solar_private.trade_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
     changed_ids:=array_append(changed_ids,target_product_id);
    else
     insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
     changed_ids:=array_append(changed_ids,target_product_id);
    end if;
    insert into solar_private.wholesale_pricing_audit(request_id,actor_id,action,product_id,before_value,after_value)
    values(request_id,actor.id,case channel when 'system' then 'system_price' when 'trade' then 'trade_price' else 'product' end,target_product_id,
      case when old_price.product_id is not null then to_jsonb(old_price) end,
      jsonb_build_object('minPrice',minimum,'enabled',checked,'revision',expected+1,
       'updatedByName',solar_private.user_name(actor.display_name,actor.username,actor.honorific),
       'product',(select jsonb_build_object('name',m.name,'brand',coalesce(b.name,''),'category',coalesce(m.category,''),'code',m.code)
         from public.products m left join public.brands b on b.id=m.brand_id where m.id=target_product_id)));
    product_changed:=true;
   end loop;
   if product_changed then changed_count:=changed_count+1; end if;
  end loop;
  if cardinality(changed_ids)>0 then
   update solar_private.wholesale_pricing_control set revision=revision+1,updated_at=now(),updated_by=actor.id where id;
  end if;
  if changed_count>0 then
   notified_count:=solar_private.notify_price_changes(request_id,actor.id);
  end if;
 result:=solar_private.wholesale_pricing_state()||jsonb_build_object('changedCount',changed_count,'notifiedCount',notified_count);
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)values(request_id,actor.id,'wholesale_pricing_'||action,payload,result);
 return result;
end
$function$;

do $guard$ begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.check_wholesale_floor(bigint, bigint, jsonb, jsonb)'::regprocedure) is distinct from 'a93ba7a68ea24544652069dc1491a114' then
  raise exception 'Review changed check_wholesale_floor before updating';
 end if;
end $guard$;

CREATE OR REPLACE FUNCTION solar_private.check_wholesale_floor(invoice_id bigint, expected_revision bigint, prepared_floors jsonb, expected_tokens jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 invoice public.transactions; control solar_private.wholesale_pricing_control;
 accepted solar_private.wholesale_invoice_pricing; signature jsonb; quotes jsonb; audit_prices jsonb;
begin
 select * into invoice from public.transactions t where t.id=invoice_id and t.kind='sale';
 if invoice.id is null then return;end if;
 perform pg_advisory_xact_lock(7311,1);
 signature:=solar_private.wholesale_economic_signature(invoice_id);
 select * into accepted from solar_private.wholesale_invoice_pricing p
  where p.invoice_id=check_wholesale_floor.invoice_id for update;
 -- Header-only edits and repeated deferred checks preserve the original audit.
 if accepted.invoice_id is not null and accepted.accepted_signature=signature then return;end if;
 if invoice.source_currency is distinct from 'IQD' or invoice.exchange_rate is distinct from 1 then
  raise exception 'تحقق من عملة فاتورة الجملة وسعر الصرف.' using errcode='PT422';
 end if;
 if exists(select from public.transaction_items i where i.transaction_id=invoice_id and
    (i.qty is null or i.qty<=0 or i.qty>='Infinity'::numeric or i.price is null or i.price<0 or i.price>='Infinity'::numeric)) then
  raise exception 'كمية المادة أو سعرها غير صحيح.' using errcode='PT422';
 end if;
 if invoice.total is null or abs(invoice.total)>='Infinity'::numeric or abs(invoice.subtotal)>='Infinity'::numeric then
  raise exception 'مبلغ بيع الجملة غير صحيح.' using errcode='PT422';
 end if;
 -- Validate the integrity of posted IQD receipts independently of the agreed
 -- unit price. An already inconsistent legacy row is not repriced here.
 if (prepared_floors is not null or (accepted.invoice_id is not null and invoice.fx_pricing
   and jsonb_array_length(accepted.accepted_signature->'items')>0
   and (accepted.accepted_signature->>'net')::numeric=(select round(sum((v->>'qty')::numeric*(v->>'price')::numeric),2)
     from jsonb_array_elements(accepted.accepted_signature->'items') v))) then
  if exists(select from public.transaction_items i where i.transaction_id=invoice_id and i.product_id is null)
    or (select round(sum(i.qty*i.price),2) from public.transaction_items i where i.transaction_id=invoice_id)
     is distinct from invoice.subtotal
    or invoice.total is distinct from (invoice.subtotal+case when coalesce(invoice.expenses_on_customer,true) then coalesce(invoice.expenses,0) else 0 end) then
   raise exception 'تحقّق من مواد فاتورة الجملة ومجموعها ومصاريفها.' using errcode='PT422';
  end if;
 end if;
 select * into strict control from solar_private.wholesale_pricing_control where id;
 quotes:=coalesce(prepared_floors,solar_private.sale_list_snapshot(array(
  select distinct i.product_id from public.transaction_items i where i.transaction_id=invoice_id),coalesce(invoice.wholesale_tier,'wholesale')));
 -- A quote verifies only the selected line's reference, never the agreed sale
 -- amount. Changes to another list or another product cannot block this sale.
 if expected_tokens is not null then
  if jsonb_typeof(expected_tokens) is distinct from 'object' or exists(
    select from public.transaction_items i where i.transaction_id=invoice_id
    and (quotes->i.product_id::text->>'floorToken' is null or
       expected_tokens->>i.product_id::text is distinct from quotes->i.product_id::text->>'floorToken')) then
   raise exception 'تغيّر السعر المقرّر لإحدى المواد. حدّث الأسعار وراجع الفاتورة.' using errcode='PT409';
  end if;
 elsif expected_revision is not null and control.revision is distinct from expected_revision then
  raise exception 'تغيّرت أسعار بيع الجملة. حدّث الأسعار وأعد الحفظ.' using errcode='PT409';
 end if;
 select coalesce(jsonb_agg(v-'floorToken' order by (v->>'productId')::bigint),'[]')
 into audit_prices from jsonb_each(quotes) q(k,v);
 insert into solar_private.wholesale_invoice_pricing(invoice_id,accepted_signature,policy_revision,prices_snapshot,enforced,override_used,actor_id,accepted_at)
 values(invoice_id,signature,control.revision,audit_prices,false,false,(select p.id from public.profiles p where p.id=auth.uid() and p.active),now())
 on conflict on constraint wholesale_invoice_pricing_pkey do update set accepted_signature=excluded.accepted_signature,
 policy_revision=excluded.policy_revision,prices_snapshot=excluded.prices_snapshot,enforced=false,
 override_used=false,actor_id=excluded.actor_id,accepted_at=excluded.accepted_at;
end
$function$;
-- Each change to access (including a warehouse-only change) invalidates
-- protected screens and pending quotes without revising any financial entry.
set local lock_timeout='5s';
select pg_advisory_xact_lock(7311,1);
alter table public.profiles add column access_revision bigint not null default 0 check (access_revision>=0);

create function solar_private.track_account_access() returns trigger
 language plpgsql set search_path='' as $access$
begin
 new.permissions:=new.permissions-'wholesaleFreePricing';
 if tg_op='UPDATE' then
  if (new.active,new.user_type,new.is_admin,new.permissions,new.access_revision)
    is distinct from (old.active,old.user_type,old.is_admin,old.permissions,old.access_revision) then
   new.access_revision:=old.access_revision+1;
  end if;
 end if;
 return new;
end $access$;
revoke all on function solar_private.track_account_access() from public,anon,authenticated;
-- Run after the existing warehouse and fixed-role normalizers.
create trigger solar_zzz_access_revision before insert or update on public.profiles
 for each row execute function solar_private.track_account_access();

-- One private journal for both user administration and the other two
-- entry points that can change a user's price basis or warehouse rights.
create table solar_private.account_access_log (
 id bigint generated always as identity primary key,
 target_id uuid not null,
 actor_id uuid not null,
 source text not null check(source in ('wizard','prices','inventory','removal')),
 created_at timestamptz not null default clock_timestamp(),
 before_access jsonb not null,
 after_access jsonb not null,
 check(before_access<>after_access)
);
create index account_access_log_target on solar_private.account_access_log(target_id,id desc);
alter table solar_private.account_access_log enable row level security;
revoke all on table solar_private.account_access_log from public,anon,authenticated;
revoke all on sequence solar_private.account_access_log_id_seq from public,anon,authenticated;
-- Only explicitly selected access fields can appear in the directory.
create function solar_private.staff_access_snapshot(account jsonb)
 returns jsonb language sql immutable set search_path='' as $access$
 select jsonb_build_object('active',account->'active','is_admin',account->'is_admin',
  'user_type',account->'user_type','warehouse',account->'warehouse',
  'permissions',coalesce((select jsonb_object_agg(k,v) from jsonb_each(account->'permissions') f(k,v)
   where (jsonb_typeof(v)='boolean' or k='installerIds' and jsonb_typeof(v)='array')
    and k not in ('wholesaleFreePricing','all','ownSales','ownCustomers','ownPayments','ownProfit')),'{}'::jsonb))
$access$;
revoke all on function solar_private.staff_access_snapshot(jsonb) from public,anon,authenticated;

-- Freeze legacy display preferences before an unrelated switch changes
-- their defaults. In particular, enabling stock for transfers must not
-- reveal costs. Re-enabling costs later needs an explicit grant.
create function solar_private.preserved_stock_display(person public.profiles,personal boolean)
 returns jsonb language plpgsql stable set search_path='' as $access$
declare visible jsonb;
begin
 person.active:=true;
 visible:=solar_private.stock_price_permissions(person);
 return jsonb_build_object(
  'stockCost',not personal and visible->'cost'='true',
  'stockWholesalePrice',visible @> '{"wholesale":true}' or visible @> '{"trade":true}',
  'stockRetailPrice',visible->'retail');
end $access$;
revoke all on function solar_private.preserved_stock_display(public.profiles,boolean) from public,anon,authenticated;

create function solar_private.record_access_change(person uuid,editor uuid,via text,prior jsonb)
 returns void language plpgsql set search_path='' as $access$
declare old_access jsonb:=solar_private.staff_access_snapshot(prior);
 new_access jsonb:=solar_private.staff_access_snapshot(solar_private.staff_wizard_user(person));
begin
 if old_access is distinct from new_access then
  insert into solar_private.account_access_log(target_id,actor_id,source,before_access,after_access)
   values(person,editor,via,old_access,new_access);
 end if;
end $access$;
revoke all on function solar_private.record_access_change(uuid,uuid,text,jsonb) from public,anon,authenticated;

do $patch$
declare fn regprocedure:='solar_private.staff_has_history(uuid)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'd531a619bfb50fe7a59f7d7645f8947f' then
  raise exception 'Review changed staff_has_history before updating';
 end if;
 src:=replace(src,$old$'warehouse_access','warehouse_access_audit','wholesale_pricing_users'$old$,$new$'warehouse_access','warehouse_access_audit','account_access_log','wholesale_pricing_users'$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='public.solar_admin_user_wizard(uuid, text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '39f780dbd775557e899710b86a61a042' then
  raise exception 'Review changed solar_admin_user_wizard before updating';
 end if;
 src:=replace(src,$old$  return jsonb_build_object('users',$old$,$new$  return jsonb_build_object('accessHistory',coalesce((
    select jsonb_object_agg(subject.id,history.changes) from public.profiles subject
    cross join lateral (
     select jsonb_agg(jsonb_build_object('at',q.created_at,
       'actor',coalesce(solar_private.user_name(who.display_name,who.username,who.honorific),'إدارة الشركة'),
       'source',q.source,'before',q.before_access,'after',q.after_access)
       order by q.id desc) changes
     from (select r.id,r.created_at,r.actor_id,r.source,r.before_access,r.after_access
      from solar_private.account_access_log r where r.target_id=subject.id
      order by r.id desc limit 5) q
      left join public.profiles who on who.id=q.actor_id
    ) history where history.changes is not null),'{}'::jsonb),
   'users',$new$);
 src:=replace(src,$old$  if uid=actor.id and(not new_active$old$,$new$  requested_grants:=requested_grants-'wholesaleFreePricing';
  if uid=actor.id and(not new_active$new$);
 src:=replace(src,$old$  update public.profiles set is_admin=role_name='admin',$old$,$new$  update public.profiles set access_revision=access_revision+case when scope_changed then 1 else 0 end,
   is_admin=role_name='admin',$new$);
 src:=replace(src,$old$ insert into solar_private.staff_admin_requests(request_id,actor_id,target_id,action,payload,response) values$old$,$new$ if action in('finalize','remove') then
  perform solar_private.record_access_change(uid,actor.id,case when action='remove' then 'removal' else 'wizard' end,current_profile);
 end if;
 insert into solar_private.staff_admin_requests(request_id,actor_id,target_id,action,payload,response) values$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='solar_private.profit_basis_users(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '4caeb17657660b7bf7362dcbc2484165' then
  raise exception 'Review changed profit_basis_users before updating';
 end if;
 src:=replace(src,$old$ changes jsonb; num integer;$old$,$new$ prior_accounts jsonb; person_id uuid; changes jsonb; num integer;$new$);
 src:=replace(src,$old$ update public.profiles p set permissions=coalesce(p.permissions,'{}'::jsonb)||jsonb_build_object($old$,$new$ select jsonb_object_agg(c.id,solar_private.staff_wizard_user(c.id)) into prior_accounts
 from jsonb_to_recordset(changes)c(id uuid,enabled boolean) join public.profiles p on p.id=c.id
 where (coalesce(p.permissions @> '{"profitUsesWholesalePrice":true}',false)) is distinct from c.enabled;
 update public.profiles p set permissions=coalesce(p.permissions,'{}'::jsonb)
  ||solar_private.preserved_stock_display(p,c.enabled)||jsonb_build_object($new$);
 src:=replace(src,$old$ insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)$old$,$new$ for person_id in select key::uuid from jsonb_each(prior_accounts) loop
  perform solar_private.record_access_change(person_id,actor,'prices',prior_accounts->person_id::text);
 end loop;
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='solar_private.inventory(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '31d324b3140b8e7c509a7aae4f939ae2' then
  raise exception 'Review changed inventory before updating';
 end if;
 src:=replace(src,$old$    'representative',(select case when p.permissions$old$,$new$    'accessRevision',(select p.access_revision from public.profiles p where p.id=(x.value->>'id')::uuid),
    'representative',(select case when p.permissions$new$);
 src:=replace(src,$old$ target public.profiles;access_before jsonb;$old$,$new$ prior_account jsonb;target public.profiles;access_before jsonb;$new$);
 src:=replace(src,$old$ select * into old_request from solar_private.inventory_requests where id=request_id;$old$,$new$ -- Recheck the actor after waiting for another administrator's change.
 select * into person from public.profiles where id=auth.uid() and active;
 if person.id is null or person.user_type='installer' or
   (action='access_save' and (not person.is_admin or person.user_type='warehouse')) then
  raise exception 'لم تعد تملك صلاحية هذه العملية.' using errcode='42501';
 end if;
 select * into old_request from solar_private.inventory_requests where id=request_id;$new$);
 src:=replace(src,$old$  select to_jsonb(a) into access_before from solar_private.warehouse_access$old$,$new$  if payload ? 'accessRevision' and payload->'accessRevision' is distinct from to_jsonb(target.access_revision) then
   raise exception 'تغيّرت صلاحيات الحساب. حدّث بيانات المخازن وراجع التعديل.' using errcode='PT409';
  end if;
  prior_account:=solar_private.staff_wizard_user(target.id);
  select to_jsonb(a) into access_before from solar_private.warehouse_access$new$);
 src:=replace(src,$old$  if target.user_type<>'warehouse' and(from_primary or to_primary or between_other) then update public.profiles set permissions=coalesce(permissions,'{}'::jsonb)||'{"stock":true}' where id=target.id;end if;$old$,$new$  if (prior_account->'warehouse') is distinct from (solar_private.staff_wizard_user(target.id)->'warehouse')
    or (target.user_type<>'warehouse' and (from_primary or to_primary or between_other)
        and not (target.permissions @> '{"stock":true}')) then
   update public.profiles set access_revision=access_revision+1,permissions=case
    when target.user_type<>'warehouse' and(from_primary or to_primary or between_other)
     and not (target.permissions @> '{"stock":true}') then coalesce(permissions,'{}'::jsonb)
      ||solar_private.preserved_stock_display(target,target.permissions @> '{"profitUsesWholesalePrice":true}')
      ||'{"stock":true}' else permissions end
    where id=target.id;
  end if;
  perform solar_private.record_access_change(target.id,person.id,'inventory',prior_account);$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='solar_private.invoice_save(uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'dc5e0170adee9d1dfa4edeace5615bcc' then
  raise exception 'Review changed invoice_save before updating';
 end if;
 src:=replace(src,$old$ if not cached and payload->>'kind' in('sale','system') then
  if before_row.id is not null then select coalesce(jsonb_agg(to_jsonb(i))$old$,$new$ if not cached and payload->>'kind' in('sale','system','purchase') then
  -- Resolve permissions again after taking the same write lock as the wizard.
  -- Old clients still face the live role, warehouse, tier and sale checks.
  select * into seller from public.profiles where id=auth.uid() and active;
  if seller.id is null or seller.user_type in ('warehouse','installer') or
     not (seller.is_admin or solar_private.any_feature(seller.permissions,payload->>'kind')) then
   raise exception 'لم تعد لديك صلاحية حفظ الفاتورة.' using errcode='42501';
  end if;
  if payload ? 'accessRevision' and payload->'accessRevision' is distinct from to_jsonb(seller.access_revision) then
   raise exception 'تغيّرت صلاحيات الحساب. حدّث بياناتك وراجع الفاتورة قبل الحفظ.' using errcode='PT409';
  end if;
 end if;
 if not cached and payload->>'kind' in('sale','system') then
  if before_row.id is not null then select coalesce(jsonb_agg(to_jsonb(i))$new$);
 src:=replace(src,$old$   select * into seller from public.profiles where id=auth.uid() and active;
   sale_list:=$old$,$new$   sale_list:=$new$);
 execute src;
end $patch$;
-- The role limits what the actor can do today, not which posted profits
-- exist in the company books. Only administrators can select another owner.
set local lock_timeout='5s';
create function solar_private.has_profit_history(person uuid)
 returns boolean language sql stable set search_path='' as $history$
 select exists(select from public.transactions t where
  (case when t.kind in('sale','system') then coalesce(
     (select a.owner_id from solar_private.invoice_profit_owners a where a.invoice_id=t.id),t.cashbox_user_id,t.created_by)
    else coalesce(t.cashbox_user_id,t.created_by) end)=person and
  (t.kind in ('sale','system','profit_expense','profit_distribution') or t.cash_purpose in('expense','external_profit')))
  or exists(select from public.solar_cash_entries e where e.owner_id=person and e.entry_type='handover_expense')
  or exists(select from solar_private.profit_balance_adjustments a where a.owner_id=person)
  or exists(select from solar_private.profit_checkpoints c where c.owner_id=person)
  or exists(select from solar_private.profit_settlements s where s.owner_id=person)
  or exists(select from solar_private.supplier_fx_entries e where e.owner_id=person and e.gain<>0)
  or exists(select from solar_private.wallet_fx_entries e where e.owner_id=person and e.gain<>0)
$history$;
revoke all on function solar_private.has_profit_history(uuid) from public,anon,authenticated;

do $patch$
declare fn regprocedure:='solar_private.profit_balance(jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'bc53b3ff1227deb78f19a42d205dcbe6' then
  raise exception 'Review changed profit_balance before updating';
 end if;
 src:=replace(src,$old$from public.profiles where id=uid and user_type not in('installer','warehouse')$old$,$new$from public.profiles where id=uid and (user_type not in('installer','warehouse') or (actor.is_admin and solar_private.has_profit_history(id)))$new$);
 src:=replace(src,$old$where (all_owners or id=uid) and user_type not in('installer','warehouse')$old$,$new$where (all_owners or id=uid) and (user_type not in('installer','warehouse') or (actor.is_admin and solar_private.has_profit_history(id)))$new$);
 src:=replace(src,$old$select id from public.profiles where user_type not in ('installer','warehouse')$old$,$new$select id from public.profiles where user_type not in ('installer','warehouse') or solar_private.has_profit_history(id)$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='solar_private.profit_report_users(date, date, text)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '24781b206a7f23983122a687a6476a32' then
  raise exception 'Review changed profit_report_users before updating';
 end if;
 src:=replace(src,$old$from public.profiles p where p.user_type not in ('installer','warehouse')$old$,$new$from public.profiles p where p.user_type not in ('installer','warehouse') or solar_private.has_profit_history(p.id)$new$);
 execute src;
end $patch$;

do $patch$
declare fn regprocedure:='solar_private.activity_financial_details(profiles, date, date)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'acde691f7a1a7eba83b7d8b30753657e' then
  raise exception 'Review changed activity_financial_details before updating';
 end if;
 src:=replace(src,$old$'accounting',case when person.user_type not in ('warehouse','installer') then$old$,$new$'accounting',case when person.user_type not in ('warehouse','installer') or solar_private.has_profit_history(person.id) then$new$);
 execute src;
end $patch$;
