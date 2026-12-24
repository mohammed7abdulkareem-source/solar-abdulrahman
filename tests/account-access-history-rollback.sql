-- V4.5. Disposable migrated test fixture only. No external deliveries.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
set local timezone='Asia/Baghdad';
create function pg_temp.member(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-'||lpad((450000+n)::text,12,'0'))::uuid
$$;
create function pg_temp.login(n int) returns void language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.member(n)::text,true)
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions)
 select pg_temp.member(i),'موظف اختبار الصلاحيات '||i,'admin_staff',i=1,true,'{}' from generate_series(1,5) i;
insert into public.customers(id,name,customer_type,owner_id)
 values (-450001,'عميل حساب الصلاحيات','wholesale',pg_temp.member(2));
insert into public.products(id,code,name,qty,cost,cost_basis)
 values (-450001,'PV450','بطارية الاختبار',25,100,'{}');
insert into solar_private.warehouses(id,name,code) overriding system value values(-450010,'مخزن فرعي','W450');
insert into solar_private.wholesale_product_prices(product_id,minimum_price,enabled,revision)
 values(-450001,130,true,1);
insert into solar_private.trade_product_prices(product_id,minimum_price,enabled,revision)
 values(-450001,160,true,1);
create function pg_temp.rev() returns bigint language sql stable as $$
 select access_revision from public.profiles where id=pg_temp.member(2)
$$;
create function pg_temp.draft(rev int) returns jsonb language sql as $$
 select jsonb_build_object('kind','sale','partyId',-450001,'party','عميل حساب الصلاحيات',
  'warehouseId',1,'mode','credit','wholesaleTier','trade','accessRevision',rev,
  'items','[{"id":-450001,"qty":2,"price":150}]'::jsonb)
$$;
create function pg_temp.change(n int,grants jsonb,scope jsonb default null,enabled boolean default true)
 returns jsonb language sql as $$
 select public.solar_admin_user_wizard(pg_temp.member(1),'finalize',gen_random_uuid(),jsonb_build_object(
   'user_id',pg_temp.member(n),'token',solar_private.staff_wizard_user(pg_temp.member(n))->>'token',
   'active',enabled,'role','user','warehouse',scope,'permissions',grants))->'user'
$$;
create function pg_temp.safety_snapshot() returns text language sql as $$
 select md5(jsonb_build_array(
  (select jsonb_agg(jsonb_build_array(t,solar_private.ledger_receipt_profit(t,false),
      solar_private.ledger_receipt_profit(t,true)) order by id) from public.transactions t),
  (select jsonb_agg(i order by invoice_id,product_id) from solar_private.personal_price_items i),
  (select jsonb_agg(i order by id) from public.transaction_items i),
  (select jsonb_agg(s order by product_id,warehouse_id) from solar_private.warehouse_stocks s),
  (select jsonb_agg(s order by id) from solar_private.profit_settlements s),
  (select jsonb_agg(c order by owner_id,source_key) from solar_private.profit_checkpoints c))::text)
$$;
do $setup$
declare grants jsonb:='{"sale":true,"system":true,"purchase":true,"tradeWholesale":true,
 "profitUsesWholesalePrice":true,"wholesaleFreePricing":true,"stock":true}';
 account jsonb; request uuid:=gen_random_uuid(); body jsonb;
begin
 assert pg_temp.rev()=0;
 assert not has_table_privilege('authenticated','solar_private.account_access_log','SELECT,INSERT,UPDATE,DELETE');
 assert not has_table_privilege('anon','solar_private.account_access_log','SELECT,INSERT,UPDATE,DELETE');
 assert not has_function_privilege('authenticated','solar_private.record_access_change(uuid,uuid,text,jsonb)','EXECUTE');
 assert not has_function_privilege('authenticated','solar_private.has_profit_history(uuid)','EXECUTE');
 begin perform public.solar_admin_user_wizard(pg_temp.member(2),'directory');
  raise exception 'An ordinary user may not receive the account journal';
 exception when insufficient_privilege then null;end;
 perform public.solar_admin_user_wizard(pg_temp.member(1),'save_details',gen_random_uuid(),jsonb_build_object(
    'user_id',pg_temp.member(2),'token',solar_private.staff_wizard_user(pg_temp.member(2))->>'token',
    'display_name','مندوب تجريبي','username','access450','phone','07700450002'));
 assert pg_temp.rev()=0 and not exists(select from solar_private.account_access_log where target_id=pg_temp.member(2));
 body:=jsonb_build_object('user_id',pg_temp.member(2),'token',solar_private.staff_wizard_user(pg_temp.member(2))->>'token',
   'active',true,'role','user','permissions',grants);
 account:=public.solar_admin_user_wizard(pg_temp.member(1),'finalize',request,body)->'user';
 assert account->'permissions' @> (grants-'wholesaleFreePricing');
 assert not (account->'permissions' ? 'wholesaleFreePricing');
 assert public.solar_admin_user_wizard(pg_temp.member(1),'finalize',request,body)->'user'=account;
 assert pg_temp.rev()=1;
 assert (select count(*)=1 from solar_private.account_access_log where target_id=pg_temp.member(2));
 perform pg_temp.change(3,'{"wholesalePricingManage":true}',
  '{"all":false,"ids":[-450010],"transferDirections":{"fromPrimary":false,"toPrimary":false,"other":false}}');
