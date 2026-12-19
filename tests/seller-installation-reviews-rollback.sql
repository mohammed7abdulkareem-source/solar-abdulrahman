-- Local disposable database only. Exercise the same public entry points as
-- the sales editor, warehouse desk, installation workspace and inbox.
\set ON_ERROR_STOP on
begin;
create function pg_temp.person(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415680+n)::text,12,'0'))::uuid
$$;
create function pg_temp.login(n int) returns text language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.person(n)::text,true)
$$;
create function pg_temp.team(n int) returns jsonb language sql immutable as $$
 select jsonb_build_object('installerIds',jsonb_build_array(pg_temp.person(n)))
$$;
insert into public.profiles(id,display_name,user_type,is_admin,permissions) values
 (pg_temp.person(1),'مندوب المنظومة','admin_staff',false,pg_temp.team(3)||'{"retailRep":true}'),
 (pg_temp.person(2),'إداري آخر','admin_staff',false,pg_temp.team(3)||'{"salesOffice":true}'),
 (pg_temp.person(3),'مهندس الفريق','installer',false,'{}'),
 (pg_temp.person(4),'إدارة الإغلاق','admin',true,'{}'),
 (pg_temp.person(5),'مراجع مقيّد','admin_staff',false,pg_temp.team(6)||'{"system":true,"installations":true}'),
 (pg_temp.person(6),'مهندس ثان','installer',false,'{}'),
 (pg_temp.person(7),'مشاهد','admin_staff',false,'{"retailViewer":true}'),
 (pg_temp.person(9),'إدارة التقارير','admin',true,'{}'),
 (pg_temp.person(8),'بائع منظومات','admin_staff',false,pg_temp.team(3)||'{"system":true,"stockCost":false}');
insert into public.customers(id,name,customer_type,owner_id) values
 (-415681,'زبون التنصيب','system',pg_temp.person(1));
insert into public.products(id,code,name,qty,cost) values(-415681,'INST56','لوح التنصيب',20,100000);
insert into solar_private.system_product_prices(product_id,minimum_price,enabled) values(-415681,165000,true);
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled) values(-415681,140000,true);
create function pg_temp.seller_job(k bigint) returns jsonb language sql as $$
 select j from jsonb_array_elements(public.solar_installation_jobs()) j where (j->>'id')::bigint=k
$$;
select set_config('test.report','{"notes":"اكتمل الفحص","checks":{"tested":true,"materials":true,"handover":true},"expenses":[{"description":"نقل","amount":40000}]}',true);
set local role authenticated;
do $review$
declare
 k bigint; order_token text; j jsonb; other int;
 body jsonb:=jsonb_build_object('kind','system','party','زبون التنصيب','mode','credit','partyId',-415681,
  'customerAddress','موقع التجربة','total',500000,'warehouseId',1,'installerId',pg_temp.person(3),
  'items','[{"id":-415681,"qty":2,"price":0}]'::jsonb);
