-- Only the purchase creator's display name accompanies the existing safe
-- material projection. Do not use the session actor or the supplier name.
create function solar_private.purchase_buyer_name(source_invoice bigint,location bigint)
returns text language sql stable set search_path='' as $$
 select left(nullif(btrim(regexp_replace(
   solar_private.user_name(p.display_name,p.username,p.honorific),'[[:space:][:cntrl:]]+',' ','g')),''),160)
 from public.transactions t join public.profiles p on p.id=t.created_by
 where t.id=source_invoice and t.kind='purchase' and t.warehouse_id=location
$$;
revoke all on function solar_private.purchase_buyer_name(bigint,bigint) from public,anon,authenticated;

alter table public.solar_notifications drop constraint solar_notification_details_shape;
alter table public.solar_notifications add constraint solar_notification_details_shape check(
 details is null or (jsonb_typeof(details)='object' and details->>'type'=event and jsonb_typeof(details->'items')='array' and
 ((event='purchase_received' and warehouse_id is not null and details-array['type','items','warehouseName','buyerName']='{}'::jsonb and
 (not(details?'buyerName') or (jsonb_typeof(details->'buyerName')='string' and length(btrim(details->>'buyerName')) between 1 and 160)) and
 (not(details?'warehouseName') or (jsonb_typeof(details->'warehouseName')='string' and length(btrim(details->>'warehouseName')) between 1 and 100)) and
 not jsonb_path_exists(details,'$.items[*].keyvalue() ? (@.key != "name" && @.key != "model" && @.key != "category" && @.key != "brand" && @.key != "qty")'))
 or (event in ('wholesale_prices_updated','system_prices_updated') and details->>'currency'='IQD'
 and details-array['type','currency','items','updatedByName']='{}'::jsonb
 and (not(details?'updatedByName') or jsonb_typeof(details->'updatedByName')='string')
 and not jsonb_path_exists(details,'$.items[*].keyvalue() ? (@.key != "name" && @.key != "model" && @.key != "category" && @.key != "brand" && @.key != "minPrice" && @.key != "enabled" && @.key != "oldMinPrice" && @.key != "oldEnabled")')))));

