-- The public save path takes a locked pre-edit stock snapshot and reconciles
-- returns using the original line's book cost and USD/IQD components. The
-- earlier save implementation rejected these edits before reconciliation.
do $migration$
declare
 save_body text := pg_get_functiondef('solar_private.invoice_save_v333(uuid,jsonb)'::regprocedure);
 wrapper text := pg_get_functiondef('solar_private.invoice_save(uuid,jsonb)'::regprocedure);
 obsolete_guard constant text := $old$  if existing and kind='sale' and previous_qty>0 and product.cost is distinct from previous_value/previous_qty and coalesce((line->>'qty')::numeric,0)<>previous_qty then raise exception 'تغيرت كلفة المخزون بعد البيع. عدّل السعر فقط أو سجّل فاتورة تصحيح للكميات' using errcode='PT409';end if;$old$;
 snapshot_at integer := strpos(wrapper,'before_stock:=solar_private.valuation_stock_snapshot(ids);');
 save_at integer := strpos(wrapper,'solar_private.invoice_save_v333(request_id,payload)');
 reconcile_at integer := strpos(wrapper,'perform solar_private.valuation_reconcile_sale(before_stock,old_lines,new_lines);');
begin
 if snapshot_at=0 or save_at<=snapshot_at or reconcile_at<=save_at
    or has_function_privilege('authenticated','solar_private.invoice_save_v333(uuid,jsonb)','execute')
    or has_function_privilege('anon','solar_private.invoice_save_v333(uuid,jsonb)','execute') then
  raise exception 'Review the protected sale valuation path before enabling historical sale edits';
 end if;
 if cardinality(string_to_array(save_body,obsolete_guard))<>2 then
  raise exception 'Review the historical sale cost guard before updating invoice saves';
 end if;
 execute replace(save_body,obsolete_guard||chr(10),'');
end;
$migration$;

-- Preserve the original cost evidence for a future correction to a purchase
-- that falls between issuing this sale and editing its quantities.
alter table solar_private.invoice_requests add column sale_before_items jsonb;

create function solar_private.sale_item_before_images(receipt_id bigint)
returns table(before_items jsonb, recorded_at timestamptz, priority integer, ordering bigint)
language sql stable set search_path='' as $body$
 select a.before_items,a.created_at,2,a.id from solar_private.warehouse_audit a where a.invoice_id=receipt_id
 union all
 select r.sale_before_items,r.created_at,1,coalesce((r.payload->>'expectedRevision')::bigint,0)
 from solar_private.invoice_requests r where r.result->>'id'=receipt_id::text and r.sale_before_items is not null
$body$;
revoke all on function solar_private.sale_item_before_images(bigint) from public,anon,authenticated,service_role;

do $migration$
declare
 writer text:=pg_get_functiondef('solar_private.invoice_save(uuid,jsonb)'::regprocedure);
 history text:=pg_get_functiondef('solar_private.purchase_material_history(public.transactions,bigint)'::regprocedure);
 anchor text;
begin
 if md5(writer)<>'85adcad7a58208b417d881854910ba3f' or md5(history)<>'6fe73fce646b6716f4abe6195eee4093' then
  raise exception 'Review the current invoice writer and purchase replay before changing sale history';
 end if;
 anchor:='  perform solar_private.valuation_reconcile_sale(before_stock,old_lines,new_lines);';
 writer:=replace(writer,anchor,anchor||$new$
  if before_row.kind='sale' then
   update solar_private.invoice_requests r
   set sale_before_items=(select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',i->'product_id','qty',i->'qty','cost',i->'cost','cost_basis',i->'cost_basis'
   ) order by (i->>'id')::bigint),'[]'::jsonb) from jsonb_array_elements(old_lines)i)
   where r.request_id=invoice_save.request_id;
  end if;$new$);
 execute writer;

 anchor:=$old$   or exists(select 1 from solar_private.warehouse_audit a,jsonb_array_elements(a.before_items||a.after_items)i where a.invoice_id=d.id and(i->>'product_id')::bigint=material_id)$old$;
 history:=replace(history,anchor,anchor||$new$
   or exists(select 1 from solar_private.invoice_requests r where r.result->>'id'=d.id::text
    and r.sale_before_items @> jsonb_build_array(jsonb_build_object('product_id',material_id)))$new$);
 anchor:=$old$  select i into before_line from solar_private.warehouse_audit a,jsonb_array_elements(a.before_items)i where a.invoice_id=doc.id and(i->>'product_id')::bigint=material_id order by a.created_at,a.id limit 1;$old$;
 history:=replace(history,anchor,$new$  select i into before_line from solar_private.sale_item_before_images(doc.id) a,jsonb_array_elements(a.before_items)i
  where(i->>'product_id')::bigint=material_id order by a.recorded_at,a.priority,a.ordering limit 1;$new$);
 anchor:=$old$   select a.before_items,a.created_at into full_before,before_at from solar_private.warehouse_audit a where a.invoice_id=doc.id and a.created_at>=anchor order by a.created_at,a.id limit 1;$old$;
 history:=replace(history,anchor,$new$   select a.before_items,a.recorded_at into full_before,before_at from solar_private.sale_item_before_images(doc.id) a
   where a.recorded_at>=anchor and (a.priority<>1 or anchor_has_snapshot or not exists(
    select 1 from solar_private.invoice_requests r where r.result->>'id'=doc.id::text
     and r.payload->>'invoiceId' is not null and r.created_at>=anchor
     and (r.created_at,coalesce((r.payload->>'expectedRevision')::bigint,0))<(a.recorded_at,a.ordering)
   )) order by a.recorded_at,a.priority,a.ordering limit 1;$new$);

 -- Older receipts can predate request journaling. If the first recorded
 -- operation itself captured a complete before-image, that image proves the
 -- issued quantities including the absence of a material that was added later.
 anchor:=$old$   first_line:=jsonb_build_object('qty',line->'qty','price',coalesce((line->>'source_price')::numeric,(line->>'price')::numeric));
  end if;
  if doc.id<>target.id and (addition is not null$old$;
 history:=replace(history,anchor,$new$   first_line:=jsonb_build_object('qty',line->'qty','price',coalesce((line->>'source_price')::numeric,(line->>'price')::numeric));
   if doc.header->>'kind'='sale' then
    select a.before_items into full_before from solar_private.sale_item_before_images(doc.id) a
    where a.priority=1
     and not exists(select 1 from solar_private.invoice_requests r where r.result->>'id'=doc.id::text and
      (r.created_at,coalesce((r.payload->>'expectedRevision')::bigint,-1))<(a.recorded_at,a.ordering))
     and not exists(select 1 from solar_private.warehouse_audit w where w.invoice_id=doc.id and w.created_at<=a.recorded_at)
    order by a.recorded_at,a.ordering limit 1;
    if full_before is not null then
     select i into first_line from jsonb_array_elements(full_before)i where(i->>'product_id')::bigint=material_id;
    end if;
   end if;
  end if;
  if doc.id<>target.id and (addition is not null$new$);
 execute history;
end
$migration$;
