-- Replace any original SKU on a prepared sale or system invoice. Preserve
-- the existing ledger, warehouse permissions, locks and transaction IDs.
-- The historical table names are shared with stock replay and backups.
create or replace function solar_private.replacement_quantity(sale_id bigint,material bigint)
returns integer language sql stable set search_path='' as $$
 select greatest(0,
  floor(coalesce((select sum(i.qty) from public.transaction_items i
    where i.transaction_id=sale_id and i.product_id=material),0)) -
  coalesce((select sum(r.qty) from solar_private.battery_replacements r
    where r.invoice_id=sale_id and r.product_id=material and r.status<>'cancelled'),0)
 )::integer
$$;

-- One eligibility query for the grouped form and the previous per-line client.
-- Search only the caller's accessible receipts. A product category helps find
-- a model but is never a condition of eligibility. No price fields are read.
create function solar_private.replacement_candidates(p public.profiles,payload jsonb)
returns table(invoice_id bigint, kind text, receipt_no bigint, issued timestamptz,
 warehouse_id bigint, customer text, can_adjust boolean, product_id bigint,
 sold numeric, remaining numeric, original jsonb, matched boolean)
language plpgsql stable set search_path='' as $$
declare
 term text:=replace(left(payload->>'search',120),'#','');
 q text:=solar_private.customer_name_key(term);
 channel text:=coalesce(payload->>'kind','');
 allowed text[]:=array(select k from unnest(array['sale','system']) k where solar_private.replacement_sales_access(p,k));
 target bigint:=nullif(payload->>'invoiceId','')::bigint;
begin
 if channel<>'' and not channel=any(allowed) then
  raise exception 'نوع الفاتورة خارج صلاحياتك.' using errcode='42501';
 end if;
 return query
 with permitted as materialized (
  select t.id,t.kind,t.receipt_no,t.created_at,t.warehouse_id,t.party_name,
   case when p.is_admin or c.owner_id=p.id then c.phone end phone,
   coalesce(c.active and (p.is_admin or c.owner_id=p.id),false) chargeable
  from public.transactions t left join public.customers c on c.id=t.party_id
  where t.kind=any(allowed) and t.warehouse_status='ready'
   and (target is null or t.id=target) and (channel='' or t.kind=channel)
   and (p.is_admin or t.created_by=p.id or t.id in (
     select a.transaction_id from solar_private.customer_receipt_responsibility a where a.owner_id=p.id))
 ), consumed as (
  select r.invoice_id,r.product_id,sum(r.qty) units from solar_private.battery_replacements r
  where r.status<>'cancelled' and (target is null or r.invoice_id=target)
  group by r.invoice_id,r.product_id
 ), lines as (
  select i.transaction_id,i.product_id,floor(sum(i.qty))::numeric units,
   min(nullif(btrim(i.product_name),'')) saved_name,min(i.brand_name) saved_brand,
   min(nullif(btrim(i.category),'')) saved_category
  from permitted t join public.transaction_items i on i.transaction_id=t.id
  group by i.transaction_id,i.product_id
 ), eligible as materialized (
  select l.transaction_id,l.product_id,l.units sold,l.units-coalesce(u.units,0) remaining,
   coalesce(l.saved_name,m.name) model,l.saved_brand brand,m.code,coalesce(l.saved_category,m.category) category
  from lines l join public.products m on m.id=l.product_id
  left join consumed u on u.invoice_id=l.transaction_id and u.product_id=l.product_id
  where l.units>coalesce(u.units,0)
 ), models as materialized (
  -- Normalize aliases and Arabic/Latin model numbers once per distinct
  -- catalogue entry, never on an unfiltered request.
  select distinct e.product_id,e.model,e.brand,e.code,e.category from eligible e where q<>''
 ), matches as materialized (
  select d.* from models d where solar_private.material_search_rank(d.model,d.code,d.brand,d.category,term) is not null
 )
 select t.id,t.kind,t.receipt_no,t.created_at,t.warehouse_id,
  coalesce(nullif(btrim(t.party_name),''),'زبون نقدي'),t.chargeable,
  e.product_id,e.sold,e.remaining,
  jsonb_build_object('id',e.product_id,'code',e.code,'name',e.model,'brand',e.brand,'category',e.category),
  -- Only the receipt, customer and phone use substring matching. Model
  -- capacities use catalogue tokens so that 2KW cannot select 12KW.
  (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',t.receipt_no,t.party_name,t.phone)),q)>0
    or exists(select from matches m where m.product_id=e.product_id and m.model=e.model
     and m.brand is not distinct from e.brand and m.category is not distinct from e.category))
 from eligible e join permitted t on t.id=e.transaction_id;
