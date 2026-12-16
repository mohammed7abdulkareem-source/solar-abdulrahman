-- Each save produces one notification per changed channel for each eligible
-- recipient. No backfill, duplicate dispatch on retry or historical repricing.
do $guard$
declare v record;
begin
 for v in select * from (values
   ('public.solar_push_claim()'::regprocedure,'4f18b4bf2b1ba569d7d04c746632d1a9'),
   ('solar_private.notification_feature_allowed(profiles,text,text)'::regprocedure,'738251fd47992f7e805374037d8477c3'),
   ('solar_private.material_notice_recipient_allowed(uuid,text,bigint)'::regprocedure,'47378b565acb3d04b1b04ff58a2f2ce4'),
   ('solar_private.wholesale_pricing_v410_notices(text,uuid,jsonb)'::regprocedure,'3582b750014da0411e88e1910b582c52'),
   ('solar_private.profit_detail_on_basis(text,uuid,boolean)'::regprocedure,'04ac0320f25e008570e1cca39d772b8b'),
   ('solar_private.activity_financial_details(profiles,date,date)'::regprocedure,'7b1950f983f4ff4dea35933c209aa2ab')
 ) expected(fn,digest) loop
  if (select md5(prosrc) from pg_proc where oid=v.fn) is distinct from v.digest then
   raise exception 'Review the changed definition of % before applying this release',v.fn;
  end if;
 end loop;
 if (select md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid='public.solar_notifications'::regclass
     and conname='solar_notification_details_shape') is distinct from '5ea3149cf2f6ac2aee5867488d25fe87'
 or (select md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid='public.solar_notifications'::regclass
     and conname='solar_notifications_event_check') is distinct from '54e7e58a9c3f3db78a2cf5cee8b19928' then
  raise exception 'Review the notification constraints before applying this release';
 end if;
end $guard$;

-- Use the same immutable old/new values for activity and delivery. Legacy
-- audits stored only product ids, so use the current name when required.
create index wholesale_pricing_request_idx on solar_private.wholesale_pricing_audit(request_id);
create index wholesale_pricing_actor_date_idx on solar_private.wholesale_pricing_audit(actor_id,created_at desc)
 where action in ('product','system_price');
create view solar_private.price_change_history with (security_invoker=true) as
 select a.id,a.actor_id,a.request_id,a.created_at,
  case a.action when 'product' then 'wholesale' else 'system' end as channel,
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
 where a.action in ('product','system_price');
revoke all on solar_private.price_change_history from public,anon,authenticated,service_role;

