-- Existing wholesale rows remain the bulk list ("جملة الجملة"). The new
-- list ("الجملة") starts empty. No sale, posted cost or stock is rewritten.
set local lock_timeout='5s';

create table solar_private.trade_product_prices (
 product_id bigint primary key references public.products(id) on delete cascade,
 minimum_price numeric check (minimum_price is null or
   (minimum_price between 0 and 1000000000000 and round(minimum_price,2)=minimum_price)),
 enabled boolean not null default false,
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id) on delete set null,
 check(not enabled or (minimum_price is not null and minimum_price>0))
);
create index trade_product_prices_editor on solar_private.trade_product_prices(updated_by);
alter table solar_private.trade_product_prices enable row level security;
revoke all on solar_private.trade_product_prices from public, anon, authenticated;

-- Old, unmarked wholesale invoices have always used the original bulk list.
alter table public.transactions add column wholesale_tier text
 check (wholesale_tier is null or (kind='sale' and wholesale_tier in ('wholesale','trade')));

create function solar_private.sale_list(grants jsonb)
returns text language sql immutable set search_path='' as $$
 select case when grants @> '{"tradeWholesale":true}' then 'trade' else 'wholesale' end
$$;

create function solar_private.selected_product_price(material bigint, tier text)
returns numeric language sql stable set search_path='' as $$
 select case tier
  when 'trade' then (select minimum_price from solar_private.trade_product_prices p
                    where p.product_id=material and p.enabled and p.minimum_price>0)
  when 'wholesale' then solar_private.personal_product_price(material)
 end
$$;

-- Use the existing quote function for old invoices. The list is part of
-- the trade quote so a token from a different list cannot be reused.
create function solar_private.sale_list_snapshot(product_ids bigint[],tier text)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 if tier='wholesale' then return solar_private.wholesale_floor_snapshot(product_ids);end if;
 if tier is distinct from 'trade' then raise exception 'قائمة الأسعار غير صحيحة' using errcode='22023';end if;
 return (
  with quotes as materialized (
   select p.id,r.minimum_price,coalesce(r.enabled,false) as enabled,coalesce(r.revision,0) as revision,
    case when r.enabled then 'configured' else 'cost' end as source,
    case when r.enabled then r.minimum_price else solar_private.current_unit_cost(p.id,p.cost_basis,p.cost) end as floor
   from public.products p left join solar_private.trade_product_prices r on r.product_id=p.id
   where p.id=any(product_ids)
  )
  select coalesce(jsonb_object_agg(q.id,jsonb_build_object(
   'productId',q.id,'minPrice',q.minimum_price,'enabled',q.enabled,'revision',q.revision,
   'floorSource',q.source,'effectiveMinPrice',q.floor,'floorToken',
   encode(sha256(convert_to(concat_ws('|',tier,q.id,q.source,trim_scale(q.floor),k.secret),'UTF8')),'hex')
  )),'{}'::jsonb)
  from quotes q cross join solar_private.wholesale_floor_token_key k
 );
end $$;

-- The cashier sends only a stale-form check. The actual list always
-- comes from the active account or the immutable invoice being edited.
create function solar_private.invoice_list(person public.profiles, saved public.transactions, requested text)
returns text language plpgsql stable set search_path='' as $$
declare assigned text:=solar_private.sale_list(person.permissions); tier text;
begin
 if person.id is null or not person.active or person.user_type in('warehouse','installer')
   or not (person.is_admin or person.permissions @> '{"sale":true}') then
  raise exception 'لا تملك صلاحية بيع الجملة.' using errcode='42501';
 end if;
 tier:=case when saved.id is null then assigned else coalesce(saved.wholesale_tier,'wholesale') end;
 if not person.is_admin and tier<>assigned then
  raise exception 'تعود هذه الفاتورة إلى قائمة أسعار أخرى. راجع الإدارة لتعديلها.' using errcode='42501';
 end if;
 if requested is not null and requested<>tier then
  raise exception 'تغيّرت قائمة أسعار الحساب. حدّث الفاتورة وراجع الأسعار.' using errcode='PT409';
 end if;
 return tier;
end $$;

