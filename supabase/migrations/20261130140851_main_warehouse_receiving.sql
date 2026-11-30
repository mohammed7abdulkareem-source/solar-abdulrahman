-- Receiving authority is assigned to a profile UUID, independently of the
-- permissions for issuing sales or preparing stock at the same warehouse.
create table solar_private.inbound_managers (
 warehouse_id bigint primary key references solar_private.warehouses(id),
 manager_id uuid not null references public.profiles(id)
);
create index inbound_managers_user on solar_private.inbound_managers(manager_id);
create table solar_private.inbound_receipts (
 id uuid primary key default gen_random_uuid(),
 source_type text not null check(source_type in ('purchase','transfer')),
 source_id text not null,
 receipt_no text not null,
 warehouse_id bigint not null references solar_private.warehouses(id),
 issuer_id uuid not null references public.profiles(id),
 manager_id uuid references public.profiles(id),
 responsible_id uuid references public.profiles(id),
 status text not null check(status in ('pending','direct','accepted','cancelled')),
 items jsonb not null check(jsonb_typeof(items)='array'),
 confirmed_items jsonb,
 revision bigint not null default 1,
 created_at timestamptz not null default now(),
 accepted_at timestamptz,
 cancelled_at timestamptz,
 cancelled_by uuid references public.profiles(id),
 unique(source_type,source_id),
 check(status<>'pending' or manager_id is not null),
 check(status not in('direct','accepted') or (responsible_id is not null and accepted_at is not null))
);
create index inbound_receipts_pending on solar_private.inbound_receipts(warehouse_id,created_at,id) where status='pending';
create index inbound_receipts_issuer on solar_private.inbound_receipts(issuer_id);
create index inbound_receipts_manager on solar_private.inbound_receipts(manager_id) where manager_id is not null;
create index inbound_receipts_responsible on solar_private.inbound_receipts(responsible_id) where responsible_id is not null;
create index inbound_receipts_cancelled_by on solar_private.inbound_receipts(cancelled_by) where cancelled_by is not null;
alter table solar_private.inbound_managers enable row level security;
alter table solar_private.inbound_receipts enable row level security;
revoke all on solar_private.inbound_receipts,solar_private.inbound_managers from public,anon,authenticated,service_role;

create function solar_private.create_inbound_receipt(source_type text, source_id text, receipt_no text, warehouse_id bigint, issuer_id uuid, direct boolean, items jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare manager uuid; result uuid;
begin
 if warehouse_id is distinct from solar_private.primary_warehouse() then raise exception 'سند الاستلام خاص بالمخزن الرئيسي' using errcode='22023';end if;
 select m.manager_id into manager from solar_private.inbound_managers m join public.profiles p on p.id=m.manager_id
 where m.warehouse_id=create_inbound_receipt.warehouse_id and p.active and p.user_type='warehouse'
 and solar_private.warehouse_access_allowed(p.id,m.warehouse_id);
 if direct is not true and manager is null then raise exception 'عيّن مسؤول استلام فعالاً للمخزن الرئيسي قبل إرسال الوصل' using errcode='PT409';end if;
 insert into solar_private.inbound_receipts(source_type,source_id,receipt_no,warehouse_id,issuer_id,manager_id,responsible_id,status,items,accepted_at,confirmed_items)
 values(source_type,source_id,receipt_no,warehouse_id,issuer_id,manager,case when direct then issuer_id end,
  case when direct then 'direct' else 'pending' end,items,case when direct then now() end,case when direct and jsonb_array_length(items)>0 then items end)
 returning id into result;
 return result;
end$$;

create function solar_private.cancel_inbound_receipt(source_type text,source_id text) returns void
language sql security invoker set search_path='' as $$
 update solar_private.inbound_receipts r set status='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),revision=r.revision+1
 where r.source_type=$1 and r.source_id=$2 and r.status<>'cancelled'
$$;

create function solar_private.inbound_can_review(location bigint) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from solar_private.inbound_managers m join public.profiles p on p.id=m.manager_id
 where m.warehouse_id=location and m.manager_id=auth.uid() and p.active and p.user_type='warehouse' and solar_private.warehouse_access_allowed(p.id,location))
$$;
create function solar_private.inbound_receipt_json(r solar_private.inbound_receipts) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',r.id,'sourceType',r.source_type,'sourceId',r.source_id,'receiptNo',r.receipt_no,
 'warehouseId',r.warehouse_id,'warehouseName',w.name,'status',r.status,'revision',r.revision,'createdAt',r.created_at,'acceptedAt',r.accepted_at,
 'issuerId',r.issuer_id,'issuerName',issuer.display_name,'managerId',r.manager_id,'managerName',manager.display_name,
 'responsibleId',r.responsible_id,'responsibleName',responsible.display_name,'items',r.items,
 'canAccept',r.status='pending' and solar_private.inbound_can_review(r.warehouse_id))
 from solar_private.warehouses w join public.profiles issuer on issuer.id=r.issuer_id
 left join public.profiles manager on manager.id=r.manager_id left join public.profiles responsible on responsible.id=r.responsible_id where w.id=r.warehouse_id
$$;
create function solar_private.pending_inbound_purchase(invoice_id bigint) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select from solar_private.inbound_receipts r where r.source_type='purchase' and r.source_id=$1::text and r.status='pending')
$$;
create function solar_private.refresh_purchase_inbound(invoice_id bigint) returns void language plpgsql security invoker set search_path='' as $$
declare lines jsonb;
begin
 if not exists(select from solar_private.inbound_receipts r where r.source_type='purchase' and r.source_id=invoice_id::text and r.status<>'cancelled') then return;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',v.product_id,'name',v.name,'code',v.code,'qty',v.qty) order by v.product_id),'[]') into lines
 from (select i.product_id,coalesce(max(i.product_name),max(p.name)) name,max(p.code) code,sum(i.qty) qty
 from public.transaction_items i join public.products p on p.id=i.product_id where i.transaction_id=invoice_id group by i.product_id)v;
 update solar_private.inbound_receipts r set items=lines,revision=r.revision+1,
  confirmed_items=case when r.status='direct' and r.confirmed_items is null then lines else r.confirmed_items end
 where r.source_type='purchase' and r.source_id=invoice_id::text and r.status<>'cancelled' and r.items is distinct from lines;
