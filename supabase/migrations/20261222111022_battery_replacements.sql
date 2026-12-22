-- One request represents one original battery SKU on one prepared invoice.
-- Inventory moves on dispatch and on each physical receipt, never on request.
-- Serialize with the existing inventory, pricing, customer and debt writers.
create table solar_private.battery_replacements (
 id bigint generated always as identity primary key,
 invoice_id bigint not null,
 invoice_kind text not null check(invoice_kind in ('sale','system')),
 receipt_no bigint not null,
 customer_id bigint,
 customer_name text not null,
 product_id bigint not null references public.products(id),
 substitute_id bigint not null references public.products(id),
 original jsonb not null,
 substitute jsonb not null,
 warehouse_id bigint not null references solar_private.warehouses(id),
 warehouse_name text not null,
 qty integer not null check(qty>0),
 reason text not null check(length(btrim(reason)) between 1 and 500),
 original_serial text not null default '' check(length(original_serial)<=240),
 substitute_serial text not null default '' check(length(substitute_serial)<=240),
 -- Signed total in IQD. Positive is due from the customer, negative is a credit.
 difference_iqd bigint not null default 0 check(difference_iqd between -1000000000000 and 1000000000000),
 movement_id bigint unique references public.transactions(id),
 requested_by uuid not null references public.profiles(id),
 requester_name text not null,
 requested_at timestamptz not null default clock_timestamp(),
 dispatched_by uuid references public.profiles(id),
 dispatcher_name text,
 dispatched_at timestamptz,
 returned_qty integer not null default 0 check(returned_qty between 0 and qty),
 cancelled_by uuid references public.profiles(id),
 canceller_name text,
 cancelled_at timestamptz,
 cancellation_reason text,
 status text not null default 'pending',
 revision integer not null default 0,
 check(difference_iqd=0 or customer_id is not null),
 check((movement_id is not null)=(dispatched_at is not null and difference_iqd<>0)),
 check((dispatched_by is null)=(dispatched_at is null)),
 check((cancelled_by is null)=(cancelled_at is null)),
 check((status='pending' and dispatched_at is null and cancelled_at is null and returned_qty=0)
  or (status='cancelled' and dispatched_at is null and cancelled_at is not null and returned_qty=0 and length(coalesce(cancellation_reason,'')) between 1 and 500)
  or (status='awaiting' and dispatched_at is not null and cancelled_at is null and returned_qty<qty)
  or (status='completed' and dispatched_at is not null and cancelled_at is null and returned_qty=qty))
);
create table solar_private.battery_returns (
 id bigint generated always as identity primary key,
 replacement_id bigint not null references solar_private.battery_replacements(id),
 qty integer not null check(qty>0),
 received_by uuid not null references public.profiles(id),
 receiver_name text not null,
 received_at timestamptz not null default clock_timestamp(),
 note text not null default '' check(length(note)<=500)
);
create index battery_invoice_product on solar_private.battery_replacements(invoice_id,product_id) where status<>'cancelled';
create index battery_warehouse_queue on solar_private.battery_replacements(warehouse_id,status,requested_at desc);
create index battery_owner_requests on solar_private.battery_replacements(requested_by,requested_at desc);
create index battery_substitute_history on solar_private.battery_replacements(substitute_id,dispatched_at);
create index battery_original_history on solar_private.battery_replacements(product_id);
create index battery_dispatch_month on solar_private.battery_replacements(dispatched_at) where dispatched_at is not null;
create index battery_return_receipts on solar_private.battery_returns(replacement_id,received_at);
create index battery_return_month on solar_private.battery_returns(received_at);
-- Existing quick search starts with product_id. Invoice lookups and the
-- deferred edit guard need the reverse order when opening the sales archive.
create index transaction_items_invoice_product_idx on public.transaction_items(transaction_id,product_id);
alter table solar_private.battery_replacements enable row level security;
alter table solar_private.battery_returns enable row level security;
revoke all on solar_private.battery_replacements,solar_private.battery_returns from public,anon,authenticated;

create function solar_private.replacement_sales_access(p public.profiles,channel text)
returns boolean language sql stable set search_path='' as $$
 select coalesce(p.active and p.user_type not in ('warehouse','installer') and channel in ('sale','system') and
  (p.is_admin or (p.permissions->channel='true'::jsonb
    and not solar_private.any_feature(p.permissions,'wholesaleViewer','retailViewer')
    and not solar_private.any_feature(p.permissions,case when channel='system' then 'wholesaleRep' else 'retailRep' end)
    and not (solar_private.any_feature(p.permissions,'salesOffice') and solar_private.any_feature(p.permissions,'wholesaleRep','retailRep')))),false)
$$;

-- Manager assignment follows the current warehouse grant, including the existing
-- primary-warehouse default. Admins fill in only when there is no active manager.
create function solar_private.replacement_has_manager(location bigint)
returns boolean language sql stable set search_path='' as $$
 select exists(select from public.profiles w where w.active and w.user_type='warehouse'
  and solar_private.warehouse_access_allowed(w.id,location))
$$;
create function solar_private.replacement_handler(p public.profiles,location bigint)
returns boolean language sql stable set search_path='' as $$
 select coalesce(p.active and solar_private.warehouse_access_allowed(p.id,location) and
  (p.user_type='warehouse' or (p.user_type<>'installer' and p.is_admin and not solar_private.replacement_has_manager(location))),false)
$$;
create function solar_private.replacement_visible(p public.profiles,r solar_private.battery_replacements)
returns boolean language sql stable set search_path='' as $$
 select coalesce(p.active and p.user_type<>'installer' and
  ((p.is_admin and p.user_type<>'warehouse') or
   (solar_private.warehouse_access_allowed(p.id,r.warehouse_id) and
    (p.user_type='warehouse' or (r.requested_by=p.id and solar_private.replacement_sales_access(p,r.invoice_kind))))),false)
$$;
create function solar_private.replacement_invoice_allowed(p public.profiles,t public.transactions)
returns boolean language sql stable set search_path='' as $$
 select coalesce(t.warehouse_status='ready' and solar_private.replacement_sales_access(p,t.kind)
   and (p.is_admin or t.created_by=p.id or solar_private.receipt_responsible(t.id,t.created_by)=p.id),false)
$$;
create function solar_private.replacement_battery(saved text,current_category text)
returns boolean language sql immutable set search_path='' as $$
 select solar_private.customer_name_key(coalesce(nullif(btrim(saved),''),current_category))
   in ('بطارية','بطاريه','بطاريات','battery','batteries')
