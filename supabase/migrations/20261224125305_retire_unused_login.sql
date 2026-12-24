-- Sign-in uses Supabase Auth through solar-login. Retire the older RPC
-- without changing logins or existing credentials.
set local lock_timeout='5s';
do $retire$
begin
 if to_regprocedure('public.simple_login(text,text)') is not null then
  revoke execute on function public.simple_login(text,text) from public, anon, authenticated;
 end if;
 if to_regclass('public.simple_users') is not null then
  revoke all privileges on public.simple_users from public, anon, authenticated;
 end if;
end $retire$;

-- Only the existing server-side administration and account functions
-- write profiles. Ordinary access is limited to the owner and active admins.
revoke all privileges on public.profiles from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.profiles from authenticated;
-- The public warranty check is token-scoped and does not need raw table
-- access. Signed-in saves still use invoker RLS, never table-management grants.
revoke all privileges on public.brands, public.products, public.customers, public.suppliers,
 public.cash_ledger, public.transactions, public.transaction_items from public, anon;
revoke references, trigger, truncate on public.brands, public.products, public.customers, public.suppliers,
 public.cash_ledger, public.transactions, public.transaction_items from authenticated;
alter table public.profiles enable row level security;
alter policy "read own profile" on public.profiles to authenticated
 using (id = (select auth.uid()) or (select public.is_solar_admin()));
drop policy "admin reads profiles" on public.profiles;