end$$;

-- The financial entry and its purchase-cost basis are recorded as issued. Only
-- the physical warehouse delta is deferred. Orders, transfers, and search use
-- warehouse_stocks.qty, so outstanding receipts provide no saleable units.
create function solar_private.inbound_purchase_header() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('solar.reset_inventory',true)='true' then return null;end if;
 if tg_op='DELETE' then
  perform solar_private.cancel_inbound_receipt('purchase',old.id::text);
 elsif new.warehouse_id=solar_private.primary_warehouse() then
  perform solar_private.create_inbound_receipt('purchase',new.id::text,new.receipt_no::text,new.warehouse_id,new.created_by,
   coalesce(current_setting('solar.direct_inbound',true)='true',false),'[]');
 end if;
 return null;
end$$;
create trigger solar_inbound_purchase_open after insert on public.transactions for each row when (new.kind='purchase') execute function solar_private.inbound_purchase_header();
create trigger solar_inbound_purchase_cancel after delete on public.transactions for each row when (old.kind='purchase') execute function solar_private.inbound_purchase_header();

create function solar_private.inbound_purchase_refresh_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('solar.reset_inventory',true)='true' then return null;end if;
 if tg_op='DELETE' then perform solar_private.refresh_purchase_inbound(old.transaction_id);
 else perform solar_private.refresh_purchase_inbound(new.transaction_id);end if;
 return null;
end$$;
create constraint trigger solar_inbound_purchase_lines after insert or update or delete on public.transaction_items deferrable initially deferred
 for each row execute function solar_private.inbound_purchase_refresh_event();

create function solar_private.change_invoice_location_stock(t public.transactions,material bigint,delta numeric) returns void language plpgsql security invoker set search_path='' as $$
begin
 if t.kind='purchase' and t.warehouse_id=solar_private.primary_warehouse() then
  perform pg_advisory_xact_lock(7311,1);
  if solar_private.pending_inbound_purchase(t.id) then return;end if;
 end if;
 perform solar_private.change_warehouse_stock(t.warehouse_id,material,delta);
end$$;

do $patch$
declare d text;
begin
 d:=pg_get_functiondef('solar_private.inventory_items_post()'::regprocedure);
 if strpos(d,'solar_private.change_warehouse_stock(t.warehouse_id,')=0 then raise exception 'Review inventory item posting';end if;
 execute replace(d,'solar_private.change_warehouse_stock(t.warehouse_id,','solar_private.change_invoice_location_stock(t,');
 d:=pg_get_functiondef('solar_private.inventory_invoice_guard()'::regprocedure);
 if strpos(d,'solar_private.change_warehouse_stock(old.warehouse_id,')=0 then raise exception 'Review invoice stock reversal';end if;
 execute replace(d,'solar_private.change_warehouse_stock(old.warehouse_id,','solar_private.change_invoice_location_stock(old,');
 d:=pg_get_functiondef('solar_private.inventory_consistency()'::regprocedure);
 if strpos(d,' if actual<>expected then')=0 then raise exception 'Review warehouse balance reconciliation';end if;
 execute replace(d,' if actual<>expected then',$new$ select actual+coalesce(sum(i.qty),0) into actual from public.transaction_items i
 join solar_private.inbound_receipts r on r.source_type='purchase' and r.source_id=i.transaction_id::text and r.status='pending'
 where i.product_id=material;
 if actual<>expected then$new$);
end
$patch$;

