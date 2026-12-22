\set ON_ERROR_STOP on
-- Run only on an isolated application database. The complete fixture rolls back.
begin;
set local plpgsql.check_asserts=on;
create function pg_temp.rep_user(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((426000+n)::text,12,'0'))::uuid
$$;
create function pg_temp.rep_as(n int) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub',pg_temp.rep_user(n)::text,true);end $$;
create function pg_temp.rep_reject(act text,payload jsonb,expected text,token uuid default gen_random_uuid())
 returns void language plpgsql as $$
begin
 begin perform public.solar_replacements(act,token,payload);
 exception when others then
  if sqlstate<>expected then raise;end if;
  return;
 end;
 raise exception 'unexpected acceptance of %',act;
end $$;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 (pg_temp.rep_user(1),'إدارة الاختبار',true,'admin_staff','{}'),
 (pg_temp.rep_user(2),'مبيعات الاختبار',false,'admin_staff','{"sale":true,"system":true,"customerStatement":true,"customerPayment":true,"systemPayment":true,"customerDebts":true}'),
 (pg_temp.rep_user(3),'مسؤول الاستبدال',false,'warehouse','{}'),
 (pg_temp.rep_user(4),'مسؤول مخزن آخر',false,'warehouse','{}'),
 (pg_temp.rep_user(5),'مشاهد أسعار',false,'admin_staff','{"retailViewer":true}'),
 (pg_temp.rep_user(6),'مندوب اختباري للجملة',false,'admin_staff','{"wholesaleRep":true}'),
 (pg_temp.rep_user(7),'مندوب اختباري للمفرد',false,'admin_staff','{"retailRep":true}'),
 (pg_temp.rep_user(8),'مهندس تنصيب',false,'installer','{}');
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 select 'https://fixture.invalid/exchange/'||n,pg_temp.rep_user(n),'test','test' from generate_series(1,4)n;
insert into solar_private.warehouses(id,name,code) overriding system value values
 (-4261,'مخزن الاستبدال التجريبي الأول','REP4261'),(-4262,'مخزن الاستبدال التجريبي الثاني','REP4262'),
 (-4263,'مخزن الاستبدال التجريبي الثالث','REP4263');
insert into solar_private.warehouse_access(user_id,warehouse_ids) values
 (pg_temp.rep_user(2),'{-4261,-4262}'),(pg_temp.rep_user(3),'{-4261}'),(pg_temp.rep_user(4),'{-4263}'),
 (pg_temp.rep_user(6),'{-4261}'),(pg_temp.rep_user(7),'{-4261}');
insert into public.customers(id,name,owner_id,customer_type) values
 (-4261,'عميل جملة للاستبدال',pg_temp.rep_user(2),'wholesale'),
 (-4262,'عميل منظومة للاستبدال',pg_temp.rep_user(2),'system');
insert into public.products(id,name,category,code,qty,cost) values
 (-4261,'بطارية الأصل','بطارية','REP-4261',27,400),
 (-4262,'بديل مختلف','انفيرتر','REP-4262',6,500),
 (-4263,'بديل نافد','بطارية','REP-4263',0,300);
update solar_private.warehouse_stocks set qty=0 where product_id in(-4261,-4262);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values
 (-4261,-4261,21),(-4262,-4261,6),(-4261,-4262,5),(-4262,-4262,1);
insert into public.transactions(id,kind,party_type,party_id,party_name,warehouse_id,created_by,total,cash,payment_mode,created_at)
 select -42600-n,k,'customer',c.id,coalesce(c.name,'نقدي تجريبي'),-4261,pg_temp.rep_user(u),2000,c.id is null,
  case when c.id is null then 'cash' else 'credit' end,date_trunc('month',now())-interval '2 months' from(values
   (1,'sale',-4261,2),(2,'system',-4262,2),(3,'sale',-4261,2),(4,'sale',null,2),
   (5,'sale',null,6),(6,'system',-4262,7),(7,'sale',-4261,2)
  )s(n,k,cid,u) left join public.customers c on c.id=cid;
