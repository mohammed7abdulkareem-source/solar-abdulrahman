-- Only established receipt readers can see a receipt number and customer. A
-- beneficiary who owns the profit alone uses the same opaque ledger reference
-- as the existing profit report, including when sending it to someone else.
create function solar_private.profit_handoff_picker(actor uuid, payload jsonb)
returns jsonb language sql stable set search_path='' as $picker$
 with filters as (
  select left(btrim(coalesce(payload->>'search','')),200) as term,
   greatest(0,coalesce((payload->>'offset')::integer,0)) as skip,
   least(100,greatest(1,coalesce((payload->>'limit')::integer,25))) as take
 ), candidates as materialized (
  select t as invoice,
   solar_private.invoice_read_allowed(t.id) or solar_private.assigned_profit_receipt(t.id,actor,true) as visible,
   round(solar_private.receipt_profit_on_basis(t,true),2) as amount
  from public.transactions t
  left join solar_private.invoice_profit_owners a on a.invoice_id=t.id
  where t.kind='system' and t.installation_status='closed' and t.profit_settlement_id is null
   and coalesce(a.owner_id,t.cashbox_user_id,t.created_by)=actor
   and not exists (select from solar_private.profit_handoff_requests h where h.invoice_id=t.id and h.status='pending')
 ), scoped as (
  select c.*,case when visible then to_jsonb((invoice).id)
    else to_jsonb('restricted:'||md5(actor::text||':tx:'||(invoice).id)) end as handle,
   case when visible then coalesce(nullif(btrim((invoice).party_name),''),'منظومة') else 'ربح منظومة محوّل' end as label
  from candidates c
 ), eligible as materialized (
  select s.* from scoped s cross join filters f
  where (not payload ? 'invoiceId' or (handle #>> '{}')=payload->>'invoiceId')
   and (f.term='' or strpos(lower(s.label),lower(f.term))>0
    or (s.visible and strpos((s.invoice).receipt_no::text,
      nullif(btrim(translate(f.term,'#٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',' 01234567890123456789')),''))>0))
   and solar_private.profit_handoff_issue(s.invoice,actor,s.amount) is null
 ), page as (
  select * from eligible order by (invoice).created_at desc,(invoice).id desc
  limit (select take from filters) offset (select skip from filters)
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_build_object(
    'invoiceId',handle,'receiptNo',case when visible then (invoice).receipt_no end,
    'date',(invoice).created_at,'label',label,'amount',amount,'receiptRestricted',not visible)
    order by (invoice).created_at desc,(invoice).id desc) from page),'[]'::jsonb),
   'total',(select count(*) from eligible),
   'hasMore',(select skip::bigint+take<(select count(*) from eligible) from filters))
$picker$;
revoke all on function solar_private.profit_handoff_picker(uuid,jsonb) from public,anon,authenticated,service_role;

create function solar_private.profit_handoff_history(actor uuid,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $history$
declare direction text:=coalesce(payload->>'direction','incoming');
 lookup uuid:=(payload->>'id')::uuid;
 skip integer:=greatest(0,coalesce((payload->>'offset')::integer,0));
 take integer:=least(100,greatest(1,coalesce((payload->>'limit')::integer,25)));
 result jsonb;
begin
 if direction not in ('incoming','outgoing') then raise exception 'اتجاه طلبات التحويل غير صحيح' using errcode='22023';end if;
 with eligible as materialized (
  select h.* from solar_private.profit_handoff_requests h
  where actor in (h.sender_id,h.recipient_id)
   and case when lookup is not null then h.id=lookup
    when direction='incoming' then actor=h.recipient_id else actor=h.sender_id end
 ), page as (
  select * from eligible order by (status='pending') desc,created_at desc,id desc limit take offset skip
 ), details as (
  select h.*,solar_private.user_name(s.display_name,s.username,s.honorific) as sender_name,
   solar_private.user_name(r.display_name,r.username,r.honorific) as recipient_name,
   solar_private.invoice_read_allowed(h.invoice_id) or solar_private.assigned_profit_receipt(h.invoice_id,actor,true) as visible
  from page h join public.profiles s on s.id=h.sender_id join public.profiles r on r.id=h.recipient_id
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_build_object(
  'id',h.id,'invoiceId',case when visible then to_jsonb(h.invoice_id)
    else to_jsonb('restricted:'||md5(actor::text||':tx:'||h.invoice_id)) end,
  'receiptNo',case when visible then h.receipt_no end,'receiptRestricted',not visible,
  'senderId',h.sender_id,'senderName',h.sender_name,'recipientId',h.recipient_id,'recipientName',h.recipient_name,
  'amount',h.amount,'note',h.note,'status',h.status,'createdAt',h.created_at,'decidedAt',h.decided_at)
  order by (status='pending') desc,created_at desc,id desc) from details h),'[]'::jsonb),
  'total',(select count(*) from eligible),'hasMore',skip::bigint+take<(select count(*) from eligible),
  'pendingIncoming',(select count(*) from solar_private.profit_handoff_requests h where h.recipient_id=actor and h.status='pending'))
 into result;
 return result;