create function solar_private.inbound_receipts_api(action text,receipt_id uuid,purchase_ids bigint[],expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='8s' as $$
declare actor public.profiles;r solar_private.inbound_receipts; line jsonb;rows jsonb;can_review boolean;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.user_type<>'installer';
 if actor.id is null then raise exception 'الحساب غير مخوّل للاستلام' using errcode='42501';end if;
 can_review:=solar_private.inbound_can_review(solar_private.primary_warehouse());
 if action='list' then
  select coalesce(jsonb_agg(solar_private.inbound_receipt_json(x) order by x.created_at,x.id),'[]') into rows
  from solar_private.inbound_receipts x where can_review and x.status='pending' and x.warehouse_id=solar_private.primary_warehouse();
  return jsonb_build_object('rows',rows,'canReview',can_review,'pendingCount',jsonb_array_length(rows));
 elsif action='purchases' then
  if cardinality(purchase_ids)>200 then raise exception 'عدد الوصولات كبير' using errcode='22023';end if;
  select coalesce(jsonb_agg(solar_private.inbound_receipt_json(x) order by x.id),'[]') into rows
  from solar_private.inbound_receipts x join public.transactions t on t.id=any(purchase_ids) and x.source_id=t.id::text and t.kind='purchase'
  where x.source_type='purchase' and actor.user_type<>'warehouse' and (actor.is_admin or solar_private.any_feature(actor.permissions,'purchase'))
   and solar_private.invoice_read_allowed(t.id) and solar_private.warehouse_access_allowed(actor.id,x.warehouse_id);
  return jsonb_build_object('rows',rows);
 elsif action='accept' then
  if not can_review then raise exception 'تأكيد الاستلام من صلاحية مسؤول المخزن الرئيسي فقط' using errcode='42501';end if;
  perform pg_advisory_xact_lock(7311,1);
  select * into r from solar_private.inbound_receipts x where x.id=receipt_id for update;
  if r.id is null or not solar_private.inbound_can_review(r.warehouse_id) then raise exception 'وصل الاستلام غير متاح' using errcode='42501';end if;
  if r.status='accepted' and r.responsible_id=actor.id then return jsonb_build_object('receipt',solar_private.inbound_receipt_json(r));end if;
  if r.status<>'pending' or expected_revision is distinct from r.revision then raise exception 'تغيّر وصل الاستلام. حدّث القائمة وراجع المواد قبل التأكيد.' using errcode='PT409';end if;
  if jsonb_array_length(r.items)=0 then raise exception 'الوصل لا يحتوي مواد للاستلام' using errcode='PT409';end if;
  if r.source_type='purchase' then
   for line in select value from jsonb_array_elements(r.items) order by (value->>'id')::bigint loop
    perform solar_private.change_warehouse_stock(r.warehouse_id,(line->>'id')::bigint,(line->>'qty')::numeric);
   end loop;
  else perform solar_private.accept_other_inbound(r.source_type,r.source_id);end if;
  update solar_private.inbound_receipts x set status='accepted',responsible_id=actor.id,accepted_at=now(),confirmed_items=r.items,revision=x.revision+1 where x.id=r.id returning * into r;
 elsif action='get' then
  select * into r from solar_private.inbound_receipts x where x.id=receipt_id;
  if r.id is null or not(solar_private.inbound_can_review(r.warehouse_id) or
   (solar_private.warehouse_access_allowed(actor.id,r.warehouse_id) and
    (r.source_type='transfer' and (r.issuer_id=actor.id or (actor.is_admin and actor.user_type<>'warehouse'))
    or r.source_type='purchase' and actor.user_type<>'warehouse' and (actor.is_admin or solar_private.any_feature(actor.permissions,'purchase'))
     and exists(select from public.transactions t where t.id::text=r.source_id and t.kind='purchase' and solar_private.invoice_read_allowed(t.id)))))
  then raise exception 'وصل الاستلام غير متاح' using errcode='42501';end if;
 else raise exception 'عملية استلام غير معروفة' using errcode='22023';end if;
 return jsonb_build_object('receipt',solar_private.inbound_receipt_json(r));
end$$;
create function public.solar_inbound_receipts(action text,receipt_id uuid default null,purchase_ids bigint[] default null,expected_revision bigint default null)
returns jsonb language sql security invoker set search_path='' as $$ select solar_private.inbound_receipts_api($1,$2,$3,$4) $$;

revoke all on function solar_private.create_inbound_receipt(text,text,text,bigint,uuid,boolean,jsonb),
 solar_private.cancel_inbound_receipt(text,text),solar_private.inbound_can_review(bigint),
 solar_private.inbound_receipt_json(solar_private.inbound_receipts),solar_private.pending_inbound_purchase(bigint),
 solar_private.refresh_purchase_inbound(bigint),solar_private.inbound_purchase_header(),solar_private.inbound_purchase_refresh_event(),
 solar_private.change_invoice_location_stock(public.transactions,bigint,numeric),
 solar_private.inbound_receipts_api(text,uuid,bigint[],bigint),public.solar_inbound_receipts(text,uuid,bigint[],bigint) from public,anon,authenticated,service_role;
grant execute on function public.solar_inbound_receipts(text,uuid,bigint[],bigint),solar_private.inbound_receipts_api(text,uuid,bigint[],bigint) to authenticated;

-- Keep existing priced-purchase, supplier and wallet permissions and their
-- idempotency checks. The mode is chosen solely on creation, inside the save
-- transaction. Cached/recovered responses show the current receiving state.
do $patch$
declare d text; prior_marker constant text:=' perform set_config(''solar.direct_preparation'',case';
 publish_marker constant text:=' if not cached and payload->>''kind''=''purchase''and payload->>''invoiceId''is null then';
 before_ctx constant text:=' perform set_config(''solar.direct_preparation'','''',true);';
 personal_marker constant text:='''warehouseName'',invoice_result->''warehouseName'');';
