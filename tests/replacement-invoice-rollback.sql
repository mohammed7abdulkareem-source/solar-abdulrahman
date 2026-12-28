\set ON_ERROR_STOP on
-- Run only on an isolated application database. The complete fixture rolls back.
begin;
set local plpgsql.check_asserts=on;
do $$ begin
 if current_database() !~ '^solar_[a-z0-9_]+_browser$' then
  raise exception 'Use a disposable browser fixture database';
 end if;
end $$;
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
do $$
declare
 doc jsonb:='{"invoiceId":-42601,"warehouseId":-4261,"reason":"عطل في الشحن","difference":700,
  "lines":[{"productId":-4261,"substituteId":-4262,"expectedRemaining":3,"qty":1,"serial":"A","coverage":null},
  {"productId":-4261,"substituteId":-4262,"expectedRemaining":3,"qty":2,"serial":"B","coverage":null}]}';
 q jsonb; opening numeric; token uuid:=gen_random_uuid(); head bigint; tail bigint;
 args jsonb; issued jsonb; sent jsonb; partial jsonb; received jsonb; result jsonb;
begin
 assert not has_function_privilege('authenticated','solar_private.replacement_issue(profiles,jsonb)','execute');
 assert solar_private.replacement_coverage('2026-12-25T21:04:00Z',
  '{"enabled":true,"items":[{"id":-4261,"duration":1,"unit":"years"}]}',-4261)->>'through'='2027-12-25';
 perform pg_temp.rep_as(2);
 q:=public.solar_replacements('sales',null,'{"invoiceId":-42601}');
 assert q#>>'{rows,0,batteries,0,remaining}'='3';
 perform pg_temp.rep_reject('create',jsonb_set(doc,'{lines,0,coverage}','{"duration":4}'),'PT409');
 perform pg_temp.rep_reject('create',jsonb_set(doc,'{lines,1,qty}','3'),'PT409');
 perform pg_temp.rep_reject('create',jsonb_set(doc,'{lines,1,difference}','1'),'22023');
 assert solar_private.replacement_quantity(-42601,-4261)=3;
 opening:=solar_private.cash_balance(pg_temp.rep_user(2));
 issued:=public.solar_replacements('create',token,doc);
 assert issued=public.solar_replacements('create',token,doc);
 head:=(issued->>'id')::bigint;
 select id into strict tail from solar_private.battery_replacements where invoice_parent=head;
 assert issued @> '{"status":"pending","qty":3,"returned":0}';
 assert solar_private.replacement_quantity(-42601,-4261)=0;
 assert not exists(select from public.transactions where payment_mode='replacement_difference' and party_id=-4261);
 assert (select count(*)=1 from public.solar_notifications where event='replacement_pending' and replacement_id=head and user_id=pg_temp.rep_user(3));
 args:=issued||jsonb_build_object('lines',jsonb_build_array(
  jsonb_build_object('id',head,'serial','NA'),jsonb_build_object('id',tail,'serial','NB')));
 perform pg_temp.rep_reject('dispatch',args,'42501');
 perform pg_temp.rep_as(1);
 perform pg_temp.rep_reject('dispatch',args,'42501');
 perform pg_temp.rep_as(3);
 assert public.solar_replacements('queue',null,'{}') @> '{"pending":1,"awaiting":0}';
 q:=public.solar_replacements('list',null,'{"warehouseId":-4261}');
 assert q@>'{"pending":1,"pendingQty":3}';
 assert jsonb_array_length(q#>'{rows,0,lines}')=2 and not ((q#>'{rows,0}')?'difference');
 assert q#>>'{rows,0,lines,0,required}'='3';
 perform pg_temp.rep_reject('dispatch',issued,'PT409');
 perform pg_temp.rep_reject('dispatch',args||jsonb_build_object('id',tail),'42501');
 perform pg_temp.rep_reject('dispatch',jsonb_set(args,'{lines,1,id}',to_jsonb(head)),'PT409');
 assert (select qty=5 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-4262);
 token:=gen_random_uuid();
 sent:=public.solar_replacements('dispatch',token,args);
 assert sent=public.solar_replacements('dispatch',token,args);
 perform pg_temp.rep_reject('dispatch',args,'PT409');
 assert sent @> '{"status":"awaiting","qty":3,"returned":0}';
 assert (select count(*)=1 and sum(total)=-700 and bool_and(not cash) from public.transactions where payment_mode='replacement_difference' and party_id=-4261);
 assert (select qty=2 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-4262);
 assert (select qty=6 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-4261);
 args:=sent||jsonb_build_object('lines',jsonb_build_array(
  jsonb_build_object('id',head,'qty',1),jsonb_build_object('id',tail,'qty',0)));
 token:=gen_random_uuid();
 partial:=public.solar_replacements('receive',token,args);
 assert partial=public.solar_replacements('receive',token,args);
 assert partial@>'{"status":"awaiting","qty":3,"returned":1}';
 assert public.solar_replacements('queue',null,'{}') @> '{"awaiting":1}';
 assert public.solar_replacements('list',null,'{"status":"awaiting","warehouseId":-4261}')@>'{"awaiting":1,"waitingQty":2}';
 assert solar_private.replacement_notice_allowed(pg_temp.rep_user(3),head,'replacement_waiting');
 args:=partial||jsonb_build_object('lines',jsonb_build_array(
  jsonb_build_object('id',head,'qty',0),jsonb_build_object('id',tail,'qty',2)));
 perform pg_temp.rep_reject('receive',jsonb_set(args,'{lines,1,qty}','3'),'PT409');
 received:=public.solar_replacements('receive',gen_random_uuid(),args);
 assert received@>'{"status":"completed","qty":3,"returned":3}';
 assert (select qty=9 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-4261);
 assert (select qty=15 from public.products where id=-4261);
 assert (select qty=3 from public.products where id=-4262);
 assert solar_private.cash_balance(pg_temp.rep_user(2))=opening;
 q:=public.solar_replacements('report',null,'{"warehouseId":-4261}');
 assert q@>'{"dispatchedRequests":1,"dispatched":3,"received":3,"waiting":0}';
 assert not(q?'charged');
 perform pg_temp.rep_as(2);
 result:=public.solar_replacements('report',null,'{"warehouseId":-4261}');
 assert result@>'{"charged":700,"credited":0}';
 assert (select count(distinct value->>'id')=1 and count(distinct value->>'lineId')=2 from jsonb_array_elements(result->'events'));
end $$;
-- A second sale can be cancelled as one unit. Neither a cancelled bill nor
-- a shared substitute shortage may leave one item reserved or posted.
do $$
declare
 doc jsonb:='{"invoiceId":-42602,"warehouseId":-4262,"reason":"فحص البطارية","difference":-400,
  "lines":[{"productId":-4261,"substituteId":-4262,"expectedRemaining":2,"qty":1},
   {"productId":-4261,"substituteId":-4262,"expectedRemaining":2,"qty":1}]}';
 bill jsonb; cancelled jsonb; ref bigint; lines jsonb; sent jsonb; complete jsonb; old_args jsonb;
