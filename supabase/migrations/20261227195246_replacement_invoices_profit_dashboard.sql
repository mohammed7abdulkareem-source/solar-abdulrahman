-- Extend the existing replacement workflow without rewriting any saved
-- invoice, stock quantity, payment, settlement or original price snapshot.
set local lock_timeout='5s';
select pg_advisory_xact_lock(7311,1);
do $migration$
declare f record;
begin
 for f in select * from (values
 ('solar_private.replacement_create(profiles, jsonb)'::regprocedure,'08d32cb3d54f160d5db126d64debf89b'),
 ('solar_private.replacement_change(profiles, text, jsonb)'::regprocedure,'a4c1089e933ad9c324765342514bb3a6'),
 ('solar_private.replacement_post_difference(solar_private.battery_replacements, timestamp with time zone)'::regprocedure,'8bf4154f3911884255f519695c1d7d28'),
 ('solar_private.replacement_notice_allowed(uuid, bigint, text)'::regprocedure,'bf7ac9000dd32dc0b1e42ccb2edb0c30'),
 ('solar_private.replacement_notify(solar_private.battery_replacements, text)'::regprocedure,'771891e23ecada01701c01f1848f6699'),
 ('solar_private.replacement_reassign()'::regprocedure,'9265c38938c405c18e944b9335a6da59'),
 ('solar_private.replacement_list(profiles, jsonb)'::regprocedure,'b16fb3a29c50853bc849376fe93d5ae0'),
 ('solar_private.replacement_month(profiles, jsonb)'::regprocedure,'69bdc07b1be5e3d3e5ba1582d26c010f'),
 ('solar_private.replacements(text, uuid, jsonb)'::regprocedure,'a161fe1ca546c52a8848f4ee0f5f9339'),
 ('solar_private.profit_balance(jsonb)'::regprocedure,'1e05e54e9b7d092156c5283983022681')
 ) expected(fn,signature) loop
  if (select md5(prosrc) from pg_proc where oid=f.fn) is distinct from f.signature then
   raise exception 'Review changed function % before applying the invoice update',f.fn;
  end if;
 end loop;
end $migration$;

-- One invoice, one customer entry and one task, with a separately auditable
-- inventory movement per material. Existing standalone rows remain unchanged.
alter table solar_private.battery_replacements
 add column invoice_parent bigint references solar_private.battery_replacements(id),
 add constraint replacement_line_parent check(invoice_parent is null or
     (invoice_parent<id and difference_iqd=0 and movement_id is null));
create index replacement_invoice_lines on solar_private.battery_replacements(invoice_parent,id)
 where invoice_parent is not null;

-- Only the product term is copied, never the warranty token, prices, customer
-- phone, maintenance notes, or warranties belonging to other products.
create function solar_private.replacement_coverage(issued timestamptz, policy jsonb, product bigint)
returns jsonb language sql stable set search_path='' as $$
 with entry as (
  select (issued at time zone 'Asia/Baghdad')::date starts,
   (item->>'duration')::integer duration,item->>'unit' unit
  from jsonb_array_elements(case when jsonb_typeof(policy->'items')='array' then policy->'items' else '[]' end) item
  where policy->'enabled'='true'::jsonb and item->>'id'=product::text
   and item->>'duration'~'^[1-9][0-9]{0,3}$' and item->>'unit' in ('days','months','years')
  limit 1
 )
 select jsonb_build_object('duration',duration,'unit',unit,'through',
  (starts+case unit when 'days' then make_interval(days=>duration)
   when 'months' then make_interval(months=>duration) else make_interval(years=>duration) end)::date-1)
 from entry
$$;

-- A physical return on the first line must not accidentally close the task.
create function solar_private.replacement_header(first_line solar_private.battery_replacements)
returns solar_private.battery_replacements language plpgsql stable set search_path='' as $$
declare header solar_private.battery_replacements:=first_line; rest record;
begin
 if first_line.invoice_parent is not null then raise exception 'اختر فاتورة الاستبدال الأصلية.' using errcode='PT409';end if;
 select sum(l.qty) units,sum(l.returned_qty) arrived,sum(l.revision) changes
  into rest from solar_private.battery_replacements l where l.invoice_parent=first_line.id;
 if rest.units is not null then
  header.qty:=header.qty+rest.units;
  header.returned_qty:=header.returned_qty+rest.arrived;
  header.revision:=header.revision+rest.changes;
  if header.dispatched_at is not null then
   header.status:=case when header.returned_qty=header.qty then 'completed' else 'awaiting' end;
  end if;
 end if;
 return header;
end $$;

-- Authorize the entire invoice through the same per-line operation used by
-- earlier versions. No client field may choose another line's sale or store.
create function solar_private.replacement_issue(p public.profiles, payload jsonb)
returns solar_private.battery_replacements language plpgsql set search_path='' as $$
declare entries jsonb:=coalesce(payload->'lines',jsonb_build_array(payload));
 first_line solar_private.battery_replacements; item solar_private.battery_replacements;
 line jsonb; prior_count integer; coverage jsonb; original_id bigint; details jsonb;
