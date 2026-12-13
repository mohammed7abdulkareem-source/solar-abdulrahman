-- Extend the two read models only. No changes to postings, prices, settlement
-- snapshots, approval logic or the existing public endpoints and grants.
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.profit_balance(jsonb)'::regprocedure) is distinct from '43b524fbd0d89b8dd3c5e98748e038f2'
 or (select md5(prosrc) from pg_proc where oid='solar_private.profit_report_users(date,date,text)'::regprocedure) is distinct from '98fce151540603774db837c6766e8ae7' then
  raise exception 'Review current profit reports before applying this migration';
 end if;
end $guard$;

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
 if not all_owners and not exists(select 1 from public.profiles where id=uid and user_type not in('installer','warehouse')) then raise exception 'المستخدم غير موجود';end if;
 date_from:=nullif(payload->>'from','')::date;
 date_to:=coalesce(nullif(payload->>'to','')::date,(now() at time zone 'Asia/Baghdad')::date);
 sale_type:=coalesce(payload->>'type','all');
 if date_from>date_to or date_to>(now() at time zone 'Asia/Baghdad')::date or sale_type not in('all','sale','system') then raise exception 'تصفية أرباح غير صحيحة';end if;
 with owners as materialized(
  select id,solar_private.user_name(display_name,username,honorific) as owner_name from public.profiles where (all_owners or id=uid) and user_type not in('installer','warehouse')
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
 )||case when actor.is_admin and not all_owners then
   (select jsonb_build_object('comparison',jsonb_build_object(
    'companyEarned',coalesce(sum(coalesce(row_data->>'companyReceiptProfit',row_data->>'value')::numeric),0),
    'personalEarned',coalesce(sum((row_data->>'value')::numeric),0)))
    from period_rows where row_data->>'kind'<>'external_adjustment')
   else '{}'::jsonb end into result;
 -- Classify only projected rows, including restricted and deleted receipts.
 -- A calendar/month/type subset can never stand in for the open ledger.
 result:=solar_private.profit_read_projection(result);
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

CREATE OR REPLACE FUNCTION solar_private.profit_report_users(date_from date DEFAULT NULL::date, date_to date DEFAULT NULL::date, sale_type text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   'remaining',b.balance->'remaining','cycle',b.balance->'cycle',
   'invoiceCount',(select count(*) from jsonb_array_elements(b.balance->'rows') r
      where r->>'kind' in ('sale','system') and not coalesce((r->>'deleted')::boolean,false)),
   'approvedCount',coalesce(a.approved_count,0),'approvedAmount',coalesce(a.approved_amount,0),
   'employeeShare',coalesce(a.employee_share,0),'supplierShare',coalesce(a.supplier_share,0),'legacyRetained',coalesce(a.legacy_retained,0)
  ) order by b.name,b.id),'[]'::jsonb)
 ) into report from beneficiaries b left join approvals a on a.owner_id=b.id;
 return report;
end $function$;

notify pgrst,'reload schema';
