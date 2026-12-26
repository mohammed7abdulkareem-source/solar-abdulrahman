-- Keep the issued payment and its cash date intact. Post the difference once
-- in the original cashier's box. Payment history and balances use the same rows.
set local lock_timeout='5s';
select pg_advisory_xact_lock(7311,1);

create function solar_private.payment_has_deltas(parent_id bigint)
returns boolean language sql stable set search_path='' as $$
 select exists(select from solar_private.receipt_change_audit a
    where a.transaction_id=parent_id and a.action='payment_difference')
$$;

-- This internal helper only enriches an already-authorized payment. Audit rows
-- identify the original receipt, while the signed amounts come from the ledger.
create function solar_private.payment_amounts(t public.transactions, detailed boolean default false)
returns jsonb language plpgsql stable set search_path='' as $$
declare changes jsonb; adjusted numeric; ref jsonb;
begin
 if t.kind not in ('customer_payment','system_payment') or not t.cash then return '{}'::jsonb; end if;
 if t.payment_mode in ('payment_refund','payment_supplement') then
  select f.response into ref from solar_private.finance_requests f
   where f.request_id=t.finance_request_id and f.action='payment_difference' and f.response->>'movementId'=t.id::text;
  return jsonb_build_object('isAdjustment',true,'mode',t.payment_mode,
   'parentReceiptNo',ref->'receiptNo','netBefore',ref->'netBefore','netTotal',ref->'total',
   'originalTotal',ref->'originalTotal','canAdjustPayment',false)
   ||case when detailed then jsonb_build_object('reason',ref->'reason') else '{}'::jsonb end;
 end if;
 select coalesce(sum(x.total),0),
  case when detailed then coalesce(jsonb_agg(jsonb_build_object(
     'id',x.id,'receiptNo',x.receipt_no,'date',x.created_at,'delta',x.total,
     'netTotal',f.response->'total','reason',f.response->'reason','actorName',f.response->'actorName')
    order by a.id desc),'[]'::jsonb) end
 into adjusted,changes
 from solar_private.receipt_change_audit a
 join solar_private.finance_requests f on f.request_id=a.request_id and f.action='payment_difference'
 join public.transactions x on x.id=(f.response->>'movementId')::bigint
    and x.finance_request_id=a.request_id and x.kind=t.kind and x.cash
 where a.transaction_id=t.id and a.action='payment_difference';
 return jsonb_build_object('netTotal',t.total+adjusted,'originalTotal',t.total,
  'hasAdjustments',solar_private.payment_has_deltas(t.id))
  ||case when detailed then jsonb_build_object('adjustments',changes) else '{}'::jsonb end;
end $$;