begin
 perform pg_temp.rep_as(2);
 perform pg_temp.rep_reject('create',doc,'PT409');
 assert solar_private.replacement_quantity(-42602,-4261)=2;
 assert not exists(select from solar_private.battery_replacements where invoice_id=-42602);
 bill:=public.solar_replacements('create',gen_random_uuid(),jsonb_set(doc,'{lines,1,substituteId}','-4261'));
 ref:=(bill->>'id')::bigint;
 select jsonb_agg(jsonb_build_object('id',r.id) order by r.id) into lines
  from solar_private.battery_replacements r where r.id=ref or r.invoice_parent=ref;
 perform pg_temp.rep_as(4);
 perform pg_temp.rep_reject('dispatch',bill||jsonb_build_object('lines',lines),'42501');
 perform pg_temp.rep_as(2);
 cancelled:=public.solar_replacements('cancel',gen_random_uuid(),
  bill||jsonb_build_object('lines',lines,'note','أُلغي قبل تسليم المواد'));
 assert cancelled->>'status'='cancelled';
 assert solar_private.replacement_quantity(-42602,-4261)=2;
 assert (select count(*)=2 and bool_and(status='cancelled') from solar_private.battery_replacements where invoice_id=-42602);
 assert not exists(select from public.transactions where payment_mode='replacement_difference' and party_id=-4262);
 assert (select qty=1 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4262);
 -- An older single-item client can still post a credit. An unstaffed store
 -- is handled by the administrator. The credit is on this system, not cash.
 old_args:=(doc-'lines')||(doc#>'{lines,0}');
 bill:=public.solar_replacements('create',gen_random_uuid(),old_args);
 perform pg_temp.rep_as(1);
 sent:=public.solar_replacements('dispatch',gen_random_uuid(),bill||'{"serial":"D1"}'::jsonb);
 assert sent @> '{"status":"awaiting","qty":1}';
 assert (select count(*)=1 and sum(total)=400 and bool_and(not cash and kind='system_payment' and system_invoice_id=-42602)
   from public.transactions where payment_mode='replacement_difference' and party_id=-4262);
 complete:=public.solar_replacements('receive',gen_random_uuid(),sent||'{"qty":1}'::jsonb);
 assert complete @> '{"status":"completed","returned":1}';
 assert (select qty=0 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4262);
 assert (select qty=7 from solar_private.warehouse_stocks where warehouse_id=-4262 and product_id=-4261);
 assert (select qty=9 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-4261);
end $$;
-- Mixed products, including a model with no category saved on its receipt.
insert into public.products(id,name,category,code,qty,cost) values
 (-46301,'12KW Hybrid','انفيرتر','INV-46301',5,600),
 (-46302,'645W Double Glass','ألواح','PV-46302',8,100),
 (-46303,'قاطع حماية','مستلزمات','AUX-46303',6,25);
update solar_private.warehouse_stocks set qty=0 where product_id in(-46301,-46302,-46303);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values
 (-4261,-46301,5),(-4261,-46302,8),(-4261,-46303,6);
insert into public.transaction_items(id,transaction_id,product_id,product_name,category,qty,price,cost) values
 (-463001,-42603,-46301,'12KW Hybrid',null,1,700,600),
 (-463002,-42603,-46302,'645W Double Glass','ألواح',2,150,100),
 (-463003,-42602,-46301,'12KW Hybrid','انفيرتر',1,700,600),
 (-463004,-42607,-46303,'قاطع حماية','مستلزمات',1,40,25);
-- Mirror the product-level deduction performed by invoice_save for the fixture.
update public.products set qty=qty-case when id=-46303 then 1 else 2 end
 where id in(-46301,-46302,-46303);
update public.transactions set warranty='{"enabled":true,"items":[{"id":-46301,"duration":1,"unit":"years"}]}'
 where id=-42603;
-- Editing lines reopens fulfilment. Acknowledge these prepared test orders.
update public.transactions set warehouse_status='ready',warehouse_prepared_at=clock_timestamp(),warehouse_prepared_by=pg_temp.rep_user(3)
 where id in(-42603,-42602);
do $mixed$
declare
 doc jsonb:='{"invoiceId":-42603,"warehouseId":-4261,"reason":"خلل في التشغيل","difference":450,
  "lines":[{"productId":-46301,"expectedRemaining":1,"substituteId":-46303,"qty":1,"serial":"INV-A"},
           {"productId":-46302,"expectedRemaining":2,"substituteId":-46302,"qty":2,"coverage":null}]}';
 result jsonb; item jsonb; bill jsonb; sent jsonb; partial jsonb; done jsonb;
 args jsonb; token uuid; head bigint; tail bigint; term text; opening numeric;
 inv_qty numeric; panel_qty numeric; other_qty numeric;
