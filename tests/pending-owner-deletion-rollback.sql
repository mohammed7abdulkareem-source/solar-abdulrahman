\set ON_ERROR_STOP on
-- Run on the disposable database only. Use the public app entry points for
-- invoice creation, owner edits, preparation, confirmation and deletion.
begin;
create function pg_temp.person(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((415600+n)::text,12,'0'))::uuid
$$;
create function pg_temp.login(n int) returns text language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.person(n)::text,true)
$$;
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions,phone) values
 (pg_temp.person(1),'مدير التجهيز',true,true,'admin_staff','{}','07700000000'),
 (pg_temp.person(2),'مندوب الجملة',false,true,'admin_staff','{"wholesaleRep":true}','07700000000'),
 (pg_temp.person(3),'مندوب المنظومات',false,true,'admin_staff','{"retailRep":true}','07700000000'),
 (pg_temp.person(4),'إداري المبيعات',false,true,'admin_staff','{"salesOffice":true}','07700000000'),
 (pg_temp.person(5),'مهندس التنصيب',false,true,'installer','{}','07700000000'),
 (pg_temp.person(6),'مستخدم البيع',false,true,'admin_staff','{"sale":true,"system":true,"customerCreate":true}','07700000000'),
 (pg_temp.person(7),'مشاهدة',false,true,'admin_staff','{"retailViewer":true}','07700000000');
insert into public.products(id,code,name,qty,cost) values(-415611,'OWN56','مادة التجهيز',30,100000);
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-415611,true,120000);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-415611,true,130000);
insert into public.customers(id,name,customer_type,owner_id)
 select -415600-i,'عميل جملة '||i,'wholesale',pg_temp.person(i) from unnest(array[2,4,6]) i
 union all select -415620-i,'عميل منظومة '||i,'system',pg_temp.person(i) from unnest(array[3,4,6]) i;

create function pg_temp.body(i int,k text,scheduled boolean) returns jsonb language sql as $$
 select jsonb_build_object('kind',k,'mode',case when k='sale' then 'cash' else 'credit' end,
   'warehouseId',1,'partyId',case when k='sale' then -415600-i else -415620-i end,
   'party',case when k='sale' then 'عميل جملة ' else 'عميل منظومة ' end||i,
   'items',jsonb_build_array(jsonb_build_object('id',-415611,'qty',2,'price',case when k='sale' then 250000 else 0 end)))
 || case when k='system' then jsonb_build_object('installerId',pg_temp.person(5),'customerAddress','موقع العميل','total',2600000)
   else '{}'::jsonb end
 || case when scheduled then jsonb_build_object('installDate',current_date+12,'installTime','09:00') else '{}'::jsonb end
$$;
create function pg_temp.context(id bigint) returns jsonb language sql as $$
 select public.solar_receipt_delete_requests('context',null,jsonb_build_object('invoiceId',id))
$$;
create function pg_temp.expected(c jsonb) returns jsonb language sql as $$
 select jsonb_build_object('invoiceId',c->'id','expectedToken',c->>'token')
$$;
create function pg_temp.owner_cash() returns numeric language sql security definer set search_path='' as $$
 select solar_private.cash_balance(auth.uid())
$$;
create function pg_temp.quantities() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_array(p.qty,s.qty,s.reserved_qty) from public.products p
  join solar_private.warehouse_stocks s on s.product_id=p.id and s.warehouse_id=1 where p.id=-415611
