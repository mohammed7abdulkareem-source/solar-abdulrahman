-- Run against a disposable migrated database. Exercise both a pre-existing
-- reset and new RPC writes. All figures below are signed IQD.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
set local timezone='Asia/Baghdad';
do $access$
begin
 assert not has_function_privilege('authenticated','solar_private.report_profit_settlements(uuid,jsonb)','execute')
    and not has_function_privilege('anon','solar_private.report_profit_settlements(uuid,jsonb)','execute'),
    'Client roles must use the authorized profit workspace';
end $access$;

insert into public.profiles(id,display_name,is_admin,user_type,active,permissions) values
 ('00000000-0000-0000-0000-000000415301','مدير التسوية',true,'admin_staff',true,'{}'),
 ('00000000-0000-0000-0000-000000415302','حساب بائع',false,'admin_staff',true,'{"profit":true,"profitSettlement":true}'),
 ('00000000-0000-0000-0000-000000415303','حساب مصروفات',false,'admin_staff',true,'{"profit":true}');

insert into public.transactions(id,kind,total,subtotal,profit,fx_pricing,cash,payment_mode,created_by,cashbox_user_id,created_at) values
 (-415301,'sale',80000,80000,25000.25,true,false,'credit','00000000-0000-0000-0000-000000415302','00000000-0000-0000-0000-000000415302',current_date-4),
 (-415302,'sale',10000,10000,1200.75,true,false,'credit','00000000-0000-0000-0000-000000415302','00000000-0000-0000-0000-000000415302',current_date-2);
insert into public.transactions(id,kind,total,cash,created_by,cashbox_user_id,cash_purpose,created_at)
 values(-415303,'cash_expense',400.25,false,'00000000-0000-0000-0000-000000415303','00000000-0000-0000-0000-000000415303','expense',current_date-1);

-- Midnight in Baghdad is still the previous UTC day.
insert into solar_private.profit_balance_adjustments
 (id,owner_id,actor_id,actor_name,created_at,before_amount,after_amount,delta,checkpoint_offset,note)
 values(gen_random_uuid(),'00000000-0000-0000-0000-000000415302','00000000-0000-0000-0000-000000415301',
 'مدير التسوية',current_date-3,25000.25,0,-25000.25,0,'تسوية خارجية سابقة');

create function pg_temp.financial_state() returns text language sql security definer set search_path='' as $$
 select md5(jsonb_build_array(
  (select jsonb_agg(t order by id) from public.transactions t),
  (select jsonb_agg(t order by id) from public.solar_cash_entries t),
  (select jsonb_agg(t order by id) from solar_private.supplier_fx_entries t),
  (select jsonb_agg(t order by id) from solar_private.wallet_fx_entries t),
  (select jsonb_agg(t order by owner_id,source_key) from solar_private.profit_checkpoints t),
  (select jsonb_agg(t order by id) from solar_private.profit_settlements t)
 )::text)
$$;

create function pg_temp.adjust(owner_id uuid,target numeric) returns jsonb language plpgsql as $$
declare
 params jsonb:=jsonb_build_object('ownerId',owner_id);
 nonce uuid:=gen_random_uuid();
 saved jsonb;
begin
 params:=params||jsonb_build_object('targetBalance',target,
   'expectedToken',public.solar_profit_workspace('overview',null,params)->>'externalAdjustmentToken');
 saved:=public.solar_profit_workspace('external_adjust',nonce,params);
 assert public.solar_profit_workspace('external_adjust',nonce,params)=saved,'A retry created a second adjustment';
 return saved;
end
$$;

create function pg_temp.check_reports(owner_id uuid,expected jsonb,remaining numeric,last_before numeric,
 date_from date default null,date_to date default null,approved numeric default 0) returns void language plpgsql as $$
declare
 params jsonb:=jsonb_strip_nulls(jsonb_build_object('ownerId',owner_id,'from',date_from,'to',date_to));
 ledger jsonb:=public.solar_profit_workspace('balance',null,params);
 overview jsonb:=public.solar_profit_workspace('overview',null,params);
 activity jsonb:=public.solar_user_activity(params);
 user_row jsonb;
 latest jsonb:=ledger->'lastExternalReset';