end $setup$;

set local role authenticated;
do $receipts$
declare saved jsonb; nonce uuid:=gen_random_uuid(); kind text;
begin
 perform pg_temp.login(3);
 begin perform public.solar_wholesale_pricing('save',gen_random_uuid(),
  '{"items":[{"productId":-450001,"minPrice":10,"enabled":true,"expectedRevision":1}]}');
  raise exception 'Pricing manager wrote an item outside their warehouse';
 exception when insufficient_privilege then null;end;
 begin perform public.solar_profit_basis_users('state'); raise exception 'Personal basis read without administration';
 exception when insufficient_privilege then null;end;
 perform pg_temp.login(2);
 foreach kind in array array['sale','system','purchase'] loop
  begin perform public.solar_invoice_save(gen_random_uuid(),(pg_temp.draft(0)-'wholesaleTier')||jsonb_build_object('kind',kind));
   raise exception 'Stale % accepted',kind;
  exception when sqlstate 'PT409' then null;end;
 end loop;
 saved:=public.solar_invoice_save(nonce,pg_temp.draft(1));
 assert saved @> '{"wholesaleTier":"trade","profit":-20}',saved::text;
 perform set_config('test.access_trade',saved->>'id',true);
 perform set_config('test.access_request',nonce::text,true);
end $receipts$;
reset role;
do $changes$
declare seller constant uuid:=pg_temp.member(2); account jsonb; g jsonb; snapshot text; items jsonb;
  nonce uuid:=gen_random_uuid(); body jsonb; saved jsonb; r jsonb;
  t public.transactions; inv bigint:=current_setting('test.access_trade')::bigint;
begin
 select * into strict t from public.transactions where id=inv;
 assert t.cost=200 and t.total=300 and t.wholesale_tier='trade';
 assert solar_private.ledger_receipt_profit(t,false)=100 and solar_private.ledger_receipt_profit(t,true)=-20;
 assert (select reference_price=160 from solar_private.personal_price_items where invoice_id=inv);
 assert (select not enforced and not override_used from solar_private.wholesale_invoice_pricing where invoice_id=inv);
 snapshot:=pg_temp.safety_snapshot();
 account:=solar_private.staff_wizard_user(seller);g:=account->'permissions';
 -- A change of warehouse scope alone invalidates an open invoice even when
 -- it retains the same primary warehouse and the same exact sale permission.
 perform pg_temp.change(2,g,'{"all":true,"ids":[1],"transferDirections":{"fromPrimary":false,"toPrimary":false,"other":false}}');
 assert pg_temp.rev()=2;
 perform pg_temp.login(2);
 begin perform public.solar_invoice_save(nonce,pg_temp.draft(1));raise exception 'Outdated warehouse revision accepted';
 exception when sqlstate 'PT409' then null;end;
 -- A lost success response can still be reconciled without another sale.
 saved:=public.solar_invoice_save(current_setting('test.access_request')::uuid,pg_temp.draft(1));
 assert saved->>'id'=inv::text;
 assert snapshot=pg_temp.safety_snapshot();

 perform pg_temp.login(1);
 body:=jsonb_build_object('token',public.solar_profit_basis_users('state')->>'token',
  'changes',jsonb_build_array(jsonb_build_object('id',seller,'enabled',false)));
 perform public.solar_profit_basis_users('save',nonce,body);
 perform public.solar_profit_basis_users('save',nonce,body);
 assert pg_temp.rev()=3;
 assert not solar_private.personal_price_enabled(seller);
 assert (select count(*)=1 from solar_private.account_access_log where target_id=seller and source='prices');
 -- Check the second warehouse editor, optimistic concurrency and retry.
 nonce:=gen_random_uuid();
 body:=jsonb_build_object('userId',seller,'revision',(select revision from solar_private.warehouse_access where user_id=seller),
   'all',false,'ids',jsonb_build_array(1),'transferDirections',jsonb_build_object('fromPrimary',false,'toPrimary',false,'other',false));
 perform public.solar_inventory('access_save',nonce,body);
 perform public.solar_inventory('access_save',nonce,body);
 assert pg_temp.rev()=4;
 assert (select count(*)=1 from solar_private.account_access_log where target_id=seller and source='inventory');
 begin perform public.solar_inventory('access_save',gen_random_uuid(),body);raise exception 'Stale warehouse scope accepted';
 exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_admin_user_wizard(pg_temp.member(1),'finalize',gen_random_uuid(),jsonb_build_object(
    'user_id',seller,'token',account->>'token','role','user','active',true,'permissions',g));
   raise exception 'Stale wizard overwrote a newer setting';
 exception when sqlstate 'PT409' then null;end;

 g:=(solar_private.staff_wizard_user(seller)->'permissions')||'{"tradeWholesale":false}';
 perform pg_temp.change(2,g);
 assert pg_temp.rev()=5;
 perform pg_temp.change(2,g,null,false);
 assert pg_temp.rev()=6;
 perform pg_temp.login(2);
 begin perform public.solar_invoice_save(gen_random_uuid(),pg_temp.draft(6)-'accessRevision');
  raise exception 'Disabled account could submit a legacy invoice';
 exception when insufficient_privilege then null;end;
 perform pg_temp.change(2,g);
 assert pg_temp.rev()=7;
 assert snapshot=pg_temp.safety_snapshot(),'A permission edit rewrote stock, invoice history or financial balances';
 assert (select count(*)=7 from solar_private.account_access_log where target_id=seller);

 items:=public.solar_admin_user_wizard(pg_temp.member(1),'directory')->'accessHistory'->seller::text;
 assert jsonb_array_length(items)=5;
 assert items#>'{0,after,active}'='true' and items#>'{0,before,active}'='false';
 assert items#>>'{3,source}'='inventory' and items#>>'{4,source}'='prices';
 assert items#>'{4,after,permissions,profitUsesWholesalePrice}'='false';
 for r in select value from jsonb_array_elements(items) loop
  assert length(r->>'actor')>0 and (r->>'at')::timestamptz is not null;
  assert r::text !~ '"(token|password|phone|username|email|display_name|wholesaleFreePricing)"';
  assert r->'before'<>r->'after';
 end loop;
 -- New invoice uses the original wholesale list and actual cost. The first
 -- receipt still contributes its original -20 to the user and +100 to company.
 saved:=public.solar_invoice_save(gen_random_uuid(),pg_temp.draft(7)||'{"wholesaleTier":"wholesale"}');
 assert saved @> '{"wholesaleTier":"wholesale","profit":100}',saved::text;
 assert (select sum(solar_private.ledger_receipt_profit(x,true))=80
   and sum(solar_private.ledger_receipt_profit(x,false))=200 from public.transactions x where x.created_by=seller);
 assert not exists(select from solar_private.personal_price_items where invoice_id=(saved->>'id')::bigint);
 assert (select reference_price=160 from solar_private.personal_price_items where invoice_id=inv);
