-- Isolated database only. Same basket, same customer charge, different margins.
-- Cost = 2×100 + 180 + 120 = 500. Wholesale = 2×140 + 230 + 180 = 690.
-- System = 2×170 + 180 (unchecked) + 120 (absent) = 640, plus 60 installation.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
insert into public.profiles(id,username,display_name,user_type,permissions,is_admin,phone) values
 ('00000000-0000-0000-0000-000000415101','prices_admin_4151','إدارة الأسعار','admin_staff','{}',true,'07700000001'),
 ('00000000-0000-0000-0000-000000415102','prices_seller_4151','بائع بسعر مقرر','admin_staff','{"sale":true,"system":true,"installations":true,"profit":true,"tahseel":true,"profitUsesWholesalePrice":true}',false,'07700000002'),
 ('00000000-0000-0000-0000-000000415103','prices_sender_4151','بائع بالكلفة','admin_staff','{"sale":true,"system":true,"installations":true,"profit":true}',false,'07700000003'),
 ('00000000-0000-0000-0000-000000415104','prices_receiver_4151','مستلم بسعر مقرر','admin_staff','{"profit":true,"profitSettlement":true,"profitUsesWholesalePrice":true}',false,'07700000004'),
 ('00000000-0000-0000-0000-000000415105','prices_install_4151','مهندس التركيب','installer','{}',false,'07700000005');
insert into public.customers(id,name,customer_type,owner_id) values
 (9415101,'زبون الجملة','wholesale','00000000-0000-0000-0000-000000415102'),
 (9415102,'زبون المنظومة','system','00000000-0000-0000-0000-000000415102'),
 (9415103,'زبون تحويل الربح','system','00000000-0000-0000-0000-000000415103');
insert into public.products(id,code,name,category,qty,cost,cost_basis) values
 (9415101,'PAIR-A','مادة بسعرين','panel',20,100,'{}'),
 (9415102,'PAIR-B','مادة مرتبطة بالصرف','battery',20,180,'{"currencyComponents":{"usd":0.12,"iqd":0}}'),
 (9415103,'PAIR-C','مادة بسعر جملة فقط','inverter All In One',20,120,'{}');
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values
 (1,9415101,20),(1,9415102,20),(1,9415103,20) on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.quote_expense_defaults(id) values(true) on conflict(id) do nothing;
update solar_private.exchange_settings set rate=1400,revision=revision+1 where id;
update solar_private.operation_controls set system_free_pricing=false,system_markup_percent=25 where id;
update solar_private.wholesale_pricing_control set enabled=true,scope_mode='all',scope_configured=true where id;

create function pg_temp.login(person integer) returns void language sql as $$
 select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000041510'||person,true)
$$;
create function pg_temp.system_order(seller integer) returns jsonb language sql as $$
 select '{"kind":"system","mode":"credit","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000415105",
   "customerAddress":"موقع الاختبار","total":1100,"items":[{"id":9415101,"qty":2,"price":0},{"id":9415102,"qty":1,"price":0},{"id":9415103,"qty":1,"price":0}]}'::jsonb
   ||case when seller=2 then '{"partyId":9415102,"party":"زبون المنظومة"}'::jsonb else '{"partyId":9415103,"party":"زبون تحويل الربح"}'::jsonb end
$$;

set local role authenticated;
do $prices$
declare
 key uuid:=gen_random_uuid();
 cmd jsonb:='{"items":[
  {"productId":9415101,"minPrice":140,"enabled":true,"expectedRevision":0,"systemPrice":{"minPrice":170,"enabled":true,"expectedRevision":0}},
  {"productId":9415102,"minPrice":230,"enabled":true,"expectedRevision":0,"systemPrice":{"minPrice":900,"enabled":false,"expectedRevision":0}},
  {"productId":9415103,"minPrice":180,"enabled":true,"expectedRevision":0}]}';
 q jsonb;