CREATE OR REPLACE FUNCTION solar_private.publish_purchase_notice(invoice_id bigint, finalize_canonical boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare source solar_private.purchase_notice_sources;entries jsonb;notice_details jsonb;recipient uuid;nid uuid;
 heading text:='دخول مواد جديدة';summary text;warehouse_label text;buyer text;begin
 select * into source from solar_private.purchase_notice_sources s where s.invoice_id=publish_purchase_notice.invoice_id for update;
 if source.invoice_id is null or(source.canonical and(not finalize_canonical or source.notified_at is not null))then return;end if;
 if exists(select from solar_private.inbound_receipts r where r.source_type='purchase'
  and r.source_id=invoice_id::text and r.status in ('pending','cancelled')) then return;end if;
 if not exists(select 1 from public.transactions t where t.id=invoice_id and t.kind='purchase')then return;end if;
 select coalesce(
  case when jsonb_typeof(source.details->'warehouseName')='string'and length(btrim(source.details->>'warehouseName'))between 1 and 100 then btrim(source.details->>'warehouseName')end,
  case when length(btrim(t.warehouse_name))between 1 and 100 then btrim(t.warehouse_name)end,btrim(w.name))
 into warehouse_label from solar_private.warehouses w
 left join public.transactions t on t.id=invoice_id and t.kind='purchase'and t.warehouse_id=source.warehouse_id
 where w.id=source.warehouse_id;
 select jsonb_agg(jsonb_build_object('name',coalesce(i.product_name,p.name,'مادة'),'category',coalesce(nullif(i.category,''),p.category,''),'brand',coalesce(nullif(i.brand_name,''),b.name,''),'qty',i.qty)order by i.id)
 into entries from public.transaction_items i left join public.products p on p.id=i.product_id left join public.brands b on b.id=p.brand_id where i.transaction_id=invoice_id and i.qty>0;
 if entries is null then return;end if;
 -- The creator of the purchase is not necessarily the receiving manager.
 buyer:=coalesce(nullif(btrim(source.details->>'buyerName'),''),
   solar_private.purchase_buyer_name(source.invoice_id,source.warehouse_id));
 notice_details:=jsonb_build_object('type','purchase_received','items',entries,'warehouseName',warehouse_label)
  ||jsonb_strip_nulls(jsonb_build_object('buyerName',buyer));
 if notice_details is not distinct from source.details then return;end if;
 summary:=coalesce('سجّل الشراء '||buyer||' · ','')||'تم استلام '||jsonb_array_length(entries)::text||' مادة إلى المخزن: '||warehouse_label||'. افتح الإشعار لمراجعة الأسماء والأنواع والبراندات والكميات.';
 if source.notified_at is null then
  for recipient in select p.id from public.profiles p where solar_private.material_notice_recipient_allowed(p.id,'purchase_received',source.warehouse_id)
  and not exists(select from solar_private.inbound_receipts r join solar_private.inbound_managers m on m.warehouse_id=r.warehouse_id
   where r.source_type='purchase' and r.source_id=invoice_id::text and m.manager_id=p.id) loop
   insert into public.solar_notifications(user_id,event,title,body,details,warehouse_id)values(recipient,'purchase_received',heading,summary,notice_details,source.warehouse_id)returning id into nid;
   insert into solar_private.purchase_notice_recipients(invoice_id,user_id,notification_id)values(source.invoice_id,recipient,nid);
   insert into solar_private.push_deliveries(notification_id,endpoint)select nid,s.endpoint from public.solar_push_subscriptions s where s.user_id=recipient;
  end loop;
  perform solar_private.wake_push();
 else
  update public.solar_notifications n set details=notice_details,body=summary
  from solar_private.purchase_notice_recipients r where r.invoice_id=source.invoice_id and r.notification_id=n.id;
 end if;
 update solar_private.purchase_notice_sources s set details=notice_details,notified_at=coalesce(s.notified_at,now())where s.invoice_id=source.invoice_id;
end$function$;

CREATE OR REPLACE FUNCTION solar_private.sync_inbound_receipt_notice()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare receipt solar_private.inbound_receipts; notice_id uuid;
begin
 select * into receipt from solar_private.inbound_receipts r where r.id=new.id;
 if not found then return null; end if;
 if receipt.status<>'pending' then
  delete from public.solar_notifications where inbound_receipt_id=receipt.id;
  if tg_op='UPDATE' and old.status='pending' and new.status='accepted' and receipt.source_type='purchase' then
   perform solar_private.publish_purchase_notice(receipt.source_id::bigint,true);
  end if;
  return null;
 end if;
 if not solar_private.inbound_notice_allowed(receipt.manager_id,receipt.id) or jsonb_array_length(receipt.items)=0 then return null;end if;
 insert into public.solar_notifications(user_id,event,title,body,warehouse_id,inbound_receipt_id)
 values(receipt.manager_id,'inbound_receipt_pending','تأكيد استلام مواد المخزن الرئيسي',
   case receipt.source_type when 'transfer' then 'وصل نقل #' else 'وصل شراء #' end||receipt.receipt_no||' بانتظار مراجعة المواد وتأكيد استلامها.'
   ||case when receipt.source_type='purchase' then
     coalesce(' سجّل الشراء '||solar_private.purchase_buyer_name(receipt.source_id::bigint,receipt.warehouse_id)||'.','')
    else '' end,
   receipt.warehouse_id,receipt.id)
 on conflict(inbound_receipt_id) where inbound_receipt_id is not null do nothing returning id into notice_id;
 if notice_id is not null then
  insert into solar_private.push_deliveries(notification_id,endpoint)
   select notice_id,s.endpoint from public.solar_push_subscriptions s where s.user_id=receipt.manager_id;
  if found then perform solar_private.wake_push();end if;
 end if;
 return null;
end $function$;
revoke all on function solar_private.publish_purchase_notice(bigint,boolean),
 solar_private.sync_inbound_receipt_notice() from public,anon,authenticated;

-- Only enrich receipts still linked by notification id, user and original
-- warehouse. Never infer a missing link from item text or approximate dates.
with names as materialized (
 select s.invoice_id,solar_private.purchase_buyer_name(s.invoice_id,s.warehouse_id) buyer
 from solar_private.purchase_notice_sources s where s.details->>'type'='purchase_received'
 and not(s.details?'buyerName')
)
update solar_private.purchase_notice_sources s
 set details=s.details||jsonb_build_object('buyerName',x.buyer)
 from names x where s.invoice_id=x.invoice_id and x.buyer is not null;

update public.solar_notifications n
 set details=n.details||jsonb_build_object('buyerName',s.details->>'buyerName')
 from solar_private.purchase_notice_recipients r
 join solar_private.purchase_notice_sources s on s.invoice_id=r.invoice_id
 where r.notification_id=n.id and n.user_id=r.user_id and n.warehouse_id=s.warehouse_id
 and n.event='purchase_received' and n.details->>'type'='purchase_received'
 and not(n.details?'buyerName') and s.details->>'buyerName' is not null;

with buyers as materialized (
 select r.id,solar_private.purchase_buyer_name(r.source_id::bigint,r.warehouse_id) buyer
 from solar_private.inbound_receipts r where r.source_type='purchase' and r.status='pending'
)
update public.solar_notifications n set body=n.body||' سجّل الشراء '||b.buyer||'.'
 from buyers b where n.event='inbound_receipt_pending' and n.inbound_receipt_id=b.id
 and b.buyer is not null and strpos(n.body,'سجّل الشراء ')=0;