create function solar_private.protect_sale_list()
returns trigger language plpgsql security definer set search_path='' as $$
declare assigned text;
begin
 if tg_op='UPDATE' then
  if old.wholesale_tier is distinct from new.wholesale_tier or
   (old.kind is distinct from new.kind and (old.kind='sale' or new.kind='sale')) then
   raise exception 'قائمة أسعار الوصل المحفوظ ثابتة.' using errcode='42501';
  end if;
 elsif new.kind='sale' then
  select solar_private.sale_list(p.permissions) into assigned from public.profiles p where p.id=new.created_by;
  assigned:=coalesce(assigned,'wholesale');
  if new.wholesale_tier is not null and new.wholesale_tier<>assigned then
   raise exception 'قائمة البيع لا تطابق صلاحية الحساب.' using errcode='42501';
  end if;
  new.wholesale_tier:=assigned;
 end if;
 return new;
end $$;
create trigger protect_sale_list before insert or update of kind,wholesale_tier on public.transactions
 for each row execute function solar_private.protect_sale_list();

revoke all on function solar_private.sale_list(jsonb), solar_private.selected_product_price(bigint,text),
 solar_private.sale_list_snapshot(bigint[],text), solar_private.invoice_list(public.profiles,public.transactions,text),
 solar_private.protect_sale_list() from public, anon, authenticated;

-- Preserve the single assigned wholesale list across the fixed-role normalizers and legacy account edits.

