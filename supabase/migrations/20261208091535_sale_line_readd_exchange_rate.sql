-- Removing a sale line ends its original FX quote. Re-adding that material
-- creates a new quote, even though both entries belong to the same receipt.
alter table solar_private.invoice_requests add column sale_added_rates jsonb;

-- For edits predating the rate journal, look for a saved line in this exact
-- run of the material. A subsequent removal ends the search.
create function solar_private.historical_sale_edit_quote(
 receipt_id bigint, material_id bigint, edit_at timestamptz, revision bigint, current_line jsonb
) returns jsonb language plpgsql stable set search_path='' as $helper$
declare later record; witness jsonb;
begin
 for later in
  select e.* from (
   select r.created_at at,1 priority,coalesce((r.payload->>'expectedRevision')::bigint,0) ordering,
    r.sale_before_items before_items,r.payload->'items' after_items
   from solar_private.invoice_requests r where r.result->>'id'=receipt_id::text and r.payload->>'invoiceId' is not null
   union all
   select w.created_at,2,w.id,w.before_items,w.after_items
   from solar_private.warehouse_audit w where w.invoice_id=receipt_id
  ) e where (e.at,e.priority,e.ordering)>(edit_at,1,revision) order by e.at,e.priority,e.ordering
 loop
  if later.before_items is not null then
   select i into witness from jsonb_array_elements(later.before_items)i where (i->>'product_id')::bigint=material_id;
   if witness is not null then return jsonb_build_object('valuationRate',witness->'cost_basis'->'valuationRate');end if;
   return '{"unprovenEditRate":true}'::jsonb;
  end if;
  if not exists(select 1 from jsonb_array_elements(later.after_items)i
   where coalesce(i->>'product_id',i->>'id')::bigint=material_id) then
   return '{"unprovenEditRate":true}'::jsonb;
  end if;
 end loop;
 if current_line is not null then return jsonb_build_object('valuationRate',current_line->'cost_basis'->'valuationRate');end if;
 return '{"unprovenEditRate":true}'::jsonb;
end
$helper$;
revoke all on function solar_private.historical_sale_edit_quote(bigint,bigint,timestamptz,bigint,jsonb) from public,anon,authenticated,service_role;

do $migration$
declare
 writer text:=pg_get_functiondef('solar_private.invoice_save(uuid,jsonb)'::regprocedure);
 history text:=pg_get_functiondef('solar_private.purchase_material_history(public.transactions,bigint)'::regprocedure);
 replay text:=pg_get_functiondef('solar_private.purchase_material_replay(jsonb,jsonb,bigint,jsonb)'::regprocedure);
 anchor text;
begin
 if md5(writer)<>'366eac89ed6036956b9a819b2445b96e' or md5(history)<>'04af5cb0b9f1b4a3db47e1a658f25dda'
  or md5(replay)<>'d91ebc1cbf4af74a86e8bae7b541680c' then
  raise exception 'Review sale history definitions before tracking new runs of a material';
 end if;
 anchor:=$old$) order by (i->>'id')::bigint),'[]'::jsonb) from jsonb_array_elements(old_lines)i)$old$;
 writer:=replace(writer,anchor,anchor||$new$,
    sale_added_rates=(select jsonb_object_agg(i->>'product_id',i->'cost_basis'->'valuationRate')
     from jsonb_array_elements(new_lines)i where not exists(
      select 1 from jsonb_array_elements(old_lines) prior where prior->'product_id'=i->'product_id'
     ))$new$);
 execute writer;

 anchor:=$old$from jsonb_array_elements(r.payload->'items')i),'valuationRate',rate,'savedBasis',basis));$old$;
 history:=replace(history,anchor,$new$from jsonb_array_elements(r.payload->'items')i),'valuationRate',rate,'savedBasis',basis) ||
     case
      when doc.header->>'kind'<>'sale' or first_line is null then '{}'::jsonb
      when r.sale_added_rates ? material_id::text then jsonb_build_object('valuationRate',r.sale_added_rates->material_id::text)
      when r.sale_before_items @> jsonb_build_array(jsonb_build_object('product_id',material_id)) then '{}'::jsonb
      else solar_private.historical_sale_edit_quote(doc.id,material_id,r.created_at,coalesce((r.payload->>'expectedRevision')::bigint,0),line)
     end);$new$);
 execute history;

 anchor:=$old$   if new_qty>0 and previous_qty=0 then
    sale_rate:=(e->>'valuationRate')::numeric;$old$;
 replay:=replace(replay,anchor,$new$   if new_qty>0 and previous_qty=0 then
    if e->>'unprovenEditRate'='true' then
     raise exception 'لم تُحفظ لقطة تثبت سعر صرف المادة عند إضافتها لهذا الوصل؛ تعذر تصحيح الشراء بأمان.' using errcode='PT409';
    end if;
    sale_rate:=(e->>'valuationRate')::numeric;$new$);
 execute replay;
end
$migration$;