begin
 d:=pg_get_functiondef('solar_private.invoice_save(uuid,jsonb)'::regprocedure);
 if strpos(d,prior_marker)=0 or strpos(d,publish_marker)=0 or strpos(d,before_ctx)=0 or strpos(d,personal_marker)=0 then raise exception 'Review purchase save integration';end if;
 d:=replace(d, prior_marker,$new$ if payload ? 'directInbound' and (jsonb_typeof(payload->'directInbound') is distinct from 'boolean' or payload->>'kind' is distinct from 'purchase'
    or payload->>'invoiceId' is not null or location is distinct from solar_private.primary_warehouse()) then
  raise exception 'خيار الدخول المباشر خاص بوصل شراء جديد إلى المخزن الرئيسي' using errcode='22023';
 end if;
 perform set_config('solar.direct_inbound',case when payload->'directInbound'='true'::jsonb then 'true' else '' end,true);
$new$||prior_marker);
 d:=replace(d,before_ctx,before_ctx||E'\n perform set_config(''solar.direct_inbound'','''',true);');
 d:=replace(d,publish_marker,$new$ if payload->>'kind'='purchase' then
  if not cached then perform solar_private.refresh_purchase_inbound((invoice_result->>'id')::bigint);end if;
  invoice_result:=invoice_result||coalesce((select jsonb_build_object('inboundReceipt',solar_private.inbound_receipt_json(r)) from solar_private.inbound_receipts r
   where r.source_type='purchase' and r.source_id=invoice_result->>'id'),'{}'::jsonb);
 end if;
$new$||publish_marker);
 execute replace(d,personal_marker,$new$'warehouseName',invoice_result->'warehouseName') || (case when invoice_result ? 'inboundReceipt' then jsonb_build_object('inboundReceipt',invoice_result->'inboundReceipt') else '{}'::jsonb end);$new$);
 d:=pg_get_functiondef('solar_private.invoice_attempt_resolve(uuid,jsonb)'::regprocedure);
 if strpos(d,'''date'',t.created_at));')=0 then raise exception 'Review purchase recovery';end if;
 execute replace(d,'''date'',t.created_at));',$new$'date',t.created_at)||coalesce((select jsonb_build_object('inboundReceipt',solar_private.inbound_receipt_json(x)) from solar_private.inbound_receipts x where t.kind='purchase' and x.source_type='purchase' and x.source_id=t.id::text),'{}'::jsonb));$new$);

 d:=pg_get_functiondef('solar_private.purchase_correction_plan(jsonb,boolean)'::regprocedure);
 if strpos(d,'if coalesce(stock.qty,0)+new_qty-old_qty<0 then')=0 or strpos(d,'''availableAfter'',coalesce(stock.qty,0)+new_qty-old_qty')=0 then raise exception 'Review purchase correction quantities';end if;
 if strpos(d,' if not requires_correction then')=0 then raise exception 'Review standard purchase correction path';end if;
 d:=replace(d,' if not requires_correction then',$new$ if not deleting and t.warehouse_id=solar_private.primary_warehouse()
  and not exists(select from solar_private.inbound_receipts ir where ir.source_type='purchase' and ir.source_id=t.id::text and
   (ir.status='pending' or (ir.status='direct' and ir.issuer_id=actor.id)))
  and exists(select from jsonb_array_elements(new_items)n where (n->>'qty')::numeric >
   coalesce((select sum((o->>'qty')::numeric) from jsonb_array_elements(old_items)o where o->>'product_id'=n->>'id'),0)) then
  raise exception 'سجّل الكمية الإضافية بوصل دخول جديد إلى المخزن الرئيسي حتى تُعتمد مسؤولية استلامها' using errcode='PT409';
 end if;
 if not requires_correction then$new$);
 d:=replace(d,'if coalesce(stock.qty,0)+new_qty-old_qty<0 then','if not solar_private.pending_inbound_purchase(t.id) and coalesce(stock.qty,0)+new_qty-old_qty<0 then');
 execute replace(d,'''availableAfter'',coalesce(stock.qty,0)+new_qty-old_qty','''availableAfter'',coalesce(stock.qty,0)+case when solar_private.pending_inbound_purchase(t.id) then 0 else new_qty-old_qty end');
end
$patch$;

-- Legacy unpriced invoices can also have item rows written directly. New raw
-- primary purchases always start pending. Additional units on an already
-- posted legacy invoice must take the protected new-receipt route.
create function solar_private.guard_raw_inbound_increase() returns trigger language plpgsql security definer set search_path='' as $$
declare t public.transactions;
begin
 if tg_op='UPDATE' and new.transaction_id=old.transaction_id and new.product_id=old.product_id and new.qty<=old.qty then return new;end if;
 select * into t from public.transactions where id=new.transaction_id and kind='purchase';
 if t.id is not null and t.warehouse_id=solar_private.primary_warehouse() then
  perform pg_advisory_xact_lock(7311,1);
  if not solar_private.pending_inbound_purchase(t.id) then
   raise exception 'سجّل الكمية الإضافية بوصل دخول جديد إلى المخزن الرئيسي' using errcode='PT409';
  end if;
 end if;
 return new;
end$$;
create trigger solar_inbound_raw_increase before insert or update on public.transaction_items for each row
 when(current_user in('anon','authenticated')) execute function solar_private.guard_raw_inbound_increase();
revoke all on function solar_private.guard_raw_inbound_increase() from public,anon,authenticated,service_role;

-- Source preparation and destination acceptance are separate operations when the
-- destination is the main warehouse. Keep stock in its source reservation until
-- the destination accepts; both locations' available balances remain correct.
alter table solar_private.stock_transfers
 add column direct_inbound boolean not null default false,
 drop constraint stock_transfers_status_check,
 add constraint stock_transfers_status_check check(status in('pending','awaiting_receipt','posted','cancelled','reversed'));

create function solar_private.accept_other_inbound(source_type text,source_id text)
returns void language plpgsql security definer set search_path='' as $$
declare t solar_private.stock_transfers; entry record;
begin
 if source_type is distinct from 'transfer' then raise exception 'نوع وصل الاستلام غير مدعوم';end if;
 select * into strict t from solar_private.stock_transfers where id=source_id::uuid for update;
 if t.status<>'awaiting_receipt' or t.to_id<>solar_private.primary_warehouse() or t.direct_inbound then
  raise exception 'طلب النقل غير متاح للاستلام' using errcode='PT409';
 end if;
 perform 1 from public.products where id in(select (i->>'productId')::bigint from jsonb_array_elements(t.items) i) order by id for update;
 for entry in select (i->>'productId')::bigint as product_id,(i->>'qty')::numeric as qty from jsonb_array_elements(t.items) i order by 1 loop
  update solar_private.warehouse_stocks set reserved_qty=reserved_qty-entry.qty,revision=revision+1
   where warehouse_id=t.from_id and product_id=entry.product_id and reserved_qty>=entry.qty;
  if not found then raise exception 'حجز النقل لا يطابق مواد الوصل' using errcode='23514';end if;
  perform solar_private.change_warehouse_stock(t.to_id,entry.product_id,entry.qty);
  update public.products set costing_revision=costing_revision+1 where id=entry.product_id;
 end loop;
 update solar_private.stock_transfers set status='posted',revision=revision+1 where id=t.id;
 perform solar_private.stock_transfer_notice(t.actor_id,t.id,'stock_transfer_prepared');
end
$$;
revoke all on function solar_private.accept_other_inbound(text,text) from public,anon,authenticated,service_role;

do $patch$
declare definition text; change record;
begin
 definition:=pg_get_functiondef('solar_private.inventory_consistency()'::regprocedure);
 if strpos(definition,$find$where t.status='pending' and t.from_id=s.warehouse_id$find$)=0 then raise exception 'Review transfer reservation constraint';end if;
 execute replace(definition,$find$where t.status='pending' and t.from_id=s.warehouse_id$find$,$new$where t.status in('pending','awaiting_receipt') and t.from_id=s.warehouse_id$new$);

 definition:=pg_get_functiondef('solar_private.inventory(text,uuid,jsonb)'::regprocedure);
 for change in select * from (values
  ($find$if stage not in('','pending','posted','cancelled','reversed','resolved')$find$,
   $new$if stage not in('','pending','posted','cancelled','reversed','resolved','awaiting_receipt')$new$),
  ($find$stage='resolved' and status in('posted','cancelled','reversed')$find$,
   $new$stage='resolved' and status in('awaiting_receipt','posted','cancelled','reversed')$new$),
  ($find$'resolved',count(*) filter(where status in('posted','cancelled','reversed'))$find$,
   $new$'resolved',count(*) filter(where status in('awaiting_receipt','posted','cancelled','reversed')),
     'awaiting_receipt',count(*) filter(where status='awaiting_receipt')$new$),
  ($find$stock_transfers where status='pending' and(payload->>'id')$find$,
   $new$stock_transfers where status in('pending','awaiting_receipt') and(payload->>'id')$new$),
  ($find$insert into solar_private.stock_transfers(id,from_id,to_id,from_name,to_name,items,note,actor_id,actor_name,status)$find$,
   $new$if payload ? 'directInbound' and jsonb_typeof(payload->'directInbound') is distinct from 'boolean' then
   raise exception 'حدّد طريقة الدخول بصورة صحيحة' using errcode='22023';
  end if;
  if coalesce((payload->>'directInbound')::boolean,false) and destination<>solar_private.primary_warehouse() then
   raise exception 'الدخول المباشر يخص المخزن الرئيسي' using errcode='22023';
  end if;
  insert into solar_private.stock_transfers(id,from_id,to_id,from_name,to_name,items,note,actor_id,actor_name,status,direct_inbound)$new$),
  ($find$person.honorific),'pending') returning * into t;$find$,
   $new$person.honorific),'pending',coalesce((payload->>'directInbound')::boolean,false)) returning * into t;$new$),
  ($find$or t.actor_id=person.id) then raise exception 'إلغاء الطلب لصاحبه أو الإدارة'$find$,
   $new$or (t.actor_id=person.id and t.status='pending')) then raise exception 'إلغاء الطلب لصاحبه قبل التجهيز أو للإدارة'$new$),
  ($find$if(action in('prepare_transfer','cancel_transfer') and t.status<>'pending')$find$,
   $new$if(action='prepare_transfer' and t.status<>'pending') or(action='cancel_transfer' and t.status not in('pending','awaiting_receipt'))$new$),
  ($find$perform solar_private.stock_transfer_notice(t.actor_id,t.id,'stock_transfer_prepared');$find$,
   $new$if not(t.direct_inbound and exists(select from solar_private.inbound_managers m where m.warehouse_id=t.to_id and m.manager_id=t.actor_id)) then
    perform solar_private.stock_transfer_notice(t.actor_id,t.id,'stock_transfer_prepared');
   end if;$new$),
  ($find$  perform 1 from public.products where id in(select (value->>'productId')::bigint from jsonb_array_elements(t.items)) order by id for update;$find$,
   $new$  if action='prepare_transfer' and t.to_id=solar_private.primary_warehouse() then
   perform solar_private.create_inbound_receipt('transfer',t.id::text,t.receipt_no::text,t.to_id,t.actor_id,t.direct_inbound,
     (select jsonb_agg(jsonb_build_object('id',v->'productId','name',v->'name','code',v->'code','qty',v->'qty') order by ord)
      from jsonb_array_elements(t.items) with ordinality i(v,ord)));
   if not t.direct_inbound then
    update solar_private.stock_transfers set status='awaiting_receipt',revision=revision+1,prepared_at=now(),prepared_by=person.id,
     prepared_name=solar_private.user_name(person.display_name,person.username,person.honorific) where id=t.id returning * into t;
    result:=jsonb_build_object('id',t.id,'receiptNo',t.receipt_no,'status',t.status,'revision',t.revision);
    insert into solar_private.inventory_requests(id,actor_id,action,payload,result) values(request_id,person.id,action,payload,result);
    return result;
   end if;
  elsif action in('cancel_transfer','reverse_transfer') and t.to_id=solar_private.primary_warehouse()
   and exists(select 1 from solar_private.inbound_receipts r where r.source_type='transfer' and r.source_id=t.id::text) then
   perform solar_private.cancel_inbound_receipt('transfer',t.id::text);
  end if;
  perform 1 from public.products where id in(select (value->>'productId')::bigint from jsonb_array_elements(t.items)) order by id for update;$new$)
 ) as changes(old_text,new_text) loop
  if cardinality(string_to_array(definition,change.old_text))<>2 then raise exception 'Review transfer write path: %',left(change.old_text,50);end if;
  definition:=replace(definition,change.old_text,change.new_text);
 end loop;
 execute definition;

 definition:=pg_get_functiondef('solar_private.transfer_json(uuid)'::regprocedure);
 for change in select * from (values
  ($find$'canCancel',t.status='pending' and(p.is_admin and p.user_type<>'warehouse' or t.actor_id=p.id)$find$,
   $new$'canCancel',(t.status in('pending','awaiting_receipt') and p.is_admin and p.user_type<>'warehouse') or(t.status='pending' and t.actor_id=p.id)$new$),
  ($find$'preparedAt',t.prepared_at$find$,
   $new$'expectsMainReceipt',t.to_id=solar_private.primary_warehouse() and t.status='pending','directInbound',t.direct_inbound,'inbound',(select jsonb_build_object('status',r.status,'responsible',solar_private.user_name(u.display_name,u.username,u.honorific),'at',r.accepted_at)
   from solar_private.inbound_receipts r left join public.profiles u on u.id=r.responsible_id where r.source_type='transfer' and r.source_id=t.id::text),
 'preparedAt',t.prepared_at$new$)
 ) as changes(old_text,new_text) loop
  if cardinality(string_to_array(definition,change.old_text))<>2 then raise exception 'Review transfer receipt reader';end if;
  definition:=replace(definition,change.old_text,change.new_text);
 end loop;
 execute definition;
