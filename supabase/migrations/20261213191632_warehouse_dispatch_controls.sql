-- Warehouse dispatch, alerts and audit trail are deployed atomically.
set local lock_timeout='6s';

-- Warehouse Transfer Changes
-- The same stock reservation backs both the dispatch slip and the main warehouse
-- incoming slip until the destination books the transfer. Never post it twice.
create table solar_private.stock_transfer_edits (
 transfer_id uuid not null references solar_private.stock_transfers(id) on delete cascade,
 revision bigint not null,
 actor_id uuid not null,
 actor_name text not null,
 edited_at timestamptz not null default now(),
 reason text not null,
 prior_items jsonb not null,
 revised_items jsonb not null,
 primary key (transfer_id,revision)
);
alter table solar_private.stock_transfer_edits enable row level security;
revoke all on solar_private.stock_transfer_edits from public,anon,authenticated,service_role;

-- Keep existing notification scopes for the new event, including direct links
-- to the exact transfer. Never put products, prices or free text into pushes.
do $patch$
declare original text; d text;
begin
 select pg_get_expr(conbin,conrelid) into strict original from pg_constraint
 where conrelid='public.solar_notifications'::regclass and conname='solar_notifications_event_check';
 alter table public.solar_notifications drop constraint solar_notifications_event_check;
 execute 'alter table public.solar_notifications add constraint solar_notifications_event_check check(('||original||') or event=''stock_transfer_edited'')';
 d:=pg_get_functiondef('solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure);
 if strpos(d,'''stock_transfer_reversed''')=0 then raise exception 'Review stock transfer notification scope';end if;
 execute replace(d,'''stock_transfer_reversed''','''stock_transfer_reversed'',''stock_transfer_edited''');
 d:=pg_get_functiondef('solar_private.stock_transfer_notice(uuid,uuid,text)'::regprocedure);
 if strpos(d,'heading:=case event_name')=0 then raise exception 'Review transfer notification title';end if;
 execute replace(d,'heading:=case event_name','heading:=case event_name when ''stock_transfer_edited'' then ''تم تعديل مواد طلب النقل. راجع الكميات الجديدة''');
end $patch$;

-- Callers hold the inventory lock and validate their own scope. This private
-- helper is also used when the receiving manager declines an incoming transfer.
create function solar_private.revise_reserved_transfer(t solar_private.stock_transfers, lines jsonb, reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor public.profiles; line record; product public.products; old_item jsonb; replacement jsonb:='[]'::jsonb;
 incoming solar_private.inbound_receipts; is_cancel boolean:=lines is null;
 changed boolean:=false; who record; old_amount numeric; difference numeric; available solar_private.warehouse_stocks;
begin
 select * into strict actor from public.profiles where active and id=auth.uid();
 if t.status not in ('pending','awaiting_receipt') then
  raise exception 'حُسم النقل. حدّث الطلب وراجع حالته.' using errcode='PT409';
 end if;
 reason:=btrim(reason);
 if coalesce(length(reason),0) not between 1 and 2000 or reason !~ '[^[:space:]]' then raise exception 'اكتب سبب العملية بحد أقصى ٢٠٠٠ حرف' using errcode='22023';end if;
 if t.status='awaiting_receipt' then
  select * into incoming from solar_private.inbound_receipts r
   where r.source_type='transfer' and r.source_id=t.id::text and r.warehouse_id=t.to_id and r.status='pending' for update;
  if incoming.id is null or t.direct_inbound or t.to_id<>solar_private.primary_warehouse() then
   raise exception 'تغيّر وصل الاستلام المرتبط بالنقل. حدّث القائمة.' using errcode='PT409';
  end if;
 end if;
 if is_cancel then
  lines:='[]'::jsonb;
 else
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 300 then
   raise exception 'أضف مادة واحدة على الأقل أو ألغِ النقل' using errcode='22023';
  end if;
  if (select count(distinct (x->>'productId')::bigint) from jsonb_array_elements(lines)x)<>jsonb_array_length(lines) then
   raise exception 'اختر مواد صحيحة وغير مكررة' using errcode='22023';
  end if;
  if (select count(*) from solar_private.warehouses where id in(t.from_id,t.to_id) and active)<>2 then
   raise exception 'أحد المخزنين غير فعّال' using errcode='PT409';
  end if;
 end if;

 -- The source has available and reserved buckets. Change only the difference
 -- for this transfer, even when other requests reserve the very same product.
 perform 1 from public.products where id in(select (x->>'productId')::bigint from jsonb_array_elements(t.items||lines)x) order by id for update;
 for line in
  with before_items as (select (x->>'productId')::bigint id,x item from jsonb_array_elements(t.items)x),
   proposed as (select (x->>'productId')::bigint id,x item,ord from jsonb_array_elements(lines) with ordinality i(x,ord))
  select id,a.item previous,b.item proposed,b.ord from before_items a full join proposed b using(id) order by b.ord nulls last,id
 loop
  old_item:=line.previous;
  old_amount:=coalesce((old_item->>'qty')::numeric,0);
  select * into product from public.products where id=line.id;
  if product.id is null then raise exception 'إحدى مواد النقل غير موجودة' using errcode='PT409';end if;
  if line.proposed is null then
   difference:=-old_amount;
  else
   if jsonb_typeof(line.proposed->'qty') is distinct from 'number' or (line.proposed->>'qty')::numeric<=0
    or (line.proposed->>'qty')::numeric>1000000000 or (line.proposed->>'qty')::numeric<>round((line.proposed->>'qty')::numeric,3)
   then raise exception 'أدخل كمية موجبة لغاية ثلاث مراتب عشرية' using errcode='22023';end if;
   difference:=(line.proposed->>'qty')::numeric-old_amount;
   -- Existing lines retain the receipt's valuation; new products are valued by
   -- the server. No caller-supplied product descriptions or prices are trusted.
   replacement:=replacement||jsonb_build_array(case when old_item is not null then old_item||jsonb_build_object('qty',line.proposed->'qty')
    else jsonb_build_object('productId',product.id,'name',product.name,'code',product.code,'category',product.category,
     'brand',(select name from public.brands where id=product.brand_id),'qty',line.proposed->'qty',
     'unitCost',solar_private.current_unit_cost(product.id,product.cost_basis,product.cost),
     'costBasis',solar_private.valuation_quote(product.id,product.cost_basis,product.cost)) end);
  end if;
  if difference=0 then continue; end if;
  select * into available from solar_private.warehouse_stocks where warehouse_id=t.from_id and product_id=line.id for update;
  if difference>0 and available.revision is distinct from (line.proposed->>'revision')::bigint then
   raise exception 'تغيّر رصيد المادة %. حدّث الرصيد وراجع الكميات.',product.name using errcode='PT409';
  end if;
  update solar_private.warehouse_stocks set qty=qty-difference,reserved_qty=reserved_qty+difference,revision=revision+1
   where warehouse_id=t.from_id and product_id=line.id and reserved_qty>=old_amount and qty>=difference;
  if not found then raise exception 'رصيد المادة % أو حجزها لا يكفي لتعديل الطلب. حدّث الكميات.',product.name using errcode='PT409';end if;
  update public.products set costing_revision=costing_revision+1 where id=line.id;
  changed:=true;
 end loop;
 if not changed then raise exception 'لم تتغيّر مواد النقل أو كمياتها' using errcode='22023';end if;
 if is_cancel then
  if incoming.id is not null then perform solar_private.cancel_inbound_receipt('transfer',t.id::text);end if;
  update solar_private.stock_transfers set status='cancelled',revision=revision+1,cancelled_at=now(),cancelled_by=actor.id,cancellation_note=reason
   where id=t.id returning * into t;
 else
  insert into solar_private.stock_transfer_edits(transfer_id,revision,actor_id,actor_name,reason,prior_items,revised_items)
   values(t.id,t.revision+1,actor.id,solar_private.user_name(actor.display_name,actor.username,actor.honorific),reason,t.items,replacement);
  update solar_private.stock_transfers set items=replacement,revision=revision+1 where id=t.id returning * into t;
  if incoming.id is not null then
   -- Reissue the pending notice on the existing receipt id. A stale accept
   -- must conflict even if the recipient already had the old slip open.
   delete from public.solar_notifications where inbound_receipt_id=incoming.id;
   update solar_private.inbound_receipts set revision=revision+1,
    items=(select jsonb_agg(jsonb_build_object('id',x->'productId','code',x->'code','name',x->'name','qty',x->'qty') order by ord)
      from jsonb_array_elements(replacement) with ordinality i(x,ord)) where id=incoming.id;
  end if;
 end if;
 -- Expire obsolete pending alerts without deleting the cancelled slip itself.
 delete from public.solar_notifications where stock_transfer_id=t.id and event in('stock_transfer_pending','stock_transfer_edited');
 for who in select id from public.profiles p where active and p.id<>actor.id and
  (p.id=t.actor_id or (p.user_type='warehouse' and solar_private.can_prepare_transfer(p.id,t.from_id))) loop
  perform solar_private.stock_transfer_notice(who.id,t.id,case when is_cancel then 'stock_transfer_cancelled' else 'stock_transfer_edited' end);
 end loop;
 return jsonb_build_object('id',t.id,'receiptNo',t.receipt_no,'status',t.status,'revision',t.revision);
end $$;
revoke all on function solar_private.revise_reserved_transfer(solar_private.stock_transfers,jsonb,text) from public,anon,authenticated,service_role;

create function solar_private.cancel_transfer_inbound(transfer_id uuid, reason text) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare t solar_private.stock_transfers;
begin
 perform pg_advisory_xact_lock(7311,1);
 select * into t from solar_private.stock_transfers where id=transfer_id for update;
 if t.id is null or t.status<>'awaiting_receipt' or not solar_private.inbound_can_review(t.to_id) or not exists(
  select 1 from solar_private.inbound_receipts where source_type='transfer' and source_id=t.id::text and status='pending' and manager_id=auth.uid()
 ) then raise exception 'وصل النقل غير متاح للإلغاء من الاستلام' using errcode='42501';end if;
 perform solar_private.revise_reserved_transfer(t,null,reason);
end $$;
revoke all on function solar_private.cancel_transfer_inbound(uuid,text) from public,anon,authenticated,service_role;

-- Use the existing stock RPC, permission checks, once-only request ledger and
-- global serialization. Fail the migration if a prior release changed a marker.
do $patch$
declare d text; c record;
begin
 d:=pg_get_functiondef('solar_private.inventory(text,uuid,jsonb)'::regprocedure);
 for c in select * from (values
 ($old$if action not in('transfer','prepare_transfer','cancel_transfer','reverse_transfer','access_save') then$old$,
  $new$if action is null then raise exception 'حدد العملية' using errcode='22023';end if;
 if action not in('transfer','prepare_transfer','cancel_transfer','edit_transfer','reverse_transfer','access_save') then$new$),
 ($old$if action='access_save' then$old$,
  $new$if action in('edit_transfer','cancel_transfer') then
  select * into t from solar_private.stock_transfers where id=(payload->>'id')::uuid for update;
  if t.id is null or not solar_private.can_view_transfer(person.id,t.id) or not (
   solar_private.can_prepare_transfer(person.id,t.from_id) or
   (action='cancel_transfer' and t.status='pending' and t.actor_id is not distinct from person.id)
  ) then raise exception 'تعديل النقل أو إلغاؤه غير متاح لهذا الحساب' using errcode='42501';end if;
  if t.revision is distinct from(payload->>'expectedRevision')::bigint then
   raise exception 'تغيّر طلب النقل. حدّث الصفحة وراجع المواد.' using errcode='PT409';
  end if;
  result:=solar_private.revise_reserved_transfer(t,
   case when action='edit_transfer' then coalesce(payload->'items','null'::jsonb) end,
   case when action='cancel_transfer' and (person.is_admin or t.actor_id=person.id) then
    coalesce(payload->>'note','إلغاء طلب النقل') else payload->>'note' end);
 elsif action='access_save' then$new$),
 ($old$  if action='cancel_transfer' and not((person.is_admin and person.user_type<>'warehouse') or (t.actor_id=person.id and t.status='pending')) then raise exception 'إلغاء الطلب لصاحبه قبل التجهيز أو للإدارة' using errcode='42501';end if;$old$,''),
 ($old$ or(action='cancel_transfer' and t.status not in('pending','awaiting_receipt'))$old$,''),
 ($old$elsif action in('cancel_transfer','reverse_transfer') and t.to_id=solar_private.primary_warehouse()$old$,
  $new$elsif action='reverse_transfer' and t.to_id=solar_private.primary_warehouse()$new$),
 ($old$  if action='prepare_transfer' and t.to_id=solar_private.primary_warehouse() then$old$,
  $new$  if action='prepare_transfer' then
   delete from public.solar_notifications where stock_transfer_id=t.id and event in('stock_transfer_pending','stock_transfer_edited');
  end if;
  if action='prepare_transfer' and t.to_id=solar_private.primary_warehouse() then$new$),
 ($old$  elsif action='cancel_transfer' then
   update solar_private.stock_transfers set status='cancelled',revision=revision+1,cancelled_at=now(),cancelled_by=person.id,cancellation_note=left(coalesce(payload->>'note','إلغاء طلب النقل قبل التجهيز'),2000) where id=t.id;
   for u in select id from public.profiles where active and user_type='warehouse' and solar_private.can_prepare_transfer(id,t.from_id) loop perform solar_private.stock_transfer_notice(u.id,t.id,'stock_transfer_cancelled');end loop;
   if person.id<>t.actor_id then perform solar_private.stock_transfer_notice(t.actor_id,t.id,'stock_transfer_cancelled');end if;
  else
   update solar_private.stock_transfers set status='reversed',revision=revision+1,reversed_at=now(),reversed_by=person.id where id=t.id;$old$,
  $new$  else
   update solar_private.stock_transfers set status='reversed',revision=revision+1,reversed_at=now(),reversed_by=person.id,
    cancellation_note=left(coalesce(payload->>'note','عكس النقل'),2000) where id=t.id;
   delete from public.solar_notifications where stock_transfer_id=t.id and event in('stock_transfer_pending','stock_transfer_edited','stock_transfer_prepared');$new$)
 ) changes(before_text,after_text) loop
  if cardinality(string_to_array(d,c.before_text))<>2 then raise exception 'Review inventory transfer logic: %',left(c.before_text,80);end if;
  d:=replace(d,c.before_text,c.after_text);
 end loop;
 execute d;
 d:=pg_get_functiondef('solar_private.transfer_json(uuid)'::regprocedure);
 if strpos(d,$old$'canCancel',(t.status in('pending','awaiting_receipt') and p.is_admin and p.user_type<>'warehouse')$old$)=0 then
  raise exception 'Review transfer receipt capabilities';
 end if;
 execute replace(d,$old$'canCancel',(t.status in('pending','awaiting_receipt') and p.is_admin and p.user_type<>'warehouse')$old$,
  $new$'canEdit',t.status in('pending','awaiting_receipt') and solar_private.can_prepare_transfer(p.id,t.from_id),
 'lastEdit',(select jsonb_build_object('at',e.edited_at,'actor',e.actor_name,'reason',e.reason)
    from solar_private.stock_transfer_edits e where e.transfer_id=t.id order by revision desc limit 1),
 'cancelledBy',(select solar_private.user_name(a.display_name,a.username,a.honorific) from public.profiles a where a.id=coalesce(t.cancelled_by,t.reversed_by)),
 'canCancel',(t.status in('pending','awaiting_receipt') and solar_private.can_prepare_transfer(p.id,t.from_id))$new$);
end $patch$;

notify pgrst,'reload schema';

-- Warehouse Sale Changes
-- A cancelled dispatch reverses the linked invoice, never a second stock move.
-- Reuse the office reversal and valuation routines, narrowly authorizing only
-- the specific invoice, warehouse actor, and transaction already in progress.
create function solar_private.warehouse_sale_executing(receipt_id bigint)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from solar_private.receipt_delete_executions e
   join public.transactions t on t.id=e.invoice_id
   where e.invoice_id=receipt_id and e.actor_id=auth.uid() and e.mode='direct'
     and e.execution_txid=txid_current() and e.completed_at is null
     and e.snapshot->>'origin'='warehouse_preparation'
     and e.snapshot->>'warehouseId'=t.warehouse_id::text
     and t.kind in ('sale','system') and solar_private.role_name()='warehouse'
     and solar_private.warehouse_access_allowed(e.actor_id,t.warehouse_id)
 )
$$;
revoke all on function solar_private.warehouse_sale_executing(bigint) from public,anon,authenticated;

-- A BEFORE DELETE trigger must return OLD. Returning NULL here used to skip
-- the system deletion after the original routine had already restored stock.
create or replace function solar_private.expire_deleted_profit_handoffs()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update solar_private.profit_handoff_requests h set status='expired',decided_at=now()
  where h.invoice_id=old.id and h.status='pending';
 return old;
end$$;
revoke all on function solar_private.expire_deleted_profit_handoffs() from public,anon,authenticated;

-- These checks are shared by the warehouse queue and the locked write path.
-- Do not expose amounts, profit details, or the identities of other cashiers.
create index if not exists warehouse_profit_checkpoint_source on solar_private.profit_checkpoints(source_key);
create function solar_private.warehouse_sale_link_hold(t public.transactions)
returns text language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from public.transactions p where p.system_invoice_id=(t).id)
  then 'للوصل تسديدات مرتبطة. راجع الإدارة قبل الإلغاء.' end
