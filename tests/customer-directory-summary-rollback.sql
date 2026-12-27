\set ON_ERROR_STOP on
-- Compare scoped summaries with the debt ledger and detailed statements.
-- Requires a seeded admin. Does not create users or touch their accounts.
begin isolation level repeatable read read only;
set local plpgsql.check_asserts=on;
do $check$
declare
 admin_id uuid;
 staff_id uuid;
 result jsonb;
 detail jsonb;
 entry jsonb;
begin
 select id into strict admin_id from public.profiles where active and is_admin
  and user_type not in ('warehouse','installer') order by id limit 1;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 result:=public.solar_customer_directory();
 assert jsonb_typeof(result)='array';
 assert jsonb_array_length(result)=(select count(*) from public.customers where active);
 assert (select count(distinct (r->>'id')::bigint) from jsonb_array_elements(result) r)=jsonb_array_length(result);
 assert not exists(
  select from jsonb_array_elements(result) r
  left join solar_private.customer_debt_balances() b on b.customer_id=(r->>'id')::bigint
  where (r->>'balance')::numeric is distinct from b.balance or (r->>'ownerId')::uuid is distinct from b.owner_id
   or r ?| array['token','rows']
 );
 -- Compare a bounded sample to full ledgers, including customers with large credits or debts.
 for entry in select r from jsonb_array_elements(result) r
   order by abs((r->>'balance')::numeric) desc,r->>'id' limit 8 loop
  detail:=solar_private.customer_get((entry->>'id')::bigint);
  assert entry=(detail-'rows'-'token'), 'Account summary differs from statement';
 end loop;
 select id into staff_id from public.profiles p
 where active and not is_admin and user_type not in ('warehouse','installer')
  and (permissions->>'customers'='true' or permissions->>'customerCreate'='true')
 order by (select count(*) from public.customers where owner_id=p.id) desc limit 1;
 if staff_id is not null then
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  result:=public.solar_customer_directory();
  assert jsonb_array_length(result)=(select count(*) from public.customers where active and owner_id=staff_id);
  assert not exists(select from jsonb_array_elements(result) r where (r->>'ownerId')::uuid is distinct from staff_id);
 end if;
 perform set_config('request.jwt.claim.sub','',true);
 begin
  perform public.solar_customer_directory();
  raise exception 'Missing session should be rejected';
 exception when insufficient_privilege then null;
 end;
end $check$;
rollback;