insert into public.transaction_items(id,transaction_id,product_id,product_name,category,qty,price,cost)
 select t.id,t.id,p.id,p.name,p.category,case when t.id=-42601 then 3 else 2 end,900,p.cost
 from public.transactions t join public.products p on p.id=-4261 where t.id between -42607 and -42601;
insert into solar_private.invoice_requests(request_id,user_id,payload,result,created_at)
 select gen_random_uuid(),t.created_by,
  jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',i.product_id,'qty',i.qty,'price',i.price,
    'cost',i.cost,'cost_basis','{"bookUnitCost":400,"currencyComponents":{"iqd":400,"usd":0}}'::jsonb))),
  jsonb_build_object('id',t.id),t.created_at from public.transactions t
 join public.transaction_items i on i.transaction_id=t.id where t.id between -42607 and -42601;
update public.products set qty=qty-15 where id=-4261;
update public.transactions set warehouse_status='ready',warehouse_prepared_at=clock_timestamp(),warehouse_prepared_by=pg_temp.rep_user(3)
 where id between -42606 and -42601;
set constraints all immediate;
set constraints all deferred;

do $$
begin
 assert not has_function_privilege('anon','public.solar_replacements(text,uuid,jsonb)','execute');
 assert not has_table_privilege('authenticated','solar_private.battery_replacements','select');
 assert not has_function_privilege('authenticated','solar_private.replacement_create(public.profiles,jsonb)','execute');
 assert has_function_privilege('authenticated','public.solar_replacements(text,uuid,jsonb)','execute');
end $$;
set local role authenticated;
do $$
declare
 request jsonb:='{"invoiceId":-42601,"warehouseId":-4261,"productId":-4261,"expectedRemaining":3,"substituteId":-4262,"qty":2,"reason":"توقف الشحن","difference":700}';
 result jsonb;token uuid:=gen_random_uuid();row_data jsonb;
begin
 perform pg_temp.rep_as(5);perform pg_temp.rep_reject('list','{}','42501');
 perform pg_temp.rep_as(8);perform pg_temp.rep_reject('invoices','{}','42501');
 perform pg_temp.rep_as(6);
 assert public.solar_replacements('list')->'channels'='["sale"]'::jsonb;
 perform pg_temp.rep_reject('invoices','{"kind":"system"}','42501');
 perform pg_temp.rep_reject('create',request,'42501');
 perform pg_temp.rep_as(7);
 assert public.solar_replacements('list')->'channels'='["system"]'::jsonb;
 perform pg_temp.rep_reject('invoices','{"kind":"sale"}','42501');
 perform pg_temp.rep_as(2);
 assert (public.solar_replacements('invoices',null,'{"invoiceId":-42601}')->'rows'->0->>'remaining')::int=3;
 assert (public.solar_replacements('invoices',null,'{"invoiceId":-42607}')->>'count')::int=0;
 perform pg_temp.rep_reject('create',request||'{"invoiceId":-42607}','42501');
 perform pg_temp.rep_reject('create',request||'{"warehouseId":-4263}','42501');
 perform pg_temp.rep_reject('create',request||'{"reason":"  "}','22023');
 perform pg_temp.rep_reject('create',request||'{"qty":0}','22023');
 perform pg_temp.rep_reject('create',request||'{"qty":1.5}','22023');
 perform pg_temp.rep_reject('create',request||'{"qty":4}','PT409');
 perform pg_temp.rep_reject('create',request||'{"productId":-4262}','PT409');
 perform pg_temp.rep_reject('create',request||'{"substituteId":-4263}','PT409');
 perform pg_temp.rep_reject('create',request||'{"difference":10.5}','22023');
 perform pg_temp.rep_reject('create',request||'{"invoiceId":-42604,"expectedRemaining":2}','42501');
 assert jsonb_array_length(public.solar_replacements('stock',null,'{"warehouseId":-4261}')->'rows')=2;
 result:=public.solar_replacements('create',token,request);
 assert result=public.solar_replacements('create',token,request);
 assert result->>'status'='pending';
 perform pg_temp.rep_reject('create',request||'{"qty":1}','PT409',token);
 perform pg_temp.rep_reject('create',request,'PT409');
 perform pg_temp.rep_reject('dispatch',result,'42501');
 perform pg_temp.rep_as(1);perform pg_temp.rep_reject('dispatch',result,'42501');
 perform pg_temp.rep_as(4);perform pg_temp.rep_reject('dispatch',result,'42501');
 assert (public.solar_replacements('list',null,result)->>'count')::int=0;
 perform pg_temp.rep_as(3);
 row_data:=public.solar_replacements('list',null,result)->'rows'->0;
 assert (row_data->>'canHandle')::boolean and not(row_data?|array['difference','movementNo','cost','price']);
 assert exists(select from public.solar_notifications where replacement_id=(result->>'id')::bigint and event='replacement_pending');
 perform pg_temp.rep_reject('receive',result,'PT409');
 perform set_config('test.rep_request',result::text,true);