begin
 select r into strict user_row from jsonb_array_elements(public.solar_profit_report_users(date_from,date_to)->'users')r
 where r->>'id'=owner_id::text;
 assert ledger->'period' @> expected,format('Expected %s, got %s',expected,ledger->'period');
 assert ledger->'period'=overview->'period' and overview->'period'=user_row->'period'
    and user_row->'period'=activity#>'{accounting,period}','Period differs between reports';
 assert (ledger#>>'{period,settled}')::numeric=(ledger#>>'{period,internalSettled}')::numeric+
    (ledger#>>'{period,externalSettled}')::numeric,'Signed settlements do not add up';
 assert (ledger#>>'{period,available}')::numeric=(ledger#>>'{period,earned}')::numeric+
    (ledger#>>'{period,adjustments}')::numeric-(ledger#>>'{period,settled}')::numeric,'Period does not reconcile';
 assert (ledger->>'remaining')::numeric=remaining and ledger->'remaining'=overview->'retainedProfit'
    and ledger->'remaining'=user_row->'remaining' and ledger->'remaining'=activity#>'{accounting,remaining}'
    and ledger->'remaining'=activity#>'{profit,remainingIQD}','Current balance differs between reports';
 assert ledger#>'{period,earned}'=activity#>'{profit,earnedIQD}','Adjusted earnings replaced actual earned profit';
 assert latest=overview->'lastExternalReset' and latest=user_row->'lastExternalReset'
    and latest=activity#>'{accounting,lastExternalReset}','Most recent external settlement differs between reports';
 if last_before is null then
  assert latest='null'::jsonb;
 else
  assert latest @> jsonb_build_object('before',last_before,'after',0) and (latest->>'at')::timestamptz is not null;
 end if;
 assert (activity#>>'{performance,approvedShareIQD}')::numeric=approved
    and (user_row->>'employeeShare')::numeric=approved and (user_row->>'approvedAmount')::numeric=approved
    and (user_row->>'supplierShare')::numeric=0,'A reset was counted as an approved payout';
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415301',true);
do $reset$
declare
 seller constant uuid:='00000000-0000-0000-0000-000000415302';
 other_id constant uuid:='00000000-0000-0000-0000-000000415303';
 prior text:=pg_temp.financial_state();
 company jsonb:=public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
 updated jsonb; period_summary jsonb;
 saved jsonb;
begin
 perform pg_temp.check_reports(seller,'{"earned":26201,"internalSettled":0,"externalSettled":25000.25,
    "externalCount":1,"settled":25000.25,"adjustments":0,"available":1200.75}',1200.75,25000.25);
 perform pg_temp.check_reports(other_id,'{"earned":-400.25,"externalSettled":0,"externalCount":0,
    "settled":0,"adjustments":0,"available":-400.25}',-400.25,null);

 saved:=pg_temp.adjust(seller,0);
 assert saved @> '{"before":1200.75,"after":0,"delta":-1200.75}';
 perform pg_temp.check_reports(seller,'{"earned":26201,"externalSettled":26201,"externalCount":2,
    "settled":26201,"adjustments":0,"available":0}',0,1200.75);
 saved:=pg_temp.adjust(other_id,0);
 assert saved @> '{"before":-400.25,"after":0,"delta":400.25}';
 perform pg_temp.check_reports(other_id,'{"earned":-400.25,"externalSettled":-400.25,"externalCount":1,
    "settled":-400.25,"adjustments":0,"available":0}',0,-400.25);

 -- A correction to a nonzero target stays separate, even after another reset.
 perform pg_temp.adjust(seller,90.99);
 perform pg_temp.check_reports(seller,'{"externalSettled":26201,"externalCount":2,"adjustments":90.99,"available":90.99}',90.99,1200.75);
 perform pg_temp.adjust(seller,0);
 perform pg_temp.check_reports(seller,'{"earned":26201,"internalSettled":0,"externalSettled":26291.99,
    "externalCount":3,"settled":26291.99,"adjustments":90.99,"available":0}',0,90.99);
 assert prior=pg_temp.financial_state(),'A reset changed cash, suppliers, ordinary settlements or checkpoints';
 updated:=public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
 assert updated-'userSettlements'=company-'userSettlements','Company results changed after a personal reset';
 assert (updated#>>'{userSettlements,externalSettled}')::numeric-(company#>>'{userSettlements,externalSettled}')::numeric=891.49
    and (updated#>>'{userSettlements,externalCount}')::int-(company#>>'{userSettlements,externalCount}')::int=3
    and (updated#>>'{userSettlements,remaining}')::numeric-(company#>>'{userSettlements,remaining}')::numeric=-800.50,
    'Company summary of personal balances does not reconcile';
 select jsonb_build_object('externalSettled',sum((r#>>'{period,externalSettled}')::numeric),
   'externalCount',sum((r#>>'{period,externalCount}')::int),'remaining',sum((r->>'remaining')::numeric))
 into period_summary
 from jsonb_array_elements(public.solar_profit_report_users(current_date-3,current_date-3)->'users')r;
 assert public.solar_profit_workspace('balance',null,jsonb_build_object(
   'ownerId','all','from',current_date-3,'to',current_date-3))->'userSettlements' @> period_summary,
   'Company settlement period does not match individual accounts at Baghdad midnight';
 assert not public.solar_profit_workspace('balance',null,'{"ownerId":"all","type":"sale"}') ? 'userSettlements',
    'A full-account settlement was attributed to a single sales channel';

 -- Closed periods keep their own movements. Today's balance always remains current.
 perform pg_temp.check_reports(seller,'{"earned":25000.25,"externalCount":0,"settled":0,"available":25000.25}',0,90.99,
    current_date-4,current_date-4);
 perform pg_temp.check_reports(seller,'{"earned":0,"externalCount":1,"externalSettled":25000.25,"available":-25000.25}',0,90.99,
    current_date-3,current_date-3);
 perform pg_temp.check_reports(seller,'{"earned":0,"externalCount":2,"externalSettled":1291.74,"adjustments":90.99,"available":-1200.75}',0,90.99,
    current_date,current_date);
end $reset$;
reset role;

-- Earnings after the last reset become available once. An ordinary approval
-- must close that amount only, even when it checkpoints the earlier resets.
insert into public.transactions(id,kind,total,subtotal,profit,fx_pricing,cash,payment_mode,created_by,cashbox_user_id,created_at)
 values(-415304,'sale',2500,2500,1500,true,false,'credit','00000000-0000-0000-0000-000000415302','00000000-0000-0000-0000-000000415302',clock_timestamp());
set local role authenticated;
do $later$
declare
 seller constant uuid:='00000000-0000-0000-0000-000000415302';
 req uuid:=gen_random_uuid();
 balance jsonb; preview jsonb; item jsonb;
 old_period jsonb:=jsonb_build_object('from',current_date-2,'to',current_date-2);
begin
 perform pg_temp.check_reports(seller,'{"earned":27701,"externalCount":3,"settled":26291.99,"adjustments":90.99,"available":1500}',1500,90.99);
 perform set_config('request.jwt.claim.sub',seller::text,true);
 -- The old sale is smaller than today's retained profit. A balance-only
 -- guard would let this already closed period consume the new earnings.
 preview:=public.solar_profit_workspace('overview',null,old_period);
 assert preview @> '{"available":1200.75,"retainedProfit":1500}';
 begin
  perform public.solar_profit_workspace('request',gen_random_uuid(),
    old_period||jsonb_build_object('expectedToken',preview->>'token'));
  raise exception 'A historical period closed externally was requested again';
 exception when serialization_failure then null; end;
 balance:=public.solar_profit_workspace('balance');
 preview:=public.solar_profit_workspace('overview');
 assert balance @> '{"cycle":{"kind":"reset","earned":1500,"available":1500},"remaining":1500}';
 assert balance->'period'=preview->'period' and balance->'lastExternalReset'=preview->'lastExternalReset';
 assert not balance ?| array['comparison','userSettlements'] and not preview ? 'userSettlements'
    and preview->>'externalAdjustmentToken' is null and preview->'externalAdjustments'='[]'::jsonb;
 begin
  perform public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
  raise exception 'Company settlement information exposed to seller';
 exception when insufficient_privilege then null; end;
 begin
  perform public.solar_profit_report_users();
  raise exception 'Other users’ settlements exposed to seller';
 exception when insufficient_privilege then null; end;
 item:=public.solar_profit_workspace('request',req,jsonb_build_object('expectedToken',preview->>'token'));
 assert item @> '{"profit":1500,"status":"pending"}';
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415301',true);
 preview:=public.solar_profit_workspace('overview',null,jsonb_build_object('ownerId',seller));
 select r into strict item from jsonb_array_elements(preview->'requests')r where r->>'id'=req::text;
 perform public.solar_profit_workspace('approve',gen_random_uuid(),jsonb_build_object('id',req,
   'expectedToken',item->>'token','share',1500,'collectionConfirmed',true,'settlementModel','owner_debit_supplier_charge'));
 perform pg_temp.check_reports(seller,'{"earned":27701,"internalSettled":1500,"externalCount":3,"externalSettled":26291.99,
    "settled":27791.99,"adjustments":90.99,"available":0}',0,90.99,null,null,1500);
end $later$;
reset role;
-- A legacy balance can retain finer precision than its posted sale. Keep
-- the opening difference separate from the amount actually reset.
insert into public.profiles(id,display_name,is_admin,user_type,active,permissions) values
 ('00000000-0000-0000-0000-000000415304','حساب الكسور',false,'admin_staff',true,'{"profit":true}');
insert into public.transactions(id,kind,total,subtotal,profit,fx_pricing,cash,payment_mode,created_by,cashbox_user_id)
 values(-415305,'sale',100,100,10.005,true,false,'credit','00000000-0000-0000-0000-000000415304','00000000-0000-0000-0000-000000415304');
set local role authenticated;
do $precision$
declare
 owner_id constant uuid:='00000000-0000-0000-0000-000000415304';
 saved jsonb;
begin
 saved:=pg_temp.adjust(owner_id,0);
 assert saved @> '{"before":10.005,"after":0,"checkpointOffset":0.005}';
 perform pg_temp.check_reports(owner_id,'{"earned":10.01,"internalSettled":0.005,"externalCount":1,
    "externalSettled":10.005,"settled":10.01,"adjustments":0,"available":0}',0,10.005);
end $precision$;
reset role;
set constraints all immediate;
rollback;
\echo PASS external resets across reports, activity, historical periods and later approved profit