begin
 if jsonb_typeof(entries)<>'array' or jsonb_array_length(entries) not between 1 and 300 then
  raise exception 'اختر بطارية واحدة على الأقل، وحتى ٣٠٠ فقرة في الفاتورة.' using errcode='22023';
 end if;
 for line in select value from jsonb_array_elements(entries) loop
  if jsonb_typeof(line) is distinct from 'object' or (payload?'lines' and line ?| array['warehouseId','invoiceId','difference','invoice_parent']) then
   raise exception 'تخص جميع الفقرات فاتورة بيع ومخزناً واحداً. أدخل فرق السعر الإجمالي فقط.' using errcode='22023';
  end if;
  original_id:=(line->>'productId')::bigint;
  -- Allow separate serials or substitutes for one original SKU.
  select coalesce(sum(r.qty),0) into prior_count from solar_private.battery_replacements r
   where (r.id=first_line.id or r.invoice_parent=first_line.id) and r.product_id=original_id;
  details:=jsonb_build_object('invoiceId',payload->'invoiceId','warehouseId',payload->'warehouseId',
   'productId',original_id,'expectedRemaining',(line->>'expectedRemaining')::int-prior_count,
   'qty',line->'qty','substituteId',line->'substituteId','serial',line->>'serial','reason',payload->'reason',
   'difference',case when first_line.id is null then payload->'difference' else '0'::jsonb end);
  item:=solar_private.replacement_create(p,details);
  select solar_private.replacement_coverage(t.created_at,t.warranty,item.product_id)
   into coverage from public.transactions t where t.id=item.invoice_id;
  if line?'coverage' and line->'coverage' is distinct from coalesce(coverage,'null'::jsonb) then
   raise exception 'تغيّرت بيانات الضمان. أعد اختيار الفاتورة وراجع المدة.' using errcode='PT409';
  end if;
  update solar_private.battery_replacements set invoice_parent=first_line.id,
   original=original||jsonb_build_object('coverage',coverage),
   requested_at=coalesce(first_line.requested_at,requested_at)
   where id=item.id returning * into item;
  if first_line.id is null then first_line:=item;end if;
 end loop;
 -- Shared limits across lines. Dispatch rechecks stock under the write lock.
 if exists(select l.substitute_id from solar_private.battery_replacements l
   left join solar_private.warehouse_stocks s on s.warehouse_id=l.warehouse_id and s.product_id=l.substitute_id
   where l.id=first_line.id or l.invoice_parent=first_line.id
   group by l.substitute_id having sum(l.qty)>coalesce(max(s.qty),0)) then
  raise exception 'مجموع الكميات المطلوبة من البديل يتجاوز رصيد المخزن.' using errcode='PT409';
 end if;
 return solar_private.replacement_header(first_line);
end $$;

create function solar_private.replacement_process(p public.profiles, operation text, payload jsonb)
returns solar_private.battery_replacements language plpgsql set search_path='' as $$
declare first_line solar_private.battery_replacements; header solar_private.battery_replacements;
 item solar_private.battery_replacements; change jsonb; entries jsonb:=payload->'lines'; line_count int;
 processed int:=0; moment timestamptz:=clock_timestamp();
begin
 select * into first_line from solar_private.battery_replacements where id=(payload->>'id')::bigint and invoice_parent is null for update;
 if first_line.id is null or not solar_private.replacement_visible(p,first_line) then
  raise exception 'فاتورة الاستبدال غير متاحة ضمن صلاحياتك.' using errcode='42501';
 end if;
 if not solar_private.replacement_handler(p,first_line.warehouse_id) and not
  (operation='cancel' and (first_line.requested_by=p.id or (p.is_admin and p.user_type<>'warehouse'))) then
  raise exception 'التجهيز والاستلام لمسؤول المخزن أو للإدارة عند غياب المسؤول.' using errcode='42501';
 end if;
 header:=solar_private.replacement_header(first_line);
 if header.revision is distinct from (payload->>'revision')::int then
  raise exception 'تغيّرت الفاتورة. حدّث البيانات قبل المتابعة.' using errcode='PT409';
 end if;
 select 1+count(*) into line_count from solar_private.battery_replacements where invoice_parent=first_line.id;
 if line_count=1 and entries is null then entries:=jsonb_build_array(payload); end if;
 if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries)<>line_count then
  raise exception 'راجع جميع فقرات فاتورة الاستبدال قبل تأكيد العملية.' using errcode='PT409';
 end if;
 for item in select * from solar_private.battery_replacements where id=first_line.id or invoice_parent=first_line.id order by id for update loop
  select value into change from jsonb_array_elements(entries) where value->>'id'=item.id::text;
  if change is null then raise exception 'لم تكتمل فقرات الفاتورة.' using errcode='PT409';end if;
  if operation='receive' and change->>'qty'='0' then continue;end if;
  item:=solar_private.replacement_change(p,operation,jsonb_build_object('id',item.id,'revision',item.revision,
   'qty',change->'qty','serial',change->>'serial','note',payload->>'note','moment',moment));
  processed:=processed+1;
  if item.id=first_line.id then first_line:=item;end if;
 end loop;
 if processed=0 then raise exception 'أدخل الكميات المستلمة فعلياً.' using errcode='22023';end if;
 return solar_private.replacement_header(first_line);
