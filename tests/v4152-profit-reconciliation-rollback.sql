-- Run in an isolated, fully migrated database. The same two units cost the
-- company 200.005 (posted as 200.01), the wholesale seller 290, and the
-- system beneficiary 340. All sales, the handoff and the payout use real RPCs.
\set ON_ERROR_STOP on
begin;
set local timezone='Asia/Baghdad';
set local plpgsql.check_asserts=on;
insert into public.profiles(id,username,display_name,user_type,is_admin,permissions,phone) values
 ('00000000-0000-0000-0000-000000415201','qa415201','إدارة الاختبار','admin_staff',true,'{}','07700000001'),
 ('00000000-0000-0000-0000-000000415202','qa415202','مستفيد الاختبار','admin_staff',false,'{"sale":true,"system":true,"profit":true,"profitSettlement":true,"profitUsesWholesalePrice":true}','07700000002'),
 ('00000000-0000-0000-0000-000000415203','qa415203','بائع المنظومة','admin_staff',false,'{"system":true,"installations":true,"profit":true,"wholesalePricingManage":true}','07700000003'),
 ('00000000-0000-0000-0000-000000415204','qa415204','مهندس الاختبار','installer',false,'{}','07700000004');
insert into public.customers(id,name,customer_type,owner_id) values
 (-415201,'متجر الاختبار','wholesale','00000000-0000-0000-0000-000000415202'),
 (-415202,'منظومة الاختبار','system','00000000-0000-0000-0000-000000415203');
insert into public.products(id,code,name,qty,cost) values(-415201,'PAIR-4152','لوح الطاقة',10,100.0025);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-415201,10)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
create function pg_temp.login(number int) returns void language sql as $$
 select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000041520'||number,true)
$$;
set local role authenticated;

do $issue$
declare q jsonb;
begin
 perform pg_temp.login(1);
 q:=public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
 perform set_config('test.company',q::text,true);
 perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415201,"minPrice":145,"enabled":true,"expectedRevision":0,
   "systemPrice":{"minPrice":170,"enabled":true,"expectedRevision":0}}]}');
 perform pg_temp.login(2);
 q:=public.solar_invoice_save(gen_random_uuid(),
  '{"kind":"sale","mode":"credit","partyId":-415201,"party":"متجر الاختبار","warehouseId":1,"expenses":10,
   "expensesOnCustomer":false,"items":[{"id":-415201,"qty":2,"price":250}]}');
 assert q @> '{"total":500,"profit":200,"cost":290}','Wholesale margin and internal expense';
 perform set_config('test.wholesale',q->>'id',true);
 perform pg_temp.login(3);
 q:=public.solar_invoice_save(gen_random_uuid(),
  '{"kind":"system","mode":"credit","partyId":-415202,"party":"منظومة الاختبار","warehouseId":1,"total":500,
   "installerId":"00000000-0000-0000-0000-000000415204","customerAddress":"موقع الاختبار","items":[{"id":-415201,"qty":2,"price":0}]}');
 perform set_config('test.system',q->>'id',true);
 assert (public.solar_profit_workspace('balance')#>>'{period,earned}')::numeric=0,'Open system appeared in earned profit';
 perform pg_temp.login(1);
 q:=public.solar_user_activity('{"ownerId":"00000000-0000-0000-0000-000000415203"}');
 assert q @> '{"sales":{"systemCount":1},"performance":{"companyProfitIQD":0},"invoices":[{"recognized":false,"companyProfitIQD":null}]}';
 assert not exists(select from jsonb_array_elements(q->'invoices')r where r->>'beneficiaryProfitIQD' is not null);
 -- Subsequent delegated price changes must not alter the calculation at close or transfer.
 perform pg_temp.login(3);
 perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-415201,"minPrice":160,"enabled":true,"expectedRevision":1,
   "systemPrice":{"minPrice":215,"enabled":true,"expectedRevision":1}}]}');
end $issue$;
reset role;
update public.transactions set warehouse_status='ready' where id=current_setting('test.system')::bigint;
set local role authenticated;

do $reconcile$
declare
 seller constant uuid:='00000000-0000-0000-0000-000000415202';
 author constant uuid:='00000000-0000-0000-0000-000000415203';
 job bigint:=current_setting('test.system')::bigint;
 bill bigint:=current_setting('test.wholesale')::bigint;
 before_company jsonb:=current_setting('test.company')::jsonb;
 handoff uuid:=gen_random_uuid(); settlement uuid:=gen_random_uuid();
 company jsonb; q jsonb; activity jsonb; row_data jsonb; ledger jsonb;