end $history$;
revoke all on function solar_private.profit_handoff_history(uuid,jsonb) from public,anon,authenticated,service_role;

create function solar_private.profit_handoff(action text,request_id uuid,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $dispatch$
declare actor public.profiles; result jsonb;
begin
 select p.* into actor from public.profiles p where p.id=auth.uid();
 if actor.id is null or not solar_private.profit_handoff_actor_enabled(actor) then
  raise exception 'لا تملك صلاحية تحويل الأرباح' using errcode='42501';
 end if;
 if jsonb_typeof(payload) is distinct from 'object' then raise exception 'بيانات الطلب غير صحيحة' using errcode='22023';end if;
 case action
 when 'systems' then return solar_private.profit_handoff_picker(actor.id,payload);
 when 'requests' then return solar_private.profit_handoff_history(actor.id,payload);
 when 'recipients' then
  select jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.name)
   order by u.name,u.id),'[]'::jsonb)) into result
  from (select p.id,solar_private.user_name(p.display_name,p.username,p.honorific) as name
   from public.profiles p where p.id<>actor.id and solar_private.profit_handoff_actor_enabled(p)) u;
  return result;
 else
  if action not in ('request','accept','decline','cancel') or action is null then raise exception 'إجراء غير معروف' using errcode='22023';end if;
  if action='request' and payload->>'invoiceId' like 'restricted:%' then
   payload:=(payload-'invoiceId')||jsonb_build_object('invoiceRef',payload->'invoiceId');
  end if;
  return solar_private.profit_handoff_write(action,request_id,payload);
 end case;
