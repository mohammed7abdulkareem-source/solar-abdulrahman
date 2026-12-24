-- The event discriminator is part of the authorization boundary. Keep
-- separate events for bulk, trade and systems through history and delivery.
set local lock_timeout='5s';
do $constraints$
declare check_row record; definition text;
begin
 for check_row in select c.conname,pg_get_constraintdef(c.oid) as src,expected.digest
  from (values ('solar_notifications_event_check','9aca9c1f3775854d6778874bb1d5573f'),
        ('solar_notification_details_shape','3a67912552d6da2b74e6b6835980eb2c')) expected(name,digest)
  left join pg_constraint c on c.conrelid='public.solar_notifications'::regclass and c.conname=expected.name
 loop
  if md5(check_row.src) is distinct from check_row.digest or cardinality(string_to_array(check_row.src,'''wholesale_prices_updated''::text'))<>2 then
   raise exception 'Review notification constraints before adding trade prices';
  end if;
  definition:=replace(check_row.src,'''wholesale_prices_updated''::text','''wholesale_prices_updated''::text, ''trade_prices_updated''::text');
  execute format('alter table public.solar_notifications drop constraint %I, add constraint %I %s',
    check_row.conname,check_row.conname,definition);
 end loop;
end $constraints$;

alter policy solar_notification_material_scope on public.solar_notifications
 using (event not in ('purchase_received','wholesale_prices_updated','trade_prices_updated','system_prices_updated')
  or solar_private.material_notice_allowed(event,warehouse_id));

create index trade_pricing_actor_date_idx on solar_private.wholesale_pricing_audit(actor_id,created_at desc)
 where action='trade_price';

create or replace view solar_private.price_change_history with (security_invoker=true) as
 select a.id,a.actor_id,a.request_id,a.created_at,
  case a.action when 'product' then 'wholesale' when 'trade_price' then 'trade' else 'system' end as channel,
  coalesce(a.after_value->>'updatedByName',solar_private.user_name(p.display_name,p.username,p.honorific)) as editor,
  coalesce(a.after_value#>>'{product,name}',m.name,'مادة محذوفة') as name,
  coalesce(a.after_value#>>'{product,brand}',b.name,'') as brand,
  coalesce(a.after_value#>>'{product,category}',m.category,'') as category,
  coalesce(a.after_value#>>'{product,code}',m.code,'') as code,
  coalesce((a.before_value->>'enabled')::boolean,false) as old_enabled,
  case when (a.before_value->>'enabled')::boolean then (a.before_value->>'minimum_price')::numeric end as old_min_price,
  coalesce((a.after_value->>'enabled')::boolean,false) as enabled,
  case when (a.after_value->>'enabled')::boolean then (a.after_value->>'minPrice')::numeric end as min_price
 from solar_private.wholesale_pricing_audit a
 left join public.profiles p on p.id=a.actor_id
 left join public.products m on m.id=a.product_id
 left join public.brands b on b.id=m.brand_id
 where a.action in ('product','system_price','trade_price');
revoke all on solar_private.price_change_history from public,anon,authenticated,service_role;

do $patch$
declare
 fn regprocedure:='solar_private.material_notice_recipient_allowed(uuid, text, bigint)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '3966620b02bbe60fbc002ec37a8f69cc' then
  raise exception 'Review changed solar_private.material_notice_recipient_allowed before updating';
 end if;
 src:=replace(src,$needle$  when notice_event in('wholesale_prices_updated','system_prices_updated')
   and p.permissions @> '{"stockViewConfigured":true}' then
   (p.user_type<>'installer' or cardinality(solar_private.installer_stock_warehouses(p))>0) and
   solar_private.stock_price_permissions(p) @> jsonb_build_object(
    case when notice_event='wholesale_prices_updated' then 'wholesale' else 'retail' end,true)$needle$,$value$  when notice_event in('wholesale_prices_updated','trade_prices_updated','system_prices_updated') then
   case
    when p.user_type not in('installer','warehouse') and
     (p.is_admin or p.permissions @> '{"wholesalePricingManage":true}') then true
    when p.user_type='installer' and cardinality(solar_private.installer_stock_warehouses(p))=0 then false
    when p.permissions @> '{"stockViewConfigured":true}'
      or solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer')
      or p.user_type in ('installer','warehouse') then
     solar_private.stock_price_permissions(p) @> jsonb_build_object(case notice_event
      when 'wholesale_prices_updated' then 'wholesale' when 'trade_prices_updated' then 'trade' else 'retail' end,true)
    when notice_event='system_prices_updated' then p.permissions @> '{"system":true}'
      or p.permissions @> '{"stock":true,"stockRetailPrice":true}'
    else (p.permissions @> '{"sale":true}' or p.permissions @> '{"stock":true,"stockWholesalePrice":true}') and
     ((notice_event='trade_prices_updated')=(solar_private.sale_list(p.permissions)='trade'))
   end$value$);
 src:=replace(src,$needle$  when p.permissions @> '{"wholesaleViewer":true}' then notice_event='wholesale_prices_updated'
  when p.permissions @> '{"retailViewer":true}' then notice_event='system_prices_updated'
  else ((notice_event='wholesale_prices_updated'and p.user_type<>'warehouse'and(p.is_admin or p.permissions->>'sale'='true'or p.permissions->>'wholesalePricingManage'='true'))
 or(notice_event='system_prices_updated' and p.user_type<>'warehouse'
   and (p.is_admin or p.permissions->>'system'='true' or p.permissions->>'wholesalePricingManage'='true'))
 or(notice_event='purchase_received'$needle$,$value$  when solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer') then false
  else ((notice_event='purchase_received'$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.notification_feature_allowed(profiles, text, text)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from 'ccb30980c5df51bf4ac6dda11b698395' then
  raise exception 'Review changed solar_private.notification_feature_allowed before updating';
 end if;
 src:=replace(src,$needle$  when notice_event in('wholesale_prices_updated','system_prices_updated')$needle$,$value$  when notice_event in('wholesale_prices_updated','trade_prices_updated','system_prices_updated')
       and p.user_type not in('installer','warehouse')
       and (p.is_admin or p.permissions @> '{"wholesalePricingManage":true}') then true
  when notice_event in('wholesale_prices_updated','trade_prices_updated') and
       (notice_event='trade_prices_updated')<>(p.permissions @> '{"tradeWholesale":true}') then false
  when notice_event in('wholesale_prices_updated','trade_prices_updated','system_prices_updated')$value$);
 src:=replace(src,$needle$case when notice_event='wholesale_prices_updated' then 'stockWholesalePrice'$needle$,$value$case when notice_event in('wholesale_prices_updated','trade_prices_updated') then 'stockWholesalePrice'$value$);
 src:=replace(src,$needle$notice_event in ('wholesale_prices_updated','admin_message'$needle$,$value$notice_event in ('wholesale_prices_updated','trade_prices_updated','admin_message'$value$);
 src:=replace(src,$needle$('purchase_received','wholesale_prices_updated','system_prices_updated')$needle$,$value$('purchase_received','wholesale_prices_updated','trade_prices_updated','system_prices_updated')$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='public.solar_push_claim()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '89af20377c57ba67d04265f6a183bb3c' then
  raise exception 'Review changed public.solar_push_claim before updating';
 end if;
 src:=replace(src,$needle$('purchase_received','wholesale_prices_updated','system_prices_updated')$needle$,$value$('purchase_received','wholesale_prices_updated','trade_prices_updated','system_prices_updated')$value$);
 execute src;
end $patch$;

do $patch$
declare
 fn regprocedure:='solar_private.notify_price_changes(uuid, uuid)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '46f4d0a63c3fbd0ee93b802e5d5ba6ea' then
  raise exception 'Review changed solar_private.notify_price_changes before updating';
 end if;
 src:=replace(src,$needle$when 'system' then 'system_prices_updated' else$needle$,$value$when 'system' then 'system_prices_updated' when 'trade' then 'trade_prices_updated' else$value$);
 src:=replace(src,$needle$else 'تحديث أسعار بيع الجملة' end as title$needle$,$value$when 'trade' then 'تحديث أسعار الجملة' else 'تحديث أسعار جملة الجملة' end as title$value$);
 execute src;
end $patch$;
