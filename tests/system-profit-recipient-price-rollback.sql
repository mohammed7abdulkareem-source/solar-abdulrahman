-- Run in an isolated database. The seller's cost basis and the recipient's
-- agreed material price intentionally produce two different earnings figures.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,user_type,permissions,is_admin,phone) values
 ('00000000-0000-0000-0000-000000414601','basis_admin_4146','مدير الاختبار','admin_staff','{}',true,'07700000001'),
 ('00000000-0000-0000-0000-000000414602','basis_sender_4146','بائع المنظومة','admin_staff','{"profit":true,"sale":true,"system":true,"installations":true}',false,'07700000002'),
 ('00000000-0000-0000-0000-000000414603','basis_receiver_4146','مستلم بالسعر المقرر','admin_staff','{"profit":true,"profitSettlement":true,"profitUsesWholesalePrice":true}',false,'07700000003'),
 ('00000000-0000-0000-0000-000000414604','basis_engineer_4146','مهندس التركيب','installer','{}',false,'07700000004'),
 ('00000000-0000-0000-0000-000000414605','basis_late_4146','مستلم بتفعيل لاحق','admin_staff','{"profit":true}',false,'07700000005');
insert into public.customers(id,name,customer_type,owner_id) values
 (-414601,'زبون سعر المنظومة','system','00000000-0000-0000-0000-000000414602'),
 (-414602,'زبون بيع الجملة','wholesale','00000000-0000-0000-0000-000000414602');
insert into public.products(id,code,name,qty,cost) values
 (-414601,'REF-4146','لوح مسعّر',20,100),(-414602,'COST-4146','بطارية بالسعر التلقائي',20,180);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-414601,20),(1,-414602,20)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-414601,true,275),(-414602,true,210);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-414601,true,140),(-414602,false,400);

create function pg_temp.login(person integer) returns void language sql as $$
 select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000041460'||person,true)
$$;
set local role authenticated;
select pg_temp.login(2);
select set_config('test.recipient_price_invoice',public.solar_invoice_save(gen_random_uuid(),
 '{"kind":"system","mode":"credit","partyId":-414601,"party":"زبون سعر المنظومة","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000414604","customerAddress":"موقع اختبار","total":900,"items":[{"id":-414601,"qty":2,"price":0},{"id":-414602,"qty":1,"price":0}]}')->>'id',true);
reset role;
update public.transactions set warehouse_status='ready' where id=current_setting('test.recipient_price_invoice')::bigint;
set local role authenticated;
select pg_temp.login(4);
select public.solar_installation_action(current_setting('test.recipient_price_invoice')::bigint,0,'start') is not null;
select public.solar_installation_action(current_setting('test.recipient_price_invoice')::bigint,1,'complete',
 '{"checks":{"materials":true,"tested":true,"handover":true},"notes":"تم التسليم","expenses":[]}') is not null;
select pg_temp.login(2);
select public.solar_installation_action(current_setting('test.recipient_price_invoice')::bigint,2,'close','{"amount":60}') is not null;
reset role;

-- Later price-list edits must not change the unit prices captured at issuance.
update solar_private.wholesale_product_prices set minimum_price=300 where product_id=-414601;
update solar_private.system_product_prices set minimum_price=280 where product_id=-414601;
-- Enabling a previously unselected user after the sale is prospective.
set local role authenticated;
select pg_temp.login(1);
select public.solar_profit_basis_users('save',gen_random_uuid(),jsonb_build_object(
 'token',public.solar_profit_basis_users()->>'token','changes','[{"id":"00000000-0000-0000-0000-000000414605","enabled":true}]'::jsonb)) is not null;
do $test$
declare
 receipt bigint:=current_setting('test.recipient_price_invoice')::bigint;
 receiver constant uuid:='00000000-0000-0000-0000-000000414603';
 sender constant uuid:='00000000-0000-0000-0000-000000414602';
 late_receiver constant uuid:='00000000-0000-0000-0000-000000414605';
 request_key uuid:=gen_random_uuid();
 params jsonb:=jsonb_build_object('invoiceId',receipt);
 quote jsonb; response jsonb; balance jsonb; directory_row jsonb; admin_command jsonb;