create function solar_private.payment_difference(action text,request_id uuid,payload jsonb,expected_kind text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
#variable_conflict use_variable
declare
 actor public.profiles; receipt public.transactions; customer public.customers;
 prior solar_private.finance_requests; movement public.transactions;
 cashier uuid; cashier_name text; ledger jsonb; balance numeric; cash_before numeric; cash_after numeric;
 token text; summary jsonb; old_net numeric; new_net numeric; diff numeric; invoice_open numeric;
 reason text; note text; result jsonb; direction text; invoice_number bigint; can_show_cash boolean;
begin
 if action not in ('get','update') or action is null or expected_kind not in ('customer_payment','system_payment')
   or expected_kind is null or jsonb_typeof(payload) is distinct from 'object' then
  raise exception 'طلب تعديل غير صحيح.' using errcode='22023';
 end if;
 if action='update' then
  if request_id is null then raise exception 'رقم طلب الحفظ مطلوب.' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(7311,1);
 end if;
 select * into actor from public.profiles where id=auth.uid() and active and user_type not in('warehouse','installer');
 select * into receipt from public.transactions t where t.id=(payload->>'id')::bigint and t.kind=expected_kind and t.cash;
 select c.* into customer from public.customers c join solar_private.customer_movement_links() l on l.customer_id=c.id
  where l.transaction_id=receipt.id;
 -- A pre-upgrade retry can only replay its old acknowledgement for the same
 -- operator and current account scope. It must never become a new cash entry.
 if action='update' then
  select * into prior from solar_private.finance_requests f where f.request_id=payment_difference.request_id;
  if prior.actor_id=actor.id and prior.action='customer_payment_update' and expected_kind='customer_payment'
    and prior.payload=payload and (actor.is_admin or customer.owner_id=actor.id) then
   result:=solar_private.customer_payment_ack_read_projection(prior.response);
   if not coalesce(solar_private.cash_allowed('view'),false) then result:=result-array['cashBefore','cashAfter'];end if;
   return result;
  end if;
 end if;
 if actor.id is null or receipt.id is null or receipt.payment_mode in ('payment_refund','payment_supplement')
   or not solar_private.statement_payment_editable(receipt,customer,actor)
   or not solar_private.invoice_read_allowed(receipt.id) then
  raise exception 'هذا التسديد غير متاح للتعديل ضمن صلاحياتك.' using errcode='42501';
 end if;
 cashier:=coalesce(receipt.cashbox_user_id,receipt.created_by);
 can_show_cash:=solar_private.cash_allowed('view') and (actor.is_admin or cashier=actor.id);
 if action='update' then
  if prior.request_id is not null then
   if prior.actor_id=actor.id and prior.action in ('payment_difference','payment_note',expected_kind||'_update')
     and prior.payload=payload then
    result:=case when can_show_cash then prior.response else prior.response-array['cashBefore','cashAfter'] end;
    if receipt.system_invoice_id is not null and not solar_private.invoice_read_allowed(receipt.system_invoice_id) then
     result:=result-array['invoiceNo','invoiceBefore','invoiceAfter'];
    end if;
    return result;
   end if;
   raise exception 'استُخدم رقم الحفظ لعملية مختلفة.' using errcode='PT409';
  end if;
 end if;
 if exists(select from solar_private.receipt_delete_requests d where d.invoice_id=receipt.id and d.status='pending') then
  raise exception 'للوصل طلب حذف قيد المراجعة. احسم الطلب أولاً.' using errcode='PT409';
 end if;
 select solar_private.user_name(o.display_name,o.username,o.honorific) into cashier_name
 from public.profiles o where o.id=cashier;
 if cashier_name is null then raise exception 'تعذّر تحديد القاصة الأصلية.' using errcode='PT409';end if;
 cash_before:=solar_private.cash_balance(cashier);
 ledger:=solar_private.customer_ledger(customer.id);
 select coalesce(sum((x->>'effect')::numeric),0) into balance from jsonb_array_elements(ledger) x;
 summary:=solar_private.payment_amounts(receipt,true);
 old_net:=(summary->>'netTotal')::numeric;
 if receipt.system_invoice_id is not null then
  select (case when s.cash then 0 else s.total end)-
   coalesce((select sum(p.total) from public.transactions p where p.kind='system_payment' and p.system_invoice_id=s.id),0),
   case when solar_private.invoice_read_allowed(s.id) then s.receipt_no end
  into invoice_open,invoice_number
  from public.transactions s join solar_private.customer_movement_links() l on l.transaction_id=s.id and l.customer_id=customer.id
  where s.id=receipt.system_invoice_id and s.kind='system';
  if invoice_open is null then raise exception 'راجع ربط الوصل بفاتورة المنظومة.' using errcode='PT409';end if;
 end if;
 -- An unrelated cash movement cannot silently change a displayed preview.
 token:=md5(jsonb_build_array(to_jsonb(receipt),ledger,summary,customer.owner_id,customer.name,
   cash_before,invoice_open,actor.id,actor.access_revision)::text);
 if action='get' then
  return summary||jsonb_build_object('id',receipt.id,'receiptNo',receipt.receipt_no,'kind',receipt.kind,'date',receipt.created_at,
    'party',customer.name,'customerId',customer.id,'total',old_net,'cash',true,'mode',receipt.payment_mode,
    'notes',receipt.notes,'balance',balance,'token',token,'cashOwnerName',cashier_name,'datedDifference',true)
    ||case when can_show_cash then jsonb_build_object('cashBalance',cash_before) else '{}'::jsonb end
    ||case when invoice_number is not null then jsonb_build_object('invoiceNo',invoice_number,'invoiceRemaining',invoice_open) else '{}'::jsonb end;
 end if;
 if payload->>'expectedToken' is distinct from token then
  raise exception 'تغيّر الوصل أو رصيد العميل أو القاصة. حدّث المعاينة وراجع الفرق.' using errcode='PT409';
 end if;
 if payload ?| array['cashboxUserId','cashbox_user_id','cashOwnerId','ownerId','date','createdAt','currency','partyId','customerId','invoiceId','systemInvoiceId','delta'] then
  raise exception 'يُحتسب الفرق على القاصة والتسديد الأصليين بتاريخ اليوم.' using errcode='22023';
 end if;
 new_net:=(payload->>'amount')::numeric;
 reason:=btrim(coalesce(payload->>'reason',''));
 note:=coalesce(payload->>'notes',receipt.notes,'');
 if new_net is null or new_net<0 or new_net>1e12 or new_net<>round(new_net,2)
   or length(reason)>400 or length(note)>2000 then
  raise exception 'تحقق من المبلغ والبيان.' using errcode='22023';
 end if;
 diff:=new_net-old_net;
 if diff<>round(diff,2) then raise exception 'تحتاج دقّة مبلغ هذا التسديد إلى مراجعة.' using errcode='PT422';end if;
 if diff>0 and balance<diff then raise exception 'المبلغ أكبر من الرصيد المتاح للتسديد.';end if;
 if diff>0 and invoice_open<diff then raise exception 'التعديل يتجاوز المتبقي على المنظومة المرتبطة بالتسديد.';end if;
 if diff<0 and cash_before+diff<0 then
  raise exception 'رصيد قاصة صاحب التسديد الأصلي لا يكفي لردّ الفرق.' using errcode='P0002';
 end if;
 if diff=0 and note=coalesce(receipt.notes,'') then
  raise exception 'لم يتغيّر المبلغ أو الملاحظات.' using errcode='22023';
 end if;
 if note<>coalesce(receipt.notes,'') then
  update public.transactions set notes=note where id=receipt.id;
 end if;
 if diff<>0 then
  direction:=case when diff<0 then 'payment_refund' else 'payment_supplement' end;
  insert into public.transactions(id,kind,party_id,party_type,party_name,total,cash,payment_mode,
      created_by,cashbox_user_id,system_invoice_id,finance_request_id,notes,created_at)
  values(solar_private.next_transaction_id(),receipt.kind,customer.id,'customer',customer.name,diff,true,direction,
    actor.id,cashier,receipt.system_invoice_id,request_id,
    (case when diff<0 then 'ردّ فرق التسديد #' else 'تكملة التسديد #' end)||receipt.receipt_no||
    (case when reason<>'' then ' · '||reason else '' end),clock_timestamp())
  returning * into movement;
 end if;
 cash_after:=solar_private.cash_balance(cashier);
 if cash_after is distinct from cash_before+diff or
  (select coalesce(sum((x->>'effect')::numeric),0) from jsonb_array_elements(solar_private.customer_ledger(customer.id)) x)
   is distinct from balance-diff then
  raise exception 'تعذّرت مطابقة رصيد العميل والقاصة. لم يُحفظ التعديل.' using errcode='PT409';
 end if;
 result:=jsonb_build_object('id',receipt.id,'receiptNo',receipt.receipt_no,'kind',receipt.kind,'party',customer.name,
   'date',receipt.created_at,'action','update','originalTotal',receipt.total,'netBefore',old_net,'total',new_net,
   'delta',diff,'oldBalance',balance,'remaining',balance-diff,'mode',direction,'reason',reason,
   'cashOwnerName',cashier_name,'actorName',solar_private.user_name(actor.display_name,actor.username,actor.honorific),
   'cashBefore',cash_before,'cashAfter',cash_after,'movementId',movement.id,
   'movementReceiptNo',movement.receipt_no,'postedAt',movement.created_at)
   ||case when invoice_number is not null then jsonb_build_object('invoiceNo',invoice_number,
      'invoiceBefore',invoice_open,'invoiceAfter',invoice_open-diff) else '{}'::jsonb end;
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)
  values(request_id,actor.id,case when diff=0 then 'payment_note' else 'payment_difference' end,payload,result);
 insert into solar_private.receipt_change_audit(request_id,actor_id,transaction_id,action,before_row,after_row)
  values(request_id,actor.id,receipt.id,case when diff=0 then 'payment_note' else 'payment_difference' end,
    to_jsonb(receipt)||jsonb_build_object('netTotal',old_net),
    (select to_jsonb(t) from public.transactions t where t.id=receipt.id)||jsonb_build_object('netTotal',new_net,'differenceId',movement.id));
 return case when can_show_cash then result else result-array['cashBefore','cashAfter'] end;
