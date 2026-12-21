-- One optional IQD ceiling on the receivables of each customer owner.
-- This is independent of the cashier, installer and beneficiary of an invoice.
create table solar_private.user_debt_limits (
 owner_id uuid primary key references public.profiles(id) on delete cascade,
 limit_iqd numeric check (limit_iqd between 0 and 1000000000000000 and trunc(limit_iqd)=limit_iqd),
 checked_debt numeric not null check (checked_debt>=0),
 revision bigint not null check (revision>0),
 changed_at timestamptz not null default now(),
 changed_by uuid not null
);
create table solar_private.user_debt_limit_changes (
 request_id uuid primary key,
 actor_id uuid not null,
 owner_id uuid not null,
 previous_limit numeric,
 new_limit numeric,
 previous_revision bigint not null,
 debt_at_change numeric not null,
 created_at timestamptz not null default now()
);
create index user_debt_history_by_owner on solar_private.user_debt_limit_changes(owner_id,created_at desc);
alter table solar_private.user_debt_limits enable row level security;
alter table solar_private.user_debt_limit_changes enable row level security;
revoke all on solar_private.user_debt_limits,solar_private.user_debt_limit_changes from public,anon,authenticated;

-- Use the same canonical links and signed effects as customer_ledger and
-- party_balances. A credit in one account never offsets a different customer.
create function solar_private.customer_debt_balances()
returns table(customer_id bigint,owner_id uuid,channel text,balance numeric)
language sql stable set search_path='' as $$
 with ledger as (
  select l.customer_id, sum(case
   when t.kind in ('customer_payment','system_payment') then -t.total
   when t.kind='sale' and t.cash then 0 else t.total end) balance
  from solar_private.customer_movement_links() l
  join public.transactions t on t.id=l.transaction_id
  where l.customer_id is not null group by l.customer_id
 )
 select c.id,c.owner_id,c.customer_type,coalesce(l.balance,0)
 from public.customers c left join ledger l on l.customer_id=c.id
$$;

create function solar_private.user_debt_totals()
returns table(owner_id uuid,used_iqd numeric,wholesale_iqd numeric,systems_iqd numeric,debtor_count bigint)
language sql stable set search_path='' as $$
 select b.owner_id,sum(b.balance),
  coalesce(sum(b.balance) filter(where b.channel='wholesale'),0),
  coalesce(sum(b.balance) filter(where b.channel='system'),0),count(*)
 from solar_private.customer_debt_balances() b
 where b.balance>0 and b.owner_id is not null group by b.owner_id
$$;

-- All transaction writers take (7311,1) in solar_cash_write_lock before
-- changing rows. customer_guard uses the same transaction lock, as does the
-- admin setter below. Check the whole statement so multi-row edits are atomic.
-- checked_debt is only the last accepted level, never the source of a report.
-- Lowering a cap below existing balances allows collections and reductions
-- while disallowing every further increase, including reversing a payment.
create function solar_private.enforce_user_debt_limits()
returns trigger language plpgsql security definer set search_path='' as $$
declare r record; available numeric; msg text;
begin
 if not exists(select from solar_private.user_debt_limits where limit_iqd is not null) then return null;end if;
 for r in
  select c.owner_id,c.limit_iqd,c.checked_debt,coalesce(t.used_iqd,0) actual
  from solar_private.user_debt_limits c
  left join solar_private.user_debt_totals() t on t.owner_id=c.owner_id
  where c.limit_iqd is not null and c.checked_debt is distinct from coalesce(t.used_iqd,0)
  order by c.owner_id for update of c
 loop
  if r.actual>r.limit_iqd and r.actual>r.checked_debt then
   available:=greatest(0,r.limit_iqd-r.checked_debt);
   msg:='تتجاوز الحركة سقف الدين المسموح للمستخدم المسؤول عن الزبون.';
   if r.owner_id=auth.uid() or exists(select from public.profiles where id=auth.uid() and active and is_admin) then
    msg:=msg||' المتاح '||to_char(trunc(available,2),'FM999,999,999,999,999,990.00')||' د.ع.';
   end if;
   raise exception using errcode='PT409',message=msg||' سجّل تسديداً أو راجع الإدارة قبل زيادة الدين.';
  end if;
  update solar_private.user_debt_limits set checked_debt=r.actual where owner_id=r.owner_id;
 end loop;
 return null;
end $$;
create trigger solar_customer_debt_movement
 after insert or delete or update of total,kind,cash,party_id,party_name on public.transactions
 for each statement execute function solar_private.enforce_user_debt_limits();