end $$;
revoke all on function solar_private.replacement_candidates(public.profiles,jsonb) from public,anon,authenticated;

create or replace function solar_private.replacement_sales(p public.profiles,payload jsonb)
returns jsonb language sql stable set search_path='' as $$
 with eligible as materialized (
  select * from solar_private.replacement_candidates(p,payload)
 ), matched as materialized (
  select distinct e.invoice_id,e.kind,e.receipt_no,e.issued,e.warehouse_id,e.customer,e.can_adjust,
   e.receipt_no::text=solar_private.customer_name_key(replace(left(payload->>'search',120),'#','')) exact_number
  from eligible e where e.matched
 ), page as (
  select * from matched order by exact_number desc,issued desc,invoice_id desc
  limit 15 offset greatest(0,coalesce((payload->>'offset')::integer,0))
 )
 select jsonb_build_object('count',(select count(*) from matched),'rows',coalesce(jsonb_agg(jsonb_build_object(
   'invoiceId',a.invoice_id,'kind',a.kind,'receiptNo',a.receipt_no,'date',a.issued,'warehouseId',a.warehouse_id,
   'customer',a.customer,'canAdjust',a.can_adjust,
   -- Avoid sending two copies. Installed clients predating 4.6.3 read the older key.
   case when payload->>'format'='materials' then 'materials' else 'batteries' end,
   (select jsonb_agg(jsonb_build_object('sold',e.sold,'remaining',e.remaining,
    'coverage',solar_private.replacement_coverage(a.issued,t.warranty,e.product_id),
    'original',e.original,'matched',e.matched)
    order by e.matched desc,e.original->>'name',e.product_id) from eligible e where e.invoice_id=a.invoice_id)
  ) order by a.exact_number desc,a.issued desc,a.invoice_id desc),'[]'))
 from page a join public.transactions t on t.id=a.invoice_id
$$;

create or replace function solar_private.replacement_invoices(p public.profiles,payload jsonb)
returns jsonb language sql stable set search_path='' as $$
 with eligible as materialized (
  select e.*,e.receipt_no::text=solar_private.customer_name_key(replace(left(payload->>'search',120),'#','')) exact_number
  from solar_private.replacement_candidates(p,payload) e where e.matched
 ), page as (
  select * from eligible order by exact_number desc,issued desc,invoice_id desc,product_id
  limit 15 offset greatest(0,coalesce((payload->>'offset')::integer,0))
 )
 select jsonb_build_object('count',(select count(*) from eligible),'rows',coalesce(jsonb_agg(jsonb_build_object(
   'invoiceId',a.invoice_id,'kind',a.kind,'receiptNo',a.receipt_no,'date',a.issued,'warehouseId',a.warehouse_id,
   'customer',a.customer,'canAdjust',a.can_adjust,'sold',a.sold,'remaining',a.remaining,'original',a.original
  ) order by a.exact_number desc,a.issued desc,a.invoice_id desc,a.product_id),'[]'))
 from page a
$$;

-- Enforce the same entitlement after any later edit of a sale.
create or replace function solar_private.guard_replacement_links()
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
   having sum(r.qty)>coalesce((select sum(i.qty) from public.transaction_items i
     where i.transaction_id=old.transaction_id and i.product_id=old.product_id),0)) then
   raise exception 'لا يمكن خفض كمية المادة عن الكمية المرتبطة بطلبات الاستبدال.' using errcode='PT409';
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

-- Keep the validated stock, debt, permission and notification transitions
-- exactly as installed. Change only the product-specific Arabic messages.
do $messages$
declare
 fn regprocedure;
 old_sql text;
 revised text;