begin
 perform pg_temp.login(2);
 begin
  perform public.solar_wholesale_pricing('save',key,cmd);
  raise exception 'Seller changed the price lists';
 exception when insufficient_privilege then null;end;
 perform pg_temp.login(1);
 perform public.solar_wholesale_pricing('save',key,cmd);
 q:=public.solar_wholesale_pricing('save',key,cmd);
 assert q->>'changedCount'='3','Both lists for one product must count only once';
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":9415101,"systemPrice":{"minPrice":195.001,"enabled":true,"expectedRevision":1}}]}');
  raise exception 'Accepted more than two decimal places';
 exception when sqlstate 'PT422' then null;end;
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":9415101,"systemPrice":{"minPrice":null,"enabled":true,"expectedRevision":1}}]}');
  raise exception 'Accepted enabled system price without a value';
 exception when sqlstate 'PT422' then null;end;
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":9415101,"systemPrice":{"minPrice":195,"enabled":true}}]}');
  raise exception 'Accepted system price with no revision';
 exception when sqlstate '22023' then null;end;
 assert q->'products' @> '[
  {"id":9415101,"minPrice":140,"systemPrice":{"minPrice":170,"enabled":true,"revision":1,"effectiveMinPrice":170}},
  {"id":9415102,"minPrice":230,"systemPrice":{"minPrice":900,"enabled":false,"revision":1,"effectiveMinPrice":168}},
  {"id":9415103,"minPrice":180,"systemPrice":{"minPrice":null,"enabled":false,"revision":0,"effectiveMinPrice":120}}]',
  'Price manager did not receive both independent lists after retry';
 begin
  perform public.solar_wholesale_pricing('save',gen_random_uuid(),
   '{"items":[{"productId":9415101,"minPrice":199,"enabled":true,"expectedRevision":1,"systemPrice":{"minPrice":180,"enabled":true,"expectedRevision":0}}]}');
  raise exception 'Stale system revision accepted in a combined price edit';
 exception when sqlstate 'PT409' then null;end;
 perform pg_temp.login(2);
 q:=public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');
 assert not exists(select from jsonb_array_elements(q->'products')p where p ? 'systemPrice'),'Seller saw manager settings';
 assert q->'products' @> '[{"id":9415101,"effectiveMinPrice":140},{"id":9415102,"effectiveMinPrice":230},{"id":9415103,"effectiveMinPrice":180}]';
 q:=public.solar_system_material_prices(array[9415101,9415102,9415103]);
 assert q->'items' @> '[{"productId":9415101,"materialPrice":170,"priceSource":"configured"},
  {"productId":9415102,"materialPrice":168,"priceSource":"cost"},{"productId":9415103,"materialPrice":120,"priceSource":"cost"}]',
  'System used a wholesale price, disabled price, or stale book cost';
 perform set_config('test.old_tokens',(select jsonb_object_agg(v->>'productId',v->'priceToken') from jsonb_array_elements(q->'items') v)::text,true);
 -- Standard Tahseel: two panels, one battery and one inverter. Read server
 -- pricing (including live FX) even if a client supplied old catalog costs.
 q:=public.solar_limited_quote('preview','{"day":"4","night":"16","batteryCapacity":"16",
  "panel":{"id":9415101,"cost":140},"battery":{"id":9415102,"cost":230},"inverter":{"id":9415103,"cost":180},
  "expenseOverride":true,"perPanel":0,"expenses":{"crane":12,"worker":0,"programmer":0,"delivery":0,"electrical":0,"commission":0}}');
 assert q @> '{"errors":[],"panelQty":2,"batteryQty":1,"inverterQty":1,"markupPercent":15,"price":736}',
  'Tahseel should quote (2 × 170 + 168 + 120 + 12) × 1.15';
 q:=public.solar_limited_quote('preview','{"systemType":"all_in_one","allInOnePanelQty":2,"allInOneQty":1,
  "panel":{"id":9415101,"cost":140},"allInOne":{"id":9415103,"cost":180},
  "expenseOverride":true,"perPanel":0,"expenses":{"crane":12,"worker":0,"programmer":0,"delivery":0,"electrical":0,"commission":0}}');
 assert q @> '{"errors":[],"panelQty":2,"allInOneQty":1,"markupPercent":15,"price":542.8}',
  'All-in-one should quote (2 × 170 + 120 + 12) × 1.15';