begin
 assert not has_function_privilege('authenticated','solar_private.replacement_candidates(public.profiles,jsonb)','execute');
 assert not has_function_privilege('anon','solar_private.replacement_candidates(public.profiles,jsonb)','execute');
 select max(qty) filter(where product_id=-46301),max(qty) filter(where product_id=-46302),
        max(qty) filter(where product_id=-46303) into inv_qty,panel_qty,other_qty
   from solar_private.warehouse_stocks where warehouse_id=-4261;
 assert inv_qty=3 and panel_qty=6 and other_qty=5;
 perform pg_temp.rep_as(2);
 foreach term in array array['إنفيرتر','انفرتر','inverter','INV-٤٦٣٠١','12KW','١٢ kw'] loop
  result:=public.solar_replacements('sales',null,jsonb_build_object(
    'format','materials','invoiceId',-42603,'search',term));
  assert result->>'count'='1',term;
  assert jsonb_array_length(result#>'{rows,0,materials}')=3;
  item:=result#>'{rows,0,materials,0}';
  assert item#>>'{original,id}'='-46301' and item#>>'{original,category}'='انفيرتر';
  assert item#>>'{coverage,duration}'='1' and item->>'matched'='true';
  assert not (item->'original' ?| array['cost','price','cost_basis']);
 end loop;
 assert (public.solar_replacements('invoices',null,'{"invoiceId":-42602,"search":"إنفيرتر"}')#>>'{rows,0,original,id}')='-46301';
 assert public.solar_replacements('sales',null,'{"invoiceId":-42603,"search":"2KW"}') @> '{"count":0}';
 assert (public.solar_replacements('sales',null,'{"invoiceId":-42603,"search":"لوح"}')#>>'{rows,0,batteries,0,original,id}')='-46302';
 assert public.solar_replacements('sales',null,'{"invoiceId":-42607,"search":"قاطع"}') @> '{"count":0}';
 perform pg_temp.rep_reject('create',jsonb_set(doc,'{lines,0,productId}','-46303'),'PT409');
 perform pg_temp.rep_reject('create',jsonb_set(doc,'{lines,1,qty}','3'),'PT409');
 perform pg_temp.rep_reject('create',doc||'{"warehouseId":-4263}','42501');
 perform pg_temp.rep_as(6);
 assert public.solar_replacements('sales',null,'{"invoiceId":-42603}') @> '{"count":0}';
 perform pg_temp.rep_reject('create',doc,'42501');
 perform pg_temp.rep_as(2);
 opening:=solar_private.cash_balance(pg_temp.rep_user(2));
 token:=gen_random_uuid();
 bill:=public.solar_replacements('create',token,doc);
 assert bill=public.solar_replacements('create',token,doc);
 assert bill @> '{"status":"pending","qty":3}';
 head:=(bill->>'id')::bigint;
 select id into strict tail from solar_private.battery_replacements where invoice_parent=head;
 assert solar_private.replacement_quantity(-42603,-46301)=0;
 assert solar_private.replacement_quantity(-42603,-46302)=0;
 assert solar_private.replacement_quantity(-42603,-4261)=2;
 assert public.solar_replacements('sales',null,'{"invoiceId":-42603,"search":"انفيرتر"}') @> '{"count":0}';
 perform pg_temp.rep_reject('create',doc,'PT409');
 begin
  update public.transaction_items set qty=1 where id=-463002;
  set constraints solar_replacement_item_guard immediate;
  raise exception 'Allowed shrinking a non-battery item below its reserved quantity';
 exception when sqlstate 'PT409' then null;end;
 perform pg_temp.rep_as(3);
 foreach term in array array['ألواح','لوح','inverter','انفرتر','مستلزمات'] loop
  result:=public.solar_replacements('list',null,jsonb_build_object('search',term,'warehouseId',-4261));
  assert result#>>'{rows,0,id}'=head::text,term;
 end loop;
 assert not (result#>'{rows,0}' ?| array['difference','cost','price','movementNo']);
 assert (select qty=other_qty from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46303);
 args:=jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('id',head),jsonb_build_object('id',tail)));
 token:=gen_random_uuid();
 sent:=public.solar_replacements('dispatch',token,bill||args);
 assert sent=public.solar_replacements('dispatch',token,bill||args);
 assert exists(select from public.solar_notifications where event='replacement_waiting' and replacement_id=head
  and title not like '%بطاري%' and body not like '%بطاري%');
 assert (select count(*)=1 from public.transactions t join solar_private.battery_replacements r on t.id=r.movement_id
   where r.id=head and t.total=-450 and not t.cash and t.notes not like '%بطاري%');
 assert (select qty=other_qty-1 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46303);
 assert (select qty=panel_qty-2 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46302);
 assert (select qty=inv_qty from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46301);
 args:=jsonb_set(jsonb_set(args,'{lines,0,qty}','0'),'{lines,1,qty}','2');
 partial:=public.solar_replacements('receive',gen_random_uuid(),sent||args);
 assert partial @> '{"status":"awaiting","returned":2}';
 assert (select qty=panel_qty from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46302);
 assert (select qty=inv_qty from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46301);
 args:=jsonb_set(jsonb_set(args,'{lines,0,qty}','1'),'{lines,1,qty}','0');
 done:=public.solar_replacements('receive',gen_random_uuid(),partial||args);
 assert done @> '{"status":"completed","returned":3}';
 assert (select qty=inv_qty+1 from solar_private.warehouse_stocks where warehouse_id=-4261 and product_id=-46301);
 assert solar_private.cash_balance(pg_temp.rep_user(2)) is not distinct from opening;
 assert (select count(*)=4 from solar_private.replacement_movements where product_id in(-46301,-46302,-46303));
end $mixed$;
set constraints all immediate;
rollback;