begin
 perform pg_temp.login(4);
 perform public.solar_installation_action(job,0,'start');
 perform public.solar_installation_action(job,1,'complete','{"checks":{"materials":true,"tested":true,"handover":true},"notes":"اكتمل الاختبار","expenses":[]}');
 perform pg_temp.login(3);
 perform public.solar_installation_action(job,2,'close','{"amount":30}');
 assert public.solar_profit_workspace('overview') @> '{"available":269.99}';
 q:=public.solar_profit_handoff('request',handoff,jsonb_build_object('invoiceId',job,'recipientId',seller,'amount',130));
 assert q @> '{"status":"pending","amount":130}';
 perform pg_temp.login(2);
 assert public.solar_profit_workspace('overview') @> '{"available":200}';
 perform public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',handoff));
 q:=public.solar_profit_detail('tx:'||job);
 -- A transfer of profit only does not grant access to the source customer's receipt.
 assert q @> '{"transferred":true,"receiptRestricted":true,"movement":{"value":130},"breakdown":null}';
 q:=public.solar_profit_workspace('overview');
 assert q @> '{"available":330,"retainedProfit":330}';
 perform public.solar_profit_workspace('request',settlement,jsonb_build_object('expectedToken',q->>'token'));
 perform pg_temp.login(1);
 q:=public.solar_profit_workspace('overview',null,jsonb_build_object('ownerId',seller));
 select r into strict row_data from jsonb_array_elements(q->'requests')r where r->>'id'=settlement::text;
 perform public.solar_profit_workspace('approve',gen_random_uuid(),jsonb_build_object('id',settlement,
  'expectedToken',row_data->>'token','share',330,'collectionConfirmed',true,'settlementModel','owner_debit_supplier_charge'));

 -- Sales follow their author. Earnings in the profit ledger follow the recipient.
 activity:=public.solar_user_activity(jsonb_build_object('ownerId',author));
 assert activity @> '{"sales":{"systemIQD":500},"performance":{"companyProfitIQD":269.99},
  "expenses":{"systemInstallationIQD":30},"profit":{"earnedIQD":0,"remainingIQD":0}}';
 assert activity->'invoices' @> jsonb_build_array(jsonb_build_object(
  'id',job,'beneficiaryId',seller,'beneficiaryName','مستفيد الاختبار','beneficiaryProfitIQD',130,
  'companyProfitIQD',269.99,'personalBasis',true)),'Transferred system must identify the current profit beneficiary';
 assert jsonb_array_length(activity->'priceChanges')=2 and activity->'priceChanges' @> '[
  {"channel":"wholesale","code":"PAIR-4152","oldEnabled":true,"oldMinPrice":145,"enabled":true,"minPrice":160,"updatedByName":"بائع المنظومة"},
  {"channel":"system","code":"PAIR-4152","oldEnabled":true,"oldMinPrice":170,"enabled":true,"minPrice":215,"updatedByName":"بائع المنظومة"}
 ]','Activity must retain the before and after prices in the correct channel';
 assert public.solar_user_activity(jsonb_build_object('ownerId',author,'to',current_date-1))->'priceChanges'='[]'::jsonb;
 activity:=public.solar_user_activity(jsonb_build_object('ownerId',seller));
 assert activity->'priceChanges'='[]'::jsonb;
 assert activity->'invoices' @> jsonb_build_array(jsonb_build_object(
  'id',bill,'beneficiaryId',seller,'beneficiaryName','مستفيد الاختبار','beneficiaryProfitIQD',200,
  'companyProfitIQD',289.99,'personalBasis',true));
 assert activity @> '{"sales":{"wholesaleIQD":500,"systemIQD":0},"expenses":{"companySaleIQD":10},
  "performance":{"companyProfitIQD":289.99,"approvedShareIQD":330},"profit":{"earnedIQD":330,"remainingIQD":0}}';
 ledger:=activity->'accounting';
 assert ledger @> '{"period":{"earned":330,"available":0,"settled":330},"cycle":{"kind":"approved","available":0},
  "comparison":{"companyEarned":559.98,"personalEarned":330},
  "rows":[{"kind":"sale","value":200,"settled":200,"companyReceiptProfit":289.99},
          {"kind":"system","value":130,"settled":130,"companyReceiptProfit":269.99}]}';
 q:=public.solar_profit_report_users();
 select r into strict row_data from jsonb_array_elements(q->'users')r where r->>'id'=seller::text;
 assert row_data->'comparison'=ledger->'comparison' and row_data->'period'=ledger->'period'
  and row_data->'cycle'=ledger->'cycle' and row_data->'remaining'=ledger->'remaining' and row_data->>'invoiceCount'='2';
 company:=public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
 assert (company#>>'{period,earned}')::numeric-(before_company#>>'{period,earned}')::numeric=559.98;
 assert (company->>'remaining')::numeric-(before_company->>'remaining')::numeric=229.98;
 assert company->'rows' @> jsonb_build_array(
  jsonb_build_object('key','tx:'||job,'value',269.99,'beneficiaryProfit',130,'ownerId',seller),
  jsonb_build_object('key','tx:'||bill,'value',289.99,'beneficiaryProfit',200,'ownerId',seller));
 -- The compact read and the unmodified settlement ledger must agree.
 assert not company ? 'receiptIndex';
 q:=public.solar_profit_workspace('balance',null,'{"ownerId":"all","includeReceipts":true}');
 assert q->>'receiptIndex'='1' and q->'period'=company->'period' and q->'remaining'=company->'remaining';
 select r into strict row_data from jsonb_array_elements(q->'rows') r where r->>'key'='tx:'||bill;
 assert row_data->'receipt' @> '{"party":"متجر الاختبار","partyId":"-415201","sales":500,"expenses":10,"expensesOnCustomer":false,"installation":0}';
 assert (row_data->>'value')::numeric-(row_data->>'beneficiaryProfit')::numeric=89.99;
 select r into strict row_data from jsonb_array_elements(q->'rows') r where r->>'key'='tx:'||job;
 assert row_data->'receipt' @> '{"party":"منظومة الاختبار","partyId":"-415202","sales":500,"installation":30}';
 assert (row_data->>'value')::numeric-(row_data->>'beneficiaryProfit')::numeric=139.99;
 q:=public.solar_profit_workspace('balance',null,jsonb_build_object('ownerId',seller,'includeReceipts',true,'type','system'));
 assert q->'comparison' @> '{"companyEarned":269.99,"personalEarned":130}';
 assert not exists(select from jsonb_array_elements(q->'rows')r where r->>'kind'='sale');
 q:=public.solar_company_profit_detail('tx:'||bill,seller)->'breakdown';
 assert q @> '{"materialsCost":200.01,"grossProfit":299.99,"companyInvoiceExpenses":10,
  "netProfit":289.99,"profitAdjustment":0}','Fractional unit prices must not introduce a spurious adjustment';
 q:=public.solar_profit_detail('tx:'||job,seller)->'breakdown';
 assert q @> '{"installationExpenses":30,"netProfit":130,"materialsCost":340,"personalBasis":true}';
 perform pg_temp.login(2);
 q:=public.solar_profit_workspace('balance');
 assert q->'period'=ledger->'period' and q->'remaining'=ledger->'remaining' and not q ? 'comparison';
 assert not exists(select from jsonb_array_elements(q->'rows')r where r ?| array['companyReceiptProfit','personalMaterialCost','beneficiaryProfit']);
 q:=public.solar_profit_workspace('balance',null,'{"includeReceipts":true}');
 assert q->'period'=ledger->'period' and not q ? 'comparison';
 assert not exists(select from jsonb_array_elements(q->'rows')r where r ?| array['companyReceiptProfit','personalMaterialCost','beneficiaryProfit']
  or (r->'receipt')-array['party','partyId']<>'{}'::jsonb or r->>'receiptRestricted'='true' and r ? 'receipt');
 assert q->'rows' @> '[{"receiptRestricted":true,"value":130},{"receipt":{"party":"متجر الاختبار"},"value":200}]';
 begin
  perform public.solar_user_activity(jsonb_build_object('ownerId',author));
  raise exception 'A seller saw another user’s activity';
 exception when insufficient_privilege then null;end;
end $reconcile$;
reset role;
set constraints all immediate;
rollback;
