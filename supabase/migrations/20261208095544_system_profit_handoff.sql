-- The offer changes no balances. Only the accepting beneficiary can post an
-- assignment. Store the approved personal price basis, never the company cost.
create table solar_private.profit_handoff_requests (
 id uuid primary key,
 -- Keep the historical offer after an unsettled source is deleted.
 invoice_id bigint not null,
 receipt_no bigint,
 sender_id uuid not null references public.profiles(id),
 recipient_id uuid not null references public.profiles(id),
 amount numeric not null,
 owner_revision bigint not null,
 note text not null default '' check (length(note)<=1000),
 status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','expired')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 check (sender_id<>recipient_id),
 check ((status='pending')=(decided_at is null))
);
create unique index profit_handoff_one_pending on solar_private.profit_handoff_requests(invoice_id) where status='pending';
create index profit_handoff_sender_date on solar_private.profit_handoff_requests(sender_id,created_at desc,id);
create index profit_handoff_recipient_date on solar_private.profit_handoff_requests(recipient_id,created_at desc,id);
alter table solar_private.profit_handoff_requests enable row level security;
revoke all on solar_private.profit_handoff_requests from public,anon,authenticated,service_role;

create function solar_private.profit_handoff_actor_enabled(p public.profiles)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p.active and p.user_type not in ('installer','warehouse') and
  (p.is_admin or p.permissions->>'profit'='true' or p.permissions->>'profitSettlement'='true'),false)
$$;

-- The caller verifies the invoice is the sender's before disclosing an issue.
create function solar_private.profit_handoff_issue(inv public.transactions,sender uuid,amount numeric)
returns text language plpgsql stable set search_path='' as $$
begin
 if inv.id is null or inv.kind is distinct from 'system' or inv.installation_status is distinct from 'closed'
    or inv.profit_settlement_id is not null or amount is null
    or coalesce((select a.owner_id from solar_private.invoice_profit_owners a where a.invoice_id=inv.id),inv.cashbox_user_id,inv.created_by) is distinct from sender then
  return 'اختر منظومة مغلقة يكون ربحها مسجّلاً لك.';
 end if;
 if exists(select 1 from solar_private.profit_checkpoints c where c.source_key='tx:'||inv.id) then
  return 'تمت تسوية ربح هذه المنظومة.';
 end if;
 if exists(select 1 from solar_private.profit_settlements s where s.status='pending' and s.snapshot @> jsonb_build_array(jsonb_build_object('key','tx:'||inv.id))) then
  return 'ربح المنظومة ضمن طلب تسوية بانتظار القرار.';
 end if;
 if exists(select 1 from public.transactions t where t.kind='profit_distribution' and coalesce(t.cashbox_user_id,t.created_by)=sender)
    and amount>solar_private.retained_profit(sender) then
  return 'سُحب جزء من الأرباح، والرصيد المتبقي لا يغطي هذا التحويل.';
 end if;
 return null;
end $$;