end $patch$;

-- Reconstruct physical receiving events before calculating running balances.
-- Existing receipts without an inbound record retain their original booking date.
CREATE OR REPLACE FUNCTION solar_private.inventory_movements(location bigint, product_filter bigint, customer_filter text, date_from date, date_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.user_type<>'installer' and(p.is_admin or p.user_type='warehouse' or p.permissions->>'stockMovement'='true' or p.permissions->>'warehouse'='true')) then raise exception 'غير مسموح' using errcode='42501';end if;
 if location is not null and not solar_private.warehouse_access_allowed(auth.uid(),location) then raise exception 'لا تملك صلاحية هذا المخزن' using errcode='42501';end if;
 with movements as(
  select 'line:'||i.id id,i.product_id,i.product_name,solar_private.current_product_brand(i.product_id,i.brand_name) brand_name,i.category,
   coalesce((inclusion.snapshot->>'addedAfterInvoiceId')::numeric + 0.5, t.id::numeric) movement_order,
   t.receipt_no,t.kind,t.party_name,
   coalesce(greatest((inclusion.snapshot->>'addedAt')::timestamptz,
            coalesce(inbound.accepted_at,inbound.created_at)),t.created_at) created_at,
   t.created_by movement_owner,
   case when t.kind='purchase' then i.qty else -i.qty end delta,t.warehouse_id,''::text note,
   inbound.status as inbound_mode,inbound.responsible_id as inbound_responsible
  from public.transaction_items i join public.transactions t on t.id=i.transaction_id
  left join solar_private.inbound_receipts inbound
    on t.kind='purchase' and inbound.source_type='purchase' and inbound.source_id=t.id::text
  left join lateral (
    select snapshot
    from jsonb_array_elements(t.purchase_stock) snapshot
    where t.kind = 'purchase'
      and snapshot ? 'addedByCorrection'
      and (snapshot->>'id')::bigint = i.product_id
    limit 1
  ) inclusion on true
  where t.kind in('purchase','sale','system')
    and (inbound.id is null or inbound.status in ('accepted','direct'))
  union all
  select 'adjustment:'||a.id,a.product_id,p.name,b.name,p.category,a.id,a.id,'stock_adjustment','',a.created_at,a.actor_id,a.actual_qty-a.old_qty,a.warehouse_id,a.note||' | السابق: '||a.old_qty||' | الفعلي: '||a.actual_qty,null::text,null::uuid from solar_private.stock_adjustments a join public.products p on p.id=a.product_id left join public.brands b on b.id=p.brand_id
  union all
  select 'transfer-source:'||t.id||':'||line.ordinality,(line.value->>'productId')::bigint,line.value->>'name',solar_private.current_product_brand((line.value->>'productId')::bigint,line.value->>'brand'),line.value->>'category',t.receipt_no,t.receipt_no,
   case when t.status in ('pending','awaiting_receipt') or (t.status='cancelled' and t.prepared_at is not null) then 'transfer_reserved' else 'transfer_out' end,t.to_name,t.created_at,t.actor_id,-(line.value->>'qty')::numeric,t.from_id,t.note,null::text,null::uuid
  from solar_private.stock_transfers t cross join lateral jsonb_array_elements(t.items) with ordinality line(value,ordinality)
  where solar_private.role_name()<>'warehouse' or solar_private.warehouse_access_allowed(auth.uid(),t.from_id)
  union all
  select 'transfer-destination:'||t.id||':'||line.ordinality,(line.value->>'productId')::bigint,line.value->>'name',solar_private.current_product_brand((line.value->>'productId')::bigint,line.value->>'brand'),line.value->>'category',t.receipt_no,t.receipt_no,'transfer_in',t.from_name,
   coalesce(inbound.accepted_at,t.prepared_at,t.created_at),t.actor_id,(line.value->>'qty')::numeric,t.to_id,t.note,
   case when inbound.id is not null then case when t.direct_inbound then 'direct' else 'accepted' end end,
   inbound.responsible_id
  from solar_private.stock_transfers t cross join lateral jsonb_array_elements(t.items) with ordinality line(value,ordinality)
  left join solar_private.inbound_receipts inbound
    on inbound.source_type='transfer' and inbound.source_id=t.id::text
  where t.status in('posted','reversed') and (
    solar_private.role_name()<>'warehouse' or solar_private.warehouse_access_allowed(auth.uid(),t.from_id)
    or (inbound.id is not null and exists(select from solar_private.inbound_managers m
       where m.warehouse_id=t.to_id and m.manager_id=auth.uid())))
  union all
  select 'transfer-cancelled:'||t.id||':'||line.ordinality,(line.value->>'productId')::bigint,line.value->>'name',solar_private.current_product_brand((line.value->>'productId')::bigint,line.value->>'brand'),line.value->>'category',t.receipt_no,t.receipt_no,'transfer_cancelled',t.to_name,t.cancelled_at,t.actor_id,(line.value->>'qty')::numeric,t.from_id,'إلغاء حجز: '||coalesce(t.cancellation_note,''),null::text,null::uuid
  from solar_private.stock_transfers t cross join lateral jsonb_array_elements(t.items) with ordinality line(value,ordinality)
  where t.status='cancelled' and(solar_private.role_name()<>'warehouse' or solar_private.warehouse_access_allowed(auth.uid(),t.from_id))
  union all
  select 'transfer-reversal:'||t.id||':'||d.direction||':'||line.ordinality,(line.value->>'productId')::bigint,line.value->>'name',solar_private.current_product_brand((line.value->>'productId')::bigint,line.value->>'brand'),line.value->>'category',t.receipt_no,t.receipt_no,case when d.direction=1 then 'transfer_return_in' else 'transfer_return_out' end,
   case when d.direction=1 then t.to_name else t.from_name end,t.reversed_at,t.actor_id,(line.value->>'qty')::numeric*d.direction,case when d.direction=1 then t.from_id else t.to_id end,'عكس نقل: '||t.note,null::text,null::uuid
  from solar_private.stock_transfers t cross join lateral jsonb_array_elements(t.items) with ordinality line(value,ordinality) cross join (values(1),(-1)) d(direction) where t.status='reversed' and(
    solar_private.role_name()<>'warehouse' or solar_private.warehouse_access_allowed(auth.uid(),t.from_id)
    or (d.direction=-1 and exists(select from solar_private.inbound_receipts inbound
       join solar_private.inbound_managers m on m.warehouse_id=t.to_id and m.manager_id=auth.uid()
       where inbound.source_type='transfer' and inbound.source_id=t.id::text)))
 ), balances as(
  select m.*,w.name warehouse_name,coalesce(s.qty,0)-sum(delta) over(partition by m.warehouse_id,m.product_id)+sum(delta) over(partition by m.warehouse_id,m.product_id order by m.created_at,m.movement_order,
      case when mod(m.movement_order,1) <> 0 then split_part(m.id,':',2)::bigint end,m.id rows unbounded preceding) balance
  from movements m join solar_private.warehouses w on w.id=m.warehouse_id left join solar_private.warehouse_stocks s on s.warehouse_id=m.warehouse_id and s.product_id=m.product_id
  where solar_private.warehouse_access_allowed(auth.uid(),m.warehouse_id) and(location is null or m.warehouse_id=location)
 ) select coalesce(jsonb_agg(jsonb_build_object('id',case when source.protected then 'restricted:'||md5(auth.uid()::text||':'||id) else id end,
    'productId',product_id,'name',product_name,'brand',brand_name,'category',category,
    'receiptNo',case when not source.protected then receipt_no end,'kind',kind,'party',case when source.protected then '' else party_name end,'date',created_at,'note',note,'inQty',greatest(delta,0),'outQty',greatest(-delta,0),'balance',balance,'warehouseId',warehouse_id,'warehouseName',warehouse_name)
    ||case when inbound_mode is not null and not source.protected then jsonb_build_object(
      'inboundMode',inbound_mode,'inboundResponsibleName',receiver.received_by_name)
      else '{}'::jsonb end order by created_at,movement_order,
      case when mod(movement_order,1) <> 0 then split_part(id,':',2)::bigint end,id),'[]') into result from balances
 cross join lateral (select case when balances.kind='purchase' and (select solar_private.role_name()) is distinct from 'admin' then
    exists(select 1 from public.transaction_items i join public.transactions t on t.id=i.transaction_id
     where i.id=substr(balances.id,6)::bigint and solar_private.supplier_admin_only(t.party_id,t.party_name))
    else false end as protected offset 0) source
 left join lateral (
   select solar_private.user_name(p.display_name,p.username,p.honorific) as received_by_name
   from public.profiles p where p.id=balances.inbound_responsible
 ) receiver on true
 where (solar_private.role_name() in('admin','warehouse') or movement_owner=auth.uid()) and(product_filter is null or product_id=product_filter)
 and(coalesce(customer_filter,'')='' or(kind in('sale','system') and strpos(lower(coalesce(party_name,'')),lower(customer_filter))>0))
 and(date_from is null or created_at>=(date_from::timestamp at time zone 'Asia/Baghdad')) and(date_to is null or created_at<((date_to+1)::timestamp at time zone 'Asia/Baghdad'));
 return result;
