\set ON_ERROR_STOP on
-- Compare expanded data, time filters, payouts and privileges to the existing report.
-- Requires a seeded admin. Does not create users or touch their accounts.
begin isolation level repeatable read read only;
set local plpgsql.check_asserts=on;
do $check$
declare
 admin_id uuid;
 staff_id uuid;
 options jsonb:='{"ownerId":"all","includeReceipts":true,"includePriceList":true}';
 extra jsonb:='{"includeItems":true,"includeDashboard":true}';
 old_result jsonb;
 report jsonb;
 filtered jsonb;
 life jsonb;
 today date:=(now() at time zone 'Asia/Baghdad')::date;
begin
 select id into strict admin_id from public.profiles where active and is_admin
  and user_type not in ('installer','warehouse') order by id limit 1;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 old_result:=public.solar_profit_workspace('balance',null,options);
 report:=public.solar_profit_workspace('balance',null,options||extra);
 -- Removing the requested expansion must give exactly the standard report.
 assert not (old_result?'dashboard');
 assert (report-'dashboard'-'rows'-'asOf')=(old_result-'rows'-'asOf');
 assert (select coalesce(jsonb_agg(x #- '{receipt,items}' order by ord),'[]')
   from jsonb_array_elements(report->'rows') with ordinality r(x,ord))=old_result->'rows';
 life:=report#>'{dashboard,lifetime}';
 assert jsonb_typeof(life)='object';
 assert abs((report->>'remaining')::numeric-((life->>'earned')::numeric+(life->>'adjustments')::numeric
  -(life->>'employee')::numeric-(life->>'supplier')::numeric-(life->>'withdrawn')::numeric))<0.01;
 assert (report#>>'{period,earned}')::numeric=(select coalesce(sum((x->>'value')::numeric),0)
   from jsonb_array_elements(report->'rows') x where x->>'kind'<>'external_adjustment');
 -- Receipts with no historical detail retain their reported values.
 assert not exists(
  select from jsonb_array_elements(report->'rows') r
  cross join lateral (select sum((i->>'actual')::numeric) actual from jsonb_array_elements(r#>'{receipt,items}') i) s
  where s.actual is not null and abs(s.actual-(r#>>'{receipt,materials}')::numeric)>.01
 );
 filtered:=public.solar_profit_workspace('balance',null,options||extra||jsonb_build_object('from',today,'type','system'));
 assert filtered->'remaining'=report->'remaining';
 assert filtered#>'{dashboard,lifetime}'=life;
 assert not exists(select from jsonb_array_elements(filtered->'rows') r where r->>'kind'='sale');
 assert not exists(select from jsonb_array_elements(filtered#>'{dashboard,events}') e
  where ((e->>'date')::timestamptz at time zone 'Asia/Baghdad')::date<>today);
 select id into staff_id from public.profiles where active and not is_admin and user_type not in ('installer','warehouse')
  and (permissions->>'profit'='true' or permissions->>'profitSettlement'='true') order by id limit 1;
 if staff_id is not null then
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  report:=public.solar_profit_workspace('balance',null,(options-'ownerId')||extra);
  assert not (report?'dashboard');
  assert not exists(select from jsonb_array_elements(report->'rows') r where
    (r->>'ownerId')::uuid is distinct from staff_id or (r->'receipt')?'items' or r ?| array['beneficiaryProfit','companyReceiptProfit']);
  begin
   perform public.solar_profit_workspace('balance',null,options||extra);
   raise exception 'Unexpected company access';
  exception when insufficient_privilege then null;
  end;
 end if;
end $check$;
rollback;