begin
 assert not has_function_privilege('authenticated','solar_private.installation_review_allowed(uuid,uuid)','execute');
 perform pg_temp.login(1);
 k:=(public.solar_invoice_save(gen_random_uuid(),body)->>'id')::bigint;
 perform set_config('test.job',k::text,true);
 j:=pg_temp.seller_job(k);
 assert j @> '{"warehouseStatus":"pending","canManage":true,"canReopen":false,"canClearExpenses":false,
  "canCloseFile":false,"cost":330000,"profit":170000,"personalPriceBasis":true}';
 assert j#>>'{items,0,qty}'='2';
 begin perform public.solar_installation_action(k,0,'close','{"amount":40000}');
  raise exception 'Seller approved before dispatch';exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_invoice_save(gen_random_uuid(),body||jsonb_build_object('invoiceId',k,
     'approvedInstallationExpenses',40000,'expectedRevision',0,'expectedInstallationRevision',0));
  raise exception 'New seller bypassed review with an invoice edit';exception when insufficient_privilege then null;end;

 perform pg_temp.login(4);
 order_token:=public.solar_warehouse_orders('@id:'||k,'')#>>'{rows,0,token}';
 perform public.solar_warehouse_action(k,order_token,'ready');
 perform pg_temp.login(1);
 assert pg_temp.seller_job(k) @> '{"warehouseStatus":"ready","canCloseFile":false}';
 begin perform public.solar_installation_action(k,0,'close','{"amount":40000}');
  raise exception 'Seller approved before report';exception when sqlstate 'PT409' then null;end;
 perform pg_temp.login(3);
 perform public.solar_installation_action(k,0,'start','{}');
 perform pg_temp.login(1);
 assert pg_temp.seller_job(k) @> '{"installationStatus":"in_progress","canCloseFile":false}';
 perform pg_temp.login(3);
 perform public.solar_installation_action(k,1,'complete',current_setting('test.report')::jsonb);
 j:=pg_temp.seller_job(k);
 assert j @> '{"reviewerIsAdminTeam":false,"canManage":false}' and not (j ?| array['total','profit','cost','sellingPrice']);
 foreach other in array array[2,5,7,8] loop
  perform pg_temp.login(other);
  assert pg_temp.seller_job(k) is null;
  begin perform public.solar_installation_action(k,2,'close','{"amount":40000}');
   raise exception 'Peer closed another seller job';exception when insufficient_privilege then null;end;
 end loop;
 perform pg_temp.login(1);
 assert exists(select from public.solar_notifications where user_id=auth.uid() and event='completed' and job_id=k);
 assert pg_temp.seller_job(k) @> '{"canCloseFile":true,"canReturnReport":true}';
 perform public.solar_installation_action(k,2,'return_report','{"notes":"تأكيد موقع التركيب"}');
 begin perform public.solar_installation_action(k,3,'close','{"amount":40000}');
  raise exception 'Closed returned report';exception when sqlstate 'PT409' then null;end;
 perform pg_temp.login(3);
 perform public.solar_installation_action(k,3,'complete',current_setting('test.report')::jsonb);
end
$review$;
reset role;
do $$begin
 assert not exists(select from public.solar_cash_entries where job_id=current_setting('test.job')::bigint);
end $$;

-- Handoffs change operational responsibility without changing the seller.
-- A reviewer whose team excludes the appointed engineer falls back to admin.
select pg_temp.login(4);
insert into solar_private.customer_receipt_responsibility(transaction_id,customer_id,owner_id,assigned_by,request_id)
values(current_setting('test.job')::bigint,-415681,pg_temp.person(5),pg_temp.person(4),gen_random_uuid());
set local role authenticated;
do $$declare k bigint:=current_setting('test.job')::bigint;begin
 perform pg_temp.login(9);
 assert pg_temp.seller_job(k) @> '{"reviewerIsAdminTeam":true,"canCloseFile":true,"cost":200000,"profit":300000}';
 assert exists(select from public.solar_notifications where user_id=auth.uid() and event='completed' and job_id=k);
 perform pg_temp.login(5);
 assert pg_temp.seller_job(k) is null;
 begin perform public.solar_installation_action(k,4,'close','{"amount":40000}');
  raise exception 'Team restriction ignored for explicit supervisor';exception when insufficient_privilege then null;end;
 perform pg_temp.login(1);
 assert pg_temp.seller_job(k) is null;
 assert not exists(select from public.solar_notifications where event='completed' and job_id=k);
 begin perform public.solar_installation_action(k,4,'close','{"amount":40000}');
  raise exception 'Former seller approved a transferred file';exception when insufficient_privilege then null;end;
end $$;
reset role;
select pg_temp.login(4);
update solar_private.customer_receipt_responsibility set owner_id=pg_temp.person(8) where transaction_id=current_setting('test.job')::bigint;
set local role authenticated;
do $$declare k bigint:=current_setting('test.job')::bigint;begin
 perform pg_temp.login(8);
 assert pg_temp.seller_job(k) @> '{"canCloseFile":true,"cost":330000,"profit":170000,"personalPriceBasis":true}';
