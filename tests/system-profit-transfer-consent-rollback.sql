-- Isolated database only. Exercise the normal invoice, installation, profit and notification paths.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,user_type,permissions,is_admin,phone) values
 ('00000000-0000-0000-0000-000000414501','consent_audit_admin','مدير الاختبار','admin_staff','{}',true,'07700001001'),
 ('00000000-0000-0000-0000-000000414502','consent_audit_seller','بائع المنظومة','admin_staff','{"system":true,"installations":true,"profit":true,"profitSettlement":true,"profitUsesWholesalePrice":true}',false,'07700001002'),
 ('00000000-0000-0000-0000-000000414503','consent_audit_receiver','مستلم الربح','admin_staff','{"profit":true,"profitSettlement":true}',false,'07700001003'),
 ('00000000-0000-0000-0000-000000414504','consent_audit_engineer','مهندس التركيب','installer','{}',false,'07700001004'),
 ('00000000-0000-0000-0000-000000414505','consent_audit_other','طرف ثالث','admin_staff','{"profit":true}',false,'07700001005'),
 ('00000000-0000-0000-0000-000000414506','consent_audit_disabled','حساب موقوف','admin_staff','{"profit":true}',false,'07700001006');
update public.profiles set active=false where id='00000000-0000-0000-0000-000000414506';
insert into public.customers(id,name,customer_type,owner_id) values(-414501,'QA-SECRET-CUSTOMER','system','00000000-0000-0000-0000-000000414502');
insert into public.products(id,code,name,qty,cost) values(-414501,'CONSENT-AUDIT','لوح اختبار',20,100);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-414501,20)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-414501,true,140);

create function pg_temp.login(n integer) returns void language sql as $$
 select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000041450'||n,true);
$$;
create function pg_temp.blocked(action text,command uuid,payload jsonb) returns void language plpgsql as $$
begin
 perform public.solar_profit_handoff(action,command,payload);
 raise exception using errcode='ZA145',message='Unexpected success for restricted profit action '||action;
exception when insufficient_privilege or sqlstate 'PT409' or invalid_parameter_value or raise_exception then null;
end $$;
create function pg_temp.admin_move(receipt bigint,destination uuid) returns void language plpgsql as $$
declare cmd jsonb:=jsonb_build_object('invoiceIds',jsonb_build_array(receipt),'ownerId',destination); quote jsonb;
begin
 quote:=public.solar_profit_transfer('preview',null,cmd);
 perform public.solar_profit_transfer('apply',gen_random_uuid(),cmd||jsonb_build_object('expectedToken',quote->>'token'));
end $$;

set local role authenticated;
select pg_temp.login(2);
select set_config('test.consent_receipt',public.solar_invoice_save(gen_random_uuid(),
 '{"kind":"system","mode":"credit","partyId":-414501,"party":"QA-SECRET-CUSTOMER","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000414504","customerAddress":"عنوان سري للاختبار","total":900,"items":[{"id":-414501,"qty":2,"price":0}]}')->>'id',true);
do $$declare doc bigint:=current_setting('test.consent_receipt')::bigint;
begin
 perform pg_temp.blocked('request',gen_random_uuid(),jsonb_build_object('invoiceId',doc,'recipientId','00000000-0000-0000-0000-000000414503','amount',620));
end $$;
reset role;
update public.transactions set warehouse_status='ready' where id=current_setting('test.consent_receipt')::bigint;
set local role authenticated;
select pg_temp.login(4);
select public.solar_installation_action(current_setting('test.consent_receipt')::bigint,0,'start') is not null;
select public.solar_installation_action(current_setting('test.consent_receipt')::bigint,1,'complete','{"checks":{"materials":true,"tested":true,"handover":true},"notes":"تم التسليم","expenses":[]}') is not null;
select pg_temp.login(2);
select public.solar_installation_action(current_setting('test.consent_receipt')::bigint,2,'close','{"amount":60}') is not null;
reset role;

create function pg_temp.financial_snapshot() returns jsonb language sql stable as $$
 select jsonb_build_array(
 (select jsonb_agg(to_jsonb(t) order by id) from public.transactions t),
 (select jsonb_agg(to_jsonb(i) order by id) from public.transaction_items i),
 (select jsonb_agg(to_jsonb(t) order by id) from public.customers t),
 (select jsonb_agg(to_jsonb(t) order by id) from public.products t),
 (select jsonb_agg(to_jsonb(t) order by warehouse_id,product_id) from solar_private.warehouse_stocks t),
 (select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text) from public.cash_ledger t),
 (select jsonb_agg(to_jsonb(t) order by id) from public.solar_cash_entries t),
 (select jsonb_agg(to_jsonb(t) order by invoice_id,product_id) from solar_private.personal_price_items t));