end $changes$;
-- Warehouse management has its own version in addition to the account
-- revision. An open manager cannot silently override a later role edit.
do $secondary_editors$
declare u uuid:=pg_temp.member(4); before_access jsonb; before_warehouse jsonb; v jsonb; b jsonb; g jsonb;
begin
 perform pg_temp.login(1);
 select value into strict before_access from jsonb_array_elements(public.solar_inventory('manage')->'users')
  where value->>'id'=u::text;
 assert before_access->'accessRevision'='0';
 perform pg_temp.change(4,'{"sale":true,"stockCost":false,"stockWholesalePrice":true}');
 before_warehouse:=jsonb_build_object('userId',u,'revision',before_access->'revision','accessRevision',0,
  'all',true,'ids','[]'::jsonb,'transferDirections','{"fromPrimary":true,"toPrimary":false,"other":false}'::jsonb);
 begin perform public.solar_inventory('access_save',gen_random_uuid(),before_warehouse);
  raise exception 'An open warehouse editor overwrote new user rights';
 exception when sqlstate 'PT409' then null;end;
 perform public.solar_inventory('access_save',gen_random_uuid(),before_warehouse||'{"accessRevision":1}');
 select permissions into g from public.profiles where id=u;
 assert g @> '{"sale":true,"stock":true,"stockCost":false,"stockWholesalePrice":true}';
 -- A legacy account has no explicit stock price rights. The stock page
 -- is needed for transfer entry, but access to unit cost is not.
 u:=pg_temp.member(5);
 perform public.solar_inventory('access_save',gen_random_uuid(),before_warehouse||jsonb_build_object('userId',u));
 select solar_private.stock_price_permissions(p) into v from public.profiles p where p.id=u;
 assert v @> '{"cost":false,"wholesale":false,"retail":false}';
 select value into strict before_access from jsonb_array_elements(public.solar_inventory('manage')->'users')
  where value->>'id'=u::text;
 perform public.solar_inventory('access_save',gen_random_uuid(),before_access||jsonb_build_object('userId',u));
 assert (select access_revision=1 from public.profiles where id=u);
 assert (select count(*)=1 from solar_private.account_access_log where target_id=u);
 -- Changing a calculation parameter must not uncover the company cost.
 perform pg_temp.change(5,'{"sale":true,"stock":true,"stockCost":true,"stockRetailPrice":true}');
 for i in 1..2 loop
  b:=jsonb_build_object('token',public.solar_profit_basis_users('state')->>'token',
     'changes',jsonb_build_array(jsonb_build_object('id',u,'enabled',i=1)));
  perform public.solar_profit_basis_users('save',gen_random_uuid(),b);
  select solar_private.stock_price_permissions(p) into v from public.profiles p where p.id=u;
  assert v @> '{"cost":false,"retail":true}';
 end loop;
end $secondary_editors$;
set constraints all immediate;
rollback;
