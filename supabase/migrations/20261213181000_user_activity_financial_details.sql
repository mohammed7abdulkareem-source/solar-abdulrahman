-- The administrator gate, target selection and Baghdad date validation remain
-- in user_activity. Return authorized, read-only report rows from one snapshot.
create function solar_private.activity_cash_ledgers(uid uuid,first_day date,last_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
 with statement as materialized (
  select solar_private.cash_statement(uid,coalesce(first_day,date '0001-01-01'),last_day,'all') as report
 ), ledgers as (
  select currency_code,ledger
  from statement cross join (values ('IQD'),('USD')) currency(currency_code)
  left join lateral jsonb_array_elements(report->'ledgers') as source(ledger)
   on ledger->>'currency'=currency_code and ledger->>'ownerId'=uid::text
 )
 select jsonb_agg(jsonb_build_object(
   'currency',currency_code,
   'opening',coalesce(ledger->'opening','0'::jsonb),
   'incoming',coalesce(ledger->'incoming','0'::jsonb),
   'outgoing',coalesce(ledger->'outgoing','0'::jsonb),
   'closing',coalesce(ledger->'closing','0'::jsonb),
   'rows',coalesce((
     select jsonb_agg(jsonb_build_object(
       'id',row->>'id','kind',row->>'kind','date',row->'created_at','receiptNo',row->'receipt_no',
       'amount',row->'delta','balance',row->'balance',
       'party',coalesce(nullif(btrim(case when row->>'kind' in ('transfer_in','admin_transfer_in')
          then row#>>'{transfer,sender}' else row#>>'{transfer,recipient}' end),''),
          solar_private.user_name(other.display_name,other.username,other.honorific),
          case when btrim(row->>'party') not in ('','من','إلى') then row->>'party' end,c.name)
     ) order by ordinal desc)
     from jsonb_array_elements(ledger->'rows') with ordinality items(row,ordinal)
     -- Older approved transfers only stored profile IDs. Resolve the name
     -- from the projected request ID, which restricted rows never expose.
     left join solar_private.finance_requests f on row->>'kind' in ('admin_transfer_in','admin_transfer_out')
       and f.request_id=(row->>'request_id')::uuid and f.action='admin_cash_transfer'
     left join public.profiles other on other.id::text=case when row->>'kind'='admin_transfer_in'
       then f.response->>'senderId' else f.response->>'recipientId' end
     left join public.transactions t on t.id=case when row->>'id' ~ '^tx:-?[0-9]+$' then substr(row->>'id',4)::bigint end
     left join public.customers c on t.party_type='customer' and c.id=t.party_id
   ),'[]'::jsonb)
 ) order by currency_code) from ledgers
$$;

create function solar_private.activity_financial_details(person public.profiles,first_day date,last_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
 with bounds as (
  select coalesce(first_day::timestamp at time zone 'Asia/Baghdad','-infinity'::timestamptz) as lo,
     (last_day+1)::timestamp at time zone 'Asia/Baghdad' as hi
 ), invoices as (
  -- Sales and company margin follow the author. The profit ledger below
  -- follows the beneficiary, potentially a different person.
  select t as invoice,t.id,t.created_at,t.kind,t.receipt_no,t.total,t.expenses,t.expenses_on_customer,t.installation_expenses,
   coalesce(nullif(btrim(t.party_name),''),c.name) as party_name,
   t.profit_settlement_id is null and coalesce(t.cash_purpose,'')<>'external_profit'
   and (t.kind='sale' or coalesce(t.installation_status='closed',false)) as recognized
  from public.transactions t cross join bounds b
  left join public.customers c on t.party_type='customer' and c.id=t.party_id
  where t.kind in ('sale','system') and coalesce(t.created_by,t.cashbox_user_id)=person.id
    and t.created_at>=b.lo and t.created_at<b.hi
 ), pending as materialized (
  select h.id,h.created_at,h.amount,h.recipient_id=person.id as incoming,
    solar_private.user_name(p.display_name,p.username,p.honorific) party
  from solar_private.cash_transfers h cross join bounds b
  left join public.profiles p on p.id=case when h.recipient_id=person.id then h.sender_id else h.recipient_id end
  where h.status='pending' and person.id in (h.sender_id,h.recipient_id)
    and h.created_at>=b.lo and h.created_at<b.hi
 ), approvals as (
  select s.* from solar_private.profit_settlements s cross join bounds b
  where s.owner_id=person.id and s.status='approved' and s.share is not null
   and s.decided_at>=b.lo and s.decided_at<b.hi
 )
 select jsonb_build_object(
  'accounting',case when person.user_type not in ('warehouse','installer') then
    solar_private.profit_balance(jsonb_build_object('ownerId',person.id,'from',first_day,'to',last_day,'type','all')) end,
  'cashLedgers',case when person.user_type not in ('warehouse','installer') then
    solar_private.activity_cash_ledgers(person.id,first_day,last_day) else '[]'::jsonb end,
  'invoices',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'date',s.created_at,'kind',s.kind,'receiptNo',s.receipt_no,'party',s.party_name,
    'totalIQD',s.total,'recognized',s.recognized,
    'companyProfitIQD',case when s.recognized then round(solar_private.ledger_receipt_profit(s.invoice,false),2) end,
    'expensesIQD',coalesce(s.expenses,0),'expensesOnCustomer',s.kind='sale' and coalesce(s.expenses_on_customer,true),
    'installationExpensesIQD',coalesce(s.installation_expenses,0)
   ) order by s.created_at desc,s.id desc),'[]'::jsonb)
   from invoices s),
  'pendingIncoming',(select jsonb_build_object('count',count(*),'IQD',coalesce(sum(amount),0),'USD',0)
   from pending where incoming),
  'pendingTransfers',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'date',created_at,'party',party,
     'direction',case when incoming then 'incoming' else 'outgoing' end,'amount',amount,'currency','IQD')
     order by created_at desc,id desc),'[]'::jsonb) from pending),
  'settlements',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',id,'date',decided_at,'profit',profit,'share',share,'from',date_from,'to',date_to,
   'supplierShare',case when settlement_model='owner_debit_supplier_charge' then coalesce(supplier_amount_iqd,0) else 0 end,
   'legacyRetained',case when settlement_model is null then coalesce(profit-share,0) else 0 end)
   order by decided_at desc,id desc),'[]'::jsonb) from approvals)
 )