$$;
create function solar_private.replacement_quantity(sale_id bigint,material bigint)
returns integer language sql stable set search_path='' as $$
 select greatest(0,floor(coalesce((select sum(i.qty) from public.transaction_items i join public.products m on m.id=i.product_id
  where i.transaction_id=sale_id and i.product_id=material and
   solar_private.replacement_battery(i.category,m.category)),0))-
  coalesce((select sum(r.qty) from solar_private.battery_replacements r where r.invoice_id=sale_id and r.product_id=material and r.status<>'cancelled'),0))::integer
$$;
create function solar_private.replacement_product(m public.products)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',m.id,'code',m.code,'name',m.name,'category',m.category,
   'brand',(select b.name from public.brands b where b.id=m.brand_id))
$$;

-- Search only original batteries, never unrelated lines or prices. Resolve
-- account ownership by a stable customer id, not by an ambiguous name.
create function solar_private.replacement_invoices(p public.profiles,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 q text:=solar_private.customer_name_key(replace(left(payload->>'search',120),'#',''));
 channel text:=coalesce(payload->>'kind','');
 allowed text[]:=array(select k from unnest(array['sale','system']) k where solar_private.replacement_sales_access(p,k));
 target bigint:=nullif(payload->>'invoiceId','')::bigint;
 skip integer:=greatest(0,coalesce((payload->>'offset')::integer,0)); result jsonb;
begin
 if channel<>'' and not channel=any(allowed) then
  raise exception 'نوع الفاتورة خارج صلاحياتك.' using errcode='42501';
 end if;
 with permitted as materialized(
  select t.id,t.kind,t.receipt_no,t.created_at,t.warehouse_id,t.party_name,
   coalesce(c.active and (p.is_admin or c.owner_id=p.id),false) chargeable
  from public.transactions t left join public.customers c on c.id=t.party_id
  where t.kind=any(allowed) and t.warehouse_status='ready'
   and (target is null or t.id=target) and (channel='' or t.kind=channel)
   and (p.is_admin or t.created_by=p.id or t.id in (
     select a.transaction_id from solar_private.customer_receipt_responsibility a where a.owner_id=p.id))
 ), lines as materialized (
  select l.transaction_id,l.product_id,l.product_name,l.brand_name,l.qty,m.code,m.name,
   coalesce(nullif(btrim(l.category),''),m.category) category
  from permitted t join public.transaction_items l on l.transaction_id=t.id
  join public.products m on m.id=l.product_id
 ), categories as materialized (
  select distinct category from lines
 ), batteries as (
  select l.transaction_id,l.product_id,floor(sum(l.qty)) sold,
   coalesce(min(nullif(l.product_name,'')),min(l.name)) saved_name,min(l.brand_name) saved_brand,min(l.code) code
  from lines l where l.category in (select category from categories where solar_private.replacement_battery(category,null))
  group by l.transaction_id,l.product_id
 ), consumed as (
  select r.invoice_id,r.product_id,sum(r.qty) units from solar_private.battery_replacements r
  where r.status<>'cancelled' and (target is null or r.invoice_id=target) group by r.invoice_id,r.product_id
 ), eligible as materialized(
  select t.*,i.product_id,i.sold,i.saved_name,i.saved_brand,i.code,i.sold-coalesce(used.units,0) remaining
  from permitted t join batteries i on i.transaction_id=t.id
  left join consumed used on used.invoice_id=t.id and used.product_id=i.product_id
  where i.sold>coalesce(used.units,0)
    and (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',t.receipt_no,t.party_name,i.saved_name,i.saved_brand,i.code)),q)>0)
 ),
 page as (select * from eligible order by (receipt_no::text=q) desc,created_at desc,id desc,product_id limit 15 offset skip)
 select jsonb_build_object('count',(select count(*) from eligible),'rows',coalesce(jsonb_agg(jsonb_build_object(
  'invoiceId',id,'kind',kind,'receiptNo',receipt_no,'date',created_at,'warehouseId',warehouse_id,
  'customer',coalesce(nullif(btrim(party_name),''),'زبون نقدي'),'canAdjust',chargeable,'sold',sold,'remaining',remaining,
  'original',jsonb_build_object('id',product_id,'code',code,'name',saved_name,'brand',saved_brand)
 ) order by (receipt_no::text=q) desc,created_at desc,id desc,product_id),'[]')) into result from page;
 return result;
end $$;

create function solar_private.replacement_row(p public.profiles,r solar_private.battery_replacements)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'id',r.id,'revision',r.revision,'status',r.status,'kind',r.invoice_kind,'receiptNo',r.receipt_no,
  'customer',r.customer_name,'original',r.original,'substitute',r.substitute,
  'warehouseId',r.warehouse_id,'warehouse',r.warehouse_name,'qty',r.qty,'returned',r.returned_qty,
  'reason',r.reason,'originalSerial',r.original_serial,'substituteSerial',r.substitute_serial,
  'requestedBy',r.requester_name,'requestedAt',r.requested_at,
  'dispatchedBy',r.dispatcher_name,'dispatchedAt',r.dispatched_at,
  'cancelledBy',r.canceller_name,'cancelledAt',r.cancelled_at,'cancellationReason',r.cancellation_reason,
  'canHandle',rights.handle and r.status in ('pending','awaiting'),
  'canCancel',r.status='pending' and (rights.handle or r.requested_by=p.id or (p.is_admin and p.user_type<>'warehouse')),
  'handler',case when solar_private.replacement_has_manager(r.warehouse_id) then 'warehouse' else 'admin' end,
  'available',case when r.status='pending' then coalesce((select s.qty from solar_private.warehouse_stocks s
    where s.warehouse_id=r.warehouse_id and s.product_id=r.substitute_id),0) end,
  'returns',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'by',b.receiver_name,'at',b.received_at,'qty',b.qty,'note',b.note)
    order by b.received_at,b.id) from solar_private.battery_returns b where b.replacement_id=r.id),'[]'))
  ||case when p.user_type='warehouse' then '{}'::jsonb else jsonb_build_object('difference',r.difference_iqd,
   'movementNo',(select t.receipt_no from public.transactions t where t.id=r.movement_id)) end
 from (select solar_private.replacement_handler(p,r.warehouse_id) handle) rights
$$;