end $$;
reset role;

select pg_temp.login(4);
update solar_private.customer_receipt_responsibility set owner_id=pg_temp.person(2) where transaction_id=current_setting('test.job')::bigint;
set local role authenticated;
do $$declare k bigint:=current_setting('test.job')::bigint;begin
 perform pg_temp.login(2);
 assert exists(select from public.solar_notifications where user_id=auth.uid() and event='completed' and job_id=k);
 perform public.solar_installation_action(k,4,'close','{"amount":40000}');
 assert pg_temp.seller_job(k) @> '{"installationStatus":"closed","canCloseFile":false,"canReopen":false,
  "installationExpenses":40000,"installationPaidExpenses":40000,"cost":330000,"profit":130000}';
 begin perform public.solar_installation_action(k,4,'close','{"amount":40000}');
  raise exception 'Duplicate expense';exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_installation_action(k,5,'reopen','{}');
  raise exception 'Seller reopened file';exception when insufficient_privilege then null;end;
 begin perform public.solar_installation_action(k,5,'clear_expenses','{}');
  raise exception 'Seller cancelled approved cash';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$declare k bigint:=current_setting('test.job')::bigint;begin
 assert (select count(*)=1 and sum(delta)=-40000 from public.solar_cash_entries where job_id=k and owner_id=pg_temp.person(2));
 assert exists(select from public.transactions where id=k and created_by=pg_temp.person(1) and profit=260000
   and installation_expenses=40000 and installation_status='closed');
end $$;
-- A historical file without a stored personal basis must not reveal the
-- original company margin to a newly empowered reviewer.
select pg_temp.login(4);
update public.profiles set permissions=pg_temp.team(3)||'{"system":true,"stockCost":false}' where id=pg_temp.person(2);
insert into public.transactions(id,kind,party_id,party_name,party_type,created_by,cashbox_user_id,installer_id,
 warehouse_id,warehouse_status,installation_status,total,cost,profit)
values (-415689,'system',-415681,'زبون التنصيب','customer',pg_temp.person(2),pg_temp.person(2),
 pg_temp.person(3),1,'ready','pending',500000,200000,300000);
update public.profiles set permissions=pg_temp.team(3)||'{"salesOffice":true}' where id=pg_temp.person(2);
update solar_private.system_product_prices set enabled=false where product_id=-415681;
set local role authenticated;
do $$declare k bigint;j jsonb;begin
 perform pg_temp.login(2);
 j:=pg_temp.seller_job(-415689);
 assert j @> '{"canManage":true,"sellingPrice":500000}' and not (j ?| array['cost','profit']);
 -- A new sale with a captured automatic price still displays its earned
 -- margin even though the numeric material cost is redacted.
 perform pg_temp.login(1);
 k:=(public.solar_invoice_save(gen_random_uuid(),jsonb_build_object(
   'kind','system','party','زبون التنصيب','mode','credit','partyId',-415681,
   'customerAddress','موقع التجربة','total',500000,'warehouseId',1,'installerId',pg_temp.person(3),
   'items','[{"id":-415681,"qty":2,"price":0}]'::jsonb))->>'id')::bigint;
 assert pg_temp.seller_job(k) @> '{"personalPriceBasis":true,"cost":null,"profit":300000}';
 perform set_config('test.auto_job',k::text,true);
end $$;
reset role;
select pg_temp.login(4);
insert into solar_private.customer_receipt_responsibility(transaction_id,customer_id,owner_id,assigned_by,request_id)
 values(current_setting('test.auto_job')::bigint,-415681,pg_temp.person(8),pg_temp.person(4),gen_random_uuid());
set local role authenticated;
do $$begin
 perform pg_temp.login(8);
 assert pg_temp.seller_job(current_setting('test.auto_job')::bigint) @> '{"cost":null,"profit":300000}';
end $$;
reset role;
rollback;
\echo PASS seller reviewer permissions, cash settlement, installer team, transfer, notification and margin