end $$;

-- Project operational details without exposing customer balances to warehouse staff.
create function solar_private.replacement_bill_row(p public.profiles, header solar_private.battery_replacements)
returns jsonb language sql stable set search_path='' as $$
 with entries as materialized (
  select l.*,coalesce(l.original->'coverage',solar_private.replacement_coverage(t.created_at,t.warranty,l.product_id)) coverage,
   sum(l.qty) over(partition by l.substitute_id) needed,coalesce(s.qty,0) stock
  from solar_private.battery_replacements l
  left join public.transactions t on t.id=l.invoice_id and not(l.original?'coverage')
  left join solar_private.warehouse_stocks s on header.status='pending' and s.warehouse_id=l.warehouse_id and s.product_id=l.substitute_id
  where l.id=header.id or l.invoice_parent=header.id
 )
 select solar_private.replacement_row(p,header)||jsonb_build_object(
  'lines',(select jsonb_agg(jsonb_build_object(
    'id',e.id,'qty',e.qty,'returned',e.returned_qty,'original',e.original,'substitute',e.substitute,
    'originalSerial',e.original_serial,'substituteSerial',e.substitute_serial,'coverage',e.coverage,
    'available',case when header.status='pending' then e.stock end,'required',e.needed) order by e.id) from entries e),
  'canDispatch',header.status='pending' and not exists(select from entries e where e.stock<e.needed),
  'returns',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'by',b.receiver_name,'at',b.received_at,
    'qty',b.qty,'note',b.note,'lineId',e.id,'product',e.original->>'name')
    order by b.received_at,b.id) from entries e join solar_private.battery_returns b on b.replacement_id=e.id),'[]'))
$$;