-- Counts always represent units, separately from the number of slips. A
-- December dispatch received in January contributes to the correct month twice,
-- once to December's outbound column and once to January's inbound column.
create function solar_private.replacement_month(p public.profiles,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 month_key text:=coalesce(nullif(payload->>'month',''),to_char(now() at time zone 'Asia/Baghdad','YYYY-MM'));
 location bigint:=nullif(payload->>'warehouseId','')::bigint;
 channel text:=coalesce(payload->>'kind','');
 starts timestamptz; ends timestamptz; result jsonb;
begin
 if month_key !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or channel not in ('','sale','system') then
  raise exception 'اختر شهراً ونوع فاتورة صحيحين.' using errcode='22023';
 end if;
 starts:=(month_key||'-01')::date::timestamp at time zone 'Asia/Baghdad';
 ends:=((month_key||'-01')::date+interval '1 month') at time zone 'Asia/Baghdad';
 with permitted as materialized(
  select r.* from solar_private.battery_replacements r where r.requested_at<ends
   and (location is null or r.warehouse_id=location) and (channel='' or r.invoice_kind=channel)
   and solar_private.replacement_visible(p,r)
 ), received as materialized(
  select b.* from solar_private.battery_returns b join permitted r on r.id=b.replacement_id where b.received_at<ends
 ), outbound as materialized(
  select * from permitted where dispatched_at>=starts and dispatched_at<ends
 ), events as (
  select id,'dispatch' event,dispatched_at at_time,qty,dispatcher_name actor,0 event_id from outbound
  union all select replacement_id,'return',received_at,qty,receiver_name,id from received where received_at>=starts
 )
 select jsonb_build_object('month',month_key,
  'requested',(select count(*) from permitted where requested_at>=starts),
  'cancelled',(select count(*) from permitted where cancelled_at>=starts and cancelled_at<ends),
  'dispatchedRequests',(select count(*) from outbound),
  'dispatched',(select coalesce(sum(qty),0) from outbound),
  'sale',(select coalesce(sum(qty),0) from outbound where invoice_kind='sale'),
  'system',(select coalesce(sum(qty),0) from outbound where invoice_kind='system'),
  'received',(select coalesce(sum(qty),0) from received where received_at>=starts),
  'opening',(select coalesce(sum(qty),0) from permitted where dispatched_at<starts)-
    (select coalesce(sum(qty),0) from received where received_at<starts),
  'waiting',(select coalesce(sum(qty),0) from permitted where dispatched_at<ends)-
    (select coalesce(sum(qty),0) from received),
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'event',e.event,'date',e.at_time,
    'actor',e.actor,'qty',e.qty,'kind',r.invoice_kind,'receiptNo',r.receipt_no,'customer',r.customer_name,
    'warehouse',r.warehouse_name,'requester',r.requester_name,'requesterId',r.requested_by,
    'reason',r.reason,'original',r.original,'substitute',r.substitute)
    ||case when p.user_type<>'warehouse' and e.event='dispatch' then jsonb_build_object('difference',r.difference_iqd) else '{}'::jsonb end
    order by e.at_time desc,e.event_id desc,e.id desc)
    from events e join permitted r on r.id=e.id),'[]'))
   ||case when p.user_type='warehouse' then '{}'::jsonb else jsonb_build_object(
    'charged',(select coalesce(sum(difference_iqd),0) from outbound where difference_iqd>0),
    'credited',(select coalesce(-sum(difference_iqd),0) from outbound where difference_iqd<0)) end
 into result;
 return result;
end $$;

create function solar_private.replacement_list(p public.profiles,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 q text:=solar_private.customer_name_key(replace(left(payload->>'search',120),'#',''));
 stage text:=coalesce(payload->>'status','open');
 location bigint:=nullif(payload->>'warehouseId','')::bigint;
 target bigint:=nullif(payload->>'id','')::bigint;
 skip integer:=greatest(0,coalesce((payload->>'offset')::integer,0));result jsonb;
begin
 if stage not in ('open','all','pending','awaiting','completed','cancelled') then
  raise exception 'اختر حالة الطلب.' using errcode='22023';
 end if;
 with visible as materialized(
  select r.* from solar_private.battery_replacements r
  where (location is null or r.warehouse_id=location) and solar_private.replacement_visible(p,r)
   and (payload->'fallbackOnly' is distinct from 'true'::jsonb
     or (p.is_admin and solar_private.replacement_handler(p,r.warehouse_id)))
 ), matched as materialized(
  select r.* from visible r where (target is not null and r.id=target) or
   (target is null and (r.status=stage or stage='all' or (stage='open' and r.status in ('pending','awaiting')))
    and (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',r.id,r.receipt_no,r.customer_name,r.warehouse_name,
       r.original->>'name',r.original->>'brand',r.original->>'code',r.substitute->>'name',r.substitute->>'code',
       r.original_serial,r.substitute_serial,r.requester_name,r.reason)),q)>0))
 ), page as (
  select r.id,r.requested_at from matched r order by r.requested_at desc,r.id desc limit 20 offset skip
 )
 select jsonb_build_object(
  'count',(select count(*) from matched),
  'pending',(select count(*) from visible where status='pending'),
  'pendingQty',(select coalesce(sum(qty),0) from visible where status='pending'),
  'awaiting',(select count(*) from visible where status='awaiting'),
  'waitingQty',(select coalesce(sum(qty-returned_qty),0) from visible where status='awaiting'),
  'rows',coalesce((select jsonb_agg(solar_private.replacement_row(p,r) order by a.requested_at desc,a.id desc)
    from page a join solar_private.battery_replacements r on r.id=a.id),'[]'))
 into result;
 return result;
end $$;


-- An actionable notice follows the CURRENT manager, not the warehouse of the
-- originating sale. Neither prices nor the customer's ledger go into push.
alter table public.solar_notifications add column replacement_id bigint references solar_private.battery_replacements(id) on delete cascade;
create index solar_notification_replacement on public.solar_notifications(replacement_id) where replacement_id is not null;
create unique index solar_replacement_task on public.solar_notifications(replacement_id,user_id,event)
 where event in ('replacement_pending','replacement_waiting');
alter table public.solar_notifications add constraint solar_replacement_target
 check((event in ('replacement_pending','replacement_waiting','replacement_dispatched','replacement_received','replacement_cancelled'))=(replacement_id is not null));

create function solar_private.replacement_notice_allowed(recipient uuid,request_no bigint,notice_event text)
returns boolean language sql stable set search_path='' as $$
 select exists(select from solar_private.battery_replacements r join public.profiles p on p.id=recipient
  where r.id=request_no and solar_private.replacement_visible(p,r) and
  case notice_event
   when 'replacement_pending' then r.status='pending' and solar_private.replacement_handler(p,r.warehouse_id)
   when 'replacement_waiting' then r.status='awaiting' and solar_private.replacement_handler(p,r.warehouse_id)
   when 'replacement_cancelled' then r.status='cancelled' and (p.id=r.requested_by or solar_private.replacement_handler(p,r.warehouse_id))
   else p.id=r.requested_by end)