end $prices$;
reset role;

update solar_private.exchange_settings set rate=1500,revision=revision+1 where id;
set local role authenticated;
do $issue$
declare
 sale jsonb:='{"kind":"sale","mode":"credit","warehouseId":1,"partyId":9415101,"party":"زبون الجملة",
   "items":[{"id":9415101,"qty":2,"price":300},{"id":9415102,"qty":1,"price":300},{"id":9415103,"qty":1,"price":200}]}';
 order_data jsonb:=pg_temp.system_order(2);
 q jsonb; tokens jsonb; result jsonb;
begin
 perform pg_temp.login(2);
 q:=public.solar_system_material_prices(array[9415101,9415102,9415103]);
 assert q->'items' @> '[{"productId":9415101,"materialPrice":170},{"productId":9415102,"materialPrice":180},{"productId":9415103,"materialPrice":120}]';
 select jsonb_object_agg(v->>'productId',v->'priceToken') into tokens from jsonb_array_elements(q->'items') v;
 begin
  perform public.solar_invoice_save(gen_random_uuid(),order_data||jsonb_build_object('systemMaterialPriceTokens',current_setting('test.old_tokens')::jsonb));
  raise exception 'Accepted a stale FX quote';
 exception when sqlstate 'PT409' then null;end;
 order_data:=order_data||jsonb_build_object('systemMaterialPriceTokens',tokens);
 begin
  perform public.solar_invoice_save(gen_random_uuid(),order_data||'{"total":799.99}');
  raise exception 'Accepted a price below 640 × 1.25';
 exception when sqlstate 'PT422' then null;end;
 -- Exactly the system minimum must pass, even though it is below 690 × 1.25.
 begin
  perform public.solar_invoice_save(gen_random_uuid(),order_data||'{"total":800}');
  raise exception using errcode='Z4151',message='Restore stock after boundary check';
 exception when sqlstate 'Z4151' then null;end;
 result:=public.solar_invoice_save(gen_random_uuid(),sale);
 assert (result->>'profit')::numeric=410,'Wholesale seller received the system margin';
 perform set_config('test.sale',result->>'id',true);
 perform set_config('test.sale_cmd',sale::text,true);
 result:=public.solar_invoice_save(gen_random_uuid(),order_data);
 assert (result->>'profit')::numeric=460,'Wrong provisional system margin';
 perform set_config('test.system',result->>'id',true);
 select v into strict q from jsonb_array_elements(public.solar_pending_systems()->'rows')v where v->'id'=result->'id';
 assert (q->>'provisionalProfit')::numeric=460 and q->'materialCost'='null'::jsonb;
 perform pg_temp.login(3);
 result:=public.solar_invoice_save(gen_random_uuid(),pg_temp.system_order(3));
 assert (result->>'profit')::numeric=600,'Unselected seller lost actual-cost profit';
 perform set_config('test.transfer',result->>'id',true);
end $issue$;
reset role;
set constraints all immediate;
set constraints all deferred;

-- Change each list separately before installation. Editing a sale replaces the
-- item rows, but must keep each product’s original personal price.
do $revisions$
begin
 perform set_config('test.sale_edit',(current_setting('test.sale_cmd')::jsonb||jsonb_build_object(
  'invoiceId',id,'expectedRevision',pricing_revision,'notes','تعديل ملاحظات'))::text,true)
  from public.transactions where id=current_setting('test.sale')::bigint;
 perform set_config('test.system_edit',jsonb_build_object(
  'invoiceId',id,'expectedRevision',pricing_revision,'expectedInstallationRevision',installation_revision)::text,true)
  from public.transactions where id=current_setting('test.system')::bigint;
