-- A zero target closes the user's balance externally. Reclassify its signed
-- delta for display, without rewriting a source, payout, checkpoint or token.
-- Entries are already filtered by the caller's Baghdad dates. The last
-- closing event, like retained_profit, always describes the whole account.
create function solar_private.report_profit_settlements(uid uuid, entries jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
 with items as (
  select (r->>'value')::numeric amount, (r->>'settled')::numeric checkpoint,
   (r->>'available')::numeric available, r->>'kind'='external_adjustment' adjustment,
   r->>'kind'='external_adjustment' and (r#>>'{adjustment,after}')::numeric=0 as closed
  from jsonb_array_elements(entries) r
 ), totals as (
  select coalesce(sum(amount) filter(where not adjustment),0) earned,
   coalesce(sum(amount) filter(where adjustment and closed is not true),0) adjustments,
   -- Checkpoints include opening offsets and may themselves cover a prior
   -- reset. Keep their signs so approval after a reset cannot pay it twice.
   coalesce(sum(checkpoint),0) internal_settled,
   coalesce(-sum(amount) filter(where closed),0) external_settled,
   count(*) filter(where closed) external_count,coalesce(sum(available),0) available
  from items
 )
 select jsonb_build_object('period',jsonb_build_object(
  'earned',earned,'adjustments',adjustments,'internalSettled',internal_settled,
  'externalSettled',external_settled,'externalCount',external_count,
  'settled',internal_settled+external_settled,'available',available),
  'lastExternalReset',(select jsonb_build_object('at',a.created_at,'before',a.before_amount,'after',a.after_amount)
   from solar_private.profit_balance_adjustments a where a.owner_id=uid and a.after_amount=0
   order by a.sequence_no desc limit 1))
 from totals
$$;
revoke all on function solar_private.report_profit_settlements(uuid,jsonb) from public,anon,authenticated,service_role;

-- Preserve the existing authorization, snapshot hashing and accounting
-- paths exactly. Refuse to patch an unexpected definition.
do $patch$
declare
 f regprocedure;
 source text;
 anchor text;
begin
 f:='solar_private.profit_balance(jsonb)'::regprocedure;
 select pg_get_functiondef(f) into source;
 anchor:=$old$ result:=solar_private.profit_read_projection(result);$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'087d38fff5d6a5cf681df0cad187bae2' or strpos(source,anchor)=0 then
  raise exception 'Unexpected profit_balance function';
 end if;
 execute replace(source,anchor,$new$
 if not all_owners then
  result:=result||solar_private.report_profit_settlements(uid,result->'rows');
 elsif sale_type='all' then
  -- Personal settlements have no sale type. For the administrator's company
  -- report expose them separately, never as a company expense or a cash flow.
  with accounts as materialized (
   select id from public.profiles where user_type not in ('installer','warehouse')
  )
  select result||jsonb_build_object('userSettlements',jsonb_build_object(
   'externalSettled',coalesce(-sum(a.delta),0),'externalCount',count(*),
   'remaining',(select coalesce(sum(solar_private.retained_profit(o.id)),0) from accounts o)))
  into result
  from solar_private.profit_balance_adjustments a join accounts o on o.id=a.owner_id
  where a.after_amount=0
    and (date_from is null or a.created_at >= (date_from::timestamp at time zone 'Asia/Baghdad'))
    and a.created_at < ((date_to+1)::timestamp at time zone 'Asia/Baghdad');
 end if;
 result:=solar_private.profit_read_projection(result);$new$);

 f:='solar_private.profit_report_users(date,date,text)'::regprocedure;
 select pg_get_functiondef(f) into source;
 anchor:=$old$'remaining',b.balance->'remaining','cycle',b.balance->'cycle',$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'6062205f75ceec07d6e9b3e3ad3b6a67' or strpos(source,anchor)=0 then
  raise exception 'Unexpected profit_report_users function';
 end if;
 execute replace(source,anchor,anchor||$new$
   'lastExternalReset',b.balance->'lastExternalReset',$new$);

 f:='solar_private.profit_workspace(text,uuid,jsonb)'::regprocedure;
 select pg_get_functiondef(f) into source;
 anchor:=$old$return solar_private.profit_read_projection(jsonb_build_object('retainedProfit',$old$;
 if (select md5(prosrc) from pg_proc where oid=f)<>'4601c3e7d1f0fd9130ffab8e1e806e95' or strpos(source,anchor)=0 then
  raise exception 'Unexpected profit_workspace function';
 end if;
 source:=replace(source,anchor,$new$return solar_private.profit_read_projection(solar_private.report_profit_settlements(uid,snapshot)||jsonb_build_object('retainedProfit',$new$);

 -- New earnings can make a closed historical period look affordable again.
 -- Keep that period printable but never use later earnings to repay it.
 anchor:=$old$  if total<=0 then raise exception 'لا توجد أرباح موجبة غير مسوّاة ضمن الفترة';end if;$old$;
 if strpos(source,anchor)=0 then raise exception 'Unexpected profit request guard';end if;
 execute replace(source,anchor,anchor||$new$
  if exists(select 1 from solar_private.profit_balance_adjustments a
    where a.owner_id=uid and a.after_amount=0
    and a.created_at >= ((end_date+1)::timestamp at time zone 'Asia/Baghdad')) then
   raise exception 'تمت تسوية هذه الفترة خارجياً. اختر فترة تشمل آخر تسوية أو تبدأ بعدها.' using errcode='40001';
  end if;$new$);
end
$patch$;