$$;
set local role authenticated;
do $$
declare scenario record; body jsonb; x jsonb; id bigint; c jsonb; r jsonb; req uuid; other int;
begin
 assert not has_function_privilege('authenticated','solar_private.pending_sale_author(public.transactions)','execute');
 for scenario in select * from (values
   (2,'sale',false,false),(3,'system',false,false),(3,'system',true,false),
   (4,'sale',false,true),(4,'system',true,true),(6,'system',false,false)
 ) as s(i,k,scheduled,edit) loop
  perform pg_temp.login(scenario.i);
  assert pg_temp.owner_cash()=0;
  body:=pg_temp.body(scenario.i,scenario.k,scenario.scheduled);
  x:=public.solar_invoice_save(gen_random_uuid(),body);
  id:=(x->>'id')::bigint;
  assert pg_temp.quantities()='[28,28,0]'::jsonb;
  assert pg_temp.owner_cash()=(case when scenario.k='sale' then 500000 else 0 end);
  assert public.solar_sales_history()->'rows' @> jsonb_build_array(jsonb_build_object('id',id,'canDelete',true));
  c:=pg_temp.context(id);
  assert c @> '{"directEligible":true,"deletionMode":"direct","canRequest":false}';
  if scenario.i<>6 then
   assert not (c->'invoice' ?| array['profit','cost','purchase_stock']);
   assert not exists(select from jsonb_array_elements(c->'items') i where i ?| array['cost','cost_basis','landed_cost']);
  end if;
  foreach other in array array[2,3,4,5,6,7] loop
   if other=scenario.i then continue;end if;
   perform pg_temp.login(other);
   begin perform pg_temp.context(id);raise exception 'Non-owner previewed receipt';
    exception when insufficient_privilege then null;end;
   begin perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),pg_temp.expected(c));
    raise exception 'Non-owner cancelled receipt';exception when insufficient_privilege then null;end;
  end loop;
  perform pg_temp.login(scenario.i);
  if scenario.edit then
   body:=body||jsonb_build_object('invoiceId',id,'expectedRevision',x->'pricingRevision',
     'expectedInstallationRevision',0,'notes','تعديل من منشئ الوصل');
   x:=public.solar_invoice_save(gen_random_uuid(),body);
   begin perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),pg_temp.expected(c));
    raise exception 'Stale confirmation accepted';exception when sqlstate 'PT409' then null;end;
   c:=pg_temp.context(id);
   assert c @> '{"directEligible":true}',coalesce(c->>'directBlockedReason','Self-edit blocked');
  end if;
  req:=gen_random_uuid();
  r:=public.solar_receipt_delete_requests('delete_direct',req,pg_temp.expected(c));
  assert r @> '{"status":"deleted","direct":true}';
  assert r=public.solar_receipt_delete_requests('delete_direct',req,pg_temp.expected(c));
  assert pg_temp.quantities()='[30,30,0]'::jsonb;
  assert pg_temp.owner_cash()=0;
  assert public.solar_sales_history()->>'count'='0';
  perform pg_temp.login(5);
  assert public.solar_installation_jobs()='[]'::jsonb;
 end loop;
end $$;
reset role;
do $$ begin
 assert (select count(*) from solar_private.receipt_delete_executions where mode='direct' and completed_at is not null
    and actor_id in (pg_temp.person(2),pg_temp.person(3),pg_temp.person(4),pg_temp.person(6)))=6;
 assert (select count(*) from solar_private.deleted_sales where deleted_by in
    (pg_temp.person(2),pg_temp.person(3),pg_temp.person(4),pg_temp.person(6)))=6;
 assert not exists(select from public.transaction_items where product_id=-415611);
 assert not exists(select from public.cash_ledger where transaction_id in (select invoice_id from solar_private.deleted_sales));
end $$;
-- A preparation racing confirmation must win. Reopening a previously prepared
-- receipt does not silently re-enable owner deletion.
set local role authenticated;
do $$ declare id bigint; c jsonb; op text; token text;
begin
 perform pg_temp.login(3);
 id:=(public.solar_invoice_save(gen_random_uuid(),pg_temp.body(3,'system',true))->>'id')::bigint;
 c:=pg_temp.context(id);
 foreach op in array array['ready','reopen'] loop
  perform pg_temp.login(1);
  token:=public.solar_warehouse_orders('@id:'||id,'')#>>'{rows,0,token}';
  perform public.solar_warehouse_action(id,token,op);
  perform pg_temp.login(3);
  assert public.solar_sales_history()#>'{rows,0,canDelete}'='false'::jsonb;
  begin perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),pg_temp.expected(c));
   raise exception 'Previously prepared receipt cancelled';exception when insufficient_privilege or sqlstate 'PT409' then null;end;
  assert pg_temp.quantities()='[28,28,0]'::jsonb;
 end loop;
end $$;
reset role;
-- A payment recorded after the preview blocks both a stale token and a new
-- attempt with the current token. Neither cash nor stock may change.
set local role authenticated;
do $$ declare id bigint; c jsonb; snapshot jsonb; latest jsonb;
begin
 perform pg_temp.login(3);
 id:=(public.solar_invoice_save(gen_random_uuid(),pg_temp.body(3,'system',false))->>'id')::bigint;
 c:=pg_temp.context(id);
 perform pg_temp.login(1);
 snapshot:=public.solar_system_payment_context(-415623);
 perform public.solar_system_payment_save(gen_random_uuid(),jsonb_build_object('customerId',-415623,'invoiceId',id,'amount',100000,'mode','payment','expectedToken',snapshot->>'token'));
 perform pg_temp.login(3);
 latest:=pg_temp.context(id);
 assert latest @> '{"directEligible":false}';
 assert public.solar_sales_history()->'rows' @> jsonb_build_array(jsonb_build_object('id',id,'canDelete',false));
 foreach snapshot in array array[c,latest] loop
  begin perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),pg_temp.expected(snapshot));
   raise exception 'Linked invoice cancelled';exception when sqlstate 'PT409' then null;end;
 end loop;
 assert pg_temp.quantities()='[26,26,0]'::jsonb;
 perform pg_temp.login(1);
 assert pg_temp.owner_cash()=100000;
end $$;
reset role;
set constraints all immediate;
rollback;