end $$;
reset role;

-- Only the acting keeper gets the task. An open request must survive an
-- unrelated invoice edit, but the covered quantity may not disappear.
do $linked$
declare notice jsonb; request_id bigint:=(current_setting('test.rep_request')::jsonb->>'id')::bigint;
begin
 select value->'notification' into strict notice from jsonb_array_elements(public.solar_push_claim())
  where value#>>'{notification,replacementId}'=request_id::text;
 assert notice->>'userId'=pg_temp.rep_user(3)::text and notice->>'event'='replacement_pending';
 assert not (notice?|array['difference','cost','price','amount']);
 perform pg_temp.rep_as(1);
 assert solar_private.sale_delete_data(-42601)->>'blockedReason' like '%استبدال%';
 assert public.solar_replacements('list',null,'{"warehouseId":-4261,"fallbackOnly":true}')->>'count'='0';
 assert public.solar_replacements('list',null,'{"warehouseId":-4261}')@>'{"pending":1,"pendingQty":2}';
 begin
  update public.transactions set party_id=-4262 where id=-42601;
  raise exception 'changed original customer';
 exception when sqlstate 'PT409' then null;end;
 begin
  update public.transaction_items set qty=1 where transaction_id=-42601;
  set constraints solar_replacement_item_guard immediate;
  raise exception 'reduced invoice below the replacement';
 exception when sqlstate 'PT409' then null;end;
 begin
  delete from public.transaction_items where transaction_id=-42601;
  set constraints solar_replacement_item_guard immediate;
  raise exception 'removed a linked original item';
 exception when sqlstate 'PT409' then null;end;
 assert (select qty=3 from public.transaction_items where transaction_id=-42601);
end $linked$;

-- A charge cannot bypass the same ceiling that protects new credit sales.
do $$
declare
 pending jsonb:=current_setting('test.rep_request')::jsonb;
 sent jsonb; first_return jsonb; done jsonb; e jsonb; a jsonb; token uuid; debt numeric; initial_cash numeric;
 moment timestamptz:=(date_trunc('month',now() at time zone 'Asia/Baghdad')-interval '1 month') at time zone 'Asia/Baghdad';