$$;
revoke all on function solar_private.warehouse_sale_link_hold(public.transactions) from public,anon,authenticated;
create function solar_private.warehouse_sale_hold(t public.transactions)
returns text language plpgsql stable security definer set search_path='' as $$
begin
 if t.id is null or t.kind not in ('sale','system') or t.warehouse_id is null or t.created_by is null
  or t.payment_mode in ('opening_balance','account_reconciliation')
  or not exists(select 1 from public.transaction_items i where i.transaction_id=t.id) then
  return 'هذا الوصل لا يحتوي على طلب تجهيز صالح. راجع الإدارة.';
 end if;
 if exists(select 1 from solar_private.deleted_sales d where d.invoice_id=t.id) then
  return 'يوجد سجل إلغاء سابق لهذا الوصل. راجع الإدارة قبل أي إجراء.';
 end if;
 if t.installation_status not in ('none','pending') or t.installation_started_at is not null
   or t.installation_completed_at is not null or t.installation_closed_at is not null
   or coalesce(t.installation_expenses,0)<>0
   or exists(select 1 from public.solar_cash_entries c where c.job_id=t.id) then
  return 'بدأ تنفيذ المنظومة أو سُجّلت مصاريف تنصيب. راجع الإدارة.';
 end if;
 if t.profit_settlement_id is not null or t.profit_supplier_settlement_id is not null
   or exists(select 1 from solar_private.profit_checkpoints c where c.source_key='tx:'||t.id)
   or exists(select 1 from solar_private.profit_settlements s where s.status='pending'
      and s.snapshot @> jsonb_build_array(jsonb_build_object('key','tx:'||t.id)))
   or exists(select 1 from solar_private.invoice_profit_owners a where a.invoice_id=t.id)
   or exists(select 1 from solar_private.invoice_profit_owner_audit a where a.invoice_id=t.id)
   or exists(select 1 from solar_private.profit_handoff_requests r where r.invoice_id=t.id and r.status='pending') then
  return 'الوصل مرتبط بتسوية أو تحويل. راجع الإدارة قبل تغييره.';
 end if;
 if exists(select 1 from solar_private.receipt_delete_requests d where d.invoice_id=t.id and d.status='pending') then
  return 'طلب حذف الوصل قيد المراجعة لدى الإدارة.';
 end if;
 return null;
