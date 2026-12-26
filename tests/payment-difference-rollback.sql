-- V4.5.1, run only on a local, migrated fixture with notifications stubbed.
\set ON_ERROR_STOP on
begin;
set local timezone='Asia/Baghdad';
set local plpgsql.check_asserts=on;
create function pg_temp.staff(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((451000+n)::text,12,'0'))::uuid
$$;
create function pg_temp.login(n int) returns void language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.staff(n)::text,true)
$$;
create function pg_temp.edit(is_system boolean,action text,request uuid,body jsonb) returns jsonb language sql as $$
 select case when is_system then public.solar_statement_system_payment(action,request,body)
 else public.solar_customer_payment_manage(action,request,body) end
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions)
 select pg_temp.staff(i),'اختبار التسديد '||i,'admin_staff',i=1,true,
   case when i=5 then '{"customerStatement":true,"cash":true}'::jsonb else
   '{"customerPayment":true,"systemPayment":true,"cash":true,"customerStatement":true,"deletionRequests":true}'::jsonb end
 from generate_series(1,5)i;
insert into public.customers(id,name,customer_type,owner_id)
 values(-451001,'عميل ردّ جملة','wholesale',pg_temp.staff(2)),(-451002,'عميل ردّ منظومة','system',pg_temp.staff(3));
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id,created_at)
 select id,case when customer_type='system' then 'system' else 'sale' end,'customer',id,name,1500000,'credit',false,owner_id,owner_id,
    (current_date-8)+time '11:00' from public.customers where id in(-451001,-451002);
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id,system_invoice_id,created_at)
 select id-10,case when customer_type='system' then 'system_payment' else 'customer_payment' end,'customer',id,name,2000000,
    'payment',true,owner_id,owner_id,case when customer_type='system' then id end,(current_date-7)+time '12:00'
 from public.customers where id in(-451001,-451002);
set local role authenticated;
do $$
declare n int; tid bigint; cid bigint; is_system boolean; ctx jsonb; payload jsonb; response jsonb; row_data jsonb;
 account jsonb; before_day jsonb; today jsonb; hist jsonb; refund_id bigint; first_key uuid; check_key uuid;