$$;
revoke all on function solar_private.activity_cash_ledgers(uuid,date,date),
 solar_private.activity_financial_details(public.profiles,date,date) from public,anon,authenticated,service_role;

do $patch$
declare
 definition text:=pg_get_functiondef('solar_private.user_activity(jsonb)'::regprocedure);
 anchor text:='into result;'||chr(10)||' return result;';
begin
 if strpos(definition,anchor)=0 then raise exception 'Review user activity detail projection';end if;
 execute replace(definition,anchor,$detail$into result;
 result:=result||solar_private.activity_financial_details(person,first_day,last_day);
 result:=jsonb_set(result,'{handovers,pendingIncoming}',result->'pendingIncoming')-'pendingIncoming';
 return result;$detail$);
end $patch$;

-- Reuse the exact debts relation for both cards and drilldown. It resolves
-- customer ownership independently of the person who collected each payment.
do $customers$
declare
 definition text:=pg_get_functiondef('solar_private.user_activity(jsonb)'::regprocedure);
 assigned text:='select c.id from public.customers c where c.owner_id=person.id';
 amounts text:='select coalesce(e.amount,0) amount from target_customers c';
 summary text:=$key$'debts',(select jsonb_build_object($key$;
begin
 if strpos(definition,assigned)=0 or strpos(definition,amounts)=0 or strpos(definition,summary)=0 then
  raise exception 'Review the assigned customer balance projection';
 end if;
 definition:=replace(definition,assigned,'select c.id,c.name from public.customers c where c.owner_id=person.id');
 definition:=replace(definition,amounts,'select c.id,c.name,coalesce(e.amount,0) amount from target_customers c');
 execute replace(definition,summary,$rows$'customerBalances',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'party',name,'balanceIQD',amount) order by abs(amount) desc,id),'[]'::jsonb) from debts),
  $rows$||summary);
end $customers$;
notify pgrst,'reload schema';
