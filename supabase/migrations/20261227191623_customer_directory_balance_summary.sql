-- Return a single scoped summary per customer. No change to customer
-- ownership, individual ledgers, or the customer_directory RPC contract.
set local lock_timeout='5s';
do $migration$
begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.customer_directory()'::regprocedure) is distinct from 'c2d6247501c683f8b9861e86103e3822' then
  raise exception 'Review the customer directory changes before applying the new query.';
 end if;
end $migration$;

CREATE OR REPLACE FUNCTION solar_private.customer_directory()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.profiles; result jsonb;
begin
 select * into p from public.profiles where id=auth.uid() and active;
 if p.id is null or p.user_type in ('installer','warehouse') or not(p.is_admin or (coalesce(p.permissions->>'customers','false')='true' or coalesce(p.permissions->>'customerCreate','false')='true')) then raise exception 'لا تملك صلاحية الزبائن' using errcode='42501';end if;
 -- Build only the authorized summaries. The detailed ledger and its token
 -- are still fetched by customer_get for a single selected customer.
 with visible as materialized (
  select c.id,c.name,c.phone,c.customer_type,c.owner_id,c.created_at,c.customer_revision
  from public.customers c where c.active and (p.is_admin or c.owner_id=p.id)
 ), effects as (
  select l.customer_id,t.payment_mode,
   case when t.kind in ('customer_payment','system_payment') then -t.total
        when t.kind='sale' and t.cash then 0 else t.total end effect
  from solar_private.customer_movement_links() l
  join visible v on v.id=l.customer_id
  join public.transactions t on t.id=l.transaction_id
 ), totals as (
  select customer_id,sum(effect) balance,
   sum(effect) filter(where payment_mode='opening_balance') opening,
   count(*) filter(where payment_mode='opening_balance') opening_count
  from effects group by customer_id
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',c.id,'name',c.name,'phone',coalesce(c.phone,''),'customerType',c.customer_type,'ownerId',c.owner_id,
  'ownerName',case when o.id is not null then solar_private.user_name(o.display_name,o.username,o.honorific) end,
  'openingBalance',coalesce(b.opening,0),'balance',coalesce(b.balance,0),'openingCount',coalesce(b.opening_count,0),
  'createdAt',c.created_at,'revision',c.customer_revision)
  order by c.created_at desc,c.id desc),'[]'::jsonb) into result
 from visible c left join totals b on b.customer_id=c.id left join public.profiles o on o.id=c.owner_id;
 return result;
end $function$;