end $revisions$;
set local role authenticated;
do $edits$
declare q jsonb; wholesale_revision bigint; token text; wholesale_count bigint; system_count bigint;
begin
 perform pg_temp.login(1);
 token:=public.solar_system_material_prices(array[9415101])#>>'{items,0,priceToken}';
 q:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":9415101,"minPrice":155,"enabled":true,"expectedRevision":1}]}');
 wholesale_revision:=(q->>'revision')::bigint;
 select count(*) filter(where event='wholesale_prices_updated'),count(*) filter(where event='system_prices_updated')
 into wholesale_count,system_count from public.solar_notifications where user_id=auth.uid();
 assert public.solar_system_material_prices(array[9415101])#>>'{items,0,priceToken}'=token;
 assert (public.solar_system_material_prices(array[9415101])#>>'{items,0,materialPrice}')::numeric=170;
 q:=public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":9415101,"systemPrice":{"minPrice":300,"enabled":true,"expectedRevision":1}},
             {"productId":9415102,"systemPrice":{"minPrice":900,"enabled":true,"expectedRevision":1}},
             {"productId":9415103,"systemPrice":{"minPrice":400,"enabled":true,"expectedRevision":0}}]}');
 assert q->>'changedCount'='3' and (q->>'notifiedCount')::int>0 and (q->>'revision')::bigint=wholesale_revision,
  'Retail edit failed to notify recipients or invalidated wholesale pricing';
 assert (select count(*) filter(where event='wholesale_prices_updated')=wholesale_count
  and count(*) filter(where event='system_prices_updated')=system_count+1
  from public.solar_notifications where user_id=auth.uid()),'Expected a single retail-only notice';
 assert public.solar_system_material_prices(array[9415101])#>>'{items,0,priceToken}'<>token;
 perform pg_temp.login(2);
 q:=public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}');
 assert q->'products' @> '[{"id":9415101,"effectiveMinPrice":155}]';
 assert (public.solar_system_material_prices(array[9415101])#>>'{items,0,materialPrice}')::numeric=300;
 assert (public.solar_system_material_prices(array[9415101],current_setting('test.system')::bigint)#>>'{items,0,materialPrice}')::numeric=170;
 q:=public.solar_invoice_save(gen_random_uuid(),current_setting('test.sale_edit')::jsonb);
 assert (q->>'profit')::numeric=410,'Receipt edit recalculated personal profit from a later list';
end $edits$;

-- Quantity changes reinsert all system lines too. Verify that existing personal
-- references (including automatic ones) survive, then close the original job.
savepoint before_system_edit;
do $system_edit$
declare
 cmd jsonb:=jsonb_set(pg_temp.system_order(2),'{items,0,qty}','1')||'{"total":2600}'||current_setting('test.system_edit')::jsonb;
 result jsonb;
begin
 result:=public.solar_invoice_save(gen_random_uuid(),cmd);
 assert (result->>'profit')::numeric=2130,'Edited system did not retain 170 + 180 + 120 as the seller basis';
end $system_edit$;
rollback to savepoint before_system_edit;
reset role;

update public.transactions set warehouse_status='ready'
 where id in(current_setting('test.system')::bigint,current_setting('test.transfer')::bigint);
set local role authenticated;
do $close$
declare
 receipt bigint;
 seller uuid:='00000000-0000-0000-0000-000000415102';
 receiver uuid:='00000000-0000-0000-0000-000000415104';
 source bigint:=current_setting('test.transfer')::bigint;
 request_key uuid:=gen_random_uuid();
 params jsonb:=jsonb_build_object('invoiceId',source,'recipientId',receiver);
 q jsonb;
begin
 for person in 2..3 loop
  receipt:=case when person=2 then current_setting('test.system')::bigint else source end;
  perform pg_temp.login(5);
  perform public.solar_installation_action(receipt,0,'start');
  perform public.solar_installation_action(receipt,1,'complete','{"checks":{"materials":true,"tested":true,"handover":true},"notes":"تم التسليم","expenses":[]}');
  perform pg_temp.login(person);
  perform public.solar_installation_action(receipt,2,'close','{"amount":60}');
  q:=public.solar_profit_detail('tx:'||receipt)->'breakdown';
  assert (q->>'installationExpenses')::numeric=60 and (q->>'netProfit')::numeric=(case when person=2 then 400 else 540 end),
   'Installation expense or material basis was applied incorrectly';
  if person=2 then
   assert q @> '{"costHidden":true,"materialsCost":null,"items":[{"productId":9415101,"unitCost":170},{"productId":9415102,"unitCost":null}]}';
   assert (public.solar_profit_workspace('overview')->>'available')::numeric=810;
  end if;
 end loop;
 -- Transfer a cost-based sender’s receipt to a beneficiary on prescribed prices.
 q:=public.solar_profit_handoff('systems',null,params);
 assert (q#>>'{rows,0,amount}')::numeric=400,'Transfer quote did not use the original system basket';
 q:=public.solar_profit_handoff('request',request_key,params||'{"amount":400}');
 assert q @> '{"status":"pending","amount":400}';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=540;
 perform pg_temp.login(4);
 q:=public.solar_profit_handoff('accept',gen_random_uuid(),jsonb_build_object('id',request_key));
 assert q @> '{"status":"accepted","amount":400}';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=400;
 perform pg_temp.login(3);
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=0;
 perform pg_temp.login(1);
 q:=public.solar_company_profit_detail('tx:'||source,receiver)->'breakdown';
 assert q @> '{"netProfit":540,"materialsCost":500,"installationExpenses":60}';
 q:=public.solar_profit_report_users()->'users';
 assert q @> jsonb_build_array(
  jsonb_build_object('id',seller,'comparison','{"companyEarned":1140,"personalEarned":810}'::jsonb),
  jsonb_build_object('id',receiver,'comparison','{"companyEarned":540,"personalEarned":400}'::jsonb)
 ),'Report totals diverged from receipt-level profit';
 -- Clearing a manual price must restore automatic cost without touching the sale price.
 perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":9415101,"systemPrice":{"minPrice":null,"enabled":false,"expectedRevision":2}}]}');
 perform pg_temp.login(2);
 assert public.solar_system_material_prices(array[9415101])#>'{items,0}' @> '{"materialPrice":100,"priceSource":"cost"}';
 assert public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}')->'products' @> '[{"id":9415101,"effectiveMinPrice":155}]';
 -- Reverse the choices for the same product. Wholesale now follows cost.
 perform pg_temp.login(1);
 perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":9415101,"minPrice":155,"enabled":false,"expectedRevision":2,
    "systemPrice":{"minPrice":240,"enabled":true,"expectedRevision":3}}]}');
 perform pg_temp.login(2);
 assert public.solar_system_material_prices(array[9415101])#>'{items,0}' @> '{"materialPrice":240,"priceSource":"configured"}';
 assert public.solar_wholesale_pricing('state',null,'{"saleMaterialPrices":true}')->'products' @> '[{"id":9415101,"effectiveMinPrice":100,"floorSource":"cost"}]';
 assert (public.solar_profit_workspace('overview')->>'available')::numeric=810;
end $close$;
reset role;
set constraints all immediate;
do $books$
begin
 assert (select count(*)=2 and bool_and(cost=500 and profit=540 and installation_expenses=60)
  from public.transactions where id in(current_setting('test.system')::bigint,current_setting('test.transfer')::bigint));
 assert (select cost=500 and profit=600 from public.transactions where id=current_setting('test.sale')::bigint);
 assert (select count(*)=1 and min(profit)=400 from solar_private.invoice_profit_owner_audit where invoice_id=current_setting('test.transfer')::bigint);
end $books$;
rollback;