create function solar_private.profit_handoff_write(action text,request_id uuid,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
 actor public.profiles; sender public.profiles; recipient public.profiles; inv public.transactions;
 offer solar_private.profit_handoff_requests; prior solar_private.finance_requests;
 selected_id bigint; target_id uuid; current_owner uuid; rev bigint; current_amount numeric; issue text;
 next_status text; result jsonb; operation text:='profit_handoff_'||action;
begin
 if request_id is null or action is null or action not in ('request','accept','decline','cancel')
    or jsonb_typeof(payload) is distinct from 'object' then
  raise exception 'بيانات طلب التحويل غير مكتملة.' using errcode='22023';
 end if;
 select * into actor from public.profiles where id=auth.uid();
 if not solar_private.profit_handoff_actor_enabled(actor) then
  raise exception 'لا تملك صلاحية تحويل الأرباح.' using errcode='42501';
 end if;

 -- Every settlement, profit distribution and direct admin assignment shares this lock.
 perform pg_advisory_xact_lock(7311,1);
 select * into actor from public.profiles where id=auth.uid() for share;
 if not solar_private.profit_handoff_actor_enabled(actor) then
  raise exception 'لا تملك صلاحية تحويل الأرباح.' using errcode='42501';
 end if;
 select * into prior from solar_private.finance_requests f where f.request_id=profit_handoff_write.request_id;
 if found then
  if prior.actor_id is distinct from actor.id or prior.action is distinct from operation or prior.payload is distinct from payload then
   raise exception 'رقم الطلب مستخدم ببيانات أخرى.' using errcode='PT409';
  end if;
  return prior.response;
 end if;

 if action='request' then
  if length(coalesce(payload->>'note',''))>1000 or jsonb_typeof(payload->'amount') is distinct from 'number'
     or payload->>'recipientId' is null then
   raise exception 'اختر المستلم وتأكد من مبلغ الربح.' using errcode='22023';
  end if;
  target_id:=(payload->>'recipientId')::uuid;
  select * into recipient from public.profiles where id=target_id for share;
  if target_id=actor.id or not solar_private.profit_handoff_actor_enabled(recipient) then
   raise exception 'اختر مستخدماً آخر لديه صلاحية الأرباح.' using errcode='22023';
  end if;
  if payload ? 'invoiceRef' then
   select t.id into selected_id from public.transactions t
   left join solar_private.invoice_profit_owners a on a.invoice_id=t.id
   where t.kind='system' and coalesce(a.owner_id,t.cashbox_user_id,t.created_by)=actor.id
     and 'restricted:'||md5(actor.id::text||':tx:'||t.id::text)=payload->>'invoiceRef';
  else
   selected_id:=(payload->>'invoiceId')::bigint;
   if not coalesce(solar_private.invoice_read_allowed(selected_id) or solar_private.assigned_profit_receipt(selected_id,actor.id,true),false) then
    selected_id:=null;
   end if;
  end if;
 else
  -- Inspect the offer without locking first. All writers take the invoice
  -- before the offer row, including admin assignment and deletion triggers.
  select * into offer from solar_private.profit_handoff_requests h where h.id=(payload->>'id')::uuid
   and case when action='cancel' then h.sender_id=actor.id else h.recipient_id=actor.id end;
  if not found then raise exception 'طلب التحويل غير متاح لهذا الحساب.' using errcode='42501';end if;
  selected_id:=offer.invoice_id;
 end if;
 select * into inv from public.transactions t where t.id=selected_id for update;
 select coalesce(a.owner_id,inv.cashbox_user_id,inv.created_by),coalesce(a.revision,0) into current_owner,rev
 from (select 1) one left join solar_private.invoice_profit_owners a on a.invoice_id=inv.id;

 if action='request' then
  if inv.id is null or current_owner is distinct from actor.id then
   raise exception 'اختر منظومة يكون ربحها مسجّلاً لك.' using errcode='42501';
  end if;
  current_amount:=round(solar_private.receipt_profit_on_basis(inv,true),2);
  issue:=solar_private.profit_handoff_issue(inv,actor.id,current_amount);
  if issue is not null then raise exception '%' ,issue using errcode='PT409';end if;
  if (payload->>'amount')::numeric is distinct from current_amount then
   raise exception 'تغيّر ربح المنظومة. حدّث القائمة وراجع المبلغ.' using errcode='PT409';end if;
  if exists(select 1 from solar_private.profit_handoff_requests h where h.invoice_id=inv.id and h.status='pending') then
   raise exception 'يوجد طلب تحويل بانتظار الرد لهذه المنظومة.' using errcode='PT409';end if;
  insert into solar_private.profit_handoff_requests(id,invoice_id,receipt_no,sender_id,recipient_id,amount,owner_revision,note)
   values(request_id,inv.id,inv.receipt_no,actor.id,target_id,current_amount,rev,trim(coalesce(payload->>'note','')))
   returning * into offer;
 else
  select * into strict offer from solar_private.profit_handoff_requests h where h.id=offer.id for update;
  next_status:=case action when 'accept' then 'accepted' when 'decline' then 'declined' when 'cancel' then 'cancelled' end;
  if offer.status<>'pending' then
   if offer.status<>next_status and offer.status<>'expired' then
    raise exception 'تم حسم طلب التحويل سابقاً.' using errcode='PT409';end if;
  else
   if action='accept' then
    select * into sender from public.profiles where id=offer.sender_id for share;
    current_amount:=case when inv.id is not null then round(solar_private.receipt_profit_on_basis(inv,true),2) end;
    if not solar_private.profit_handoff_actor_enabled(sender) or current_owner is distinct from offer.sender_id
      or rev<>offer.owner_revision or current_amount is distinct from offer.amount
      or solar_private.profit_handoff_issue(inv,offer.sender_id,current_amount) is not null then
     next_status:='expired';
    end if;
   end if;
   update solar_private.profit_handoff_requests h set status=next_status,decided_at=now() where h.id=offer.id returning * into offer;
   if next_status='accepted' then
    insert into solar_private.invoice_profit_owners(invoice_id,owner_id,updated_by) values(inv.id,actor.id,actor.id)
     on conflict(invoice_id) do update set owner_id=excluded.owner_id,updated_by=excluded.updated_by,
       revision=solar_private.invoice_profit_owners.revision+1,updated_at=now();
    insert into solar_private.invoice_profit_owner_audit(request_id,invoice_id,before_owner,after_owner,actor_id,profit,note)
     values(request_id,inv.id,offer.sender_id,actor.id,actor.id,offer.amount,offer.note);
   end if;
  end if;
 end if;
 -- Both parties may replay their own command, including after invoice access
 -- changes. The acknowledgement contains no customer data or receipt number.
 result:=jsonb_build_object('id',offer.id,'status',offer.status,'amount',offer.amount);
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)
  values(request_id,actor.id,operation,payload,result);
 return result;