-- A name change can resolve a historical movement without a party_id.
create trigger solar_customer_debt_owner
 after insert or delete or update of id,owner_id,name,customer_type on public.customers
 for each statement execute function solar_private.enforce_user_debt_limits();

-- Administrative summary, also used as the save acknowledgement.
create function solar_private.user_debt_limits_read()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
 if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.is_admin
   and p.user_type not in('installer','warehouse')) then
  raise exception 'إدارة سقوف الديون متاحة للأدمن فقط.' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'userId',p.id,'limitIQD',c.limit_iqd,'revision',coalesce(c.revision,0),
  'usedIQD',coalesce(t.used_iqd,0),'wholesaleIQD',coalesce(t.wholesale_iqd,0),
  'systemsIQD',coalesce(t.systems_iqd,0),'debtorCount',coalesce(t.debtor_count,0),
  'changedAt',c.changed_at,'changedBy',solar_private.user_name(a.display_name,a.username,a.honorific)
 ) order by p.id),'[]'::jsonb) into data
 from public.profiles p left join solar_private.user_debt_limits c on c.owner_id=p.id
 left join solar_private.user_debt_totals() t on t.owner_id=p.id
 left join public.profiles a on a.id=c.changed_by;
 return data;
end $$;

create function solar_private.set_user_debt_limit(target_user uuid,amount numeric,expected_revision bigint,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare actor uuid:=auth.uid(); prior solar_private.user_debt_limit_changes;
 current_limit solar_private.user_debt_limits; outstanding numeric;
begin
 perform pg_advisory_xact_lock(7311,1);
 if not exists(select from public.profiles p where p.id=actor and p.active and p.is_admin
  and p.user_type not in('installer','warehouse')) then
  raise exception 'تعديل سقف الدين متاح للأدمن فقط.' using errcode='42501';
 end if;
 if request_id is null or expected_revision is null or expected_revision<0 or target_user is null
  or (amount is not null and not(amount between 0 and 1000000000000000 and trunc(amount)=amount)) then
  raise exception 'أدخل سقفاً صحيحاً بالدينار، أو اختر دون سقف.' using errcode='22023';
 end if;
 select * into prior from solar_private.user_debt_limit_changes a where a.request_id=set_user_debt_limit.request_id;
 if found then
  if (prior.actor_id,prior.owner_id,prior.new_limit,prior.previous_revision)
     is distinct from (actor,target_user,amount,expected_revision) then
   raise exception 'تغيّرت بيانات الطلب. حدّث سقوف الديون.' using errcode='PT409';
  end if;
  return solar_private.user_debt_limits_read();
 end if;
 if not exists(select from public.profiles where id=target_user) then
  raise exception 'حساب المستخدم غير متاح.' using errcode='PT409';
 end if;
 select * into current_limit from solar_private.user_debt_limits where owner_id=target_user for update;
 if expected_revision<>coalesce(current_limit.revision,0) then
  raise exception 'سبق تعديل سقف الدين. راجع السقف الحالي ثم أعد المحاولة.' using errcode='PT409';
 end if;
 if amount is not distinct from current_limit.limit_iqd then return solar_private.user_debt_limits_read();end if;
 select coalesce((select used_iqd from solar_private.user_debt_totals() where owner_id=target_user),0) into outstanding;
 insert into solar_private.user_debt_limits(owner_id,limit_iqd,checked_debt,revision,changed_by)
 values(target_user,amount,outstanding,expected_revision+1,actor)
 on conflict(owner_id) do update set limit_iqd=excluded.limit_iqd,checked_debt=excluded.checked_debt,
  revision=excluded.revision,changed_by=excluded.changed_by,changed_at=now();
 insert into solar_private.user_debt_limit_changes(request_id,actor_id,owner_id,previous_limit,new_limit,previous_revision,debt_at_change)
 values(request_id,actor,target_user,current_limit.limit_iqd,amount,expected_revision,outstanding);
 return solar_private.user_debt_limits_read();
end $$;

-- A seller can see only the ceiling that applies to a permitted customer.
-- Do not expose the other customers, cashier data, or the owner's audit log.
create function solar_private.customer_debt_status(customer_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer public.profiles; account public.customers; ceiling numeric; used numeric; prepaid numeric; responsible text;
begin
 select * into viewer from public.profiles where id=auth.uid() and active;
 select * into account from public.customers where id=customer_id and active;
 if viewer.id is null or viewer.user_type in('warehouse','installer') or account.id is null or (
  viewer.is_admin or (account.owner_id=viewer.id and (
   viewer.permissions->>'sale'='true' or viewer.permissions->>'system'='true'
   or (viewer.permissions->>'customerPayment'='true' and account.customer_type='wholesale')
   or (viewer.permissions->>'systemPayment'='true' and (account.customer_type='system' or exists(
    select from solar_private.customer_movement_links() l join public.transactions t on t.id=l.transaction_id
    where l.customer_id=account.id and t.kind='system')))
  ))) is distinct from true then
  raise exception 'الزبون خارج صلاحيات الحساب.' using errcode='42501';
 end if;
 select c.limit_iqd,solar_private.user_name(p.display_name,p.username,p.honorific) into ceiling,responsible
 from public.profiles p left join solar_private.user_debt_limits c on c.owner_id=p.id where p.id=account.owner_id;
 if ceiling is null then return jsonb_build_object('customerId',account.id,'limitIQD',null);end if;
 select coalesce(sum(greatest(0,b.balance)),0),coalesce(max(greatest(0,-b.balance)) filter(where b.customer_id=account.id),0)
 into used,prepaid from solar_private.customer_debt_balances() b where b.owner_id=account.owner_id;
 return jsonb_build_object('customerId',account.id,'ownerName',responsible,'limitIQD',ceiling,
  'usedIQD',used,'creditIQD',prepaid);
end $$;

create function public.solar_user_debt_limits()
returns jsonb language sql stable security invoker set search_path='' as $$
 select solar_private.user_debt_limits_read()
$$;
create function public.solar_set_user_debt_limit(target_user uuid,amount numeric,expected_revision bigint,request_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select solar_private.set_user_debt_limit(target_user,amount,expected_revision,request_id)
$$;
create function public.solar_customer_debt_status(customer_id bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
 select solar_private.customer_debt_status(customer_id)
$$;
revoke all on function solar_private.customer_debt_balances(),solar_private.user_debt_totals(),
 solar_private.enforce_user_debt_limits(),solar_private.user_debt_limits_read(),
 solar_private.set_user_debt_limit(uuid,numeric,bigint,uuid),solar_private.customer_debt_status(bigint),
 public.solar_user_debt_limits(),public.solar_set_user_debt_limit(uuid,numeric,bigint,uuid),
 public.solar_customer_debt_status(bigint) from public,anon,authenticated;
grant execute on function solar_private.user_debt_limits_read(),
 solar_private.set_user_debt_limit(uuid,numeric,bigint,uuid),solar_private.customer_debt_status(bigint),
 public.solar_user_debt_limits(),public.solar_set_user_debt_limit(uuid,numeric,bigint,uuid),
 public.solar_customer_debt_status(bigint) to authenticated;

-- Add the current outstanding balance only to accounts already selected by
-- each payment directory. A single aggregate avoids a request per customer.
do $payment_directories$
declare fn regprocedure; definition text; patch text;
begin
 foreach fn in array array['solar_private.customer_payment_context(bigint)'::regprocedure,
                          'solar_private.system_payment_context(bigint)'::regprocedure] loop
  definition:=pg_get_functiondef(fn);
  patch:=replace(definition,'''id'',a.id,''name'',a.name','''id'',a.id,''balance'',d.balance,''name'',a.name');
  if patch=definition then raise exception 'Review payment directory fields for %',fn;end if;
  definition:=patch;
  patch:=replace(definition,'from public.customers a left join public.profiles o',
    'from public.customers a join solar_private.customer_debt_balances() d on d.customer_id=a.id left join public.profiles o');
  if patch=definition then raise exception 'Review payment directory scope for %',fn;end if;
  execute patch;
 end loop;
end $payment_directories$;

-- Return the same authenticated contact fields on the next receipt as on
-- a fresh context read. Evaluate each write exactly once, even on a replay.
create or replace function public.solar_customer_payment_save(request_id uuid,payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 with receipt as materialized (
  select solar_private.receipt_contact_json(solar_private.customer_payment_save(request_id,payload),'transaction') as data
 )
 select case when jsonb_typeof(data->'accountContext')='object'
  then jsonb_set(data,'{accountContext}',solar_private.receipt_contact_json(data->'accountContext','own'))
  else data end from receipt
$$;
create or replace function public.solar_system_payment_save(request_id uuid,payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 with receipt as materialized (
  select solar_private.receipt_contact_json(solar_private.system_payment_save(request_id,payload),'transaction') as data
 )
 select case when jsonb_typeof(data->'accountContext')='object'
  then jsonb_set(data,'{accountContext}',solar_private.receipt_contact_json(data->'accountContext','own'))
  else data end from receipt
$$;
notify pgrst,'reload schema';