end $$;


-- A cashier can see an administrative repayment only when the source payment
-- was theirs and the customer is still theirs. No extra access to other invoices.
create function solar_private.own_payment_difference(movement_id bigint)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select from public.transactions x
  join solar_private.receipt_change_audit a on a.request_id=x.finance_request_id and a.action='payment_difference'
  join public.transactions t on t.id=a.transaction_id
  join public.customers c on c.id=x.party_id
  where x.id=movement_id and x.kind=t.kind and x.payment_mode in('payment_refund','payment_supplement')
    and x.cashbox_user_id=auth.uid() and c.owner_id=auth.uid()
    and t.created_by=auth.uid() and solar_private.can_access_invoice(t.created_by,false))
$$;

create function solar_private.payment_card(t public.transactions)
returns jsonb language plpgsql stable set search_path='' as $$
declare actor public.profiles; customer public.customers; enabled boolean;
begin
 if not t.cash or t.kind not in ('customer_payment','system_payment') then return '{}'::jsonb;end if;
 if t.payment_mode in ('payment_refund','payment_supplement') then
  return solar_private.payment_amounts(t);
 end if;
 select * into actor from public.profiles p where p.id=auth.uid() and p.active;
 select * into customer from public.customers c where c.id=t.party_id;
 if t.party_id is null then
  select c.* into customer from public.customers c join solar_private.customer_movement_links() l
   on l.customer_id=c.id and l.transaction_id=t.id;
 end if;
 enabled:=solar_private.statement_payment_editable(t,customer,actor)
   and not exists(select from solar_private.receipt_delete_requests q where q.invoice_id=t.id and q.status='pending');
 return solar_private.payment_amounts(t)||jsonb_build_object('canAdjustPayment',enabled,'paymentId',t.id);