-- Both the inbox and push dispatch recheck the channel permission on read.
-- Keep every existing event and the purchase notification allowlist intact.
do $event$
declare old_check text;
begin
 select pg_get_expr(conbin,conrelid) into strict old_check from pg_constraint
  where conrelid='public.solar_notifications'::regclass and conname='solar_notifications_event_check';
 alter table public.solar_notifications drop constraint solar_notifications_event_check;
 execute format('alter table public.solar_notifications add constraint solar_notifications_event_check
   check ((%s) or event=%L)',old_check,'system_prices_updated');
end $event$;
alter table public.solar_notifications drop constraint solar_notification_details_shape;
alter table public.solar_notifications add constraint solar_notification_details_shape check(
 details is null or (jsonb_typeof(details)='object' and details->>'type'=event and jsonb_typeof(details->'items')='array' and
 ((event='purchase_received' and warehouse_id is not null and details-array['type','items','warehouseName']='{}'::jsonb and
 (not(details?'warehouseName') or (jsonb_typeof(details->'warehouseName')='string' and length(btrim(details->>'warehouseName')) between 1 and 100)) and
 not jsonb_path_exists(details,'$.items[*].keyvalue() ? (@.key != "name" && @.key != "model" && @.key != "category" && @.key != "brand" && @.key != "qty")'))
 or (event in ('wholesale_prices_updated','system_prices_updated') and details->>'currency'='IQD'
 and details-array['type','currency','items','updatedByName']='{}'::jsonb
 and (not(details?'updatedByName') or jsonb_typeof(details->'updatedByName')='string')
 and not jsonb_path_exists(details,'$.items[*].keyvalue() ? (@.key != "name" && @.key != "model" && @.key != "category" && @.key != "brand" && @.key != "minPrice" && @.key != "enabled" && @.key != "oldMinPrice" && @.key != "oldEnabled")')))));
alter policy solar_notification_material_scope on public.solar_notifications using (
 event not in ('purchase_received','wholesale_prices_updated','system_prices_updated')
 or solar_private.material_notice_allowed(event,warehouse_id));

-- A restricted push payload has no amounts. The private audit and the
-- public notice have separate projections. Never copy cost or product code.
create function solar_private.notify_price_changes(save_id uuid,editor_id uuid)
returns integer language plpgsql security definer set search_path=''
as $notify$
declare total integer;
begin
 with batches as materialized (
  select case channel when 'system' then 'system_prices_updated' else 'wholesale_prices_updated' end as event,
   case channel when 'system' then 'تحديث أسعار المفرد للمنظومات' else 'تحديث أسعار بيع الجملة' end as title,
   coalesce(max(editor),'إدارة الأسعار') as editor,
   jsonb_agg(jsonb_build_object('name',name,'category',category,'brand',brand,'minPrice',min_price,'enabled',enabled,
    'oldMinPrice',old_min_price,'oldEnabled',old_enabled) order by name,id) as items
  from solar_private.price_change_history where request_id=save_id and actor_id=editor_id
  group by channel
 ), notices as (
  insert into public.solar_notifications(user_id,event,title,body,details)
  select p.id,b.event,b.title,
   'عدد المواد المحدّثة '||jsonb_array_length(b.items)||'. افتح الإشعار لمراجعة الأسعار السابقة والجديدة.',
   jsonb_build_object('type',b.event,'currency','IQD','updatedByName',b.editor,'items',b.items)
  from batches b cross join public.profiles p
  where solar_private.material_notice_recipient_allowed(p.id,b.event,null)
  returning id,user_id
 ), deliveries as (
  insert into solar_private.push_deliveries(notification_id,endpoint)
  select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id
 )
 select count(*) into total from notices;
 if total>0 then perform solar_private.wake_push(); end if;
 return total;
end $notify$;
revoke all on function solar_private.notify_price_changes(uuid,uuid) from public,anon,authenticated,service_role;

-- Preserve the existing idempotence check, locks, wholesale scope revision,
-- order processing and visibility guards. Apply changes once per function.
do $patch$
declare v record; definition text; i integer;
begin
 for v in select * from (values
   ('public.solar_push_claim()'::regprocedure,
    array[$a$n.event not in('purchase_received','wholesale_prices_updated')$a$],
    array[$b$n.event not in('purchase_received','wholesale_prices_updated','system_prices_updated')$b$]),
   ('solar_private.notification_feature_allowed(profiles,text,text)'::regprocedure,
    array[$a$notice_event in ('purchase_received','wholesale_prices_updated')$a$],
    array[$b$notice_event in ('purchase_received','wholesale_prices_updated','system_prices_updated')$b$]),
   ('solar_private.material_notice_recipient_allowed(uuid,text,bigint)'::regprocedure,
    array[$a$or(notice_event='purchase_received'$a$],
    array[$b$or(notice_event='system_prices_updated' and p.user_type<>'warehouse'
   and (p.is_admin or p.permissions->>'system'='true' or p.permissions->>'wholesalePricingManage'='true'))
 or(notice_event='purchase_received'$b$]),
   ('solar_private.wholesale_pricing_v410_notices(text,uuid,jsonb)'::regprocedure,
    array[$a$jsonb_build_object('minPrice',minimum,'enabled',checked,'revision',expected+1));$a$,
      $a$   notified_count:=solar_private.notify_wholesale_prices(changed_ids);
  end if;$a$,
      $a$تعديل أسعار بيع الجملة يحتاج صلاحية إدارة الأسعار$a$],
    array[$b$jsonb_build_object('minPrice',minimum,'enabled',checked,'revision',expected+1,
       'updatedByName',solar_private.user_name(actor.display_name,actor.username,actor.honorific),
       'product',(select jsonb_build_object('name',m.name,'brand',coalesce(b.name,''),'category',coalesce(m.category,''),'code',m.code)
         from public.products m left join public.brands b on b.id=m.brand_id where m.id=target_product_id)));$b$,
      $b$  end if;
  if changed_count>0 then
   notified_count:=solar_private.notify_price_changes(request_id,actor.id);
  end if;$b$,
      $b$يتطلب تعديل أسعار المواد صلاحية إدارة الأسعار$b$]),
   ('solar_private.profit_detail_on_basis(text,uuid,boolean)'::regprocedure,
    array[$a$if t.kind='system' then materials_cost:=coalesce(t.cost,materials_cost); end if;$a$],
    array[$b$-- FX wholesale and system receipts round once at posting. Use that
    -- frozen total to avoid introducing a fractional adjustment in the detail.
    if t.kind='system' or t.fx_pricing then materials_cost:=coalesce(t.cost,round(materials_cost,2)); end if;$b$]),
   ('solar_private.activity_financial_details(profiles,date,date)'::regprocedure,
    array[$a$   coalesce(nullif(btrim(t.party_name),''),c.name) as party_name,$a$,
      $a$  left join public.customers c on t.party_type='customer' and c.id=t.party_id$a$,
      $a$    'totalIQD',s.total,'recognized',s.recognized,$a$,
      $a$  'pendingIncoming',$a$],
    array[$b$   coalesce(nullif(btrim(t.party_name),''),c.name) as party_name,
   coalesce(a.owner_id,t.cashbox_user_id,t.created_by) as beneficiary_id,
   solar_private.user_name(owner.display_name,owner.username,owner.honorific) as beneficiary_name,$b$,
      $b$  left join public.customers c on t.party_type='customer' and c.id=t.party_id
  left join solar_private.invoice_profit_owners a on a.invoice_id=t.id
  left join public.profiles owner on owner.id=coalesce(a.owner_id,t.cashbox_user_id,t.created_by)$b$,
      $b$    'totalIQD',s.total,'recognized',s.recognized,
    'beneficiaryId',s.beneficiary_id,'beneficiaryName',s.beneficiary_name,
    'personalBasis',solar_private.profit_uses_material_prices(s.id),
    'beneficiaryProfitIQD',case when s.recognized then round(solar_private.ledger_receipt_profit(s.invoice,true),2) end,$b$,
      $b$  'priceChanges',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',x.id,'date',x.created_at,'channel',x.channel,'name',x.name,'code',x.code,'brand',x.brand,
    'category',x.category,'updatedByName',x.editor,'enabled',x.enabled,'minPrice',x.min_price,
    'oldEnabled',x.old_enabled,'oldMinPrice',x.old_min_price
   ) order by x.created_at desc,x.id desc),'[]'::jsonb)
   from solar_private.price_change_history x cross join bounds b
   where x.actor_id=person.id and x.created_at>=b.lo and x.created_at<b.hi),
  'pendingIncoming',$b$])
 ) patches(fn,old_text,new_text) loop
  definition:=pg_get_functiondef(v.fn);
  for i in 1..cardinality(v.old_text) loop
   if array_length(string_to_array(definition,v.old_text[i]),1) is distinct from 2 then
    raise exception 'Missing or ambiguous point % in %',i,v.fn;
   end if;
   definition:=replace(definition,v.old_text[i],v.new_text[i]);
  end loop;
  execute definition;
 end loop;
end $patch$;