end$function$;

-- The detailed ledger can already render the invoice author and its executor.
-- Use the recorded receiver for inbound movements, including direct postings.
do $migration$
declare
 definition text:=pg_get_functiondef('solar_private.material_movement_report(jsonb)'::regprocedure);
 prior text:=$prior$'executedByName',case when ex.id is not null then solar_private.user_name(ex.display_name,ex.username,ex.honorific)end$prior$;
begin
 if strpos(definition,prior)=0 then raise exception 'Review movement executor before updating the receiving ledger'; end if;
 execute replace(definition,prior,$updated$'executedByName',coalesce(r.row_data->>'inboundResponsibleName',
    case when ex.id is not null then solar_private.user_name(ex.display_name,ex.username,ex.honorific)end)$updated$);
end;
$migration$;

-- The bell and the device push point to the same reviewable receipt. Reusing the
-- existing delivery queue preserves device ownership, retry and read tracking.
alter table public.solar_notifications add column inbound_receipt_id uuid
 references solar_private.inbound_receipts(id) on delete cascade;
create unique index solar_one_inbound_receipt_notice on public.solar_notifications(inbound_receipt_id)
 where inbound_receipt_id is not null;

do $migration$
declare prior text;
begin
 select pg_get_expr(conbin,conrelid) into prior from pg_constraint
 where conrelid='public.solar_notifications'::regclass and conname='solar_notifications_event_check';
 if prior is null then raise exception 'Missing notification event constraint'; end if;
 alter table public.solar_notifications drop constraint solar_notifications_event_check;
 execute 'alter table public.solar_notifications add constraint solar_notifications_event_check check (('
  ||prior||') or event=''inbound_receipt_pending'')';