begin
 -- Company margin = 900 - (2 x 100 + 180) - 60 = 460.
 -- Agreed personal margin = 900 - (2 x 140 + 180) - 60 = 380.
 assert (public.solar_company_profit_detail('tx:'||receipt,sender)#>>'{breakdown,netProfit}')::numeric=460;
 perform pg_temp.login(2);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=460;
 assert (public.solar_profit_handoff('systems',null,params)#>>'{rows,0,amount}')::numeric=460;
 assert (public.solar_profit_handoff('systems',null,params||jsonb_build_object('recipientId',late_receiver))
         #>>'{rows,0,amount}')::numeric=460,'later activation changed pre-activation receipt';
 params:=params||jsonb_build_object('recipientId',receiver);
 quote:=public.solar_profit_handoff('systems',null,params);
 assert (quote#>>'{rows,0,amount}')::numeric=380,'recipient quote ignored the agreed material price or the frozen cost fallback';
 -- A previous distribution of 30 leaves 430 with the sender, between
 -- the receiver's 380 and the source debit of 460. Both paths must guard 460.
 begin
  perform pg_temp.login(1);
  perform public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',sender,'mode','capital_deposit','currency','IQD','amount',1000,'note','تمويل اختبار'));
  perform public.solar_cash_save(gen_random_uuid(),jsonb_build_object('ownerId',sender,'mode','distribution','currency','IQD','amount',30,'note','توزيع اختبار'));
  perform pg_temp.login(2);
  assert jsonb_array_length(public.solar_profit_handoff('systems',null,params)->'rows')=0;
  begin
   perform public.solar_profit_handoff('request',gen_random_uuid(),params||'{"amount":380}');
   raise exception 'Transferred more profit than the sender retained' using errcode='ZFAIL';
  exception when sqlstate 'PT409' then null;
  end;
  perform pg_temp.login(1);
  begin
   perform public.solar_profit_transfer('preview',null,jsonb_build_object('invoiceIds',jsonb_build_array(receipt),'ownerId',receiver));
   raise exception 'Administrator bypassed source retained profit' using errcode='ZFAIL';
  exception when raise_exception or sqlstate 'PT409' then null;
  end;
  raise exception using errcode='Z4146',message='Restore full source balance for acceptance';
 exception when sqlstate 'Z4146' then null;
 end;
 -- The existing direct administrator flow quotes and posts the same personal margin.
 begin
  perform pg_temp.login(1);
  admin_command:=jsonb_build_object('invoiceIds',jsonb_build_array(receipt),'ownerId',receiver);
  quote:=public.solar_profit_transfer('preview',null,admin_command);
  assert (quote->>'total')::numeric=380 and (quote#>>'{rows,0,profit}')::numeric=380,'admin preview quoted company profit';
  response:=public.solar_profit_transfer('apply',gen_random_uuid(),admin_command||jsonb_build_object('expectedToken',quote->>'token'));
  assert (response->>'total')::numeric=380;
  perform pg_temp.login(3);
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=380;
  raise exception using errcode='Z4146',message='Restore direct-transfer branch for the consent scenario';
 exception when sqlstate 'Z4146' then null;
 end;
 begin
  perform public.solar_profit_handoff('request',gen_random_uuid(),params||'{"amount":460}');
  raise exception 'Wrong preview amount accepted';
 exception when sqlstate 'PT409' then null;
 end;
 response:=public.solar_profit_handoff('request',request_key,params||'{"amount":380}');
 assert (response->>'amount')::numeric=380 and response->>'status'='pending';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=460;
 perform pg_temp.login(3);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 assert (public.solar_profit_handoff('requests',null,jsonb_build_object('id',request_key))#>>'{rows,0,amount}')::numeric=380;
 response:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',request_key));
 assert response->>'status'='accepted' and (response->>'amount')::numeric=380;
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=380,'settlement used company profit';
 balance:=public.solar_profit_workspace('balance',null,jsonb_build_object('ownerId',receiver));
 assert (balance#>>'{period,earned}')::numeric=380 and (balance->>'remaining')::numeric=380;
 assert not (balance ? 'comparison') and not exists (
  select from jsonb_array_elements(balance->'rows') r where r ? 'companyReceiptProfit'
 ),'personal report returned company margins';
 perform pg_temp.login(2);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 perform pg_temp.login(1);
 select r into strict directory_row from jsonb_array_elements(public.solar_profit_report_users()->'users') r where r->>'id'=receiver::text;
 assert (directory_row#>>'{comparison,companyEarned}')::numeric=460 and
        (directory_row#>>'{comparison,personalEarned}')::numeric=380 and
        (directory_row#>>'{period,earned}')::numeric=380,'admin report lost the actual/personal difference';
 balance:=public.solar_user_activity(jsonb_build_object('ownerId',receiver))->'accounting';
 assert balance->'comparison'=directory_row->'comparison' and balance->'period'=directory_row->'period'
    and (balance->>'remaining')::numeric=380,'Activity lost the recipient price on transferred profit';
 assert (public.solar_company_profit_detail('tx:'||receipt,receiver)#>>'{breakdown,netProfit}')::numeric=460;
 perform public.solar_profit_basis_users('save',gen_random_uuid(),jsonb_build_object(
  'token',public.solar_profit_basis_users()->>'token',
  'changes',jsonb_build_array(jsonb_build_object('id',receiver,'enabled',false))));
 perform pg_temp.login(3);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=380,'changing recipient permissions rewrote an approved transfer';
 -- Forwarding the accepted right cannot turn the company/personal difference
 -- into an additional payout. The recipient has a private receipt reference.
 begin
  quote:=public.solar_profit_handoff('systems');
  params:=jsonb_build_object('invoiceId',quote#>>'{rows,0,invoiceId}','recipientId',sender);
  assert params->>'invoiceId' like 'restricted:%';
  assert (public.solar_profit_handoff('systems',null,params)#>>'{rows,0,amount}')::numeric=380;
  request_key:=gen_random_uuid();
  perform public.solar_profit_handoff('request',request_key,params||'{"amount":380}');
  perform pg_temp.login(2);
  perform public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',request_key));
  assert (public.solar_profit_workspace('overview')->>'available')::numeric=380,'forwarding inflated an already-assigned profit';
  raise exception using errcode='Z4146',message='Restore the first accepted assignment';
 exception when sqlstate 'Z4146' then null;
 end;
end $test$;
reset role;
do $verify$
declare receipt bigint:=current_setting('test.recipient_price_invoice')::bigint;
begin
 assert (select profit=460 and cost=380 and installation_expenses=60 from public.transactions where id=receipt);
 assert (select count(*)=1 and min(profit)=380 from solar_private.invoice_profit_owner_audit where invoice_id=receipt);
end $verify$;
-- The direct administrator flow also supports wholesale receipts. The user
-- enabled after the system was issued qualifies for this new wholesale receipt.
set local role authenticated;
select pg_temp.login(2);
select set_config('test.wholesale_invoice',public.solar_invoice_save(gen_random_uuid(),
 '{"kind":"sale","mode":"credit","partyId":-414602,"party":"زبون بيع الجملة","warehouseId":1,"items":[{"id":-414601,"qty":2,"price":500}]}')->>'id',true);
reset role;
update solar_private.wholesale_product_prices set minimum_price=325 where product_id=-414601;
set local role authenticated;
select pg_temp.login(1);
do $wholesale$
declare
 receipt bigint:=current_setting('test.wholesale_invoice')::bigint;
 beneficiary constant uuid:='00000000-0000-0000-0000-000000414605';
 params jsonb:=jsonb_build_object('invoiceIds',jsonb_build_array(receipt),'ownerId',beneficiary);
 quote jsonb;
begin
 quote:=public.solar_profit_transfer('preview',null,params);
 assert (quote->>'total')::numeric=400,'wholesale transfer ignored original prescribed price';
 perform public.solar_profit_transfer('apply',gen_random_uuid(),params||jsonb_build_object('expectedToken',quote->>'token'));
 assert (public.solar_company_profit_detail('tx:'||receipt,beneficiary)#>>'{breakdown,netProfit}')::numeric=800;
 perform pg_temp.login(5);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=400;
end $wholesale$;
set constraints all immediate;
rollback;