end$$;
revoke all on function solar_private.warehouse_sale_hold(public.transactions) from public,anon,authenticated;

-- The exact existing projection is preserved; only the visible page is checked.
create or replace function solar_private.warehouse_orders(search_text text default '',state text default 'pending',page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; privileged boolean:=solar_private.role_name() in ('admin','warehouse');
begin
 result:=solar_private.warehouse_orders_v364(search_text,state,page_offset);
 return jsonb_set(result,'{rows}',coalesce((
  with page as materialized (
   select x.ordinality,x.value as row,t,solar_private.warehouse_sale_hold(t) as hold
    from jsonb_array_elements(result->'rows') with ordinality x(value,ordinality)
    join public.transactions t on t.id=(x.value->>'id')::bigint
  ), checked as materialized (
   select p.*,case when privileged then coalesce(p.hold,
    solar_private.warehouse_sale_link_hold(p.t)) end as cancel_hold from page p
  )
  select jsonb_agg(c.row || jsonb_build_object(
      'canEdit',c.hold is null,'editBlockedReason',c.hold,
      'canCancel',privileged and c.cancel_hold is null,'cancelBlockedReason',c.cancel_hold)
    ||case when e.invoice_id is null then jsonb_build_object('pricingPending',false) else
      jsonb_build_object('pricingPending',true,'bookedItems',c.row->'items',
        'items',solar_private.current_item_brands(e.lines),'token',solar_private.warehouse_token(e.invoice_id)) end
    order by c.ordinality)
   from checked c left join solar_private.warehouse_price_edits e on e.invoice_id=(c.t).id
 ),'[]'));
end$$;

-- Keep all canonical accounting, stock, warranty, authorization and cash guards.
-- Fail migration instead of applying partial changes against an unknown build.
do $patch$
declare definition text;needle text;
begin
 definition:=pg_get_functiondef('solar_private.sale_delete_data(bigint)'::regprocedure);
 needle:=$src$if t.id is null or not solar_private.can_delete_sale(t.created_by) or (solar_private.role_name()<>'admin' and not solar_private.any_feature(solar_private.office_features(),t.kind)) then$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected sale deletion preview guard';end if;
 execute replace(definition,needle,$src$if t.id is null or ((not solar_private.can_delete_sale(t.created_by) or (solar_private.role_name()<>'admin' and not solar_private.any_feature(solar_private.office_features(),t.kind))) and not solar_private.warehouse_sale_executing(invoice_id)) then$src$);

 definition:=pg_get_functiondef('solar_private.sale_delete(bigint,text)'::regprocedure);
 needle:=$src$if solar_private.role_name()='warehouse' then$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected warehouse sale deletion guard';end if;
 definition:=replace(definition,needle,$src$if solar_private.role_name()='warehouse' and not solar_private.warehouse_sale_executing(invoice_id) then$src$);
 needle:=$src$delete from public.transactions where id=t.id;$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected sale deletion postcondition';end if;
 execute replace(definition,needle,needle||$src$
 if not found then raise exception 'تعذر إلغاء الوصل. لم تتغير الأرصدة.' using errcode='PT409';end if;$src$);

 definition:=pg_get_functiondef('solar_private.warehouse_action(bigint,text,text,jsonb,text)'::regprocedure);
 needle:=$src$if action='ready' and exists$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected warehouse amendment guard';end if;
 execute replace(definition,needle,$src$
 if action in ('save','reopen') then
  declare hold text:=solar_private.warehouse_sale_hold(t);
  begin
   if hold is not null then raise exception '%',hold using errcode='PT409';end if;
  end;
 end if;
 $src$||needle);
 -- An amendment must keep the source subtotal in sync as well. Sales are
 -- IQD only and round the invoice subtotal and cost to two decimal places.
 definition:=pg_get_functiondef('solar_private.warehouse_action_v364(bigint,text,text,jsonb,text)'::regprocedure);
 needle:=$src$update public.transactions set subtotal=case when kind='sale' then newtotal else subtotal end,total=case when kind='sale' then newtotal+$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected warehouse sale subtotal';end if;
 definition:=replace(definition,needle,$src$newcost:=round(newcost,2);
  update public.transactions set source_subtotal=case when kind='sale' and source_currency='IQD' then newtotal else source_subtotal end,
  subtotal=case when kind='sale' then round(newtotal,2) else subtotal end,total=case when kind='sale' then round(newtotal,2)+$src$);
 needle:=$src$profit=case when kind='sale' then newtotal-newcost-$src$;
 if strpos(definition,needle)=0 then raise exception 'Unexpected warehouse sale profit';end if;
 execute replace(definition,needle,$src$profit=case when kind='sale' then round(newtotal,2)-newcost-$src$);
end $patch$;

create function solar_private.warehouse_cancel_sale(invoice_id bigint,expected_token text,reason text,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
 actor uuid:=auth.uid(); t public.transactions; previous solar_private.receipt_delete_executions;
 hold text; preview jsonb; cancellation_result jsonb; responsible uuid; notice_id uuid; actor_name text;
 submission jsonb:=jsonb_build_object('invoiceId',invoice_id,'expectedToken',expected_token,'reason',btrim(reason));
begin
 if actor is null or coalesce(solar_private.role_name(),'') not in ('admin','warehouse') then
  raise exception 'الإلغاء لمسؤول المخزن أو الأدمن فقط.' using errcode='42501';
 end if;
 if request_id is null or invoice_id is null or expected_token is null or reason is null
  or reason !~ '[^[:space:]]' or length(btrim(reason))>500 then
  raise exception 'اختر الوصل وأدخل سبب الإلغاء بما لا يتجاوز ٥٠٠ حرف.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(7311,1);
 select solar_private.user_name(p.display_name,p.username,p.honorific) into actor_name
  from public.profiles p where p.id=actor and p.active and
   (p.user_type='warehouse' or (p.is_admin and p.user_type<>'installer')) for share;
 if not found then raise exception 'لم تعد لديك صلاحية الإلغاء.' using errcode='42501';end if;
 select * into previous from solar_private.receipt_delete_executions e where e.request_id=warehouse_cancel_sale.request_id;
 if found then
  if previous.actor_id=actor and previous.snapshot->>'origin'='warehouse_preparation'
    and previous.invoice_id=invoice_id and previous.submission=submission and previous.completed_at is not null
    and solar_private.warehouse_access_allowed(actor,(previous.snapshot->>'warehouseId')::bigint)
   then return previous.result;end if;
  raise exception 'طلب إلغاء مكرر ببيانات مختلفة.' using errcode='PT409';
 end if;
 if exists(select 1 from solar_private.receipt_delete_requests q where q.id=request_id) then
  raise exception 'معرّف الطلب مستخدم مسبقاً.' using errcode='PT409';
 end if;
 select * into t from public.transactions x where x.id=invoice_id and x.kind in ('sale','system') for update;
 if t.id is null or not solar_private.warehouse_access_allowed(actor,t.warehouse_id)
   or not solar_private.can_access_invoice(t.created_by,true) then
  raise exception 'وصل التجهيز غير متاح في مخازنك.' using errcode='42501';
 end if;
 if solar_private.warehouse_token(t.id) is distinct from expected_token then
  raise exception 'تغيّر الوصل. حدّث القائمة وراجع مواده قبل الإلغاء.' using errcode='PT409';
 end if;
 hold:=coalesce(solar_private.warehouse_sale_hold(t),solar_private.warehouse_sale_link_hold(t));
 if hold is not null then raise exception '%',hold using errcode='PT409';end if;
 responsible:=solar_private.receipt_responsible(t.id,t.created_by);
 insert into solar_private.receipt_delete_executions(request_id,invoice_id,actor_id,mode,submission,snapshot,execution_txid)
  values(request_id,t.id,actor,'direct',submission,jsonb_build_object('origin','warehouse_preparation',
   'warehouseId',t.warehouse_id,'receiptNo',t.receipt_no,'kind',t.kind,'responsibleId',responsible,
   'invoice',to_jsonb(t),'pendingPricing',(select to_jsonb(e) from solar_private.warehouse_price_edits e where e.invoice_id=t.id)),txid_current());
 preview:=solar_private.sale_delete_data(t.id);
 if preview->>'blockedReason' is not null then
  raise exception 'تعذر إلغاء الوصل لوجود قيد مرتبط به. راجع الإدارة.' using errcode='PT409';
 end if;
 insert into solar_private.warehouse_audit(invoice_id,actor_id,action,before_items,after_items)
  select t.id,actor,'cancel',jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb
  from public.transaction_items i where i.transaction_id=t.id;
 perform solar_private.currency_sale_delete(t.id,preview->>'token');
 cancellation_result:=jsonb_build_object('status','cancelled','invoiceId',t.id,'receiptNo',t.receipt_no);
 update solar_private.receipt_delete_executions e set completed_at=clock_timestamp(),result=cancellation_result
  where e.request_id=warehouse_cancel_sale.request_id;
 -- The standard cancellation notifies the creator and installer. Transferred
 -- customer files can have a different responsible office user.
 if responsible is not null and responsible<>actor and responsible<>t.created_by and responsible is distinct from t.installer_id
  and exists(select 1 from public.profiles p where p.id=responsible and p.active and p.user_type not in ('warehouse','installer')) then
  insert into public.solar_notifications(user_id,event,title,body)
   values(responsible,'invoice_deleted','إلغاء وصل من المخزن','ألغى '||coalesce(actor_name,'مسؤول المخزن')||' تجهيز الوصل #'||t.receipt_no::text||' والفاتورة المرتبطة به.')
   returning id into notice_id;
  insert into solar_private.push_deliveries(notification_id,endpoint)
   select notice_id,s.endpoint from public.solar_push_subscriptions s where s.user_id=responsible;
  perform solar_private.wake_push();
 end if;
 return cancellation_result;
end$$;
create function public.solar_warehouse_cancel_sale(invoice_id bigint,expected_token text,reason text,request_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select solar_private.warehouse_cancel_sale(invoice_id,expected_token,reason,request_id)
$$;
revoke all on function solar_private.warehouse_cancel_sale(bigint,text,text,uuid),public.solar_warehouse_cancel_sale(bigint,text,text,uuid) from public,anon;
grant execute on function solar_private.warehouse_cancel_sale(bigint,text,text,uuid),public.solar_warehouse_cancel_sale(bigint,text,text,uuid) to authenticated;
notify pgrst,'reload schema';

-- Warehouse Inbound Changes
-- A rejected intake cancels its source in the same transaction. Keep the
-- inbound record as evidence, and do not grant any invoice or price reads.
alter table solar_private.inbound_receipts add column cancellation_reason text;

-- Quantity changes already refresh the receipt. A price-only correction or a
-- different supplier also invalidates an open confirmation, without returning
-- the price or party to the stockroom.
create function solar_private.invalidate_pending_intake()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update solar_private.inbound_receipts r set revision=r.revision+1
 where r.source_type='purchase' and r.source_id=new.id::text and r.status='pending';
 return null;
end$$;
revoke all on function solar_private.invalidate_pending_intake() from public,anon,authenticated,service_role;
create trigger solar_inbound_purchase_changed after update on public.transactions
 for each row when (new.kind='purchase' and
  (new.total,new.expenses,new.party_id,new.party_name,new.cash_amount,new.account_amount,new.source_currency,new.exchange_rate)
  is distinct from
  (old.total,old.expenses,old.party_id,old.party_name,old.cash_amount,old.account_amount,old.source_currency,old.exchange_rate))
 execute function solar_private.invalidate_pending_intake();

create function solar_private.inbound_can_cancel(r solar_private.inbound_receipts)
returns boolean language sql stable security invoker set search_path='' as $$
 select case
  when r.status<>'pending' or r.manager_id is distinct from auth.uid()
   or r.warehouse_id is distinct from solar_private.primary_warehouse()
   or not solar_private.inbound_can_review(r.warehouse_id) then false
  when r.source_type='purchase' then exists(
   select from public.transactions t where t.id=r.source_id::bigint and t.kind='purchase'
    and t.warehouse_id=r.warehouse_id and t.created_by=r.issuer_id and t.receipt_no::text=r.receipt_no
    and not solar_private.protected_supplier_receipt(t.id))
  when r.source_type='transfer' then exists(
   select from solar_private.stock_transfers s where s.id=r.source_id::uuid
    and s.to_id=r.warehouse_id and s.status='awaiting_receipt' and not s.direct_inbound)
  else false end
$$;
revoke all on function solar_private.inbound_can_cancel(solar_private.inbound_receipts) from public,anon,authenticated,service_role;

-- Only the server-created execution below can authorize the financial replay.
-- The receipt, assigned manager, revision, invoice and transaction must match.
create function solar_private.inbound_purchase_execution(invoice_id bigint)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
  select from solar_private.receipt_delete_executions e
  join solar_private.inbound_receipts r on r.id=e.request_id
  where e.invoice_id=$1 and e.actor_id=auth.uid() and e.mode='direct'
   and e.execution_txid=txid_current() and e.completed_at is null
   and e.snapshot->>'inboundCancellation'=r.id::text and e.snapshot->>'revision'=r.revision::text
   and r.source_type='purchase' and r.source_id=$1::text and solar_private.inbound_can_cancel(r))
$$;
revoke all on function solar_private.inbound_purchase_execution(bigint) from public,anon,authenticated,service_role;

-- Reuse the audited purchase reversal and cost-replay routines. Limit the
-- alternate authorization to a deletion; purchase edits still require office access.
do $patch$
declare d text; part record;
begin
 for part in select * from (values
  ('solar_private.inbound_receipt_json(solar_private.inbound_receipts)',
   $src$'canAccept',r.status='pending'$src$,
   $dst$'canCancel',solar_private.inbound_can_cancel(r),'canAccept',r.status='pending'$dst$),
  ('solar_private.purchase_delete(bigint,bigint)',
   $src$AND active AND user_type NOT IN('warehouse','installer');$src$,
   $dst$AND active AND (user_type NOT IN('warehouse','installer') OR solar_private.inbound_purchase_execution(invoice_id));$dst$),
  ('solar_private.purchase_delete(bigint,bigint)',
   $src$IF t.id IS NULL OR NOT solar_private.can_access_invoice(t.created_by,false) THEN$src$,
   $dst$IF t.id IS NULL OR NOT (solar_private.can_access_invoice(t.created_by,false) OR solar_private.inbound_purchase_execution(t.id)) THEN$dst$),
  ('solar_private.purchase_correction_plan(jsonb,boolean)',
   $src$and active and user_type not in('installer','warehouse');$src$,
   $dst$and active and (user_type not in('installer','warehouse') or (deleting is true and solar_private.inbound_purchase_execution((payload->>'invoiceId')::bigint)));$dst$),
  ('solar_private.purchase_correction_plan(jsonb,boolean)',
   $src$if t.id is null or not solar_private.can_access_invoice(t.created_by,false) or(not deleting$src$,
   $dst$if t.id is null or not (solar_private.can_access_invoice(t.created_by,false) or (deleting is true and solar_private.inbound_purchase_execution(t.id))) or(not deleting$dst$),
  ('solar_private.purchase_correction_ledger_plan(public.transactions,jsonb)',
   $src$IF NOT solar_private.can_access_invoice(t.created_by,false) OR (NOT solar_private.can_access_invoice(null,false) AND coalesce(t.cashbox_user_id,t.created_by) IS DISTINCT FROM auth.uid()) THEN$src$,
   $dst$IF (NOT solar_private.can_access_invoice(t.created_by,false) OR (NOT solar_private.can_access_invoice(null,false) AND coalesce(t.cashbox_user_id,t.created_by) IS DISTINCT FROM auth.uid())) AND NOT solar_private.inbound_purchase_execution(t.id) THEN$dst$),
  ('solar_private.notification_feature_allowed(public.profiles,text,text)',
   $src$when notice_event='inbound_receipt_pending' then true$src$,
   $dst$when notice_event='invoice_deleted' and heading='إلغاء وصل الشراء قبل الاستلام'
      then p.user_type not in ('warehouse','installer') and (p.is_admin or p.permissions @> '{"purchase":true}')
    when notice_event='inbound_receipt_pending' then true$dst$)
 ) v(fn,anchor,body) loop
  d:=pg_get_functiondef(part.fn::regprocedure);
  if cardinality(string_to_array(d,part.anchor))<>2 then
   raise exception 'Review inbound cancellation integration for %',part.fn;
  end if;
  execute replace(d,part.anchor,part.body);
 end loop;
end $patch$;

create function solar_private.cancel_pending_intake(receipt_id uuid,expected_revision bigint,reason text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='8s' as $$
declare
 r solar_private.inbound_receipts; t public.transactions;
 actor uuid:=auth.uid(); note text:=btrim(reason); notice_id uuid;
begin
 if not solar_private.inbound_can_review(solar_private.primary_warehouse()) then
  raise exception 'إلغاء الاستلام متاح لمسؤول المخزن الرئيسي فقط' using errcode='42501';
 end if;
 if note is null or note!~'[^[:space:]]' or length(reason)>500 then
  raise exception 'أدخل سبب الإلغاء بما لا يتجاوز 500 حرف' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(7311,1);
 perform 1 from solar_private.inbound_managers m join public.profiles p on p.id=m.manager_id
 where m.warehouse_id=solar_private.primary_warehouse() and m.manager_id=actor and p.active and p.user_type='warehouse' for share;
 if not found then raise exception 'انتهت صلاحية إلغاء الاستلام' using errcode='42501';end if;
 select * into r from solar_private.inbound_receipts x where x.id=receipt_id for update;
 if r.id is null or r.manager_id is distinct from actor or not solar_private.inbound_can_review(r.warehouse_id) then
  raise exception 'وصل الاستلام غير متاح' using errcode='42501';
 end if;
 if r.status='cancelled' and r.cancelled_by=actor and r.cancellation_reason=note and r.revision=expected_revision+1 then
  return jsonb_build_object('id',r.id,'status',r.status);
 end if;
 if r.status<>'pending' or r.revision is distinct from expected_revision then
  raise exception 'تغيّر وصل الاستلام. راجع الحالة والكميات قبل الإلغاء.' using errcode='PT409';
 end if;
 if not solar_private.inbound_can_cancel(r) then
  raise exception 'إلغاء هذا الوصل غير متاح ضمن صلاحياتك' using errcode='42501';
 end if;
 if r.source_type='transfer' then
  perform solar_private.cancel_transfer_inbound(r.source_id::uuid,note);
 elsif r.source_type='purchase' then
  select * into strict t from public.transactions where id=r.source_id::bigint and kind='purchase' for update;
  insert into solar_private.receipt_delete_executions(request_id,invoice_id,actor_id,mode,submission,snapshot,execution_txid)
  values(r.id,t.id,actor,'direct',jsonb_build_object('reason',note,'expectedRevision',expected_revision),
   jsonb_build_object('kind','purchase','inboundCancellation',r.id,'revision',r.revision,'receiptNo',r.receipt_no),txid_current());
  -- Leave intake pending until the DELETE trigger marks it cancelled. This
  -- reverses the book quantity without deducting unreceived stock on hand.
  begin
   perform solar_private.purchase_delete(t.id,t.pricing_revision);
  exception when sqlstate 'PT409' or insufficient_privilege then
   raise exception 'تعذّر عكس قيود الفاتورة بأمان. راجع الإدارة قبل الإلغاء.' using errcode='PT422';
  end;
  update solar_private.receipt_delete_executions e set completed_at=now(),
   result=jsonb_build_object('id',r.id,'invoiceId',t.id,'status','deleted','direct',true) where e.request_id=r.id;
  update solar_private.receipt_delete_requests q set status='cancelled',decided_at=now(),decided_by=actor,
   decision_note='أُلغي الوصل قبل استلام المواد في المخزن الرئيسي.' where q.invoice_id=t.id and q.status='pending';
  insert into public.solar_notifications(user_id,event,title,body)
  select p.id,'invoice_deleted','إلغاء وصل الشراء قبل الاستلام',
   'ألغى مسؤول المخزن الرئيسي وصل الشراء #'||r.receipt_no||' قبل الاستلام. السبب '||note
   from public.profiles p where p.id=t.created_by
   and solar_private.notification_feature_allowed(p,'invoice_deleted','إلغاء وصل الشراء قبل الاستلام')
  returning id into notice_id;
  if notice_id is not null then
   insert into solar_private.push_deliveries(notification_id,endpoint)
    select notice_id,s.endpoint from public.solar_push_subscriptions s where s.user_id=t.created_by;
   if found then perform solar_private.wake_push();end if;
  end if;
 end if;
 update solar_private.inbound_receipts x set cancellation_reason=note
 where x.id=r.id and x.status='cancelled' and x.cancelled_by=actor and x.revision=expected_revision+1;
 if not found then raise exception 'لم يتأكد إلغاء الوصل المرتبط' using errcode='PT409';end if;
 return jsonb_build_object('id',r.id,'status','cancelled');
end$$;

create function public.solar_inbound_cancel(receipt_id uuid,expected_revision bigint,reason text)
returns jsonb language sql security invoker set search_path='' as $$
 select solar_private.cancel_pending_intake($1,$2,$3)
$$;
revoke all on function public.solar_inbound_cancel(uuid,bigint,text),solar_private.cancel_pending_intake(uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.solar_inbound_cancel(uuid,bigint,text),solar_private.cancel_pending_intake(uuid,bigint,text) to authenticated;
notify pgrst,'reload schema';

-- Warehouse Dispatch Alerts
-- Use one outbox entry per subscribed device and a single inbox row per
-- recipient. The existing direct-fulfilment exception is intentional.
do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('solar_private.warehouse_notify()'::regprocedure);
 anchor:=$old$user_type='warehouse' or(permissions->>'warehouse'='true'$old$;
 if strpos(d,anchor)=0 then raise exception 'Check warehouse notification recipients';end if;
 execute replace(d,anchor,$new$(user_type='warehouse' and solar_private.warehouse_access_allowed(id,new.warehouse_id)) or(user_type<>'warehouse' and permissions->>'warehouse'='true'$new$);

 d:=pg_get_functiondef('solar_private.warehouse_notice(uuid,bigint,text)'::regprocedure);
 anchor:='insert into public.solar_notifications(user_id,job_id,event,title,body)';
 if strpos(d,anchor)=0 then raise exception 'Check warehouse notice fields';end if;
 execute replace(d,anchor,$new$if event_name in ('warehouse_new','warehouse_reopened') then
  if invoice.warehouse_status is distinct from 'pending' then return;end if;
  heading:=case when event_name='warehouse_new' then 'وصل تجهيز جديد' else 'إعادة تجهيز وصل' end
    ||' · '||coalesce(nullif(invoice.warehouse_name,''),'المخزن');
  detail:=case when invoice.kind='system' then 'منظومة' else 'جملة' end||' · '||detail;
 end if;
 $new$||anchor);

 d:=pg_get_functiondef('solar_private.stock_transfer_notice(uuid,uuid,text)'::regprocedure);
 anchor:=$old$when 'stock_transfer_pending' then 'طلب نقل جديد بانتظار تجهيز مخزن المصدر'$old$;
 if strpos(d,anchor)=0 then raise exception 'Check transfer notice title';end if;
 execute replace(d,anchor,$new$when 'stock_transfer_pending' then 'طلب نقل جديد من '||t.from_name$new$);

 -- A device can come online after the task was prepared or the manager
 -- lost warehouse access. Keep inbox history, never ring for that stale job.
 d:=pg_get_functiondef('public.solar_push_claim()'::regprocedure);
 anchor:='where solar_private.notification_feature_allowed(p,n.event,n.title)';
 if strpos(d,anchor)=0 then raise exception 'Review notification delivery scope';end if;
 execute replace(d,anchor,anchor||$new$
   and (n.event not in ('warehouse_new','warehouse_reopened') or exists(
      select 1 from public.transactions t where t.id=n.job_id and t.warehouse_status='pending'
       and (p.user_type<>'warehouse' or solar_private.warehouse_access_allowed(p.id,t.warehouse_id))))
   and (n.event<>'stock_transfer_pending' or exists(
      select 1 from solar_private.stock_transfers t where t.id=n.stock_transfer_id
        and t.status='pending' and solar_private.can_prepare_transfer(p.id,t.from_id)))$new$);
end $patch$;

-- Warehouse Activity
-- The permission-checked activity RPC invokes this helper with the selected
-- user and inclusive Baghdad business dates. Never return warehouse line
-- snapshots: they can carry amounts, historical costs and customer details.
create or replace function solar_private.user_activity_operations(uid uuid, date_from date, date_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 with bounds as (
  select coalesce(date_from::timestamp at time zone 'Asia/Baghdad','-infinity'::timestamptz) as first_at,
         coalesce((date_to+1)::timestamp at time zone 'Asia/Baghdad','infinity'::timestamptz) as until_at
 ), receipts as (
  select t.id,t.kind,t.receipt_no,t.warehouse_name,t.warehouse_prepared_by,t.warehouse_prepared_at,
         t.installer_id,t.install_date,t.install_time,t.installation_started_at,t.installation_completed_at,
         t.installation_closed_at,t.installation_report->>'submittedBy' as report_author,false as archived
  from public.transactions t where t.kind in ('sale','system')
  union all
  select d.invoice_id,t.kind,t.receipt_no,t.warehouse_name,t.warehouse_prepared_by,t.warehouse_prepared_at,
         t.installer_id,t.install_date,t.install_time,t.installation_started_at,t.installation_completed_at,
         t.installation_closed_at,t.installation_report->>'submittedBy',true
  from solar_private.deleted_sales d
  cross join lateral jsonb_to_record(d.invoice) as t(
   kind text,receipt_no bigint,warehouse_name text,warehouse_prepared_by uuid,warehouse_prepared_at timestamptz,
   installer_id uuid,install_date date,install_time time,installation_started_at timestamptz,
   installation_completed_at timestamptz,installation_closed_at timestamptz,installation_report jsonb
  )
  where d.invoice->>'kind' in ('sale','system')
 ), declined as materialized (
  -- Only a refusal by the receiving manager writes cancellation_reason.
  -- Cancelling at source also voids the inbound copy but is a single action.
  select r.id,r.source_type,r.source_id,r.receipt_no,r.cancelled_at,w.name
  from solar_private.inbound_receipts r join solar_private.warehouses w on w.id=r.warehouse_id cross join bounds b
  where r.status='cancelled' and r.cancellation_reason is not null and r.cancelled_by=uid
   and r.cancelled_at>=b.first_at and r.cancelled_at<b.until_at
 ), warehouse_events as (
  select 'warehouse:'||a.id as event_key,
         case a.action when 'ready' then 'warehouse_ready' when 'save' then 'warehouse_edit'
          when 'cancel' then 'warehouse_cancel' else 'warehouse_reopen' end as kind,
         a.created_at as at,to_jsonb(r.receipt_no) as receipt_no,r.warehouse_name,r.kind as receipt_kind,r.archived
  from solar_private.warehouse_audit a left join receipts r on r.id=a.invoice_id cross join bounds b
  where a.actor_id=uid and a.action in ('ready','save','reopen','cancel') and a.created_at>=b.first_at and a.created_at<b.until_at
  union all
  -- Imports/older receipts can retain a preparer and date without an audit
  -- event. A modern ready transition writes both at the same instant.
  select 'prepared:'||r.id,'warehouse_ready',r.warehouse_prepared_at,to_jsonb(r.receipt_no),r.warehouse_name,r.kind,r.archived
  from receipts r cross join bounds b
  where r.warehouse_prepared_by=uid and r.warehouse_prepared_at>=b.first_at and r.warehouse_prepared_at<b.until_at
   and not exists (select 1 from solar_private.warehouse_audit a where a.invoice_id=r.id
       and a.actor_id=uid and a.action='ready' and a.created_at=r.warehouse_prepared_at)
  union all
  select 'transfer:'||t.id,'transfer_prepared',t.prepared_at,to_jsonb(t.receipt_no),
         concat_ws(' ← ',t.from_name,t.to_name),null::text,false
  from solar_private.stock_transfers t cross join bounds b
  where t.prepared_by=uid and t.prepared_at>=b.first_at and t.prepared_at<b.until_at
  union all
  select 'transfer-edit:'||e.transfer_id||':'||e.revision,'transfer_edit',e.edited_at,to_jsonb(t.receipt_no),
         concat_ws(' ← ',t.from_name,t.to_name),null::text,false
  from solar_private.stock_transfer_edits e join solar_private.stock_transfers t on t.id=e.transfer_id cross join bounds b
  where e.actor_id=uid and e.edited_at>=b.first_at and e.edited_at<b.until_at
  union all
  select 'transfer-cancel:'||t.id,'transfer_cancel',t.cancelled_at,to_jsonb(t.receipt_no),
         concat_ws(' ← ',t.from_name,t.to_name),null::text,false
  from solar_private.stock_transfers t cross join bounds b
  where t.status='cancelled' and t.cancelled_by=uid and t.cancelled_at>=b.first_at and t.cancelled_at<b.until_at
   and not exists(select 1 from declined d where d.source_type='transfer' and d.source_id=t.id::text)
  union all
  select 'declined:'||d.id,case when d.source_type='purchase' then 'purchase_declined' else 'transfer_declined' end,
         d.cancelled_at,to_jsonb(d.receipt_no),d.name,d.source_type,false
  from declined d
 ), installation_events as (
  -- Scheduled means a booking on the engineer's calendar; the invoice's
  -- creation time does not say when an assignment was made.
  select 'appointment:'||r.id as event_key,'installation_scheduled' as kind,
         (r.install_date+coalesce(r.install_time,time '00:00')) at time zone 'Asia/Baghdad' as at,
         to_jsonb(r.receipt_no) as receipt_no,r.warehouse_name,r.kind as receipt_kind,r.archived
  from receipts r where r.kind='system' and r.installer_id=uid and not r.archived and r.install_date is not null
   and (date_from is null or r.install_date>=date_from) and (date_to is null or r.install_date<=date_to)
  union all
  select event.kind||':'||r.id,event.kind,event.at,to_jsonb(r.receipt_no),r.warehouse_name,r.kind,r.archived
  from receipts r cross join bounds b
  cross join lateral (values
    ('installation_started',r.installation_started_at),
    ('installation_completed',r.installation_completed_at),
    ('installation_closed',r.installation_closed_at)
  ) event(kind,at)
  -- A seller can reassign a job while editing the invoice. A successful
  -- saved invoice gives the assignee at that stage; use the report signer
  -- for completion and the receipt's engineer for legacy unedited jobs.
  left join lateral (
   select q.payload->>'installerId' as engineer
   from solar_private.invoice_requests q
   where q.result->>'id'=r.id::text and q.payload->>'kind'='system'
    and q.payload->>'installerId' is not null and q.created_at<=event.at
   order by q.created_at desc,coalesce((q.payload->>'expectedRevision')::bigint,-1) desc,q.request_id desc limit 1
  ) assignment on true
  where r.kind='system' and event.at>=b.first_at and event.at<b.until_at
   and coalesce(case when event.kind='installation_completed' then nullif(r.report_author,'') end,
                assignment.engineer,r.installer_id::text)=uid::text
 ), events as (
  select * from warehouse_events union all select * from installation_events
 ), recent as (
  select * from events order by at desc,event_key desc limit 25
 )
 select jsonb_build_object(
  'warehouse',jsonb_build_object(
   'prepared',count(*) filter (where kind='warehouse_ready'),
   'preparedWholesale',count(*) filter (where kind='warehouse_ready' and receipt_kind='sale'),
   'preparedSystems',count(*) filter (where kind='warehouse_ready' and receipt_kind='system'),
   'edited',count(*) filter (where kind='warehouse_edit'),
   'reopened',count(*) filter (where kind='warehouse_reopen'),
   'transfersPrepared',count(*) filter (where kind='transfer_prepared'),
   'cancelled',count(*) filter (where kind='warehouse_cancel'),
   'transfersEdited',count(*) filter (where kind='transfer_edit'),
   'transfersCancelled',count(*) filter (where kind='transfer_cancel'),
   'inboundDeclined',count(*) filter (where kind in ('purchase_declined','transfer_declined'))),
  'installer',jsonb_build_object(
   'scheduled',count(*) filter (where kind='installation_scheduled'),
   'started',count(*) filter (where kind='installation_started'),
   'completed',count(*) filter (where kind='installation_completed'),
   'closed',count(*) filter (where kind='installation_closed')),
  'recent',coalesce((select jsonb_agg(jsonb_build_object(
   'id',event_key,'kind',kind,'at',at,'receiptNo',receipt_no,'warehouseName',warehouse_name,
   'archived',coalesce(archived,false),'label',case kind
    when 'warehouse_ready' then 'تجهيز وصل'
    when 'warehouse_edit' then 'تعديل مواد التجهيز'
    when 'warehouse_reopen' then 'إعادة فتح التجهيز'
    when 'warehouse_cancel' then 'إلغاء التجهيز والفاتورة'
    when 'transfer_edit' then 'تعديل مواد النقل'
    when 'transfer_cancel' then 'إلغاء النقل من المصدر'
    when 'purchase_declined' then 'رفض استلام مشتريات'
    when 'transfer_declined' then 'رفض استلام نقل'
    when 'transfer_prepared' then 'تجهيز نقل مخزني'
    when 'installation_scheduled' then 'موعد تنصيب'
    when 'installation_started' then 'بدء التنصيب'
    when 'installation_completed' then 'إنجاز التنصيب ورفع التقرير'
    when 'installation_closed' then 'إغلاق ملف التنصيب من الإدارة'
   end) order by at desc,event_key desc) from recent),'[]'::jsonb)
 ) from events
$$;
revoke all on function solar_private.user_activity_operations(uuid,date,date) from public,anon,authenticated;