do $patch$
declare
 fn regprocedure:='solar_private.enforce_own_user_scope()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'd59c1adb4da36b4ff4f84e77e45c3a76' then
  raise exception 'Review changed solar_private.enforce_own_user_scope before updating';
 end if;
 src:=replace(src,$needle$roles||array['stockViewConfigured'$needle$,$value$roles||array['tradeWholesale','stockViewConfigured'$value$);
 src:=replace(src,$needle$  if submitted ? 'installerIds' then$needle$,$value$  if submitted @> '{"tradeWholesale":true}' then
   new.permissions:=new.permissions||'{"tradeWholesale":true}'::jsonb;
  end if;
  if submitted ? 'installerIds' then$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.normalize_warehouse_profile()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'c35af27c0ab986b469e47fe887fa2403' then
  raise exception 'Review changed solar_private.normalize_warehouse_profile before updating';
 end if;
 src:=replace(src,$needle$||case when new.permissions @>$needle$,$value$||case when new.permissions @> '{"tradeWholesale":true}' then '{"tradeWholesale":true}'::jsonb else '{}'::jsonb end
    ||case when new.permissions @>$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='public.solar_admin_user_wizard(uuid, text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '5c041d08149720afe31cacc5196268fd' then
  raise exception 'Review changed public.solar_admin_user_wizard before updating';
 end if;
 src:=replace(src,$needle$  field_prices:='{}'::jsonb;$needle$,$value$  if not (requested_grants ? 'tradeWholesale') and target.permissions @> '{"tradeWholesale":true}' then
   requested_grants:=requested_grants||'{"tradeWholesale":true}'::jsonb;
  end if;
  field_prices:='{}'::jsonb;$value$);
 src:=replace(src,$needle$permissions=case role_name when 'admin' then$needle$,$value$permissions=(case role_name when 'admin' then$value$);
 src:=replace(src,$needle$else requested_grants-'all' end,updated_at=$needle$,$value$else requested_grants-'all' end)
    || case when requested_grants @> '{"tradeWholesale":true}' then '{"tradeWholesale":true}'::jsonb else '{}'::jsonb end,
   updated_at=$value$);
 execute src;
end $patch$;

-- Keep quantity visibility, cost permissions and the system price independent of wholesale list assignment.

do $patch$
declare
 fn regprocedure:='solar_private.stock_price_permissions(profiles)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'a17ba9a468edbd2dc798d6456d119b48' then
  raise exception 'Review changed solar_private.stock_price_permissions before updating';
 end if;
 src:=replace(src,$needle$ return jsonb_build_object('cost',costs,'wholesale',wholesale,'retail',retail);$needle$,$value$ if wholesale and p.is_admin and p.user_type not in ('warehouse','installer') then
  return jsonb_build_object('cost',costs,'wholesale',true,'trade',true,'retail',retail);
 elsif wholesale and grants @> '{"tradeWholesale":true}' then
  return jsonb_build_object('cost',costs,'wholesale',false,'trade',true,'retail',retail);
 end if;
 return jsonb_build_object('cost',costs,'wholesale',wholesale,'retail',retail);$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.stock_price_fields(products, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'faf3c77c559a100b0be1f45bb63ec210' then
  raise exception 'Review changed solar_private.stock_price_fields before updating';
 end if;
 src:=replace(src,$needle$ wholesale_price numeric;$needle$,$value$ trade boolean:=rights @> '{"trade":true}';
 trade_price numeric;
 wholesale_price numeric;$value$);
 src:=replace(src,$needle$ if costs or (wholesale$needle$,$value$ if trade then trade_price:=solar_private.selected_product_price(product.id,'trade');end if;
 if costs or (trade and trade_price is null) or (wholesale$value$);
 src:=replace(src,$needle$ if retail then
  result:=$needle$,$value$ if trade then
  result:=result||jsonb_build_object('tradePrice',coalesce(trade_price,actual),
    'tradePriceSource',case when trade_price is null then 'cost' else 'configured' end);
 end if;
 if retail then
  result:=$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.quick_material_results(profiles, text, integer)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'fb989131bc9cfa56840e876a0af3d54f' then
  raise exception 'Review changed solar_private.quick_material_results before updating';
 end if;
 src:=replace(src,$needle$array['wholesalePriceSource','retailPriceSource']$needle$,$value$array['wholesalePriceSource','tradePriceSource','retailPriceSource']$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.installer_stock(profiles, text, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '582bf58abb61fe76d10b6395f7b7c572' then
  raise exception 'Review changed solar_private.installer_stock before updating';
 end if;
 src:=replace(src,$needle$array['wholesalePriceSource','retailPriceSource']$needle$,$value$array['wholesalePriceSource','tradePriceSource','retailPriceSource']$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.inventory_catalog(bigint)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '70df3480050e001e41ee63e578adb657' then
  raise exception 'Review changed solar_private.inventory_catalog before updating';
 end if;
 src:=replace(src,$needle$solar_private.personal_product_price(m.id)$needle$,$value$solar_private.selected_product_price(m.id,solar_private.sale_list(p.permissions))$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.inventory(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'e6910531be40e28cd3859ff5af8fbb23' then
  raise exception 'Review changed solar_private.inventory before updating';
 end if;
 src:=replace(src,$needle$array['wholesalePriceSource','retailPriceSource']$needle$,$value$array['wholesalePriceSource','tradePriceSource','retailPriceSource']$value$);
 src:=replace(src,$needle$solar_private.personal_product_price(m.id)$needle$,$value$solar_private.selected_product_price(m.id,solar_private.sale_list(person.permissions))$value$);
 src:=replace(src,$needle$(rights @> '{"wholesale":true}' or rights @> '{"retail":true}')$needle$,$value$(rights @> '{"wholesale":true}' or rights @> '{"trade":true}' or rights @> '{"retail":true}')$value$);
 src:=replace(src,$needle$and person.permissions @> '{"salesOffice":true,"stockViewConfigured":true,"system":true}'$needle$,$value$and solar_private.viewer_uses_personal_prices() and person.permissions @> '{"system":true}'$value$);
 execute src;
end $patch$;

-- Capture the assigned list for both the employee profit basis and a later, accepted profit transfer.

do $patch$
declare
 fn regprocedure:='solar_private.receipt_reference_price(bigint, bigint)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '0d8dbc66e79ad9dde58c579880d6e048' then
  raise exception 'Review changed solar_private.receipt_reference_price before updating';
 end if;
 src:=replace(src,$needle$when 'sale' then solar_private.personal_product_price($2)$needle$,$value$when 'sale' then solar_private.selected_product_price($2,coalesce(t.wholesale_tier,'wholesale'))$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.check_wholesale_floor(bigint, bigint, jsonb, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '89c50f8ecf2bd98d63b5f84835022550' then
  raise exception 'Review changed solar_private.check_wholesale_floor before updating';
 end if;
 src:=replace(src,$needle$floors:=coalesce(prepared_floors,solar_private.wholesale_floor_snapshot(array($needle$,$value$floors:=coalesce(prepared_floors,solar_private.sale_list_snapshot(array($value$);
 src:=replace(src,$needle$i where i.transaction_id=invoice_id)));$needle$,$value$i where i.transaction_id=invoice_id),coalesce(invoice.wholesale_tier,'wholesale')));$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.invoice_save(uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '22f94e72d524a966339dd38c0f5924f0' then
  raise exception 'Review changed solar_private.invoice_save before updating';
 end if;
 src:=replace(src,$needle$declare invoice_result jsonb;$needle$,$value$declare seller public.profiles; sale_list text; invoice_result jsonb;$value$);
 src:=replace(src,$needle$   wholesale_floors:=solar_private.wholesale_floor_snapshot(array(select distinct (v->>'id')::bigint from jsonb_array_elements(payload->'items')v));$needle$,$value$   select * into seller from public.profiles where id=auth.uid() and active;
   sale_list:=solar_private.invoice_list(seller,before_row,payload->>'wholesaleTier');
   wholesale_floors:=solar_private.sale_list_snapshot(
    array(select distinct (v->>'id')::bigint from jsonb_array_elements(payload->'items')v),sale_list);$value$);
 src:=replace(src,$needle$ if not cached and payload ? 'approvedInstallationExpenses' then$needle$,$value$ if payload ? 'wholesaleTier' and (payload->>'kind' is distinct from 'sale'
      or jsonb_typeof(payload->'wholesaleTier') is distinct from 'string') then
  raise exception 'قائمة الجملة مخصّصة لوصل بيع الجملة فقط.' using errcode='22023';
 end if;
 if not cached and payload ? 'approvedInstallationExpenses' then$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.invoice_save_v333(uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'c500a632da4c1a458e66e87409bd49f6' then
  raise exception 'Review changed solar_private.invoice_save_v333 before updating';
 end if;
 src:=replace(src,$needle$jsonb_build_object('expensesOnCustomer',coalesce(invoice.expenses_on_customer,true))$needle$,$value$jsonb_build_object('wholesaleTier',coalesce(invoice.wholesale_tier,'wholesale'),'expensesOnCustomer',coalesce(invoice.expenses_on_customer,true))$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.profit_balance(jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'd0320e02aeb9dec2ac31642d73ee4e7d' then
  raise exception 'Review changed solar_private.profit_balance before updating';
 end if;
 src:=replace(src,$needle$       ) || case when actor.is_admin then jsonb_build_object($needle$,$value$       ) || case when payload->'includePriceList'='true'::jsonb and t.kind='sale' then
       jsonb_build_object('wholesaleTier',coalesce(t.wholesale_tier,'wholesale')) else '{}'::jsonb end
       || case when actor.is_admin then jsonb_build_object($value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.profit_detail_on_basis(text, uuid, boolean)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '21cbb203a7b03477559225b0285dd5b7' then
  raise exception 'Review changed solar_private.profit_detail_on_basis before updating';
 end if;
 src:=replace(src,$needle$'personalBasis',personal and solar_private.profit_uses_material_prices(t.id)$needle$,$value$'wholesaleTier',case when t.kind='sale' then coalesce(t.wholesale_tier,'wholesale') end,
     'personalBasis',personal and solar_private.profit_uses_material_prices(t.id)$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.profit_basis_user_state()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '493dec4e5cd4214e4bbd53a1c7e81047' then
  raise exception 'Review changed solar_private.profit_basis_user_state before updating';
 end if;
 src:=replace(src,$needle$p.active,p.updated_at,$needle$,$value$p.active,p.updated_at,solar_private.sale_list(p.permissions) as tier,(p.permissions @> '{"sale":true}') as sells,$value$);
 src:=replace(src,$needle$'active',active,'enabled',enabled$needle$,$value$'active',active,'enabled',enabled,'wholesaleTier',tier,'sellsWholesale',sells$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.activity_financial_details(profiles, date, date)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'f45726bebba14621a9c9331c2d1003d7' then
  raise exception 'Review changed solar_private.activity_financial_details before updating';
 end if;
 src:=replace(src,$needle$'totalIQD',s.total,'recognized',s.recognized,$needle$,$value$'totalIQD',s.total,'recognized',s.recognized,
    'wholesaleTier',case when s.kind='sale' then coalesce((s.invoice).wholesale_tier,'wholesale') end,$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.lock_reset_tables()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '9a375b4c7407034b5000cba63c6b94be' then
  raise exception 'Review changed solar_private.lock_reset_tables before updating';
 end if;
 src:=replace(src,$needle$solar_private.system_product_prices$needle$,$value$solar_private.system_product_prices,solar_private.trade_product_prices$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.reset_snapshot()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'b885c7568c4898f68a9f310e0e1dc37c' then
  raise exception 'Review changed solar_private.reset_snapshot before updating';
 end if;
 src:=replace(src,$needle$'solar_private.system_product_prices'$needle$,$value$'solar_private.system_product_prices','solar_private.trade_product_prices'$value$);
 execute src;
end $patch$;

-- Only the price editor sees all three editable settings. Sale forms,
-- including administrative ones, receive the one applicable list.
create function solar_private.project_wholesale_list(snapshot jsonb, tier text, expose_quote boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare prices jsonb; quoted jsonb; private_cost boolean:=solar_private.viewer_uses_personal_prices();
begin
 if tier='trade' then
  quoted:=solar_private.sale_list_snapshot(array(select (i->>'id')::bigint
    from jsonb_array_elements(snapshot->'products') i),'trade');
 end if;
 select coalesce(jsonb_agg(
   (item-array['systemPrice','tradePrice','updatedByName','updatedAt','minPrice'])
   ||case when tier='trade' then
    jsonb_build_object('enabled',quote->'enabled','minPrice',case when quote->'enabled'='true'::jsonb then quote->'minPrice' end,
      'floorSource',quote->'floorSource','floorToken',quote->'floorToken','revision',quote->'revision',
      'effectiveMinPrice',case when quote->>'floorSource'='configured' or not private_cost
       or (expose_quote and ((select solar_private.can_read_global_stock()) or exists (
         select from solar_private.warehouse_stocks w where w.product_id=(item->>'id')::bigint
          and solar_private.warehouse_access_allowed(auth.uid(),w.warehouse_id))))
       then quote->'effectiveMinPrice' end)
    else jsonb_build_object('minPrice',case when item->'enabled'='true'::jsonb then item->'minPrice' end) end
   ||case when private_cost then jsonb_build_object('cost',case
      when tier='trade' and quote->'enabled'='true'::jsonb then quote->'minPrice'
      when tier='wholesale' and item->'enabled'='true'::jsonb then item->'minPrice' end)
     else '{}'::jsonb end order by n),'[]'::jsonb)
 into prices from jsonb_array_elements(snapshot->'products') with ordinality as products(item,n)
 cross join lateral (select quoted->(item->>'id') as quote) q;
 return (snapshot-array['eligibleUsers','selectedUserIds'])||
   jsonb_build_object('products',prices,'wholesaleTier',tier);
end $$;
revoke all on function solar_private.project_wholesale_list(jsonb,text,boolean) from public,anon,authenticated;

do $patch$
declare
 fn regprocedure:='solar_private.wholesale_pricing_state_v410_notices()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'd943e85b9b3f0f5bf647c606fd8c6f16' then
  raise exception 'Review changed solar_private.wholesale_pricing_state_v410_notices before updating';
 end if;
 src:=replace(src,$needle$jsonb_build_object('systemPrice',jsonb_build_object($needle$,$value$jsonb_build_object('tradePrice',jsonb_build_object(
      'minPrice',tp.minimum_price,'enabled',coalesce(tp.enabled,false),'revision',coalesce(tp.revision,0),
      'updatedAt',tp.updated_at,'updatedByName',solar_private.user_name(te.display_name,te.username,te.honorific),
      'floorSource',case when tp.enabled then 'configured' else 'cost' end,
      'effectiveMinPrice',case when tp.enabled then tp.minimum_price when not private_cost then (item->>'cost')::numeric end
     ),'systemPrice',jsonb_build_object($value$);
 src:=replace(src,$needle$left join solar_private.system_product_prices sp$needle$,$value$left join solar_private.trade_product_prices tp on tp.product_id=(item->>'id')::bigint
   left join public.profiles te on te.id=tp.updated_by
   left join solar_private.system_product_prices sp$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.wholesale_pricing_state()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'e7875e8e7e534b15a8baf2d5ea3e60ba' then
  raise exception 'Review changed solar_private.wholesale_pricing_state before updating';
 end if;
 src:=replace(src,$needle$'isAdmin',p.is_admin,'selected'$needle$,$value$'isAdmin',p.is_admin,'wholesaleTier',solar_private.sale_list(p.permissions),'selected'$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.wholesale_pricing(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'b6610cd6f907d8dede521687e3bc567b' then
  raise exception 'Review changed solar_private.wholesale_pricing before updating';
 end if;
 src:=replace(src,$needle$  return result;
 end if;
 if action not in('scope','configure')then$needle$,$value$  if t.id is not null or payload->'saleMaterialPrices'='true'::jsonb or not (result @> '{"canManage":true}') then
   select * into actor from public.profiles where id=auth.uid() and active;
   if t.id is not null and not solar_private.warehouse_access_allowed(actor.id,t.warehouse_id) then
    raise exception 'لا تملك صلاحية مخزن الفاتورة' using errcode='42501';
   end if;
   result:=solar_private.project_wholesale_list(result,
     solar_private.invoice_list(actor,t,payload->>'wholesaleTier'),coalesce(payload->'saleMaterialPrices'='true'::jsonb,false));
  end if;
  return result;
 end if;
 if action not in('scope','configure')then$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.wholesale_pricing_v410_notices(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '90e42d87692d4b709976ae89ba355b13' then
  raise exception 'Review changed solar_private.wholesale_pricing_v410_notices before updating';
 end if;
 src:=replace(src,$needle$array['wholesale','system'] loop$needle$,$value$array['wholesale','trade','system'] loop$value$);
 src:=replace(src,$needle$setting:=entry->'systemPrice';
    else
     continue when entry ? 'systemPrice'$needle$,$value$setting:=entry->'systemPrice';
    elsif channel='trade' then
     continue when not (entry ? 'tradePrice');
     setting:=entry->'tradePrice';
    else
     continue when entry ?| array['systemPrice','tradePrice']$value$);
 src:=replace(src,$needle$    else
     select * into old_price from solar_private.wholesale_product_prices$needle$,$value$    elsif channel='trade' then
     select * into old_price from solar_private.trade_product_prices p where p.product_id=target_product_id for update;
    else
     select * into old_price from solar_private.wholesale_product_prices$value$);
 src:=replace(src,$needle$case when channel='system' then 'المفرد' else 'الجملة' end$needle$,$value$case channel when 'system' then 'المفرد' when 'trade' then 'الجملة' else 'جملة الجملة' end$value$);
 src:=replace(src,$needle$    else
     insert into solar_private.wholesale_product_prices$needle$,$value$    elsif channel='trade' then
     insert into solar_private.trade_product_prices(product_id,minimum_price,enabled,revision,updated_at,updated_by)
     values(target_product_id,minimum,checked,expected+1,now(),actor.id)
     on conflict (product_id) do update set minimum_price=excluded.minimum_price,enabled=excluded.enabled,
      revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
     changed_ids:=array_append(changed_ids,target_product_id);
    else
     insert into solar_private.wholesale_product_prices$value$);
 src:=replace(src,$needle$case when channel='system' then 'system_price' else 'product' end$needle$,$value$case channel when 'system' then 'system_price' when 'trade' then 'trade_price' else 'product' end$value$);
 src:=replace(src,$needle$'المستخدم: '||solar_private.user_name(actor.display_name,actor.username,actor.honorific)$needle$,$value$case when actor.is_admin then 'إدارة الشركة' else solar_private.user_name(actor.display_name,actor.username,actor.honorific) end$value$);
 execute src;
end $patch$;
