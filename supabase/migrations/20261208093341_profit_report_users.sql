-- This report reads every beneficiary at one database snapshot. Receipt profit
-- follows the accounting period. Approved allocations follow the decision date.
create function solar_private.profit_report_users(
 date_from date default null, date_to date default null, sale_type text default 'all'
) returns jsonb language plpgsql stable security definer set search_path='' as $report$
declare
 today date := (now() at time zone 'Asia/Baghdad')::date;
 period_start date := date_from;
 period_end date := coalesce(date_to,today);
 report jsonb;
begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.is_admin
    and p.user_type not in ('installer','warehouse')) then
  raise exception 'تقرير أرباح جميع المستخدمين للإدارة فقط' using errcode='42501';
 end if;
 if period_start>period_end or period_end>today or sale_type is null or sale_type not in ('all','sale','system') then
  raise exception 'تصفية أرباح غير صحيحة' using errcode='22023';
 end if;

 with beneficiaries as materialized (
  select p.id,p.active,solar_private.user_name(p.display_name,p.username,p.honorific) as name,
   solar_private.profit_balance(jsonb_build_object('ownerId',p.id,'from',period_start,'to',period_end,'type',sale_type)) as balance
  from public.profiles p where p.user_type not in ('installer','warehouse')
 ), approvals as (
  select s.owner_id,count(*) as approved_count,sum(s.profit) as approved_amount,sum(s.share) as employee_share,
   sum(s.supplier_amount_iqd) filter(where s.settlement_model='owner_debit_supplier_charge') as supplier_share,
   sum(s.profit-s.share) filter(where s.settlement_model is null) as legacy_retained
  from solar_private.profit_settlements s
  where s.status='approved'
   and (period_start is null or s.decided_at >= (period_start::timestamp at time zone 'Asia/Baghdad'))
   and s.decided_at < ((period_end+1)::timestamp at time zone 'Asia/Baghdad')
  group by s.owner_id
 )
 select jsonb_build_object(
  'asOf',now(),'from',period_start,'to',period_end,'type',sale_type,'currency','IQD',
  'users',coalesce(jsonb_agg(jsonb_build_object(
   'id',b.id,'name',b.name,'active',b.active,'period',b.balance->'period','comparison',b.balance->'comparison',
   'remaining',b.balance->'remaining',
   'invoiceCount',(select count(*) from jsonb_array_elements(b.balance->'rows') r
      where r->>'kind' in ('sale','system') and not coalesce((r->>'deleted')::boolean,false)),
   'approvedCount',coalesce(a.approved_count,0),'approvedAmount',coalesce(a.approved_amount,0),
   'employeeShare',coalesce(a.employee_share,0),'supplierShare',coalesce(a.supplier_share,0),'legacyRetained',coalesce(a.legacy_retained,0)
  ) order by b.name,b.id),'[]'::jsonb)
 ) into report from beneficiaries b left join approvals a on a.owner_id=b.id;
 return report;
end $report$;

create function public.solar_profit_report_users(
 date_from date default null,date_to date default null,sale_type text default 'all'
) returns jsonb language sql stable security invoker set search_path='' as $report$
 select solar_private.profit_report_users(date_from,date_to,sale_type)
$report$;
revoke all on function solar_private.profit_report_users(date,date,text),public.solar_profit_report_users(date,date,text) from public,anon,authenticated,service_role;
grant execute on function solar_private.profit_report_users(date,date,text),public.solar_profit_report_users(date,date,text) to authenticated;
notify pgrst,'reload schema';