begin
 assert not has_function_privilege('authenticated','solar_private.payment_difference(text,uuid,jsonb,text)','EXECUTE');
 assert not has_function_privilege('anon','solar_private.payment_amounts(public.transactions,boolean)','EXECUTE');
 for n in 2..3 loop
  is_system:=n=3;
  cid:=-450999-n; tid:=cid-10;
  perform pg_temp.login(4);
  begin perform pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));raise exception 'Unrelated staff read';
  exception when insufficient_privilege then null;end;
  perform pg_temp.login(5);
  begin perform pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));raise exception 'Viewer edited payment';
  exception when insufficient_privilege then null;end;
  perform pg_temp.login(n);
  ctx:=pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));
  assert ctx @> '{"total":2000000,"originalTotal":2000000,"balance":-500000,"cashBalance":2000000,"datedDifference":true}',ctx::text;
  if is_system then assert ctx @> '{"invoiceRemaining":-500000}';end if;
  perform pg_temp.login(1);
  before_day:=public.solar_cash_statement(pg_temp.staff(n),current_date-7,current_date-7,'IQD')->'ledgers'->0;
  assert before_day @> '{"opening":0,"incoming":2000000,"closing":2000000}';
  ctx:=pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));
  first_key:=gen_random_uuid();
  payload:=jsonb_build_object('id',tid,'amount',1500000,'reason','تعديل الفاتورة','expectedToken',ctx->>'token');
  begin perform pg_temp.edit(is_system,'update',gen_random_uuid(),payload||jsonb_build_object('ownerId',pg_temp.staff(1)));
   raise exception 'Redirected cashier';exception when sqlstate '22023' then null;end;
  response:=pg_temp.edit(is_system,'update',first_key,payload);
  assert response @> '{"total":1500000,"delta":-500000,"netBefore":2000000,"cashBefore":2000000,"cashAfter":1500000,"remaining":0,"mode":"payment_refund"}',response::text;
  assert (response->>'postedAt')::timestamptz::date=current_date;
  refund_id:=(response->>'movementId')::bigint;
  assert refund_id<>tid and response->'movementReceiptNo'<>response->'receiptNo';
  assert response=pg_temp.edit(is_system,'update',first_key,payload),'duplicate request';
  begin perform pg_temp.edit(is_system,'update',first_key,payload||'{"amount":1000000}');raise exception 'key collision';
   exception when sqlstate 'PT409' then null;end;
  begin perform pg_temp.edit(is_system,'update',gen_random_uuid(),payload);raise exception 'stale preview';
   exception when sqlstate 'PT409' then null;end;
  assert (public.solar_cash_statement(pg_temp.staff(1),current_date,current_date,'IQD')->'ledgers'->0->>'closing')::numeric=0;
  account:=public.solar_user_activity(jsonb_build_object('ownerId',pg_temp.staff(n),'from',current_date,'to',current_date));
  assert account->'collections' @> '{"IQD":-500000,"count":1}', (account->'collections')::text;
  account:=public.solar_user_activity(jsonb_build_object('ownerId',pg_temp.staff(n),'from',current_date-7,'to',current_date));
  assert account->'collections' @> '{"IQD":1500000,"count":2}';
  perform pg_temp.login(n);
  today:=public.solar_cash_statement(null,current_date,current_date,'IQD')->'ledgers'->0;
  assert today @> '{"opening":2000000,"incoming":0,"outgoing":500000,"closing":1500000}',today::text;
  row_data:=today->'rows'->0;
  assert row_data->>'kind'=case when is_system then 'system_refund' else 'customer_refund' end
    and row_data @> '{"delta":-500000,"balance":1500000,"isAdjustment":true,"canAdjustPayment":false}',row_data::text;
  assert row_data->'parentReceiptNo'=ctx->'receiptNo';
  row_data:=public.solar_cash_statement(null,current_date-7,current_date-7,'IQD')->'ledgers'->0;
  assert row_data @> '{"opening":0,"incoming":2000000,"outgoing":0,"closing":2000000}';
  assert row_data->'rows'->0 @> '{"delta":2000000,"balance":2000000,"canAdjustPayment":true}';
  row_data:=public.solar_cash_movement_detail('tx:'||refund_id);
  assert row_data @> '{"delta":-500000,"before":2000000,"after":1500000,"netTotal":1500000,"isAdjustment":true}',row_data::text;
  hist:=public.solar_payment_history('list',jsonb_build_object('from',current_date));
  assert (hist->>'count')::int=1 and hist->'rows'->0 @> '{"isAdjustment":true,"amount":-500000}',hist::text;
  hist:=public.solar_payment_history('get',jsonb_build_object('id',refund_id))->'receipt';
  assert hist @> '{"reason":"تعديل الفاتورة","balanceBasis":"issued","oldBalance":-500000,"remaining":0}';
  assert hist @> '{"mode":"payment_refund","netBefore":2000000,"netTotal":1500000,"total":-500000,"remaining":0,"oldBalance":-500000}',hist::text;
  hist:=public.solar_payment_history('get',jsonb_build_object('id',tid))->'receipt';
  assert hist @> '{"total":2000000,"netTotal":1500000,"hasAdjustments":true}' and jsonb_array_length(hist->'adjustments')=1,hist::text;
  hist:=public.solar_customer_documents(cid)->'rows';
  assert exists(select from jsonb_array_elements(hist)x where x->'receipt' @> '{"mode":"payment_refund","total":-500000}'),hist::text;
  account:=public.solar_customer_statement(cid);
  assert (account->>'balance')::numeric=0 and jsonb_array_length(account->'rows')=3,account::text;
  assert exists(select from jsonb_array_elements(account->'rows')r where r->'id'=to_jsonb(refund_id)
    and r @> '{"cash":true,"total":-500000,"effect":500000,"canEditReceipt":false,"canDeleteReceipt":false}'),account::text;
  if is_system then
   account:=public.solar_system_payment_context(cid);
   assert account->'systems'->0 @> '{"remaining":0,"paid":1500000}',account::text;
  else
   hist:=public.solar_customer_payment_manage('list',null,jsonb_build_object('customerId',cid));
   assert jsonb_array_length(hist->'rows')=1 and hist->'rows'->0 @> '{"netTotal":1500000}';
  end if;
  begin perform pg_temp.edit(is_system,'get',null,jsonb_build_object('id',refund_id));raise exception 'recursive edit';
  exception when insufficient_privilege then null;end;
  ctx:=pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));
  assert ctx @> '{"total":1500000,"originalTotal":2000000,"balance":0,"cashBalance":1500000}';
  payload:=payload||jsonb_build_object('expectedToken',ctx->>'token');
  begin perform pg_temp.edit(is_system,'update',gen_random_uuid(),payload||'{"amount":-5}');raise exception 'over-refund';
   exception when sqlstate '22023' then null;end;
  begin perform pg_temp.edit(is_system,'update',gen_random_uuid(),payload||'{"amount":1500001}');raise exception 'overpayment';
   exception when raise_exception then if sqlerrm not like '%المبلغ أكبر%' then raise;end if;end;
  response:=pg_temp.edit(is_system,'update',gen_random_uuid(),payload||'{"amount":1300000}');
  assert response @> '{"delta":-200000,"remaining":200000,"cashAfter":1300000}';
  ctx:=pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));
  response:=pg_temp.edit(is_system,'update',gen_random_uuid(),payload||jsonb_build_object('expectedToken',ctx->>'token','amount',1400000));
  assert response @> '{"delta":100000,"total":1400000,"remaining":100000,"cashAfter":1400000,"mode":"payment_supplement"}';
  ctx:=pg_temp.edit(is_system,'get',null,jsonb_build_object('id',tid));
  response:=pg_temp.edit(is_system,'update',gen_random_uuid(),payload||jsonb_build_object('expectedToken',ctx->>'token','amount',0));
  assert response @> '{"delta":-1400000,"cashAfter":0,"total":0,"remaining":1500000}';
  perform pg_temp.login(4);
  begin perform public.solar_payment_history('get',jsonb_build_object('id',refund_id));raise exception 'foreign child shown';exception when insufficient_privilege then null;end;
 end loop;