end $$;

-- Admin reassignment bypasses consent. It supersedes any pending offer and
-- releases the claim immediately, even if the owner is later assigned back.
create function solar_private.expire_assigned_profit_handoffs()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update solar_private.profit_handoff_requests h set status='expired',decided_at=now()
  where h.invoice_id=new.invoice_id and h.status='pending';
 return null;
end $$;
create trigger expire_pending_profit_handoffs after insert or update on solar_private.invoice_profit_owners
 for each row execute function solar_private.expire_assigned_profit_handoffs();

create function solar_private.expire_deleted_profit_handoffs()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update solar_private.profit_handoff_requests h set status='expired',decided_at=now()
  where h.invoice_id=old.id and h.status='pending';
 return null;
end $$;
create trigger expire_pending_profit_handoffs before delete on public.transactions
 for each row when (old.kind='system') execute function solar_private.expire_deleted_profit_handoffs();

revoke all on function solar_private.profit_handoff_actor_enabled(public.profiles),
 solar_private.profit_handoff_issue(public.transactions,uuid,numeric),
 solar_private.profit_handoff_write(text,uuid,jsonb),
 solar_private.expire_assigned_profit_handoffs(),solar_private.expire_deleted_profit_handoffs()
 from public,anon,authenticated,service_role;

-- Preserve backup, fingerprint, locking and cleanup coverage for offers.
do $patch$
declare snapshot text:=pg_get_functiondef('solar_private.reset_snapshot()'::regprocedure);
 locks text:=pg_get_functiondef('solar_private.lock_reset_tables()'::regprocedure);
 wipe text:=pg_get_functiondef('public.solar_execute_reset(uuid,uuid,text)'::regprocedure);
 ledger text:=pg_get_functiondef('solar_private.profit_rows_on_basis(uuid,boolean)'::regprocedure);
begin
 if strpos(snapshot,'''solar_private.invoice_profit_owners''')=0 or strpos(locks,'solar_private.invoice_profit_owner_audit in share row exclusive mode')=0
    or strpos(wipe,'delete from solar_private.finance_requests;')=0 or strpos(ledger,'ربح فاتورة محوّل من الإدارة')=0 then
  raise exception 'Review current reset and profit ledger definitions before updating profit transfers';
 end if;
 execute replace(snapshot,'''solar_private.invoice_profit_owners''','''solar_private.profit_handoff_requests'',''solar_private.invoice_profit_owners''');
 execute replace(locks,'solar_private.invoice_profit_owner_audit in share row exclusive mode',
  'solar_private.invoice_profit_owner_audit,solar_private.profit_handoff_requests in share row exclusive mode');
 execute replace(wipe,'delete from solar_private.finance_requests;','delete from solar_private.profit_handoff_requests where true; delete from solar_private.finance_requests;');
 execute replace(ledger,'ربح فاتورة محوّل من الإدارة','ربح فاتورة محوّل');
end $patch$;