begin
 assert (select qty=5 from solar_private.warehouse_stocks where product_id=-4262 and warehouse_id=-4261);
 assert (select movement_id is null from solar_private.battery_replacements where id=(pending->>'id')::bigint);
 select used_iqd into debt from solar_private.user_debt_totals() where owner_id=pg_temp.rep_user(2);
 initial_cash:=solar_private.cash_balance(pg_temp.rep_user(2));
 insert into solar_private.user_debt_limits(owner_id,limit_iqd,checked_debt,revision,changed_by)
 values(pg_temp.rep_user(2),debt+699,debt,1,pg_temp.rep_user(1));
 perform pg_temp.rep_as(3);token:=gen_random_uuid();
 perform pg_temp.rep_reject('dispatch',pending,'PT409',token);
 assert (select qty=5 from solar_private.warehouse_stocks where product_id=-4262 and warehouse_id=-4261);
 assert (select status='pending' from solar_private.battery_replacements where id=(pending->>'id')::bigint);
 assert not exists(select from public.transactions where payment_mode='replacement_difference' and party_id=-4261);
 update solar_private.user_debt_limits set limit_iqd=debt+700 where owner_id=pg_temp.rep_user(2);
 sent:=public.solar_replacements('dispatch',token,pending);
 assert sent=public.solar_replacements('dispatch',token,pending);
 assert sent->>'status'='awaiting';
 perform pg_temp.rep_reject('dispatch',pending,'PT409');
 perform pg_temp.rep_reject('cancel',sent,'PT409');
 assert (select qty=3 from solar_private.warehouse_stocks where product_id=-4262 and warehouse_id=-4261);
 assert (select qty=4 and cost=500 from public.products where id=-4262);
 assert (select qty=12 from public.products where id=-4261);
 assert (select count(*)=1 and sum(total)=-700 and not bool_or(cash) from public.transactions where payment_mode='replacement_difference' and party_id=-4261);
 assert (select checked_debt=debt+700 from solar_private.user_debt_limits where owner_id=pg_temp.rep_user(2));
 assert solar_private.cash_balance(pg_temp.rep_user(2)) is not distinct from initial_cash;
 assert not exists(select from public.solar_notifications where replacement_id=(sent->>'id')::bigint and event='replacement_pending');
 assert exists(select from public.solar_notifications where replacement_id=(sent->>'id')::bigint and event='replacement_dispatched' and user_id=pg_temp.rep_user(2));
 -- Even an administrator cannot confirm a managed warehouse, including after dispatch.
 perform pg_temp.rep_as(1);perform pg_temp.rep_reject('receive',sent,'42501');
 perform pg_temp.rep_as(2);perform pg_temp.rep_reject('receive',sent,'42501');
 a:=solar_private.customer_account_actions(-4261,false)->'rows'->-1;
 assert a->>'mode'='replacement_difference' and (a->>'effect')::numeric=700 and not (a->>'canDeleteReceipt')::boolean and not (a->>'canEditReceipt')::boolean;
 e:=solar_private.customer_documents(-4261,(a->>'id')::bigint,null,null,'all','')->'rows'->0;
 assert e->>'type'='adjustment' and e#>>'{movement,label}'='فرق استبدال على الزبون';
 assert solar_private.customer_documents(-4261,null,null,null,'payments','')->>'count'='0';
 begin
  update public.transactions set total=0 where party_id=-4261 and payment_mode='replacement_difference';
  raise exception 'changed linked ledger amount';
 exception when sqlstate 'PT409' then null;end;
 perform pg_temp.rep_as(3);
 perform pg_temp.rep_reject('receive',sent||'{"qty":3}','PT409');
 perform pg_temp.rep_reject('receive',sent||'{"qty":0}','22023');
 token:=gen_random_uuid();
 first_return:=public.solar_replacements('receive',token,sent||'{"qty":1}');
 assert first_return=public.solar_replacements('receive',token,sent||'{"qty":1}');
 assert first_return->>'status'='awaiting' and first_return->>'returned'='1';
 assert public.solar_replacements('list',null,'{"warehouseId":-4261}')@>'{"awaiting":1,"waitingQty":1}';
 assert (select qty=13 from public.products where id=-4261);
 perform pg_temp.rep_reject('receive',sent||'{"qty":1}','PT409');
 done:=public.solar_replacements('receive',gen_random_uuid(),first_return||'{"qty":1}');
 assert done->>'status'='completed' and done->>'returned'='2';
 perform pg_temp.rep_reject('receive',done||'{"qty":1}','PT409');
 assert (select qty=14 and cost=400 from public.products where id=-4261);
 assert (select qty=8 from solar_private.warehouse_stocks where product_id=-4261 and warehouse_id=-4261);
 assert (select qty=6 from solar_private.warehouse_stocks where product_id=-4261 and warehouse_id=-4262);
 assert (select count(*)=2 from solar_private.battery_returns where replacement_id=(done->>'id')::bigint);
 e:=public.solar_inventory('material_report',null,'{"productId":-4261,"warehouseId":-4261}')->'rows'->-1;
 assert e->>'kind'='replacement_in' and (e->>'balance')::int=8 and e->>'executedByName'='مسؤول الاستبدال';
 e:=public.solar_inventory('movements',null,'{"productId":-4262,"warehouseId":-4261,"customerKey":"customer:-4261"}')->-1;
 assert e->>'kind'='replacement_out' and (e->>'balance')::int=3 and (e->>'outQty')::int=2;
 assert not(public.solar_replacements('report',null,'{"warehouseId":-4261}')?|array['charged','credited']);
 -- Cross 00:00 in Baghdad. Open counts must be reconstructed, not taken
 -- from today's completed status or a UTC date split.
 update solar_private.battery_replacements set requested_at=moment-interval '1 day',dispatched_at=moment-interval '1 second'
  where id=(done->>'id')::bigint;
 update solar_private.battery_returns set received_at=moment where replacement_id=(done->>'id')::bigint;
 perform pg_temp.rep_as(2);
 e:=public.solar_replacements('report',null,jsonb_build_object('month',to_char(moment at time zone 'Asia/Baghdad'-interval '1 day','YYYY-MM'),'warehouseId',-4261));
 assert e@>'{"requested":1,"dispatchedRequests":1,"sale":2,"system":0,"received":0,"waiting":2,"charged":700}';
 e:=public.solar_replacements('report',null,jsonb_build_object('month',to_char(moment at time zone 'Asia/Baghdad','YYYY-MM'),'warehouseId',-4261));
 assert e@>'{"requested":0,"opening":2,"dispatched":0,"received":2,"waiting":0,"charged":0}';
 assert (e#>>'{events,0,requesterId}')::uuid=pg_temp.rep_user(2);
 assert (public.solar_replacements('invoices',null,'{"invoiceId":-42601}')->'rows'->0->>'remaining')::int=1;
end $$;
set constraints all immediate;
set constraints all deferred;

-- Replay book quantities from the exact start of a replacement. Corrections
-- to earlier purchase invoices see both sides, with independent unit costs.
do $history$
declare source public.transactions; history jsonb; replay jsonb;
begin
 source.id:=-42699;
 select dispatched_at into strict source.created_at from solar_private.battery_replacements where invoice_id=-42601;
 source.purchase_stock:='[{"id":-4261,"qty":12,"cost":400,"basis":{"currencyComponents":{"iqd":400,"usd":0}}},
                         {"id":-4262,"qty":6,"cost":500,"basis":{"currencyComponents":{"iqd":500,"usd":0}}}]';
 history:=solar_private.purchase_material_history(source,-4261);
 assert jsonb_array_length(history->'events')=2;
 replay:=solar_private.purchase_material_replay(history->'seed',history->'events',source.id);
 assert replay@>'{"qty":14,"cost":400}';
 history:=solar_private.purchase_material_history(source,-4262);
 assert jsonb_array_length(history->'events')=1;
 replay:=solar_private.purchase_material_replay(history->'seed',history->'events',source.id);
 assert replay@>'{"qty":4,"cost":500}';