$$;
create function solar_private.own_replacement_notice(request_no bigint,notice_event text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and solar_private.replacement_notice_allowed(auth.uid(),request_no,notice_event)
$$;
create policy solar_replacement_scope on public.solar_notifications as restrictive for all to authenticated
 using (replacement_id is null or solar_private.own_replacement_notice(replacement_id,event))
 with check (replacement_id is null or solar_private.own_replacement_notice(replacement_id,event));

do $patch$
declare original text; d text;
begin
 select pg_get_expr(conbin,conrelid) into strict original from pg_constraint
  where conrelid='public.solar_notifications'::regclass and conname='solar_notifications_event_check';
 alter table public.solar_notifications drop constraint solar_notifications_event_check;
 execute 'alter table public.solar_notifications add constraint solar_notifications_event_check check (('||original||') or replacement_id is not null)';
 d:=pg_get_functiondef('solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure);
 if strpos(d,$s$when notice_event='inbound_receipt_pending'$s$)=0 then raise exception 'Review notice permissions';end if;
 execute replace(d,$s$when notice_event='inbound_receipt_pending'$s$,
  $s$when notice_event in ('replacement_pending','replacement_waiting','replacement_dispatched','replacement_received','replacement_cancelled')
     then p.user_type='warehouse' or (p.user_type<>'installer' and (p.is_admin or p.permissions @> '{"sale":true}' or p.permissions @> '{"system":true}'))
    when notice_event='inbound_receipt_pending'$s$);
 d:=pg_get_functiondef('public.solar_push_claim()'::regprocedure);
 if strpos(d,'where solar_private.notification_feature_allowed(p,n.event,n.title)')=0 or strpos(d,'''inboundReceiptId'',n.inbound_receipt_id')=0 then raise exception 'Review push claim';end if;
 d:=replace(d,'where solar_private.notification_feature_allowed(p,n.event,n.title)',
  'where (n.replacement_id is null or solar_private.replacement_notice_allowed(p.id,n.replacement_id,n.event))
   and solar_private.notification_feature_allowed(p,n.event,n.title)');
 execute replace(d,'''inboundReceiptId'',n.inbound_receipt_id','''replacementId'',n.replacement_id,''inboundReceiptId'',n.inbound_receipt_id');
end $patch$;

create function solar_private.replacement_notify(r solar_private.battery_replacements,notice_event text)
returns void language plpgsql set search_path='' as $$
declare u record; nid uuid; heading text; detail text; sent boolean:=false;
begin
 heading:=case notice_event
  when 'replacement_pending' then 'طلب استبدال بانتظار التجهيز'
  when 'replacement_waiting' then 'استبدال بانتظار استلام البطارية'
  when 'replacement_dispatched' then 'سُلّمت المادة البديلة بانتظار الإرجاع'
  when 'replacement_received' then case when r.status='completed' then 'اكتمل استلام البطاريات الراجعة' else 'استلام جزئي للبطاريات الراجعة' end
  when 'replacement_cancelled' then 'أُلغي طلب الاستبدال' end;
 detail:='استبدال #'||r.id||' · '||r.warehouse_name||' · '||
   case when notice_event in ('replacement_received','replacement_waiting') then (r.original->>'name')||' · المستلم '||r.returned_qty||' من '||r.qty
    else (r.substitute->>'name')||' × '||r.qty end||' · '||r.requester_name;
 for u in select p.id from public.profiles p where p.active
  and solar_private.replacement_notice_allowed(p.id,r.id,notice_event)
  -- When the requester is the acting manager the waiting task already
  -- communicates the dispatch / partial receipt. Send one alert, not two.
  and not (notice_event in ('replacement_dispatched','replacement_received') and r.status='awaiting'
    and solar_private.replacement_handler(p,r.warehouse_id)) loop
  insert into public.solar_notifications(user_id,replacement_id,event,title,body)
   values(u.id,r.id,notice_event,heading,left(detail,400)) on conflict do nothing returning id into nid;
  if nid is not null then
   insert into solar_private.push_deliveries(notification_id,endpoint)
    select nid,endpoint from public.solar_push_subscriptions where user_id=u.id;
   sent:=true;
  end if;
 end loop;
 if sent then perform solar_private.wake_push(); end if;
end $$;

-- Grant changes also reroute outstanding work. Recheck RLS and delivery at
-- use time so a device that has lost its grant cannot keep receiving it.
create function solar_private.replacement_reassign()
returns trigger language plpgsql security definer set search_path='' as $$
declare r solar_private.battery_replacements;
begin
 if tg_table_name='profiles' and tg_op='UPDATE' then
  if (new.active,new.user_type,new.is_admin) is not distinct from (old.active,old.user_type,old.is_admin) then return null;end if;
 end if;
 if not exists(select from solar_private.battery_replacements where status in('pending','awaiting')) then return null;end if;
 perform pg_advisory_xact_lock(7311,1);
 delete from public.solar_notifications n where n.event in ('replacement_pending','replacement_waiting')
  and not solar_private.replacement_notice_allowed(n.user_id,n.replacement_id,n.event);
 for r in select * from solar_private.battery_replacements where status in('pending','awaiting') loop
  perform solar_private.replacement_notify(r,case when r.status='pending' then 'replacement_pending' else 'replacement_waiting' end);
 end loop;
 return null;
end $$;
create constraint trigger solar_replacement_reassign_profile after insert or update of active,user_type,is_admin on public.profiles
 deferrable initially deferred for each row execute function solar_private.replacement_reassign();
create constraint trigger solar_replacement_reassign_warehouse after insert or update or delete on solar_private.warehouse_access
 deferrable initially deferred for each row execute function solar_private.replacement_reassign();


create function solar_private.replacement_create(p public.profiles,payload jsonb)
returns solar_private.battery_replacements language plpgsql set search_path='' as $$
declare
 t public.transactions; original_product public.products; other public.products; w solar_private.warehouses;
 r solar_private.battery_replacements; amount integer; remaining integer; difference bigint;
 reason_text text:=btrim(payload->>'reason'); serial_text text:=btrim(coalesce(payload->>'serial',''));
begin
 select * into t from public.transactions where id=(payload->>'invoiceId')::bigint for update;
 if t.id is null or not solar_private.replacement_invoice_allowed(p,t) then
  raise exception 'اختر فاتورة بيع مجهّزة ضمن صلاحياتك.' using errcode='42501';
 end if;
 select * into w from solar_private.warehouses where id=(payload->>'warehouseId')::bigint and active;
 if w.id is null or not solar_private.warehouse_access_allowed(p.id,w.id) then
  raise exception 'اختر مخزناً فعّالاً ضمن صلاحياتك.' using errcode='42501';
 end if;
 if not exists(select from public.profiles a where a.active and solar_private.replacement_handler(a,w.id)) then
  raise exception 'لا يوجد مسؤول نشط لاستلام الطلب في هذا المخزن.' using errcode='PT409';
 end if;
 if coalesce(payload->>'qty','') !~ '^[1-9][0-9]{0,8}$' then raise exception 'أدخل عدداً صحيحاً من البطاريات.' using errcode='22023';end if;
 amount:=(payload->>'qty')::integer;
 if jsonb_typeof(payload->'reason') is distinct from 'string' or solar_private.customer_name_key(reason_text)='' or length(reason_text)>500 or length(serial_text)>240 then
  raise exception 'اذكر سبب الاستبدال في 500 حرف أو أقل.' using errcode='22023';
 end if;
 select * into original_product from public.products where id=(payload->>'productId')::bigint;
 remaining:=solar_private.replacement_quantity(t.id,original_product.id);
 if original_product.id is null or amount>remaining or (payload->>'expectedRemaining')::integer is distinct from remaining then
  raise exception 'تغيّرت الكمية القابلة للاستبدال أو تجاوزت عدد البطاريات بالفاتورة. أعد اختيار الفاتورة.' using errcode='PT409';
 end if;
 select * into other from public.products where id=(payload->>'substituteId')::bigint;
 if other.id is null or not exists(select from solar_private.warehouse_stocks s where
   s.warehouse_id=w.id and s.product_id=other.id and s.qty>=amount) then
  raise exception 'لا تتوفر الكمية المطلوبة من المادة البديلة في هذا المخزن.' using errcode='PT409';
 end if;
 if coalesce(payload->>'difference','0') !~ '^-?[0-9]{1,13}$' then
  raise exception 'أدخل فرق السعر بالدينار دون كسور.' using errcode='22023';
 end if;
 difference:=coalesce((payload->>'difference')::bigint,0);
 if abs(difference)>1000000000000 then raise exception 'فرق السعر يتجاوز المبلغ المسموح.' using errcode='22023';end if;
 if difference<>0 and not exists(select from public.customers c where c.id=t.party_id and c.active and (p.is_admin or c.owner_id=p.id)) then
  raise exception 'يتطلب تسجيل فرق السعر حساب زبون فعّالاً ضمن صلاحياتك.' using errcode='42501';
 end if;
 insert into solar_private.battery_replacements(
   invoice_id,invoice_kind,receipt_no,customer_id,customer_name,product_id,substitute_id,original,substitute,
   warehouse_id,warehouse_name,qty,reason,original_serial,difference_iqd,requested_by,requester_name)
 values(t.id,t.kind,t.receipt_no,t.party_id,coalesce(nullif(btrim(t.party_name),''),'زبون نقدي'),original_product.id,other.id,
   (select solar_private.replacement_product(original_product)||jsonb_build_object(
    'name',coalesce(nullif(l.product_name,''),original_product.name),'brand',l.brand_name)
    from public.transaction_items l where l.transaction_id=t.id and l.product_id=original_product.id order by l.id limit 1),
   solar_private.replacement_product(other),w.id,w.name,amount,reason_text,serial_text,difference,p.id,
   coalesce(solar_private.user_name(p.display_name,p.username,p.honorific),'المستخدم'))
 returning * into r;
 perform solar_private.replacement_notify(r,'replacement_pending');
 return r;
end $$;

-- Non-cash, not a payment received. Use the ledger's existing sign convention
-- and link a system difference to the same installation's remaining balance.
create function solar_private.replacement_post_difference(r solar_private.battery_replacements,posted_at timestamptz)
returns bigint language plpgsql set search_path='' as $$
declare account public.customers; entry_id bigint;
begin
 if r.difference_iqd=0 then return null;end if;
 select * into account from public.customers c where c.id=r.customer_id and c.active for update;
 if account.id is null or not exists(select from public.profiles a where a.id=r.requested_by
    and solar_private.replacement_sales_access(a,r.invoice_kind) and (a.is_admin or a.id=account.owner_id)) then
  raise exception 'تغيّرت صلاحية حساب الزبون. راجع الإدارة قبل تسليم البديل.' using errcode='PT409';
 end if;
 entry_id:=floor(extract(epoch from posted_at)*1000000)::bigint;
 while exists(select from public.transactions where id=entry_id) loop entry_id:=entry_id+1;end loop;
 insert into public.transactions(id,kind,party_type,party_id,party_name,system_invoice_id,total,cash,payment_mode,created_by,notes,created_at)
 values(entry_id,case when r.invoice_kind='system' then 'system_payment' else 'customer_payment' end,
  'customer',account.id,account.name,case when r.invoice_kind='system' then r.invoice_id end,
  -r.difference_iqd,false,'replacement_difference',r.requested_by,
  'فرق استبدال #'||r.id||' · '||case when r.invoice_kind='system' then 'منظومة' else 'جملة' end||' #'||r.receipt_no||
  ' · '||case when r.difference_iqd>0 then 'على الزبون' else 'لصالح الزبون' end||' · '||
  (r.original->>'name')||' ← '||(r.substitute->>'name')||' × '||r.qty,posted_at);
 return entry_id;
end $$;

create function solar_private.replacement_change(p public.profiles,action text,payload jsonb)
returns solar_private.battery_replacements language plpgsql set search_path='' as $$
declare
 r solar_private.battery_replacements; handle boolean; qty_received integer; entry_id bigint;
 moment timestamptz; note_text text:=btrim(coalesce(payload->>'note','')); serial_text text:=btrim(coalesce(payload->>'serial',''));
 who text:=coalesce(solar_private.user_name(p.display_name,p.username,p.honorific),'المستخدم');
begin
 select * into r from solar_private.battery_replacements where id=(payload->>'id')::bigint for update;
 if r.id is null or not solar_private.replacement_visible(p,r) then
  raise exception 'الطلب غير متاح ضمن صلاحياتك.' using errcode='42501';
 end if;
 handle:=solar_private.replacement_handler(p,r.warehouse_id);
 if not handle and not (action='cancel' and (p.id=r.requested_by or (p.is_admin and p.user_type<>'warehouse'))) then
  raise exception 'التجهيز والاستلام لمسؤول المخزن المحدد، أو للإدارة عند غياب المسؤول.' using errcode='42501';
 end if;
 if r.revision is distinct from (payload->>'revision')::integer then
  raise exception 'تغيّرت حالة الطلب. حدّث القائمة قبل المتابعة.' using errcode='PT409';
 end if;
 if length(note_text)>500 or length(serial_text)>240 then raise exception 'اختصر الملاحظة أو الرقم التسلسلي.' using errcode='22023';end if;
 moment:=clock_timestamp();
 if action='cancel' then
  if r.status<>'pending' then raise exception 'لا يمكن إلغاء طلب بعد تسليم البديل.' using errcode='PT409';end if;
  if solar_private.customer_name_key(note_text)='' then raise exception 'اذكر سبب الإلغاء.' using errcode='22023';end if;
  update solar_private.battery_replacements set status='cancelled',cancelled_at=moment,cancelled_by=p.id,
   canceller_name=who,cancellation_reason=note_text,revision=revision+1 where id=r.id returning * into r;
 elsif action='dispatch' then
  if r.status<>'pending' then raise exception 'هذا الطلب لم يعد بانتظار التجهيز.' using errcode='PT409';end if;
  if not exists(select from public.transactions t where t.id=r.invoice_id and t.kind=r.invoice_kind and t.warehouse_status='ready'
    and t.party_id is not distinct from r.customer_id) then raise exception 'تغيّرت الفاتورة، راجع الطلب أولاً.' using errcode='PT409'; end if;
  perform solar_private.change_warehouse_stock(r.warehouse_id,r.substitute_id,-r.qty);
  update public.products set qty=qty-r.qty where id=r.substitute_id and qty>=r.qty;
  if not found then raise exception 'الرصيد غير كافٍ لتسليم البديل.' using errcode='PT409';end if;
  -- Any failure (including the existing customer debt limit) rolls back stock too.
  entry_id:=solar_private.replacement_post_difference(r,moment);
  update solar_private.battery_replacements set status='awaiting',dispatched_at=moment,dispatched_by=p.id,
   dispatcher_name=who,substitute_serial=serial_text,movement_id=entry_id,revision=revision+1 where id=r.id returning * into r;
 elsif action='receive' then
  if r.status<>'awaiting' then raise exception 'الطلب غير متاح للاستلام أو استُلم بالكامل.' using errcode='PT409';end if;
  if coalesce(payload->>'qty','') !~ '^[1-9][0-9]{0,8}$' then raise exception 'أدخل عدد البطاريات التي استلمتها فعلياً.' using errcode='22023';end if;
  qty_received:=(payload->>'qty')::integer;
  if qty_received>r.qty-r.returned_qty then raise exception 'الكمية تتجاوز المتبقي للاستلام.' using errcode='PT409';end if;
  perform solar_private.change_warehouse_stock(r.warehouse_id,r.product_id,qty_received);
  update public.products set qty=qty+qty_received where id=r.product_id;
  insert into solar_private.battery_returns(replacement_id,qty,received_by,receiver_name,received_at,note)
   values(r.id,qty_received,p.id,who,moment,note_text);
  update solar_private.battery_replacements set returned_qty=returned_qty+qty_received,
   status=case when returned_qty+qty_received=qty then 'completed' else 'awaiting' end,revision=revision+1
   where id=r.id returning * into r;
 else raise exception 'إجراء غير معروف.' using errcode='22023';end if;
 delete from public.solar_notifications where replacement_id=r.id and event in('replacement_pending','replacement_waiting');
 perform solar_private.replacement_notify(r,case action when 'dispatch' then 'replacement_dispatched'
  when 'receive' then 'replacement_received' else 'replacement_cancelled' end);
 if r.status='awaiting' then perform solar_private.replacement_notify(r,'replacement_waiting');end if;
 return r;
end $$;

create function solar_private.replacements(action text,request_id uuid,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
 p public.profiles; r solar_private.battery_replacements; prior solar_private.inventory_requests;
 location bigint:=nullif(payload->>'warehouseId','')::bigint; channels text[]; result jsonb;
 writing boolean:=action in ('create','cancel','dispatch','receive');
begin
 if auth.uid() is null then raise exception 'سجّل الدخول للمتابعة.' using errcode='42501';end if;
 if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>8000 or (writing and request_id is null) then
  raise exception 'بيانات الطلب غير صالحة.' using errcode='22023';
 end if;
 if writing then perform pg_advisory_xact_lock(7311,1);end if;
 select * into p from public.profiles where active and id=auth.uid();
 channels:=array(select k from unnest(array['sale','system']) k where solar_private.replacement_sales_access(p,k));
 if p.id is null or (p.user_type<>'warehouse' and cardinality(channels)=0) then
  raise exception 'لا تملك صلاحية الاستبدال.' using errcode='42501';
 end if;
 if location is not null and not solar_private.warehouse_access_allowed(p.id,location) then
  raise exception 'المخزن خارج صلاحياتك.' using errcode='42501';
 end if;
 if writing then
  select * into prior from solar_private.inventory_requests where id=request_id;
  if prior.id is not null then
   if prior.actor_id is distinct from p.id or prior.action<>'replacement_'||action or prior.payload<>payload then
    raise exception 'استُخدم رقم المحاولة ببيانات أخرى.' using errcode='PT409';
   end if;
   return prior.result;
  end if;
  if action='create' then r:=solar_private.replacement_create(p,payload);
  else r:=solar_private.replacement_change(p,action,payload);end if;
  result:=jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision,'returned',r.returned_qty,'qty',r.qty);
  insert into solar_private.inventory_requests(id,actor_id,action,payload,result) values(request_id,p.id,'replacement_'||action,payload,result);
  return result;
 end if;
 if action='list' then result:=solar_private.replacement_list(p,payload);
 elsif action='report' then result:=solar_private.replacement_month(p,payload);
 elsif action='queue' then
  return (select jsonb_build_object('pending',count(*) filter(where b.status='pending'),
    'awaiting',count(*) filter(where b.status='awaiting')) from solar_private.battery_replacements b
    where b.status in ('pending','awaiting') and solar_private.replacement_handler(p,b.warehouse_id));
 elsif action='invoices' and cardinality(channels)>0 then
  result:=solar_private.replacement_invoices(p,payload);
 elsif action='stock' and cardinality(channels)>0 then
  if location is null or not exists(select from solar_private.warehouses where id=location and active) then
   raise exception 'اختر مخزناً فعّالاً.' using errcode='22023';
  end if;
  return jsonb_build_object('rows',coalesce((select jsonb_agg(solar_private.replacement_product(m)||jsonb_build_object('qty',s.qty)
    order by m.name,m.id) from solar_private.warehouse_stocks s join public.products m on m.id=s.product_id
    where s.warehouse_id=location and s.qty>0),'[]'));
 else raise exception 'العملية غير مسموحة.' using errcode='42501';end if;
 return result||jsonb_build_object('viewer',p.id,'channels',channels,'warehouses',coalesce(
  (select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'active',w.active,
    'handler',case when solar_private.replacement_has_manager(w.id) then 'warehouse' else 'admin' end)
   order by w.is_primary desc,w.name,w.id) from solar_private.warehouses w
   where solar_private.warehouse_access_allowed(p.id,w.id)),'[]'));
end $$;
create function public.solar_replacements(action text,request_id uuid default null,payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
 select solar_private.replacements(action,request_id,payload)
$$;


-- Keep the cost and balance ledgers intact through later invoice edits, stock
-- counts, cancellation requests and changes to the warehouse directory.
create function solar_private.guard_replacement_links()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='warehouses' then
  if old.active and not new.active and exists(select from solar_private.battery_replacements r
   where r.warehouse_id=old.id and r.status in ('pending','awaiting')) then
   raise exception 'أكمل طلبات الاستبدال المفتوحة قبل إيقاف المخزن.' using errcode='PT409';
  end if;
 elsif tg_table_name='transaction_items' then
  -- Deferred because the invoice editor can replace its lines in one transaction.
  if exists(select from solar_private.battery_replacements r
   where r.invoice_id=old.transaction_id and r.product_id=old.product_id and r.status<>'cancelled'
   having sum(r.qty)>coalesce((select sum(i.qty) from public.transaction_items i join public.products m on m.id=i.product_id
     where i.transaction_id=old.transaction_id and i.product_id=old.product_id
     and solar_private.replacement_battery(i.category,m.category)),0)) then
   raise exception 'لا يمكن خفض عدد البطاريات عن الكمية المرتبطة بطلبات الاستبدال.' using errcode='PT409';
  end if;
 elsif old.payment_mode='replacement_difference' and exists(select from solar_private.battery_replacements b where b.movement_id=old.id) then
  if tg_op='DELETE' or (to_jsonb(old)-'party_name'-'pricing_revision') is distinct from (to_jsonb(new)-'party_name'-'pricing_revision') then
   raise exception 'فرق السعر مرتبط بطلب استبدال ولا يُعدّل أو يُحذف كتسديد.' using errcode='PT409';
  end if;
 elsif old.kind in('sale','system') and (tg_op='DELETE' or
  (new.id,new.kind,new.party_id) is distinct from (old.id,old.kind,old.party_id)) and
  exists(select from solar_private.battery_replacements r where r.invoice_id=old.id and r.status<>'cancelled') then
  raise exception 'الفاتورة مرتبطة باستبدال. لا يمكن حذفها أو تغيير حساب الزبون.' using errcode='PT409';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger solar_replacement_invoice_guard before update or delete on public.transactions
 for each row when (old.kind in ('sale','system') or old.payment_mode='replacement_difference') execute function solar_private.guard_replacement_links();
create constraint trigger solar_replacement_item_guard after delete or update of qty,product_id,transaction_id,category on public.transaction_items
 deferrable initially deferred for each row execute function solar_private.guard_replacement_links();
create trigger solar_replacement_location_guard before update of active on solar_private.warehouses
 for each row execute function solar_private.guard_replacement_links();

-- The signed adjustment contributes to customer debt and the linked system.
-- It must never appear as a payment collected or as an independently editable
-- receipt. Amend the existing adjustment branches without undoing their scopes.
do $ledger$
declare signature text; d text; needle text:=$s$'opening_balance','account_reconciliation'$s$;
begin
 foreach signature in array array[
  'guard_reconciliation()','statement_payment_editable(public.transactions,public.customers,public.profiles)',
  'customer_account_actions(bigint,boolean)','customer_documents(bigint,bigint,date,date,text,text)',
  'customer_payment_manage(text,uuid,jsonb)','party_balances(text,date)',
  'invoice_account_context(public.transactions)','user_activity(jsonb)']
 loop
  d:=pg_get_functiondef(('solar_private.'||signature)::regprocedure);
  if strpos(d,needle)=0 then raise exception 'Review customer adjustment visibility for %',signature;end if;
  d:=replace(d,needle,needle||$s$,'replacement_difference'$s$);
  if signature like 'customer_documents(%' then
   d:=replace(d,$s$case tx.payment_mode when 'opening_balance'$s$,
    $s$case tx.payment_mode when 'replacement_difference' then case when tx.total<0 then 'فرق استبدال على الزبون' else 'فرق استبدال لصالح الزبون' end when 'opening_balance'$s$);
  end if;
  execute d;
 end loop;
 d:=pg_get_functiondef('solar_private.receipt_delete_context_v387(bigint)'::regprocedure);
 if strpos(d,'elsif t.payment_mode in(')=0 then raise exception 'Review receipt deletion';end if;
 execute replace(d,'elsif t.payment_mode in(',
  $s$elsif t.payment_mode='replacement_difference' then blocked:='فرق الاستبدال مرتبط بتسليم المادة ولا يُحذف كتسديد.';
  elsif t.payment_mode in($s$);
 d:=pg_get_functiondef('solar_private.sale_delete_data(bigint)'::regprocedure);
 if strpos(d,'if t.profit_settlement_id is not null')=0 then raise exception 'Review sale cancellation';end if;
 execute replace(d,'if t.profit_settlement_id is not null',$s$if exists(
    select from solar_private.battery_replacements b where b.invoice_id=t.id and b.status<>'cancelled'
   ) then blocked:='لا يمكن حذف فاتورة مرتبطة باستبدال. يمكن إلغاء الطلب قبل تسليم البديل.';
  elsif t.profit_settlement_id is not null$s$);
end $ledger$;

-- Include both sides of the exchange in balance calculations BEFORE all
-- client filters, in the customer selector and in the chronological valuation
-- replay used by historical purchase corrections. A return re-enters at the
-- current book unit cost of the original SKU, preserving its currency basis.
create view solar_private.replacement_movements with (security_invoker=true) as
 select 'replacement-out:'||r.id id,r.id request_no,r.invoice_id,r.substitute_id product_id,
  r.dispatched_at occurred_at,-r.qty::numeric delta,'replacement_out'::text kind,r.dispatched_by actor_id,
  r.warehouse_id,r.requested_by,r.dispatched_by,r.dispatched_at,r.customer_name,
  r.reason||' · '||case r.invoice_kind when 'system' then 'منظومة' else 'جملة' end||' #'||r.receipt_no note
 from solar_private.battery_replacements r where r.dispatched_at is not null
 union all
 select 'replacement-in:'||a.id,r.id,r.invoice_id,r.product_id,a.received_at,a.qty::numeric,'replacement_in',a.received_by,
  r.warehouse_id,r.requested_by,r.dispatched_by,r.dispatched_at,r.customer_name,
  r.reason||' · '||case r.invoice_kind when 'system' then 'منظومة' else 'جملة' end||' #'||r.receipt_no
 from solar_private.battery_returns a join solar_private.battery_replacements r on r.id=a.replacement_id;
revoke all on solar_private.replacement_movements from public,anon,authenticated;

do $movement$
declare d text;
begin
 d:=pg_get_functiondef('solar_private.inventory_movements(bigint,bigint,text,date,date)'::regprocedure);
 if strpos(d,' ), balances as(')=0 then raise exception 'Review inventory movement history';end if;
 d:=replace(d,' ), balances as(',$s$
  union all
  select x.id,x.product_id,p.name,b.name,p.category,x.request_no,x.request_no,x.kind,x.customer_name,
   x.occurred_at,x.requested_by,x.delta,x.warehouse_id,x.note,null::text,null::uuid
  from solar_private.replacement_movements x join public.products p on p.id=x.product_id left join public.brands b on b.id=p.brand_id
  where (product_filter is null or product_filter=x.product_id) and (location is null or location=x.warehouse_id)
 ), balances as($s$);
 execute replace(d,$s$or(kind in('sale','system') and strpos$s$,
  $s$or(kind in('sale','system','replacement_in','replacement_out') and strpos$s$);
 d:=pg_get_functiondef('solar_private.material_movement_report(jsonb)'::regprocedure);
 if strpos(d,'left join public.profiles c on c.id=coalesce(t.created_by,st.actor_id,a.actor_id)')=0 then raise exception 'Review movement details';end if;
 d:=replace(d,'left join public.profiles c on c.id=coalesce(t.created_by,st.actor_id,a.actor_id)',
  $s$left join solar_private.replacement_movements rm on rm.id=r.row_data->>'id'
  left join public.profiles c on c.id=coalesce(t.created_by,st.actor_id,a.actor_id,rm.requested_by)$s$);
 d:=replace(d,'coalesce(t.warehouse_prepared_by,st.prepared_by)','coalesce(t.warehouse_prepared_by,st.prepared_by,rm.dispatched_by)');
 d:=replace(d,'coalesce(t.warehouse_prepared_at,st.prepared_at)','coalesce(t.warehouse_prepared_at,st.prepared_at,rm.dispatched_at)');
 execute replace(d,'else coalesce(t.created_by,st.actor_id,a.actor_id)end','else coalesce(t.created_by,st.actor_id,a.actor_id,rm.actor_id)end');
 d:=pg_get_functiondef('solar_private.inventory_customer_movements(text,jsonb)'::regprocedure);
 if strpos(d,' ), resolved as materialized (')=0 then raise exception 'Review customer movement matching';end if;
 execute replace(d,' ), resolved as materialized (',$s$
  union all
  select null::bigint,m.invoice_id,x.row_data,x.seq from jsonb_array_elements(history) with ordinality x(row_data,seq)
   join solar_private.replacement_movements m on m.id=x.row_data->>'id' and m.product_id=material
 ), resolved as materialized ($s$);
 d:=pg_get_functiondef('solar_private.purchase_material_history(public.transactions,bigint)'::regprocedure);
 if strpos(d,'select coalesce(jsonb_agg(e order by')=0 then raise exception 'Review purchase replay event order';end if;
 execute replace(d,'select coalesce(jsonb_agg(e order by',$s$
 select events||coalesce(jsonb_agg(jsonb_build_object('kind','replacement','at',m.occurred_at,
  'delta',m.delta,'documentOrder',m.request_no,'sequence',case when m.delta<0 then 4 else 5 end)),'[]') into events
  from solar_private.replacement_movements m where m.product_id=material_id and m.occurred_at>=anchor;
 select coalesce(jsonb_agg(e order by$s$);
 d:=pg_get_functiondef('solar_private.purchase_material_replay(jsonb,jsonb,bigint,jsonb)'::regprocedure);
 if strpos(d,$s$key:=e->>'invoiceId';$s$)=0 then raise exception 'Review purchase replay quantity';end if;
 execute replace(d,$s$key:=e->>'invoiceId';$s$,$s$if e->>'kind'='replacement' then
   q:=q+(e->>'delta')::numeric;
   if q<0 then raise exception 'تؤدي التسوية إلى رصيد سالب عند تسليم بديل.' using errcode='PT409';end if;
   continue;
  end if;
  key:=e->>'invoiceId';$s$);
end $movement$;


-- Use the existing protected backup / reset workflow. No data reset is run here.
do $backup$
declare d text;
begin
 d:=pg_get_functiondef('solar_private.reset_snapshot()'::regprocedure);
 if strpos(d,'''solar_private.inventory_requests''')=0 then raise exception 'Review reset snapshot';end if;
 execute replace(d,'''solar_private.inventory_requests''','''solar_private.battery_replacements'',''solar_private.battery_returns'',''solar_private.inventory_requests''');
 d:=pg_get_functiondef('solar_private.lock_reset_tables()'::regprocedure);
 if strpos(d,'solar_private.inventory_requests')=0 then raise exception 'Review reset table locks';end if;
 execute replace(d,'solar_private.inventory_requests','solar_private.battery_replacements,solar_private.battery_returns,solar_private.inventory_requests');
 d:=pg_get_functiondef('public.solar_execute_reset(uuid,uuid,text)'::regprocedure);
 if strpos(d,'delete from solar_private.inbound_receipts;')=0 then raise exception 'Review reset order';end if;
 execute replace(d,'delete from solar_private.inbound_receipts;',
  'delete from solar_private.battery_returns; delete from solar_private.battery_replacements; delete from solar_private.inbound_receipts;');
end $backup$;

-- No direct reads / writes to the books or helper calls from Data API users.
do $acl$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='solar_private'::regnamespace and
   (proname like 'replacement\_%' escape '\' or proname in ('replacements','own_replacement_notice','guard_replacement_links')) loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
 end loop;
end $acl$;
revoke all on function public.solar_replacements(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function solar_private.replacements(text,uuid,jsonb),public.solar_replacements(text,uuid,jsonb),
 solar_private.own_replacement_notice(bigint,text) to authenticated;

-- Share the existing warehouse refresh. Do not poll or preload this queue
-- when opening the home screen, a sale or the inventory balance page.
do $queue$
declare d text; marker text:=$s$'pendingTransferCount',(select count(*)$s$;
begin
 d:=pg_get_functiondef('solar_private.inventory(text,uuid,jsonb)'::regprocedure);
 if strpos(d,marker)=0 then raise exception 'Review warehouse queue';end if;
 execute replace(d,marker,$s$'replacementQueue',case when payload->'replacementQueue'='true'::jsonb
   and (person.user_type='warehouse' or person.is_admin) then solar_private.replacements('queue',null,'{}') end,
   $s$||marker);
end $queue$;

-- Retain the complete net account effect for 'remaining'. A customer credit is
-- not money collected. Keep each signed replacement adjustment separate.
do $payments$
declare d text;
begin
 d:=pg_get_functiondef('solar_private.system_payment_context(bigint)'::regprocedure);
 if strpos(d,'select sum(x.total) paid from public.transactions x')=0
   or strpos(d,$s$'paid',coalesce(m.paid,0)$s$)=0 then raise exception 'Review linked system payment totals';end if;
 d:=replace(d,'select sum(x.total) paid from public.transactions x',
  $s$select sum(x.total) paid,sum(x.total) filter(where x.cash) collected,
   -sum(x.total) filter(where x.payment_mode='replacement_difference') difference from public.transactions x$s$);
 execute replace(d,$s$'paid',coalesce(m.paid,0)$s$,
  $s$'paid',coalesce(m.collected,0),'replacementDifference',coalesce(m.difference,0)$s$);
end $payments$;

notify pgrst,'reload schema';
