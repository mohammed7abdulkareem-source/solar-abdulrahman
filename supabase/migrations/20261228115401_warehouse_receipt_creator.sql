-- Enrich only the already authorized page. The original transaction author
-- is independent of customer ownership and the employee who prepared the order.
-- CREATE OR REPLACE keeps the existing execution grants.
CREATE OR REPLACE FUNCTION solar_private.warehouse_orders(search_text text DEFAULT ''::text, state text DEFAULT 'pending'::text, page_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    ||case when privileged then jsonb_build_object('creatorName',
       solar_private.user_name(creator.display_name,creator.username,creator.honorific)) else '{}'::jsonb end
    ||case when e.invoice_id is null then jsonb_build_object('pricingPending',false) else
      jsonb_build_object('pricingPending',true,'bookedItems',c.row->'items',
        'items',solar_private.current_item_brands(e.lines),'token',solar_private.warehouse_token(e.invoice_id)) end
    order by c.ordinality)
   from checked c
   left join public.profiles creator on privileged and creator.id=(c.t).created_by
   left join solar_private.warehouse_price_edits e on e.invoice_id=(c.t).id
 ),'[]'));
end$function$;