end $$;
reset role;
do $$begin
 assert (select count(*)=8 from solar_private.receipt_change_audit where action='payment_difference');
 assert (select count(*)=2 from public.transactions where id in(-451011,-451012) and total=2000000 and created_at::date=current_date-7);
 assert (select count(*)=2 from public.transactions where total=-500000 and cashbox_user_id<>created_by and created_by=pg_temp.staff(1));
 begin update public.transactions set total=300000 where id=-451011;raise exception 'rewritten original';exception when sqlstate 'PT409' then null;end;
end $$;
-- The editor is usable with the payment grant alone. The cashier's balance is
-- not returned to that user, including on a replay and on a notes-only change.
update public.profiles set permissions='{"customerPayment":true,"customerStatement":true}' where id=pg_temp.staff(4);
insert into public.customers(id,name,customer_type,owner_id) values (-451004,'اختبار حماية القاصة','wholesale',pg_temp.staff(4));
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id,created_at)
 values (-451004,'sale','customer',-451004,'اختبار حماية القاصة',1500000,'credit',false,pg_temp.staff(4),pg_temp.staff(4),current_date-8),
 (-451014,'customer_payment','customer',-451004,'اختبار حماية القاصة',2000000,'payment',true,pg_temp.staff(4),pg_temp.staff(4),current_date-7),
 (-451024,'cash_expense',null,null,'',1450000,'cash',true,pg_temp.staff(4),pg_temp.staff(4),current_date-1);