end $migration$;
alter table public.solar_notifications add constraint solar_inbound_receipt_notice_target check (
 (event='inbound_receipt_pending')=(inbound_receipt_id is not null));

create function solar_private.inbound_notice_allowed(person uuid,receipt uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from solar_private.inbound_receipts r
   join solar_private.inbound_managers m on m.warehouse_id=r.warehouse_id and m.manager_id=r.manager_id
   join public.profiles p on p.id=m.manager_id and p.active and p.user_type='warehouse'
   where r.id=receipt and r.status='pending' and r.manager_id=person
     and r.warehouse_id=solar_private.primary_warehouse() and solar_private.warehouse_access_allowed(person,r.warehouse_id))
$$;
revoke all on function solar_private.inbound_notice_allowed(uuid,uuid) from public,anon,authenticated;
create function solar_private.own_inbound_notice(receipt uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select solar_private.inbound_notice_allowed(auth.uid(),receipt)
$$;
revoke all on function solar_private.own_inbound_notice(uuid) from public,anon;
grant execute on function solar_private.own_inbound_notice(uuid) to authenticated;
create policy solar_current_inbound_manager on public.solar_notifications as restrictive for all to authenticated
 using(inbound_receipt_id is null or solar_private.own_inbound_notice(inbound_receipt_id))
 with check(inbound_receipt_id is null or solar_private.own_inbound_notice(inbound_receipt_id));

-- Keep all other inbox and queued-push entitlements; the new event has its own
-- current assignment, source warehouse and pending-status gate above.
do $scope$
declare definition text; anchor text;
begin
 definition:=pg_get_functiondef('solar_private.notification_feature_allowed(public.profiles,text,text)'::regprocedure);
 anchor:='when notice_event in (''admin_message'',''test'') then true';
 if strpos(definition,anchor)=0 then raise exception 'Review notification feature permissions';end if;
 execute replace(definition,anchor,'when notice_event=''inbound_receipt_pending'' then true '||anchor);
 definition:=pg_get_functiondef('public.solar_push_claim()'::regprocedure);
 anchor:='join public.profiles p on p.id=n.user_id and p.active';
 if strpos(definition,anchor)=0 or strpos(definition,'''stockTransferId'',n.stock_transfer_id')=0 then
   raise exception 'Review current notification dispatch';
 end if;
 definition:=replace(definition,anchor,anchor||' and (n.inbound_receipt_id is null or solar_private.inbound_notice_allowed(n.user_id,n.inbound_receipt_id))');
 execute replace(definition,'''stockTransferId'',n.stock_transfer_id','''stockTransferId'',n.stock_transfer_id,''inboundReceiptId'',n.inbound_receipt_id');
end $scope$;

-- Existing purchase announcements describe posted arrivals. Publish those only
-- after real receipt; the main manager has a separate workflow and receives no
-- ordinary purchase notification for a direct entry.
do $purchase$
declare definition text:=pg_get_functiondef('solar_private.publish_purchase_notice(bigint,boolean)'::regprocedure);
 guard text:='if not exists(select 1 from public.transactions t where t.id=invoice_id';
 recipient text:='where solar_private.material_notice_recipient_allowed(p.id,''purchase_received'',source.warehouse_id)loop';
begin
 if strpos(definition,guard)=0 or strpos(definition,recipient)=0 then raise exception 'Review purchase arrival notifications';end if;
 definition:=replace(definition,guard,$inject$if exists(select from solar_private.inbound_receipts r where r.source_type='purchase'
  and r.source_id=invoice_id::text and r.status in ('pending','cancelled')) then return;end if;
 $inject$||guard);
 execute replace(definition,recipient,$recip$where solar_private.material_notice_recipient_allowed(p.id,'purchase_received',source.warehouse_id)
  and not exists(select from solar_private.inbound_receipts r join solar_private.inbound_managers m on m.warehouse_id=r.warehouse_id
   where r.source_type='purchase' and r.source_id=invoice_id::text and m.manager_id=p.id) loop$recip$);
end $purchase$;

-- Canonical invoice saves can add their lines after the header. Read the final
-- state at transaction end; idempotent retries do not generate another notice.
create function solar_private.sync_inbound_receipt_notice() returns trigger
language plpgsql security definer set search_path='' as $$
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
   case receipt.source_type when 'transfer' then 'وصل نقل #' else 'وصل شراء #' end||receipt.receipt_no||' بانتظار مراجعة المواد وتأكيد استلامها.',
   receipt.warehouse_id,receipt.id)
 on conflict(inbound_receipt_id) where inbound_receipt_id is not null do nothing returning id into notice_id;
 if notice_id is not null then
  insert into solar_private.push_deliveries(notification_id,endpoint)
   select notice_id,s.endpoint from public.solar_push_subscriptions s where s.user_id=receipt.manager_id;
  if found then perform solar_private.wake_push();end if;
 end if;
 return null;
end $$;
revoke all on function solar_private.sync_inbound_receipt_notice() from public,anon,authenticated;
create constraint trigger solar_inbound_receipt_notice after insert or update on solar_private.inbound_receipts
 deferrable initially deferred for each row execute function solar_private.sync_inbound_receipt_notice();
notify pgrst,'reload schema';

-- Resolve the designated manager once. Subsequent receiving authorization uses
-- the profile ID stored for the primary warehouse, including after a rename.
do $enroll_manager$
declare
  manager_ids uuid[];
  primary_warehouse bigint;
begin
  select array_agg(p.id) into manager_ids from public.profiles p
  where p.active and p.user_type='warehouse'
    and regexp_replace(translate(btrim(p.display_name),'أإآ','ااا'),'[[:space:]]+',' ','g')='احمد رزكار';
  if cardinality(manager_ids)>1 then
    raise exception 'تعذر تعيين مسؤول الاستلام لوجود أكثر من حساب باسم أحمد رزكار';
  end if;
  if cardinality(manager_ids)=1 then
    select id into strict primary_warehouse from solar_private.warehouses where is_primary and active;
    if not solar_private.warehouse_access_allowed(manager_ids[1],primary_warehouse) then
      raise exception 'حساب مسؤول الاستلام غير مخوّل للمخزن الرئيسي';
    end if;
    insert into solar_private.inbound_managers(warehouse_id,manager_id)
    values(primary_warehouse,manager_ids[1]);
  end if;
end;
$enroll_manager$;

-- Back up physical receiving records with their warehouse, and clear the
-- operational receipts when an administrator runs the existing full reset.
-- The primary manager assignment, like warehouse permissions, survives reset.
do $backup$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('solar_private.reset_snapshot()'::regprocedure);
  anchor := '''solar_private.stock_transfers'',';
  if strpos(definition,anchor)=0 then raise exception 'Review receiving backup'; end if;
  execute replace(definition,anchor,anchor||'''solar_private.inbound_managers'',''solar_private.inbound_receipts'',');
  definition := pg_get_functiondef('solar_private.lock_reset_tables()'::regprocedure);
  anchor := 'solar_private.stock_transfers,';
  if strpos(definition,anchor)=0 then raise exception 'Review receiving backup locks'; end if;
  execute replace(definition,anchor,anchor||'solar_private.inbound_managers,solar_private.inbound_receipts,');
  definition := pg_get_functiondef('public.solar_execute_reset(uuid,uuid,text)'::regprocedure);
  anchor := 'delete from solar_private.stock_transfers;';
  if strpos(definition,anchor)=0 then raise exception 'Review receiving reset'; end if;
  execute replace(definition,anchor,'delete from solar_private.inbound_receipts; '||anchor);
end;
$backup$;