end $$;

-- A reduction is an outflow, never a rewrite or a second collection. Financial
-- fields on posted legs and their parent are immutable. Renames still work.
create function solar_private.guard_payment_difference()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.kind in ('customer_payment','system_payment') and old.cash and
  (old.payment_mode in ('payment_refund','payment_supplement') or solar_private.payment_has_deltas(old.id)) and
  coalesce(current_setting('solar.reset_inventory',true),'')<>'true' then
  if tg_op='DELETE' or
   (new.id,new.receipt_no,new.created_at,new.cash,new.kind,new.created_by,new.cashbox_user_id,
    new.total,new.cash_currency,new.system_invoice_id,new.finance_request_id,new.party_id,new.payment_mode)
   is distinct from
   (old.id,old.receipt_no,old.created_at,old.cash,old.kind,old.created_by,old.cashbox_user_id,
    old.total,old.cash_currency,old.system_invoice_id,old.finance_request_id,old.party_id,old.payment_mode) then
    raise exception 'التسديد مرتبط بحركة فرق. عدّل الصافي من وصل التسديد الأصلي.' using errcode='PT409';
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

revoke all on function solar_private.payment_has_deltas(bigint),
 solar_private.payment_amounts(public.transactions,boolean),
 solar_private.payment_difference(text,uuid,jsonb,text),
 solar_private.own_payment_difference(bigint),solar_private.payment_card(public.transactions),
 solar_private.guard_payment_difference() from public,anon,authenticated;