begin
 foreach fn in array array[
  'solar_private.replacement_create(public.profiles,jsonb)'::regprocedure,
  'solar_private.replacement_issue(public.profiles,jsonb)'::regprocedure,
  'solar_private.replacement_change(public.profiles,text,jsonb)'::regprocedure,
  'solar_private.replacement_post_difference(solar_private.battery_replacements,timestamptz)'::regprocedure,
  'solar_private.replacement_notify(solar_private.battery_replacements,text)'::regprocedure
 ] loop
  old_sql:=pg_get_functiondef(fn);
  revised:=replace(old_sql,'أدخل عدداً صحيحاً من البطاريات.','أدخل عدداً صحيحاً من القطع.');
  revised:=replace(revised,'عدد البطاريات بالفاتورة','كمية المادة في الفاتورة');
  revised:=replace(revised,'اختر بطارية واحدة على الأقل','اختر مادة واحدة على الأقل');
  revised:=replace(revised,'عدد البطاريات التي استلمتها','عدد القطع التي استلمتها');
  revised:=replace(revised,'استبدال بانتظار استلام البطارية','استبدال بانتظار استلام المواد الراجعة');
  revised:=replace(revised,'استلام البطاريات الراجعة','استلام المواد الراجعة');
  revised:=replace(revised,'للبطاريات الراجعة','للمواد الراجعة');
  revised:=replace(revised,'سُلّمت المادة البديلة بانتظار الإرجاع','تم تسليم البديل بانتظار استلام الراجع');
  revised:=replace(revised,' بطارية',' قطعة');
  if old_sql=revised or strpos(revised,'بطاري')>0 then
   raise exception 'Unexpected replacement function text in %',fn;
  end if;
  execute revised;
 end loop;
end $messages$;

-- Include both original and substitute categories in searches of open and
-- completed requests, including secondary lines of a mixed replacement.
create or replace function solar_private.replacement_list(p public.profiles,payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 q text:=solar_private.customer_name_key(replace(left(payload->>'search',120),'#',''));
 material_term text:=case when q<>'' then solar_private.material_search_key(q) else '' end;
 stage text:=coalesce(payload->>'status','open');
 location bigint:=nullif(payload->>'warehouseId','')::bigint;
 target bigint:=nullif(payload->>'id','')::bigint;
 skip integer:=greatest(0,coalesce((payload->>'offset')::integer,0));result jsonb;
begin
 if stage not in ('open','all','pending','awaiting','completed','cancelled') then
  raise exception 'اختر حالة الطلب.' using errcode='22023';
 end if;
 with visible as materialized(
  select h.* from solar_private.battery_replacements r
  cross join lateral solar_private.replacement_header(r) h
  where r.invoice_parent is null and (location is null or r.warehouse_id=location) and solar_private.replacement_visible(p,r)
   and (payload->'fallbackOnly' is distinct from 'true'::jsonb
     or (p.is_admin and solar_private.replacement_handler(p,r.warehouse_id)))
 ), matched as materialized(
  select r.* from visible r where (target is not null and r.id=target) or
   (target is null and (r.status=stage or stage='all' or (stage='open' and r.status in ('pending','awaiting')))
    and (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',r.id,r.receipt_no,r.customer_name,r.warehouse_name,
       r.original->>'name',r.original->>'brand',r.original->>'code',r.original->>'category',
       r.substitute->>'name',r.substitute->>'brand',r.substitute->>'category',r.substitute->>'code',
       r.original_serial,r.substitute_serial,r.requester_name,r.reason)),q)>0
       or (material_term<>'' and strpos(solar_private.material_search_key(concat_ws(' ',
         r.original->>'category',r.substitute->>'category')),material_term)>0)
       or exists(
      select from solar_private.battery_replacements l where l.invoice_parent=r.id
       and (strpos(solar_private.customer_name_key(concat_ws(' ',l.original->>'name',l.original->>'brand',l.original->>'code',l.original->>'category',
         l.substitute->>'name',l.substitute->>'brand',l.substitute->>'code',l.substitute->>'category',l.original_serial,l.substitute_serial)),q)>0
        or (material_term<>'' and strpos(solar_private.material_search_key(concat_ws(' ',
          l.original->>'category',l.substitute->>'category')),material_term)>0)))))
 ), page as (
  select r.id,r.requested_at from matched r order by r.requested_at desc,r.id desc limit 20 offset skip
 )
 select jsonb_build_object(
  'count',(select count(*) from matched),
  'pending',(select count(*) from visible where status='pending'),
  'pendingQty',(select coalesce(sum(qty),0) from visible where status='pending'),
  'awaiting',(select count(*) from visible where status='awaiting'),
  'waitingQty',(select coalesce(sum(qty-returned_qty),0) from visible where status='awaiting'),
  'rows',coalesce((select jsonb_agg(solar_private.replacement_bill_row(p,r) order by a.requested_at desc,a.id desc)
    from page a join visible r on r.id=a.id),'[]'))
 into result;
 return result;
end $$;