-- Group eligible products of a sale in one search result. Matching one model
-- still returns all the eligible batteries on that receipt.
create function solar_private.replacement_sales(p public.profiles, payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare q text:=solar_private.customer_name_key(replace(left(payload->>'search',120),'#',''));
 channel text:=coalesce(payload->>'kind','');
 allowed text[]:=array(select k from unnest(array['sale','system']) k where solar_private.replacement_sales_access(p,k));
 target bigint:=nullif(payload->>'invoiceId','')::bigint;
 skip integer:=greatest(0,coalesce((payload->>'offset')::integer,0)); result jsonb;
begin
 if channel<>'' and not channel=any(allowed) then raise exception 'نوع الفاتورة خارج صلاحياتك.' using errcode='42501';end if;
 with permitted as materialized(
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
  where r.status<>'cancelled' and (target is null or r.invoice_id=target) group by r.invoice_id,r.product_id
 ), lines as materialized (
  select l.transaction_id,l.product_id,l.product_name,l.brand_name,l.qty,m.code,m.name,
   coalesce(nullif(btrim(l.category),''),m.category) category
  from permitted t join public.transaction_items l on l.transaction_id=t.id
  join public.products m on m.id=l.product_id
 ), categories as materialized (select distinct category from lines),
 batteries as (
  select l.transaction_id,l.product_id,floor(sum(l.qty)) sold,
   coalesce(min(nullif(l.product_name,'')),min(l.name)) saved_name,min(l.brand_name) saved_brand,min(l.code) code
  from lines l where l.category in (select category from categories where solar_private.replacement_battery(category,null))
  group by l.transaction_id,l.product_id
 ), eligible as materialized(
  select i.*,i.sold-coalesce(used.units,0) remaining from batteries i
  left join consumed used on used.invoice_id=i.transaction_id and used.product_id=i.product_id
  where i.sold>coalesce(used.units,0)
 ), matched as materialized (
  select t.* from permitted t where exists(select 1 from eligible b where b.transaction_id=t.id
    and (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',t.receipt_no,t.party_name,t.phone,b.saved_name,b.saved_brand,b.code)),q)>0))
 ), page as (
  select * from matched order by (receipt_no::text=q) desc,created_at desc,id desc limit 15 offset skip
 )
 select jsonb_build_object('count',(select count(*) from matched),'rows',coalesce(jsonb_agg(jsonb_build_object(
  'invoiceId',a.id,'kind',a.kind,'receiptNo',a.receipt_no,'date',a.created_at,'warehouseId',a.warehouse_id,
  'customer',coalesce(nullif(btrim(a.party_name),''),'زبون نقدي'),'canAdjust',a.chargeable,
  'batteries',(select jsonb_agg(jsonb_build_object('sold',b.sold,'remaining',b.remaining,
     'coverage',solar_private.replacement_coverage(a.created_at,t.warranty,b.product_id),
     'original',jsonb_build_object('id',b.product_id,'code',b.code,'name',b.saved_name,'brand',b.saved_brand)
    ) order by b.saved_name,b.product_id) from eligible b where b.transaction_id=a.id)
 ) order by (a.receipt_no::text=q) desc,a.created_at desc,a.id desc),'[]')) into result from page a join public.transactions t on t.id=a.id;
 return result;
end $$;

revoke all on function solar_private.replacement_coverage(timestamptz,jsonb,bigint),
 solar_private.replacement_header(solar_private.battery_replacements),
 solar_private.replacement_bill_row(public.profiles,solar_private.battery_replacements),
 solar_private.replacement_issue(public.profiles,jsonb), solar_private.replacement_process(public.profiles,text,jsonb),
 solar_private.replacement_sales(public.profiles,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION solar_private.replacement_create(p profiles, payload jsonb)
 RETURNS solar_private.battery_replacements
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 return r;
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_change(p profiles, action text, payload jsonb)
 RETURNS solar_private.battery_replacements
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 moment:=(payload->>'moment')::timestamptz;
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
 return r;
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_post_difference(r solar_private.battery_replacements, posted_at timestamp with time zone)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  case when exists(select from solar_private.battery_replacements l where l.invoice_parent=r.id)
    then 'فاتورة استبدال · '||(solar_private.replacement_header(r)).qty||' بطارية'
    else (r.original->>'name')||' ← '||(r.substitute->>'name')||' × '||r.qty end,posted_at);
 return entry_id;
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_notice_allowed(recipient uuid, request_no bigint, notice_event text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select from solar_private.battery_replacements r join public.profiles p on p.id=recipient
  where r.id=request_no and solar_private.replacement_visible(p,r) and
  case notice_event
   when 'replacement_pending' then r.status='pending' and solar_private.replacement_handler(p,r.warehouse_id)
   when 'replacement_waiting' then (r.status='awaiting' or exists(select from solar_private.battery_replacements l where l.invoice_parent=r.id and l.status='awaiting')) and solar_private.replacement_handler(p,r.warehouse_id)
   when 'replacement_cancelled' then r.status='cancelled' and (p.id=r.requested_by or solar_private.replacement_handler(p,r.warehouse_id))
   else p.id=r.requested_by end)
$function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_notify(r solar_private.battery_replacements, notice_event text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare u record; nid uuid; heading text; detail text; sent boolean:=false;
begin
 heading:=case notice_event
  when 'replacement_pending' then 'طلب استبدال بانتظار التجهيز'
  when 'replacement_waiting' then 'استبدال بانتظار استلام البطارية'
  when 'replacement_dispatched' then 'سُلّمت المادة البديلة بانتظار الإرجاع'
  when 'replacement_received' then case when r.status='completed' then 'اكتمل استلام البطاريات الراجعة' else 'استلام جزئي للبطاريات الراجعة' end
  when 'replacement_cancelled' then 'أُلغي طلب الاستبدال' end;
 detail:='استبدال #'||r.id||' · '||r.warehouse_name||' · '||
   case when exists(select from solar_private.battery_replacements b where b.invoice_parent=r.id)
     then 'فاتورة متعددة · '||r.qty||' بطارية'||
       case when r.dispatched_at is not null then ' · المستلم '||r.returned_qty else '' end
    when notice_event in ('replacement_received','replacement_waiting') then (r.original->>'name')||' · المستلم '||r.returned_qty||' من '||r.qty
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
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_reassign()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r solar_private.battery_replacements;
begin
 if tg_table_name='profiles' and tg_op='UPDATE' then
  if (new.active,new.user_type,new.is_admin) is not distinct from (old.active,old.user_type,old.is_admin) then return null;end if;
 end if;
 if not exists(select from solar_private.battery_replacements where status in('pending','awaiting')) then return null;end if;
 perform pg_advisory_xact_lock(7311,1);
 delete from public.solar_notifications n where n.event in ('replacement_pending','replacement_waiting')
  and not solar_private.replacement_notice_allowed(n.user_id,n.replacement_id,n.event);
 for r in select h.* from solar_private.battery_replacements b
  cross join lateral solar_private.replacement_header(b) h
  where b.invoice_parent is null and h.status in('pending','awaiting') loop
  perform solar_private.replacement_notify(r,case when r.status='pending' then 'replacement_pending' else 'replacement_waiting' end);
 end loop;
 return null;
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_list(p profiles, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
  select h.* from solar_private.battery_replacements r
  cross join lateral solar_private.replacement_header(r) h
  where r.invoice_parent is null and (location is null or r.warehouse_id=location) and solar_private.replacement_visible(p,r)
   and (payload->'fallbackOnly' is distinct from 'true'::jsonb
     or (p.is_admin and solar_private.replacement_handler(p,r.warehouse_id)))
 ), matched as materialized(
  select r.* from visible r where (target is not null and r.id=target) or
   (target is null and (r.status=stage or stage='all' or (stage='open' and r.status in ('pending','awaiting')))
    and (q='' or strpos(solar_private.customer_name_key(concat_ws(' ',r.id,r.receipt_no,r.customer_name,r.warehouse_name,
       r.original->>'name',r.original->>'brand',r.original->>'code',r.substitute->>'name',r.substitute->>'code',
       r.original_serial,r.substitute_serial,r.requester_name,r.reason)),q)>0 or exists(
      select from solar_private.battery_replacements l where l.invoice_parent=r.id
       and strpos(solar_private.customer_name_key(concat_ws(' ',l.original->>'name',l.original->>'brand',l.original->>'code',
         l.substitute->>'name',l.substitute->>'brand',l.substitute->>'code',l.original_serial,l.substitute_serial)),q)>0)))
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
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacement_month(p profiles, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
  'requested',(select count(*) from permitted where invoice_parent is null and requested_at>=starts),
  'cancelled',(select count(*) from permitted where invoice_parent is null and cancelled_at>=starts and cancelled_at<ends),
  'dispatchedRequests',(select count(*) from outbound where invoice_parent is null),
  'dispatched',(select coalesce(sum(qty),0) from outbound),
  'sale',(select coalesce(sum(qty),0) from outbound where invoice_kind='sale'),
  'system',(select coalesce(sum(qty),0) from outbound where invoice_kind='system'),
  'received',(select coalesce(sum(qty),0) from received where received_at>=starts),
  'opening',(select coalesce(sum(qty),0) from permitted where dispatched_at<starts)-
    (select coalesce(sum(qty),0) from received where received_at<starts),
  'waiting',(select coalesce(sum(qty),0) from permitted where dispatched_at<ends)-
    (select coalesce(sum(qty),0) from received),
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',coalesce(r.invoice_parent,e.id),'lineId',r.id,'event',e.event,'date',e.at_time,
    'actor',e.actor,'qty',e.qty,'kind',r.invoice_kind,'receiptNo',r.receipt_no,'customer',r.customer_name,
    'warehouse',r.warehouse_name,'requester',r.requester_name,'requesterId',r.requested_by,
    'reason',r.reason,'original',r.original,'substitute',r.substitute)
    ||case when p.user_type<>'warehouse' and e.event='dispatch' and r.invoice_parent is null then jsonb_build_object('difference',r.difference_iqd) else '{}'::jsonb end
    order by e.at_time desc,e.event_id desc,e.id desc)
    from events e join permitted r on r.id=e.id),'[]'))
   ||case when p.user_type='warehouse' then '{}'::jsonb else jsonb_build_object(
    'charged',(select coalesce(sum(difference_iqd),0) from outbound where difference_iqd>0),
    'credited',(select coalesce(-sum(difference_iqd),0) from outbound where difference_iqd<0)) end
 into result;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION solar_private.replacements(action text, request_id uuid, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare
 p public.profiles; r solar_private.battery_replacements; prior solar_private.inventory_requests;
 location bigint:=nullif(payload->>'warehouseId','')::bigint; channels text[]; result jsonb;
 writing boolean:=action in ('create','cancel','dispatch','receive');
begin
 if auth.uid() is null then raise exception 'سجّل الدخول للمتابعة.' using errcode='42501';end if;
 if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>240000 or (writing and request_id is null) then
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
  if action='create' then
   r:=solar_private.replacement_issue(p,payload);
   perform solar_private.replacement_notify(r,'replacement_pending');
  else
   r:=solar_private.replacement_process(p,action,payload);
   delete from public.solar_notifications where replacement_id=r.id and event in('replacement_pending','replacement_waiting');
   perform solar_private.replacement_notify(r,case action when 'dispatch' then 'replacement_dispatched'
    when 'receive' then 'replacement_received' else 'replacement_cancelled' end);
   if r.status='awaiting' then perform solar_private.replacement_notify(r,'replacement_waiting');end if;
  end if;
  result:=jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision,'returned',r.returned_qty,'qty',r.qty);
  insert into solar_private.inventory_requests(id,actor_id,action,payload,result) values(request_id,p.id,'replacement_'||action,payload,result);
  return result;
 end if;
 if action='list' then result:=solar_private.replacement_list(p,payload);
 elsif action='report' then result:=solar_private.replacement_month(p,payload);
 elsif action='queue' then
  return (select jsonb_build_object('pending',count(distinct coalesce(b.invoice_parent,b.id)) filter(where b.status='pending'),
    'awaiting',count(distinct coalesce(b.invoice_parent,b.id)) filter(where b.status='awaiting')) from solar_private.battery_replacements b
    where b.status in ('pending','awaiting') and solar_private.replacement_handler(p,b.warehouse_id));
 elsif action='sales' and cardinality(channels)>0 then
  result:=solar_private.replacement_sales(p,payload);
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
end $function$;

create or replace view solar_private.replacement_movements with (security_invoker=true) as
 SELECT 'replacement-out:'::text || r.id AS id,
    coalesce(r.invoice_parent,r.id) AS request_no,
    r.invoice_id,
    r.substitute_id AS product_id,
    r.dispatched_at AS occurred_at,
    - r.qty::numeric AS delta,
    'replacement_out'::text AS kind,
    r.dispatched_by AS actor_id,
    r.warehouse_id,
    r.requested_by,
    r.dispatched_by,
    r.dispatched_at,
    r.customer_name,
    (((r.reason || ' · '::text) ||
        CASE r.invoice_kind
            WHEN 'system'::text THEN 'منظومة'::text
            ELSE 'جملة'::text
        END) || ' #'::text) || r.receipt_no AS note
   FROM solar_private.battery_replacements r
  WHERE r.dispatched_at IS NOT NULL
UNION ALL
 SELECT 'replacement-in:'::text || a.id AS id,
    coalesce(r.invoice_parent,r.id) AS request_no,
    r.invoice_id,
    r.product_id,
    a.received_at AS occurred_at,
    a.qty::numeric AS delta,
    'replacement_in'::text AS kind,
    a.received_by AS actor_id,
    r.warehouse_id,
    r.requested_by,
    r.dispatched_by,
    r.dispatched_at,
    r.customer_name,
    (((r.reason || ' · '::text) ||
        CASE r.invoice_kind
            WHEN 'system'::text THEN 'منظومة'::text
            ELSE 'جملة'::text
        END) || ' #'::text) || r.receipt_no AS note
   FROM solar_private.battery_returns a
     JOIN solar_private.battery_replacements r ON r.id = a.replacement_id;

CREATE OR REPLACE FUNCTION solar_private.profit_balance(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor public.profiles;uid uuid;all_owners boolean;date_from date;date_to date;sale_type text;result jsonb;
 cutoff timestamptz; cutoff_kind text; covered_through date;
begin
 select * into actor from public.profiles where id=auth.uid() and active;
 if actor.id is null or actor.user_type in('installer','warehouse') or
  not(actor.is_admin or coalesce(actor.permissions->>'profit','false')='true' or coalesce(actor.permissions->>'profitSettlement','false')='true') then
  raise exception 'لا تملك صلاحية الأرباح' using errcode='42501';
 end if;
 if jsonb_typeof(payload) is distinct from 'object' then raise exception 'طلب غير صحيح';end if;
 all_owners:=coalesce(payload->>'ownerId','')='all';
 if all_owners and not actor.is_admin then raise exception 'يمكنك مشاهدة أرباحك فقط' using errcode='42501';end if;
 uid:=case when all_owners then null else coalesce(nullif(payload->>'ownerId','')::uuid,actor.id) end;
 if not actor.is_admin and uid<>actor.id then raise exception 'يمكنك مشاهدة أرباحك فقط' using errcode='42501';end if;
 if not all_owners and not exists(select 1 from public.profiles where id=uid and (user_type not in('installer','warehouse') or (actor.is_admin and solar_private.has_profit_history(id)))) then raise exception 'المستخدم غير موجود';end if;
 date_from:=nullif(payload->>'from','')::date;
 date_to:=coalesce(nullif(payload->>'to','')::date,(now() at time zone 'Asia/Baghdad')::date);
 sale_type:=coalesce(payload->>'type','all');
 if date_from>date_to or date_to>(now() at time zone 'Asia/Baghdad')::date or sale_type not in('all','sale','system') then raise exception 'تصفية أرباح غير صحيحة';end if;
 with owners as materialized(
  select id,solar_private.user_name(display_name,username,honorific) as owner_name from public.profiles where (all_owners or id=uid) and (user_type not in('installer','warehouse') or (actor.is_admin and solar_private.has_profit_history(id)))
 ), sources as materialized(
  -- Both margins follow the same beneficiary and frozen prices, in this snapshot.
  select o.id owner_id,x.value||case when actor.is_admin and all_owners then
   jsonb_build_object('ownerName',o.owner_name) ||
   case when x.value->>'kind' in ('sale','system') and not (x.value->>'deleted')::boolean and x.value->>'key' ~ '^tx:-?[0-9]+$'
    then jsonb_build_object('beneficiaryProfit',(select round(solar_private.ledger_receipt_profit(t,true),2)
       from public.transactions t where t.id=substr(x.value->>'key',4)::bigint))
    else '{}'::jsonb end
   when actor.is_admin and not all_owners
   and x.value->>'kind' in('sale','system') and x.value->>'key' ~ '^tx:-?[0-9]+$' and not (x.value->>'deleted')::boolean
   then (select case when solar_private.profit_uses_material_prices(t.id) then jsonb_build_object(
      'personalMaterialCost',solar_private.profit_material_cost(t.id,t.cost),
      'companyReceiptProfit',round(solar_private.receipt_profit_on_basis(t,false),2)) else '{}'::jsonb end
      from public.transactions t where t.id=substr(x.value->>'key',4)::bigint)
   else '{}'::jsonb end row_data from owners o cross join lateral jsonb_array_elements(solar_private.profit_rows_on_basis(o.id,not all_owners))x
 where not all_owners or x.value->>'kind' not in ('external_adjustment','personal_distribution')
 ), period_rows as materialized(
  select * from sources where (date_from is null or (row_data->>'date')::timestamptz at time zone 'Asia/Baghdad'>=date_from::timestamp)
   and (row_data->>'date')::timestamptz at time zone 'Asia/Baghdad'<(date_to+1)::timestamp
   and(sale_type='all' or row_data->>'kind'=sale_type or row_data->>'kind' not in('sale','system'))
 ) select jsonb_build_object(
  'ownerId',case when all_owners then 'all' else uid::text end,'currency','IQD','asOf',now(),'from',date_from,'to',date_to,'type',sale_type,
  -- Use the SAME authoritative balance as the existing cash distribution guard.
  -- Date/type filters only change the historical period, never the current balance.
  'remaining',(select coalesce(sum(solar_private.retained_profit_on_basis(id,not all_owners)),0) - case when all_owners then
   (select coalesce(sum(a.delta),0) from solar_private.profit_balance_adjustments a join owners o on o.id=a.owner_id)
   else 0 end from owners),
  'period',jsonb_build_object(
   'earned',(select coalesce(sum((row_data->>'value')::numeric),0) from period_rows where row_data->>'kind'<>'external_adjustment'),
   'adjustments',(select coalesce(sum((row_data->>'value')::numeric),0) from period_rows where row_data->>'kind'='external_adjustment'),
   'settled',(select coalesce(sum((row_data->>'settled')::numeric),0) from period_rows),
   'available',(select coalesce(sum((row_data->>'available')::numeric),0) from period_rows)),
  'rows',(select coalesce(jsonb_agg(row_data||jsonb_build_object('ownerId',owner_id) order by row_data->>'date',owner_id,row_data->>'key'),'[]') from period_rows)
 ) ||case when actor.is_admin and payload->'includeDashboard'='true'::jsonb then (
  with payments as materialized (
   select o.id owner_id,o.owner_name,s.decided_at event_date,'settlement' event_type,
    s.receipt->>'receiptNo' receipt_no,coalesce(s.share,0) employee_share,
    case when s.settlement_model='owner_debit_supplier_charge' then coalesce(s.supplier_amount_iqd,0) else 0 end supplier_share,
    0::numeric withdrawn,s.profit approved,s.id::text event_key
   from solar_private.profit_settlements s join owners o on o.id=s.owner_id
   where s.status='approved'
   union all
   -- A linked debit is already included in the corresponding approval.
   select o.id,o.owner_name,t.created_at,'withdrawal',t.receipt_no::text,
    0,0,t.total,0,t.id::text
   from public.transactions t join owners o on o.id=coalesce(t.cashbox_user_id,t.created_by)
   where t.kind='profit_distribution' and t.profit_settlement_id is null
  )
  select jsonb_build_object('dashboard',jsonb_build_object(
   'lifetime',jsonb_build_object(
    'earned',(select coalesce(sum((row_data->>'value')::numeric),0) from sources where row_data->>'kind'<>'external_adjustment'),
    'adjustments',(select coalesce(sum((row_data->>'value')::numeric),0) from sources where row_data->>'kind'='external_adjustment'),
    'employee',coalesce(sum(employee_share),0),'supplier',coalesce(sum(supplier_share),0),'withdrawn',coalesce(sum(withdrawn),0)),
   'events',coalesce(jsonb_agg(jsonb_build_object(
      'ownerId',owner_id,'ownerName',owner_name,'date',event_date,'kind',event_type,'receiptNo',receipt_no,
      'approved',approved,'employee',employee_share,'supplier',supplier_share,'withdrawn',withdrawn
     ) order by event_date desc,event_type,event_key) filter(where
       (date_from is null or event_date>=(date_from::timestamp at time zone 'Asia/Baghdad'))
       and event_date<((date_to+1)::timestamp at time zone 'Asia/Baghdad')),'[]'::jsonb)
  )) from payments
 ) else '{}'::jsonb end
 ||case when actor.is_admin and not all_owners then
   (select jsonb_build_object('comparison',jsonb_build_object(
    'companyEarned',coalesce(sum(coalesce(row_data->>'companyReceiptProfit',row_data->>'value')::numeric),0),
    'personalEarned',coalesce(sum((row_data->>'value')::numeric),0)))
    from period_rows where row_data->>'kind'<>'external_adjustment')
   else '{}'::jsonb end into result;
 -- Classify only projected rows, including restricted and deleted receipts.
 -- A calendar/month/type subset can never stand in for the open ledger.

 if not all_owners then
  result:=result||solar_private.report_profit_settlements(uid,result->'rows');
 elsif sale_type='all' then
  -- Personal settlements have no sale type. For the administrator's company
  -- report expose them separately, never as a company expense or a cash flow.
  with accounts as materialized (
   select id from public.profiles where user_type not in ('installer','warehouse') or solar_private.has_profit_history(id)
  )
  select result||jsonb_build_object('userSettlements',jsonb_build_object(
   'externalSettled',coalesce(-sum(a.delta),0),'externalCount',count(*),
   'remaining',(select coalesce(sum(solar_private.retained_profit(o.id)),0) from accounts o)))
  into result
  from solar_private.profit_balance_adjustments a join accounts o on o.id=a.owner_id
  where a.after_amount=0
    and (date_from is null or a.created_at >= (date_from::timestamp at time zone 'Asia/Baghdad'))
    and a.created_at < ((date_to+1)::timestamp at time zone 'Asia/Baghdad');
 end if;
 result:=solar_private.profit_read_projection(result);
 -- Use the same snapshot and only the period rows that survived projection.
 -- In particular, a restricted transfer must never be joined back to a sale.
 if payload->'includeReceipts'='true'::jsonb then
   select jsonb_set(result,'{rows}',coalesce(jsonb_agg(
     case when t.id is null then r.entry else
       r.entry || jsonb_build_object('receipt',jsonb_build_object(
         'party',coalesce(nullif(btrim(t.party_name),''),'زبون نقدي'),
         'partyId',case when actor.is_admin or solar_private.invoice_read_allowed(t.id)
                        then t.party_id::text end
       ) || case when payload->'includePriceList'='true'::jsonb and t.kind='sale' then
       jsonb_build_object('wholesaleTier',coalesce(t.wholesale_tier,'wholesale')) else '{}'::jsonb end
       || case when actor.is_admin then jsonb_build_object(
         'sales',case when t.kind='sale' then coalesce(t.subtotal,t.total) else t.total end,
         'materials',case when (t.kind='system' or t.fx_pricing) and t.cost is not null then t.cost
                       else (select sum(i.qty*i.cost) from public.transaction_items i where i.transaction_id=t.id) end,
         'expenses',coalesce(t.expenses,0),
         'expensesOnCustomer',t.kind='sale' and coalesce(t.expenses_on_customer,true),
         'installation',case when t.kind='system' then coalesce(t.installation_expenses,0) else 0 end
       ) else '{}'::jsonb end || case when actor.is_admin and payload->'includeItems'='true'::jsonb then
         jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_build_object(
          'id',i.product_id::text,'code',p.code,'name',i.product_name,
          'brand',solar_private.current_product_brand(i.product_id,i.brand_name),'qty',i.qty,
          'sales',case when t.kind='sale' then i.qty*i.price end,
          'actual',i.qty*i.cost,'basis',i.qty*solar_private.profit_line_cost(t.id,i.product_id,i.cost)
         ) order by i.id),'[]'::jsonb)
         from public.transaction_items i left join public.products p on p.id=i.product_id where i.transaction_id=t.id))
        else '{}'::jsonb end)
     end order by r.pos),'[]'::jsonb)) || jsonb_build_object('receiptIndex',1)
   into result
   from jsonb_array_elements(result->'rows') with ordinality r(entry,pos)
   left join public.transactions t on t.id=case
     when r.entry->>'kind' in ('sale','system') and r.entry->>'key' ~ '^tx:-?[0-9]+$'
       and not coalesce((r.entry->>'deleted')::boolean,false)
       and not coalesce((r.entry->>'receiptRestricted')::boolean,false)
     then substr(r.entry->>'key',4)::bigint end
     and t.kind=r.entry->>'kind';
 end if;

 if all_owners or date_from is not null or sale_type<>'all'
   or date_to<>(now() at time zone 'Asia/Baghdad')::date then
  return result;
 end if;
 select event_time,event_kind,end_day into cutoff,cutoff_kind,covered_through from (
   select decided_at as event_time,'approved' as event_kind,s.date_to as end_day,s.id as event_id
   from solar_private.profit_settlements s
   where s.owner_id=uid and s.status='approved' and s.decided_at is not null
   union all
   select a.created_at,'reset',null::date,a.id from solar_private.profit_balance_adjustments a
   where a.owner_id=uid and a.after_amount=0
 ) boundaries order by event_time desc,event_kind desc,event_id desc limit 1;
 -- Use signed unclosed amounts so corrections and previously settled items
 -- are counted exactly once. A reset itself offsets the previous open ledger.
 with classified as (
  select r.entry,r.pos,(r.entry->>'available')::numeric as amount,
   case when (r.entry->>'date')::timestamptz<=cutoff then 'carried'
        when r.entry->>'kind' in ('external_adjustment','personal_distribution') then 'adjustments'
        else 'earned' end as bucket
  from jsonb_array_elements(result->'rows') with ordinality r(entry,pos)
 )
 select result || jsonb_build_object(
   'rows',coalesce(jsonb_agg(entry||jsonb_build_object('cycleBucket',bucket) order by pos),'[]'::jsonb),
   'cycle',jsonb_build_object(
     'at',cutoff,'kind',coalesce(cutoff_kind,'beginning'),'through',covered_through,
     'earned',coalesce(sum(amount) filter(where bucket='earned'),0),
     'carried',coalesce(sum(amount) filter(where bucket='carried'),0),
     'adjustments',coalesce(sum(amount) filter(where bucket='adjustments'),0),
     'available',result#>'{period,available}'))
 into result from classified;
 return result;
end $function$;