end $history$;

-- Same-SKU, mixed warehouse, signed credit and changing managers.
do $$
declare
 request jsonb:='{"invoiceId":-42602,"warehouseId":-4262,"productId":-4261,"expectedRemaining":2,"substituteId":-4261,"qty":2,"reason":"خلل في الشحن","difference":-150}';
 r jsonb; result jsonb; state jsonb; current_debt numeric;
begin
 perform pg_temp.rep_as(2);
 select used_iqd into current_debt from solar_private.user_debt_totals() where owner_id=pg_temp.rep_user(2);
 r:=public.solar_replacements('create',gen_random_uuid(),request);
 assert exists(select from public.solar_notifications where user_id=pg_temp.rep_user(1) and replacement_id=(r->>'id')::bigint and event='replacement_pending');
 begin
  update solar_private.warehouses set active=false where id=-4262;
  raise exception 'deactivated open return location';
 exception when sqlstate 'PT409' then null;end;
 perform pg_temp.rep_reject('cancel',r,'22023');
 result:=public.solar_replacements('cancel',gen_random_uuid(),r||'{"note":"خطأ في العدد"}');
 assert result->>'status'='cancelled';
 assert (select qty=6 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4261);
 assert not exists(select from public.transactions where party_id=-4262 and payment_mode='replacement_difference');
 r:=public.solar_replacements('create',gen_random_uuid(),request);
 perform pg_temp.rep_as(1);
 assert public.solar_replacements('list',null,'{"warehouseId":-4262,"fallbackOnly":true}')@>'{"count":1,"pendingQty":2}';
 r:=public.solar_replacements('dispatch',gen_random_uuid(),r);
 assert (select qty=4 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4261);
 assert (select used_iqd=current_debt-150 from solar_private.user_debt_totals() where owner_id=pg_temp.rep_user(2));
 assert (select count(*)=1 and sum(total)=150 and not bool_or(cash) from public.transactions where payment_mode='replacement_difference' and party_id=-4262 and system_invoice_id=-42602);
 state:=solar_private.system_payment_context(-4262);
 assert (state->>'balance')::numeric=3850;
 assert exists(select from jsonb_array_elements(state->'systems') s where s@>'{"id":-42602,"remaining":1850,"paid":0,"replacementDifference":-150}');
 result:=public.solar_replacements('report',null,'{"warehouseId":-4262}');
 assert result@>'{"sale":0,"system":2,"cancelled":1,"credited":150,"charged":0,"waiting":2}';
 update solar_private.warehouse_access set warehouse_ids='{-4262}' where user_id=pg_temp.rep_user(4);
 set constraints all immediate;
 set constraints all deferred;
 assert exists(select from public.solar_notifications where user_id=pg_temp.rep_user(4) and replacement_id=(r->>'id')::bigint and event='replacement_waiting');
 assert not exists(select from public.solar_notifications where user_id=pg_temp.rep_user(1) and replacement_id=(r->>'id')::bigint and event='replacement_waiting');
 perform pg_temp.rep_reject('receive',r,'42501');
 perform pg_temp.rep_as(4);
 result:=public.solar_replacements('receive',gen_random_uuid(),r);
 assert result->>'status'='completed';
 assert (select qty=6 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4261);
 assert (select qty=14 from public.products where id=-4261);
 perform pg_temp.rep_as(2);
 -- No stock reservation at submission. A later shortage must not double-spend.
 r:=public.solar_replacements('create',gen_random_uuid(),request||'{"invoiceId":-42604,"difference":0,"qty":1,"substituteId":-4262}');
 perform pg_temp.rep_as(4);
 update solar_private.warehouse_stocks set qty=0 where warehouse_id=-4262 and product_id=-4262;
 update public.products set qty=qty-1 where id=-4262;
 perform pg_temp.rep_reject('dispatch',r,'PT409');
 result:=public.solar_replacements('cancel',gen_random_uuid(),r||'{"note":"نفدت الكمية"}');
 assert result->>'status'='cancelled';
 -- Reconciliation replay preserves the book-unit basis and rejects a negative history.
 state:=solar_private.purchase_material_replay('{"qty":4,"cost":100,"parts":{"iqd":100,"usd":0}}',
   '[{"kind":"replacement","delta":-2},{"kind":"replacement","delta":1}]',-42602);
 assert state@>'{"qty":3,"cost":100}';
 begin
  perform solar_private.purchase_material_replay('{"qty":1,"cost":100,"parts":{"iqd":100,"usd":0}}',
   '[{"kind":"replacement","delta":-2}]',-42602);
  raise exception 'negative inventory replay';
 exception when sqlstate 'PT409' then null;end;
end $$;
set constraints all immediate;
rollback;