create trigger solar_guard_payment_difference before update or delete on public.transactions
 for each row when (old.kind in ('customer_payment','system_payment') and old.cash)
 execute function solar_private.guard_payment_difference();

do $edit$
declare fn regprocedure:='solar_private.customer_payment_manage(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '716e8bbaf3a6129cc9fb5433613a08eb' then
  raise exception 'Review changed customer_payment_manage before applying the payment journal';
 end if;
 src:=replace(src,$old$ if action='list' then$old$,$new$ if action in ('get','update') and exists(select from public.transactions x
     where x.id=(payload->>'id')::bigint and x.kind='customer_payment' and x.cash) then
  return solar_private.payment_difference(action,request_id,payload,'customer_payment');
 end if;
 if action='list' then$new$);
 src:=replace(src,$old$=p.id) row
   from public.transactions tx$old$,$new$=p.id) || solar_private.payment_card(tx) row
   from public.transactions tx$new$);
 src:=replace(src,$old$not in ('opening_balance','account_reconciliation','replacement_difference')$old$,$new$not in ('opening_balance','account_reconciliation','replacement_difference','payment_refund','payment_supplement')$new$);
 src:=replace(src,$old$ if payload->>'expectedToken' is distinct from token then$old$,$new$ if action='delete' and solar_private.payment_has_deltas(t.id) then
  raise exception 'عدّل صافي التسديد من الوصل الأصلي.' using errcode='PT409';
 end if;
 if payload->>'expectedToken' is distinct from token then$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.statement_system_payment(text, uuid, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '383364b8a4a93c73df19a7830a1bcae8' then
  raise exception 'Review changed statement_system_payment before applying the payment journal';
 end if;
 src:=replace(src,$old$ if action='update' then
  if request_id is null$old$,$new$ if action in ('get','update') and exists(select from public.transactions x
     where x.id=(payload->>'id')::bigint and x.kind='system_payment' and x.cash) then
  return solar_private.payment_difference(action,request_id,payload,'system_payment');
 end if;
 if action='update' then
  if request_id is null$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.invoice_read_allowed(bigint)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '1b21c6b5b430573ed86ae55672b102c6' then
  raise exception 'Review changed invoice_read_allowed before applying the payment journal';
 end if;
 src:=replace(src,$old$ if receipt_kind='supplier_payment'$old$,$new$ if receipt_kind in ('customer_payment','system_payment') and solar_private.own_payment_difference(invoice_id) then return true; end if;
 if receipt_kind='supplier_payment'$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.cash_movements()'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '54c415eb80cadb4fafcb134bf7a49d9b' then
  raise exception 'Review changed cash_movements before applying the payment journal';
 end if;
 src:=replace(src,$old$else t.kind end,coalesce(t.party_name$old$,$new$else case when t.kind in ('customer_payment','system_payment') and t.payment_mode in ('payment_refund','payment_supplement')
    then replace(t.kind,'_payment',case when t.payment_mode='payment_refund' then '_refund' else '_supplement' end)
    else t.kind end end,coalesce(t.party_name$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.cash_read_projection(jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '18a6a469dfe382a21f3b6816175e3a66' then
  raise exception 'Review changed cash_read_projection before applying the payment journal';
 end if;
 src:=replace(src,$old$if row_data is null or not solar_private.cash_read_restricted(row_data->>'id') then return row_data;end if;$old$,$new$if row_data is null or not solar_private.cash_read_restricted(row_data->>'id') then
  if row_data->>'id' ~ '^tx:-?[0-9]+$' and row_data->>'kind' in ('customer_payment','system_payment','customer_refund','system_refund','customer_supplement','system_supplement') then
   return row_data||coalesce((select solar_private.payment_card(t) from public.transactions t
    where t.id=substr(row_data->>'id',4)::bigint and t.kind in ('customer_payment','system_payment')),'{}'::jsonb);
  end if;
  return row_data;
 end if;$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.payment_history(text, jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '7d18c8dc5e2c862d7d64ae6e31042eb5' then
  raise exception 'Review changed payment_history before applying the payment journal';
 end if;
 src:=replace(src,$old$issued:=coalesce((snapshot->>'total')::numeric=t.total and(snapshot->>'date')::timestamptz=t.created_at,false);$old$,$new$issued:=coalesce((snapshot->>'total')::numeric=t.total and(snapshot->>'date')::timestamptz=t.created_at,false);
  if t.payment_mode in ('payment_refund','payment_supplement') then
   select f.response into snapshot from solar_private.finance_requests f where f.request_id=t.finance_request_id
    and f.action='payment_difference' and f.response->>'movementId'=t.id::text;
   issued:=found;
  end if;$new$);
 src:=replace(src,$old$tx.cash and tx.total>0$old$,$new$tx.cash and (tx.total>0 or (tx.payment_mode='payment_refund' and tx.kind in ('customer_payment','system_payment')))$new$);
 src:=replace(src,$old$(p.is_admin or tx.created_by=p.id)$old$,$new$(p.is_admin or tx.created_by=p.id or (tx.payment_mode in ('payment_refund','payment_supplement') and solar_private.own_payment_difference(tx.id)))$new$);
 src:=replace(src,$old$where id=r.created_by)) order by r.created_at$old$,$new$where id=r.created_by))||solar_private.payment_card(r::public.transactions) order by r.created_at$new$);
 src:=replace(src,$old$and cash and total>0 and supplier_payment_voided_at is null and(p.is_admin or created_by=p.id);$old$,$new$and cash and (total>0 or (payment_mode='payment_refund' and kind in ('customer_payment','system_payment')))
  and supplier_payment_voided_at is null and (p.is_admin or created_by=p.id or (payment_mode in ('payment_refund','payment_supplement') and solar_private.own_payment_difference(id)));$new$);
 src:=replace(src,$old$ receipt:=receipt||jsonb_build_object('kind',t.kind$old$,$new$ receipt:=receipt||solar_private.payment_amounts(t,true)||jsonb_build_object('kind',t.kind$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.customer_account_actions(bigint, boolean)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '8f6fab8b6b4d593270bece18d78ce7f4' then
  raise exception 'Review changed customer_account_actions before applying the payment journal';
 end if;
 src:=replace(src,$old$else r.value || case when t.created_by$old$,$new$else r.value ||
   case when t.kind in ('customer_payment','system_payment') and t.cash
     and (t.payment_mode in ('payment_refund','payment_supplement') or solar_private.payment_has_deltas(t.id))
    then solar_private.payment_amounts(t) else '{}'::jsonb end || case when t.created_by$new$);
 src:=replace(src,$old$then solar_private.statement_payment_editable(t,c,p)$old$,$new$then solar_private.statement_payment_editable(t,c,p)
      and not exists(select from solar_private.receipt_delete_requests d where d.invoice_id=t.id and d.status='pending')$new$);
 src:=replace(src,$old$coalesce(t.payment_mode,'') not in ('opening_balance','account_reconciliation','replacement_difference')$old$,$new$coalesce(t.payment_mode,'') not in ('opening_balance','account_reconciliation','replacement_difference','payment_refund','payment_supplement')
      and not solar_private.payment_has_deltas(t.id)$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.customer_documents(bigint, bigint, date, date, text, text)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '40f717930c6d8cdfc63ffce6b54eda91' then
  raise exception 'Review changed customer_documents before applying the payment journal';
 end if;
 src:=replace(src,$old$issued:=coalesce((snapshot->>'total')::numeric=t.total and(snapshot->>'date')::timestamptz=t.created_at,false);$old$,$new$issued:=coalesce((snapshot->>'total')::numeric=t.total and(snapshot->>'date')::timestamptz=t.created_at,false);
  if t.payment_mode in ('payment_refund','payment_supplement') then
   select f.response into snapshot from solar_private.finance_requests f where f.request_id=t.finance_request_id
    and f.action='payment_difference' and f.response->>'movementId'=t.id::text;
   issued:=found;
  end if;$new$);
 src:=replace(src,$old$when tx.total>0 then 'payments'$old$,$new$when tx.total>0 or tx.payment_mode='payment_refund' then 'payments'$new$);
 src:=replace(src,$old$coalesce(case tx.payment_mode when 'replacement_difference'$old$,$new$coalesce(case tx.payment_mode when 'payment_refund' then 'ردّ فرق التسديد' when 'payment_supplement' then 'تكملة التسديد' when 'replacement_difference'$new$);
 src:=replace(src,$old$where(p.is_admin or created_by=p.id or solar_private.assigned_customer_receipt(c.id,ranked.id))$old$,$new$where(p.is_admin or created_by=p.id or solar_private.assigned_customer_receipt(c.id,ranked.id)
    or (payment_mode in ('payment_refund','payment_supplement') and solar_private.own_payment_difference(ranked.id)))$new$);
 src:=replace(src,$old$  rows:=rows||jsonb_build_array(jsonb_build_object('type','payment','movement',movement,'receipt',receipt));$old$,$new$  receipt:=receipt||solar_private.payment_amounts(t,true);
   rows:=rows||jsonb_build_array(jsonb_build_object('type','payment','movement',movement,'receipt',receipt));$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.receipt_delete_context(bigint)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '2d6d5c80218352d86e73db8f3601e7c2' then
  raise exception 'Review changed receipt_delete_context before applying the payment journal';
 end if;
 src:=replace(src,$old$ if context->>'kind' in('sale','system','purchase') then$old$,$new$ if context->>'kind' in ('customer_payment','system_payment') and
    (context#>>'{invoice,payment_mode}' in ('payment_refund','payment_supplement') or solar_private.payment_has_deltas(invoice_id)) then
  return context||jsonb_build_object('blockedReason','توجد حركات مرتبطة بهذا التسديد. عدّل صافي الوصل الأصلي.',
    'directEligible',false,'canRequest',false);
 end if;
 if context->>'kind' in('sale','system','purchase') then$new$);
 execute src;
end $edit$;

do $edit$
declare fn regprocedure:='solar_private.user_activity(jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '39c0a82837cb33f3293ecc3d4765e243' then
  raise exception 'Review changed user_activity before applying the payment journal';
 end if;
 src:=replace(src,$old$select 'tx:'||t.id,t.created_at,t.kind,
    case when t.cash_currency$old$,$new$select 'tx:'||t.id,t.created_at,case when t.payment_mode in ('payment_refund','payment_supplement')
    then replace(t.kind,'_payment',case when t.payment_mode='payment_refund' then '_refund' else '_supplement' end)
    else t.kind end,
    case when t.cash_currency$new$);
 src:=replace(src,$old$('collections',array['customer_payment','system_payment'])$old$,$new$('collections',array['customer_payment','system_payment','customer_refund','system_refund','customer_supplement','system_supplement'])$new$);
 src:=replace(src,$old$and t.total>0 and (t.cash_currency<>'USD' or t.cash_amount>0)$old$,$new$and (t.total>0 or t.payment_mode='payment_refund') and (t.cash_currency<>'USD' or t.cash_amount>0)$new$);
 execute src;
end $edit$;