$$;
create temporary table consent_original as select pg_temp.financial_snapshot() data;
set local role authenticated;
select pg_temp.login(2);
do $case$
declare
 admin constant uuid:='00000000-0000-0000-0000-000000414501';
 seller constant uuid:='00000000-0000-0000-0000-000000414502';
 receiver constant uuid:='00000000-0000-0000-0000-000000414503';
 other_id constant uuid:='00000000-0000-0000-0000-000000414505';
 doc bigint:=current_setting('test.consent_receipt')::bigint;
 cmd jsonb:=jsonb_build_object('invoiceId',doc,'recipientId',receiver,'amount',560,'note','تسليم رسمي');
 req uuid; decision uuid; r jsonb; approved jsonb; item jsonb; incoming jsonb; opaque text; signed_profit numeric;
begin
 -- 900 - (2 * 140) - 60 = 560 personally; 900 - (2 * 100) - 60 = 640 for the company.
 perform pg_temp.login(1);
 assert (public.solar_company_profit_detail('tx:'||doc,seller)#>>'{breakdown,netProfit}')::numeric=640;
 perform pg_temp.login(2);
 r:=public.solar_profit_handoff('systems',null,jsonb_build_object('invoiceId',doc));
 assert exists(select from jsonb_array_elements(r->'rows') e where (e->>'amount')::numeric=560);
 perform pg_temp.blocked('request',gen_random_uuid(),cmd||jsonb_build_object('recipientId',seller));
 perform pg_temp.blocked('request',gen_random_uuid(),cmd||'{"recipientId":"00000000-0000-0000-0000-000000414504"}');
 perform pg_temp.blocked('request',gen_random_uuid(),cmd||'{"recipientId":"00000000-0000-0000-0000-000000414506"}');
 perform pg_temp.blocked('request',gen_random_uuid(),cmd||'{"amount":999}');
 perform pg_temp.login(5);
 perform pg_temp.blocked('request',gen_random_uuid(),cmd);

 -- A decline never moves profit. Repeating a command cannot create another request or notification.
 perform pg_temp.login(2);
 req:=gen_random_uuid(); decision:=gen_random_uuid();
 r:=public.solar_profit_handoff('request',req,cmd);
 assert r->>'id'=req::text and r->>'status'='pending';
 assert public.solar_profit_handoff('request',req,cmd)=r;
 perform pg_temp.blocked('request',req,cmd||'{"note":"different"}');
 perform pg_temp.blocked('request',gen_random_uuid(),cmd||jsonb_build_object('recipientId',other_id));
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=560;
 perform pg_temp.blocked('accept',gen_random_uuid(),jsonb_build_object('id',req));
 perform pg_temp.login(5);
 incoming:=public.solar_profit_handoff('requests',null,jsonb_build_object('id',req));
 assert jsonb_array_length(incoming->'rows')=0,'third party retrieved a private request';
 perform pg_temp.blocked('accept',gen_random_uuid(),jsonb_build_object('id',req));
 perform pg_temp.login(3);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 incoming:=public.solar_profit_handoff('requests',null,jsonb_build_object('id',req));
 item:=incoming#>'{rows,0}';
 assert item->>'senderId'=seller::text and item->>'recipientId'=receiver::text and (item->>'amount')::numeric=560;
 assert (item->>'receiptRestricted')::boolean and item->>'receiptNo' is null and item->>'invoiceId'<>doc::text;
 assert strpos(incoming::text,'QA-SECRET-CUSTOMER')=0 and strpos(incoming::text,'عنوان سري')=0;
 perform pg_temp.blocked('cancel',gen_random_uuid(),jsonb_build_object('id',req));
 r:=public.solar_profit_handoff('decline',decision,jsonb_build_object('id',req));
 assert r->>'status'='declined';
 assert public.solar_profit_handoff('decline',decision,jsonb_build_object('id',req))=r;
 perform pg_temp.blocked('accept',gen_random_uuid(),jsonb_build_object('id',req));
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 perform pg_temp.login(2);
 req:=gen_random_uuid();
 perform public.solar_profit_handoff('request',req,cmd);
 assert public.solar_profit_handoff('cancel',gen_random_uuid(),jsonb_build_object('id',req))->>'status'='cancelled';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=560;

 -- An intervening administrator transfer invalidates this instance even when ownership returns.
 begin
  req:=gen_random_uuid();
  perform public.solar_profit_handoff('request',req,cmd);
  perform pg_temp.login(1);
  perform pg_temp.admin_move(doc,other_id);
  perform pg_temp.admin_move(doc,seller);
  perform pg_temp.login(3);
  begin
   r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
   assert r->>'status'='expired','approval resurrected an old transfer';
  exception when sqlstate 'PT409' then null;
  end;
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
  raise exception using errcode='Z4145',message='restore admin override variant';
 exception when sqlstate 'Z4145' then null;
 end;

 -- Reopening and correcting the installation payout changes the signed quote.
 begin
  req:=gen_random_uuid();
  perform public.solar_profit_handoff('request',req,cmd);
  perform pg_temp.login(1);
  perform public.solar_installation_action(doc,3,'reopen');
  perform public.solar_installation_action(doc,4,'close','{"amount":65}');
  perform pg_temp.login(3);
  r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
  assert r->>'status'='expired','accepted a different profit than the offered amount';
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
  raise exception using errcode='Z4145',message='restore corrected payout variant';
 exception when sqlstate 'Z4145' then null;
 end;

 -- The receiver must consent to the exact signed amount, even for a loss or zero.
 foreach signed_profit in array array[-80::numeric,0::numeric] loop
  begin
   perform pg_temp.login(1);
   perform public.solar_installation_action(doc,3,'reopen');
   perform public.solar_installation_action(doc,4,'close',jsonb_build_object('amount',620-signed_profit));
   perform pg_temp.login(2);
   req:=gen_random_uuid();
   r:=public.solar_profit_handoff('request',req,cmd||jsonb_build_object('amount',signed_profit));
   assert (r->>'amount')::numeric=signed_profit;
   perform pg_temp.login(3);
   assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
   r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
   assert r->>'status'='accepted' and (r->>'amount')::numeric=signed_profit;
   assert (public.solar_profit_workspace('overview')->>'available')::numeric=signed_profit;
   perform pg_temp.login(2);
   assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
   raise exception using errcode='Z4145',message='restore signed offer variant';
  exception when sqlstate 'Z4145' then null;
  end;
 end loop;

 -- A later pending settlement claims this very source, preventing a simultaneous profit transfer.
 begin
  req:=gen_random_uuid();
  perform public.solar_profit_handoff('request',req,cmd);
  r:=public.solar_profit_workspace('overview');
  perform public.solar_profit_workspace('request',gen_random_uuid(),jsonb_build_object('expectedToken',r->>'token'));
  perform pg_temp.login(3);
  begin
   r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
   assert r->>'status'='expired','transfer ignored pending settlement';
  exception when sqlstate 'PT409' then null;
  end;
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
  raise exception using errcode='Z4145',message='restore pending settlement variant';
 exception when sqlstate 'Z4145' then null;
 end;

 -- Paying the sender's earnings out after submission must also invalidate the offer.
 begin
  req:=gen_random_uuid();
  perform public.solar_profit_handoff('request',req,cmd);
  perform pg_temp.login(1);
  perform public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',seller,'mode','capital_deposit','currency','IQD','amount',1000,'note','تمويل اختبار'));
  perform public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',seller,'mode','distribution','currency','IQD','amount',100,'note','صرف ربح اختباري'));
  perform pg_temp.login(3);
  r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
  assert r->>'status'='expired','paid-out profit transferred';
  perform pg_temp.login(2);
  perform pg_temp.blocked('request',gen_random_uuid(),cmd);
  raise exception using errcode='Z4145',message='restore withdrawn profit variant';
 exception when sqlstate 'Z4145' then null;
 end;

 -- After approval of a settlement its pending snapshot is replaced by a checkpoint.
 begin
  req:=gen_random_uuid();
  perform public.solar_profit_handoff('request',req,cmd);
  r:=public.solar_profit_workspace('overview');
  perform public.solar_profit_workspace('request',gen_random_uuid(),jsonb_build_object('expectedToken',r->>'token'));
  perform pg_temp.login(1);
  r:=public.solar_profit_workspace('overview',null,jsonb_build_object('ownerId',seller))->'requests'->0;
  perform public.solar_profit_workspace('approve',gen_random_uuid(),jsonb_build_object(
   'id',r->>'id','expectedToken',r->>'token','share',560,'cashOwnerId',seller,
   'collectionConfirmed',true,'settlementModel','owner_debit_supplier_charge'));
  perform pg_temp.login(3);
  r:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
  assert r->>'status'='expired','already checkpointed profit transferred';
  perform pg_temp.login(2);
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
  perform pg_temp.blocked('request',gen_random_uuid(),cmd);
  raise exception using errcode='Z4145',message='restore settled variant';
 exception when sqlstate 'Z4145' then null;
 end;

 req:=gen_random_uuid(); decision:=gen_random_uuid();
 perform pg_temp.login(2);
 perform public.solar_profit_handoff('request',req,cmd);
 perform set_config('test.approved_request',req::text,true);
 perform pg_temp.login(3);
 approved:=public.solar_profit_handoff('accept',decision,jsonb_build_object('id',req));
 assert approved->>'status'='accepted' and (approved->>'amount')::numeric=560;
 assert public.solar_profit_handoff('accept',decision,jsonb_build_object('id',req))=approved;
 assert approved - array['id','status','amount']='{}','sensitive details in acceptance acknowledgement';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=560;
 r:=public.solar_profit_detail('tx:'||doc);
 assert r->'invoice'='null'::jsonb and (r->'breakdown' is null or r->'breakdown'='null'::jsonb);
 perform pg_temp.login(2);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 assert jsonb_array_length(public.solar_profit_handoff('systems',null,jsonb_build_object('invoiceId',doc))->'rows')=0;
 perform pg_temp.login(1);
 assert (public.solar_company_profit_detail('tx:'||doc,receiver)#>>'{breakdown,netProfit}')::numeric=640;

 -- A profit-only beneficiary may forward the same signed profit using a viewer-scoped reference.
 perform pg_temp.login(3);
 r:=public.solar_profit_handoff('systems',null,'{}');
 select e->>'invoiceId' into strict opaque from jsonb_array_elements(r->'rows') e where (e->>'amount')::numeric=560;
 assert opaque like 'restricted:%' and strpos(r::text,'QA-SECRET-CUSTOMER')=0;
 req:=gen_random_uuid();
 cmd:=jsonb_build_object('invoiceId',opaque,'recipientId',other_id,'amount',560);
 perform public.solar_profit_handoff('request',req,cmd);
 perform pg_temp.login(5);
 perform public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',req));
 perform pg_temp.login(3);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 assert public.solar_profit_handoff('request',req,cmd)->>'id'=req::text,'forwarding retry lost the original receipt reference';
 perform pg_temp.login(5);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=560;
end $case$;
reset role;
do $verify$
declare receipt bigint:=current_setting('test.consent_receipt')::bigint;
begin
 assert pg_temp.financial_snapshot()=(select data from consent_original),'cash, stock, invoice, pricing or customer changed';
 assert (select count(*)=2 and sum(profit)=1120 from solar_private.invoice_profit_owner_audit where invoice_id=receipt);
 assert (select count(*)=1 from solar_private.invoice_profit_owners where invoice_id=receipt and revision=2);
 assert (select count(*)=2 from public.solar_notifications where profit_transfer_request_id=current_setting('test.approved_request')::uuid);
 assert exists(select from public.solar_notifications where profit_transfer_request_id=current_setting('test.approved_request')::uuid
  and user_id='00000000-0000-0000-0000-000000414503' and event='profit_transfer_requested' and read_at is not null
  and strpos(body,'بائع المنظومة')>0);
 assert exists(select from public.solar_notifications where profit_transfer_request_id=current_setting('test.approved_request')::uuid
  and user_id='00000000-0000-0000-0000-000000414502' and event='profit_transfer_decided' and strpos(body,'مستلم الربح')>0);
 assert not exists(select from public.solar_notifications where profit_transfer_request_id is not null
  and (strpos(title||body,'QA-SECRET-CUSTOMER')>0 or job_id is not null));
 assert not has_function_privilege('anon','public.solar_profit_handoff(text,uuid,jsonb)','execute');
 assert not has_table_privilege('authenticated','solar_private.profit_handoff_requests','select');
 assert not has_table_privilege('authenticated','solar_private.profit_handoff_requests','update');
 assert solar_private.reset_snapshot() ? 'solar_private.profit_handoff_requests','requests missing from reset backup';
end $verify$;
set constraints all immediate;
rollback;