insert into solar_private.user_debt_limits(owner_id,limit_iqd,checked_debt,revision,changed_by)
 values(pg_temp.staff(4),0,0,1,pg_temp.staff(1));
set local role authenticated;
do $$
declare c jsonb;r jsonb;request uuid:=gen_random_uuid();payload jsonb;
begin
 perform pg_temp.login(4);
 c:=pg_temp.edit(false,'get',null,'{"id":-451014}');
 assert not(c?'cashBalance') and c->>'cashOwnerName' is not null;
 payload:=jsonb_build_object('id',-451014,'expectedToken',c->>'token','amount',1500000);
 begin perform pg_temp.edit(false,'update',request,payload||'{"amount":1400000}');raise exception 'insufficient cash accepted';
 exception when sqlstate 'P0002' then null;end;
 begin perform pg_temp.edit(false,'update',request,payload||'{"amount":1480000}');raise exception 'debt cap bypassed';
 exception when sqlstate 'PT409' then if sqlerrm not like '%سقف الدين%' then raise; end if; end;
 begin perform pg_temp.edit(false,'update',request,payload||'{"amount":1500000.001}');raise exception 'invalid scale';
 exception when sqlstate '22023' then null;end;
 begin perform pg_temp.edit(false,'update',request,payload||'{"date":"2020-01-01"}');raise exception 'backdate accepted';
 exception when sqlstate '22023' then null;end;
 r:=pg_temp.edit(false,'update',request,payload);
 assert r=pg_temp.edit(false,'update',request,payload) and (r->>'remaining')::numeric=0;
 assert not(r?|array['cashBefore','cashAfter']);
 c:=pg_temp.edit(false,'get',null,'{"id":-451014}');
 r:=pg_temp.edit(false,'update',gen_random_uuid(),payload||jsonb_build_object('expectedToken',c->>'token','notes','توضيح'));
 assert not(r?|array['cashBefore','cashAfter']) and r->>'movementId' is null and (r->>'delta')::numeric=0;
 assert (pg_temp.edit(false,'get',null,'{"id":-451014}')->>'notes')='توضيح';
end $$;
reset role;
do $$begin
 assert solar_private.cash_balance(pg_temp.staff(4))=50000;
 assert (select count(*)=1 from public.transactions where party_id=-451004 and payment_mode='payment_refund');
 assert (select count(*)=1 from solar_private.receipt_change_audit where action='payment_note' and transaction_id=-451014);
end $$;
-- Acknowledgements left in the retry cache by earlier releases stay read-only.
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id)
 values(-451034,'customer_payment','customer',-451001,'عميل ردّ جملة',1,'payment',true,pg_temp.staff(1),pg_temp.staff(2));
insert into solar_private.finance_requests(request_id,actor_id,action,payload,response) values
 (pg_temp.staff(10),pg_temp.staff(2),'customer_payment_update','{"id":-451034,"amount":1}',
 '{"id":-451034,"total":1,"remaining":-1,"party":"private","receiptNo":45,"cashAfter":1,"action":"update"}');
set local role authenticated;
do $legacy$
declare ack jsonb;
begin
 perform pg_temp.login(2);
 ack:=pg_temp.edit(false,'update',pg_temp.staff(10),'{"id":-451034,"amount":1}');
 assert ack @> '{"receiptRestricted":true,"id":null,"receiptNo":null,"remaining":-1}' and ack::text not like '%private%';
 perform pg_temp.login(4);
 begin perform pg_temp.edit(false,'update',pg_temp.staff(10),'{"id":-451034,"amount":1}');
  raise exception 'legacy acknowledgement visible to another operator';exception when insufficient_privilege then null;end;
end $legacy$;
reset role;
do $count$begin
 assert (select count(*)=9 from solar_private.receipt_change_audit where action='payment_difference');
end $count$;
rollback;
