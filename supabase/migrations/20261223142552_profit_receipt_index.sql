-- Extend the existing balance read only on request. Keep the accounting
-- ledger, its two price bases, visibility projection and API grants intact.
do $migration$
declare
  fn regprocedure := 'solar_private.profit_balance(jsonb)'::regprocedure;
  definition text := pg_get_functiondef(fn);
  anchor text := 'result:=solar_private.profit_read_projection(result);';
  addition text := $body$
 -- Use the same snapshot and only the period rows that survived projection.
 -- In particular, a restricted transfer must never be joined back to a sale.
 if payload->'includeReceipts'='true'::jsonb then
   select jsonb_set(result,'{rows}',coalesce(jsonb_agg(
     case when t.id is null then r.entry else
       r.entry || jsonb_build_object('receipt',jsonb_build_object(
         'party',coalesce(nullif(btrim(t.party_name),''),'زبون نقدي'),
         'partyId',case when actor.is_admin or solar_private.invoice_read_allowed(t.id)
                        then t.party_id::text end
       ) || case when actor.is_admin then jsonb_build_object(
         'sales',case when t.kind='sale' then coalesce(t.subtotal,t.total) else t.total end,
         'materials',case when (t.kind='system' or t.fx_pricing) and t.cost is not null then t.cost
                       else (select sum(i.qty*i.cost) from public.transaction_items i where i.transaction_id=t.id) end,
         'expenses',coalesce(t.expenses,0),
         'expensesOnCustomer',t.kind='sale' and coalesce(t.expenses_on_customer,true),
         'installation',case when t.kind='system' then coalesce(t.installation_expenses,0) else 0 end
       ) else '{}'::jsonb end)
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
$body$;
begin
  if (select md5(prosrc) from pg_proc where oid=fn) is distinct from '2bace8c55e5e9a71feb0cf879d5ecf53'
     or cardinality(string_to_array(definition,anchor)) <> 2 then
    raise exception 'Review changed profit balance read before adding receipt index';
  end if;
  execute replace(definition,anchor,anchor||addition);
end $migration$;