end $dispatch$;
create function public.solar_profit_handoff(action text,request_id uuid default null,payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $api$
 select solar_private.profit_handoff(action,request_id,payload)
$api$;
revoke all on function public.solar_profit_handoff(text,uuid,jsonb),solar_private.profit_handoff(text,uuid,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.solar_profit_handoff(text,uuid,jsonb),solar_private.profit_handoff(text,uuid,jsonb) to authenticated;

-- Receipts themselves are not notification targets. This avoids granting or
-- implying access to an underlying sale when the receiver only owns its profit.
alter table public.solar_notifications add column profit_transfer_request_id uuid
 references solar_private.profit_handoff_requests(id) on delete cascade;
alter table public.solar_notifications add constraint solar_profit_handoff_notice_target check (
 (event in ('profit_transfer_requested','profit_transfer_decided'))=(profit_transfer_request_id is not null));
create unique index solar_profit_handoff_notice_once on public.solar_notifications(profit_transfer_request_id,event,user_id)
 where profit_transfer_request_id is not null;

do $notice_install$
declare prior text; definition text;
 feature_anchor text:='when notice_event in (''profit_requested'',''profit_decided'')';
 push_anchor text:='''inboundReceiptId'',n.inbound_receipt_id';
 filter_anchor text:='where solar_private.notification_feature_allowed(p,n.event,n.title)';
begin
 select pg_get_expr(conbin,conrelid) into strict prior from pg_constraint
 where conrelid='public.solar_notifications'::regclass and conname='solar_notifications_event_check';
 alter table public.solar_notifications drop constraint solar_notifications_event_check;
 execute 'alter table public.solar_notifications add constraint solar_notifications_event_check check (('
   ||prior||') or event in (''profit_transfer_requested'',''profit_transfer_decided''))';
 definition:=pg_get_functiondef('solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure);
 if strpos(definition,feature_anchor)=0 then raise exception 'Review notification permission routing before installation';end if;
 execute replace(definition,feature_anchor,
   'when notice_event in (''profit_requested'',''profit_decided'',''profit_transfer_requested'',''profit_transfer_decided'')');
 definition:=pg_get_functiondef('public.solar_push_claim()'::regprocedure);
 if strpos(definition,push_anchor)=0 or strpos(definition,filter_anchor)=0 then
  raise exception 'Review notification push payload and recipients before installation';
 end if;
 definition:=replace(definition,push_anchor,push_anchor||',''profitTransferRequestId'',n.profit_transfer_request_id');
 execute replace(definition,filter_anchor,filter_anchor||$guard$
   and (n.event<>'profit_transfer_requested' or exists (
    select from solar_private.profit_handoff_requests h
    where h.id=n.profit_transfer_request_id and h.recipient_id=n.user_id and h.status='pending'))$guard$);
end $notice_install$;

create function solar_private.notify_profit_handoff() returns trigger
language plpgsql security definer set search_path='' as $notify$
declare notice_event text; heading text; message text; actor_name text; targets uuid[];
begin
 if tg_op='INSERT' then
  if new.status<>'pending' then return null;end if;
  select solar_private.user_name(p.display_name,p.username,p.honorific) into actor_name from public.profiles p where id=new.sender_id;
  notice_event:='profit_transfer_requested';heading:='طلب تحويل ربح منظومة';
  message:=coalesce(actor_name,'مستخدم')||' يطلب تحويل ربح منظومة إليك. افتح الطلب للموافقة أو الرفض.';
  targets:=array[new.recipient_id];
 else
  if old.status<>'pending' or new.status='pending' then return null;end if;
  update public.solar_notifications set read_at=coalesce(read_at,now())
    where profit_transfer_request_id=new.id and event='profit_transfer_requested' and read_at is null;
  notice_event:='profit_transfer_decided';
  select solar_private.user_name(p.display_name,p.username,p.honorific) into actor_name from public.profiles p
   where p.id=case when new.status='cancelled' then new.sender_id else new.recipient_id end;
  case new.status
  when 'accepted' then heading:='تم قبول تحويل الربح';message:=coalesce(actor_name,'المستلم')||' وافق على استلام ربح المنظومة.';targets:=array[new.sender_id];
  when 'declined' then heading:='تم رفض تحويل الربح';message:=coalesce(actor_name,'المستلم')||' رفض طلب استلام ربح المنظومة.';targets:=array[new.sender_id];
  when 'cancelled' then heading:='تم إلغاء طلب تحويل الربح';message:=coalesce(actor_name,'المرسل')||' ألغى الطلب.';targets:=array[new.recipient_id];
  when 'expired' then heading:='انتهى طلب تحويل الربح';message:='تغيّرت بيانات التحويل. افتح الطلب لمراجعة حالته.';targets:=array[new.sender_id,new.recipient_id];
  else return null;
  end case;
 end if;
 with notices as (
  insert into public.solar_notifications(user_id,event,title,body,profit_transfer_request_id)
   select p.id,notice_event,heading,message,new.id from public.profiles p
   where p.id=any(targets) and solar_private.profit_handoff_actor_enabled(p)
   on conflict(profit_transfer_request_id,event,user_id) where profit_transfer_request_id is not null do nothing
   returning id,user_id
 )
 insert into solar_private.push_deliveries(notification_id,endpoint)
 select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id;
 return null;
end $notify$;
revoke all on function solar_private.notify_profit_handoff() from public,anon,authenticated,service_role;
create trigger notify_profit_handoff after insert or update of status on solar_private.profit_handoff_requests
 for each row execute function solar_private.notify_profit_handoff();
notify pgrst,'reload schema';
