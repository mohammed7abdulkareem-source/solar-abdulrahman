\set ON_ERROR_STOP on
-- Disposable local SQL test. Every fixture and simulated failure is rolled back.
begin;
do $$begin
 if current_database() !~ '^solar_[a-z0-9_]+$' then raise exception 'Use an isolated database';end if;
end$$;
insert into public.profiles(id,display_name,is_admin,user_type,phone,permissions) values
 ('00000000-0000-0000-0000-000000414900','مدير مراجعة المخزن',true,'admin_staff','07700414900','{}'),
 ('00000000-0000-0000-0000-000000414901','صاحب الوصل',false,'admin_staff','07700414901','{"sale":true,"system":true,"customers":true,"salesHistory":true,"warehouse":true,"deletionRequests":true}'),
 ('00000000-0000-0000-0000-000000414902','مسؤول التجهيز',false,'warehouse','07700414902','{}'),
 ('00000000-0000-0000-0000-000000414903','المسؤول الجديد',false,'admin_staff','07700414903','{"sale":true,"system":true}'),
 ('00000000-0000-0000-0000-000000414904','مهندس',false,'installer','07700414904','{}'),
 ('00000000-0000-0000-0000-000000414905','مسؤول مخزن آخر',false,'warehouse','07700414905','{}');
insert into solar_private.warehouse_access(user_id,warehouse_ids) values('00000000-0000-0000-0000-000000414905','{}');
insert into public.products(id,code,name,qty,cost) values
 (-414901,'PREP-TEST-1','لوح التعديل',50,100),(-414902,'PREP-TEST-2','بطارية التعديل',50,200);
insert into public.customers(id,name,customer_type,owner_id) values
 (-414901,'عميل تجهيز الجملة','wholesale','00000000-0000-0000-0000-000000414901'),
 (-414902,'عميل تجهيز المنظومة','system','00000000-0000-0000-0000-000000414901');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414901',true);
do $$declare r jsonb;begin
 r:=public.solar_invoice_save(gen_random_uuid(),'{"kind":"sale","partyId":-414901,"party":"عميل تجهيز الجملة","mode":"cash","warehouseId":1,"items":[{"id":-414901,"qty":2,"price":1000}]}');
 perform set_config('whsale.cash',r->>'id',true);
 r:=public.solar_invoice_save(gen_random_uuid(),'{"kind":"sale","partyId":-414901,"party":"عميل تجهيز الجملة","mode":"credit","warehouseId":1,"items":[{"id":-414901,"qty":1,"price":1100}]}');
 perform set_config('whsale.credit',r->>'id',true);
 r:=public.solar_invoice_save(gen_random_uuid(),'{"kind":"system","partyId":-414902,"party":"عميل تجهيز المنظومة","mode":"credit","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000414904","customerAddress":"عنوان","total":10000,"items":[{"id":-414902,"qty":2,"price":0}]}');
 perform set_config('whsale.system',r->>'id',true);
end$$;
reset role;
insert into solar_private.customer_receipt_responsibility(transaction_id,request_id,owner_id,customer_id,assigned_by)
 values(current_setting('whsale.system')::bigint,gen_random_uuid(),'00000000-0000-0000-0000-000000414903',-414902,'00000000-0000-0000-0000-000000414900');
select set_config('whsale.token',solar_private.warehouse_token(current_setting('whsale.cash')::bigint),true);
set constraints all immediate;
set constraints all deferred;
set local role authenticated;
do $$declare
 r jsonb; a text; sale_id bigint:=current_setting('whsale.cash')::bigint; token text:=current_setting('whsale.token');
begin
 r:=public.solar_inventory('orders',null,jsonb_build_object('state','','search','@id:'||sale_id))->'rows'->0;
 if r is null or (r->>'canCancel')::boolean then raise exception 'staff cancellation control visible';end if;
 if r ? 'creatorName' then raise exception 'added a field outside the warehouse or admin role';end if;
 foreach a in array array['00000000-0000-0000-0000-000000414901','00000000-0000-0000-0000-000000414904','00000000-0000-0000-0000-000000414905'] loop
  perform set_config('request.jwt.claim.sub',a,true);
  begin perform public.solar_warehouse_cancel_sale(sale_id,token,'ممنوع',gen_random_uuid());raise exception 'unauthorized cancellation %',a;
  exception when insufficient_privilege then null;end;
 end loop;
 -- A user assigned to another warehouse must not see the receipt or its author.
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414905',true);
 r:=public.solar_warehouse_orders('@id:'||sale_id,'');
 if r->>'count' is distinct from '0' or r->'rows' is distinct from '[]'::jsonb then
  raise exception 'warehouse access scope widened';
 end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414902',true);
 -- The system invoice already has a different responsible employee.
 r:=public.solar_inventory('orders',null,jsonb_build_object('state','pending','search','@id:'||current_setting('whsale.system')))->'rows'->0;
 if r->>'creatorName' is distinct from 'صاحب الوصل' or r->>'preparedBy' is not null
    or r ?| array['creatorId','created_by','username','creatorPhone'] then
  raise exception 'wrong or excessive seller identity on pending system invoice';
 end if;
 begin perform public.solar_sale_delete_preview(sale_id);raise exception 'private preview exposed';exception when insufficient_privilege then null;end;
 begin perform public.solar_sale_delete(sale_id,token);raise exception 'generic deletion allowed';exception when insufficient_privilege then null;end;
 begin perform public.solar_warehouse_cancel_sale(sale_id,token,E' \t',gen_random_uuid());raise exception 'blank cancellation reason';exception when invalid_parameter_value then null;end;
 begin perform public.solar_warehouse_cancel_sale(sale_id,token,'إلغاء',null);raise exception 'missing idempotency key';exception when invalid_parameter_value then null;end;
 perform public.solar_warehouse_action(sale_id,token,'ready');
 begin perform public.solar_warehouse_cancel_sale(sale_id,token,'قديم',gen_random_uuid());raise exception 'stale cancellation';exception when sqlstate 'PT409' then null;end;
 r:=public.solar_inventory('orders',null,jsonb_build_object('state','ready','warehouseId',1,'search','@id:'||sale_id))->'rows'->0;
 if r->>'creatorName' is distinct from 'صاحب الوصل' or r->>'preparedBy' is distinct from 'مسؤول التجهيز' then
  raise exception 'wrong author or preparer on ready wholesale invoice';
 end if;
 if r->>'canCancel' is distinct from 'true' or r->>'canEdit' is distinct from 'true' or r::text ~ '"(cost|price|total|profit)"' then raise exception 'unsafe/missing queue %',r;end if;
 perform public.solar_warehouse_action(sale_id,r->>'token','save',
    jsonb_build_array(jsonb_build_object('lineId',r#>'{items,0,lineId}','productId',-414901,'qty',3)));
end$$;
reset role;
do $$begin
 if not exists(select 1 from public.transactions where id=current_setting('whsale.cash')::bigint and warehouse_status='pending'
   and total=3000 and source_subtotal=3000 and cost=300 and profit=2700) or
  solar_private.cash_balance('00000000-0000-0000-0000-000000414901')<>3000 or
  (select qty from public.products where id=-414901)<>46 or
  (select qty from solar_private.warehouse_stocks where warehouse_id=1 and product_id=-414901)<>46 then
  raise exception 'edited cash sale out of sync';end if;
end$$;

-- Stored dependencies must block both the visible control and a forged RPC.
do $$declare sale_id bigint:=current_setting('whsale.cash')::bigint; sys_id bigint:=current_setting('whsale.system')::bigint;
 r jsonb; kind integer; tested bigint; token text; settlement_id uuid:=gen_random_uuid();
begin
 for kind in 1..6 loop
  tested:=case when kind in (3,4,6) then sys_id else sale_id end;
  begin
   if kind=1 then
    insert into solar_private.invoice_profit_owners(invoice_id,owner_id,updated_by) values(tested,'00000000-0000-0000-0000-000000414903',auth.uid());
   elsif kind=2 then
    insert into solar_private.profit_settlements(id,owner_id,date_to,snapshot,profit)
     values(settlement_id,'00000000-0000-0000-0000-000000414901',current_date,jsonb_build_array(jsonb_build_object('key','tx:'||tested)),2700);
   elsif kind=3 then
    update public.transactions set installation_status='in_progress',installation_started_at=clock_timestamp() where id=tested;
   elsif kind=4 then
    insert into solar_private.deleted_sales(invoice_id,invoice,items,deleted_by)
     select tested,to_jsonb(t),'[]',auth.uid() from public.transactions t where t.id=tested;
   elsif kind=5 then
    insert into solar_private.profit_settlements(id,owner_id,date_to,snapshot,profit)
     values(settlement_id,'00000000-0000-0000-0000-000000414901',current_date,'[]',2700);
    insert into solar_private.profit_checkpoints(owner_id,source_key,value,row_data,settlement_id)
     values('00000000-0000-0000-0000-000000414901','tx:'||tested,2700,'{}',settlement_id);
   else
    insert into public.transactions(id,kind,total,created_by,system_invoice_id)
      values(-414908,'system_payment',10,'00000000-0000-0000-0000-000000414901',sys_id);
   end if;
   r:=public.solar_warehouse_orders('@id:'||tested,'')->'rows'->0;
   token:=r->>'token';
   if token is null or r->>'canCancel' is distinct from 'false' or r->>'cancelBlockedReason' is null then raise exception 'missing lock % %',kind,r;end if;
   begin perform public.solar_warehouse_cancel_sale(tested,token,'اختبار',gen_random_uuid());
    raise exception 'cancelled protected sale %',kind;
   exception when sqlstate 'PT409' then null;end;
   if kind<>6 then
    begin perform public.solar_warehouse_action(tested,token,'save',r->'items'); raise exception 'edited protected sale %',kind;
    exception when sqlstate 'PT409' then null;end;
   end if;
   raise exception 'discard dependency fixture' using errcode='P9913';
  exception when sqlstate 'P9913' then null;end;
 end loop;
end$$;
set local role authenticated;
do $$declare
 sale_id bigint:=current_setting('whsale.cash')::bigint; credit bigint:=current_setting('whsale.credit')::bigint;
 sys_id bigint:=current_setting('whsale.system')::bigint; r jsonb; result jsonb; idkey uuid:=gen_random_uuid();
begin
 perform public.solar_warehouse_action(sale_id,public.solar_warehouse_orders('@id:'||sale_id,'')->'rows'->0->>'token','ready');
 r:=public.solar_warehouse_orders('@id:'||sale_id,'')->'rows'->0;
 result:=public.solar_warehouse_cancel_sale(sale_id,r->>'token','إرجاع المواد قبل التسليم',idkey);
 if result<>jsonb_build_object('status','cancelled','invoiceId',sale_id,'receiptNo',r->'receiptNo') then raise exception 'unsafe result %',result;end if;
 if public.solar_warehouse_cancel_sale(sale_id,r->>'token','إرجاع المواد قبل التسليم',idkey)<>result then raise exception 'replay failed';end if;
 begin perform public.solar_warehouse_cancel_sale(sale_id,r->>'token','سبب مختلف',idkey);
   raise exception 'replayed different reason';exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_warehouse_cancel_sale(sale_id,r->>'token','تكرار',gen_random_uuid());
   raise exception 'repeated stock release';exception when insufficient_privilege then null;end;
 r:=public.solar_warehouse_orders('@id:'||credit,'')->'rows'->0;
 perform public.solar_warehouse_action(credit,r->>'token','save',(r->'items')||'[{"productId":-414902,"qty":3}]');
 r:=public.solar_warehouse_orders('@id:'||credit,'')->'rows'->0;
 if r->>'pricingPending' is distinct from 'true' then raise exception 'missing staged amendment';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414900',true);
 perform public.solar_warehouse_cancel_sale(credit,r->>'token','عدم التجهيز قبل التسعير',gen_random_uuid());
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414902',true);
 r:=public.solar_warehouse_orders('@id:'||sys_id,'')->'rows'->0;
 perform public.solar_warehouse_cancel_sale(sys_id,r->>'token','إلغاء المنظومة قبل خروج المواد',gen_random_uuid());
 if exists(select 1 from public.transactions) then raise exception 'warehouse private table access';end if;
 if exists(select 1 from jsonb_array_elements(public.solar_warehouse_orders('عميل تجهيز','')->'rows') o
  where (o->>'id')::bigint in (sale_id,credit,sys_id)) then raise exception 'cancelled order remains active';end if;
end$$;
reset role;
set constraints all immediate;
do $$declare ids bigint[]:=array[current_setting('whsale.cash')::bigint,current_setting('whsale.credit')::bigint,current_setting('whsale.system')::bigint];begin
 if exists(select 1 from public.transactions where id=any(ids)) or exists(select 1 from public.transaction_items where transaction_id=any(ids))
  or exists(select 1 from solar_private.warehouse_price_edits where invoice_id=any(ids))
  or exists(select 1 from public.cash_ledger where transaction_id=any(ids))
  or exists(select 1 from public.solar_notifications where job_id=any(ids)) then raise exception 'cancelled receipt not fully removed';end if;
 if exists(select 1 from public.products where id in(-414901,-414902) and (qty<>50 or cost<>case id when -414901 then 100 else 200 end))
  or exists(select 1 from solar_private.warehouse_stocks where product_id in(-414901,-414902) and warehouse_id=1 and qty<>50)
  or solar_private.cash_balance('00000000-0000-0000-0000-000000414901')<>0 or
     solar_private.profit_rows('00000000-0000-0000-0000-000000414901')<>'[]'::jsonb then raise exception 'stock, cash, profit or cost drift';end if;
 if (select count(*) from solar_private.deleted_sales where invoice_id=any(ids))<>3
  or (select count(*) from solar_private.receipt_delete_executions where invoice_id=any(ids) and snapshot->>'origin'='warehouse_preparation' and completed_at is not null and length(submission->>'reason')>0)<>3
  or (select count(*) from solar_private.warehouse_audit where invoice_id=any(ids) and action='cancel')<>3
  or (select count(*) from public.solar_notifications where event='invoice_deleted' and user_id in ('00000000-0000-0000-0000-000000414901','00000000-0000-0000-0000-000000414903','00000000-0000-0000-0000-000000414904'))<>5 then
  raise exception 'audit or owner/installer notifications missing';end if;
 if has_function_privilege('anon','public.solar_warehouse_cancel_sale(bigint,text,text,uuid)','execute')
  or has_function_privilege('authenticated','solar_private.warehouse_sale_executing(bigint)','execute') then raise exception 'unsafe grants';end if;
end$$;

-- Check the same system DELETE trigger in both existing office flows.
set constraints all deferred;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414901',true);
do $$declare new_id bigint; c jsonb; d jsonb; r jsonb; payload jsonb; approval boolean;begin
 foreach approval in array array[false,true] loop
  r:=public.solar_invoice_save(gen_random_uuid(),'{"kind":"system","partyId":-414902,"party":"عميل تجهيز المنظومة","mode":"credit","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000414904","customerAddress":"عنوان","total":10000,"items":[{"id":-414902,"qty":2,"price":0}]}');
  new_id:=(r->>'id')::bigint;
  if approval then
   perform public.solar_warehouse_action(new_id,public.solar_warehouse_orders('@id:'||new_id,'')->'rows'->0->>'token','ready');
  end if;
  c:=public.solar_receipt_delete_requests('context',null,jsonb_build_object('invoiceId',new_id));
  payload:=jsonb_build_object('invoiceId',new_id,'expectedToken',c->>'token');
  if approval then
   begin perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),payload);raise exception 'seller bypassed approval';
   exception when sqlstate 'PT409' then null;end;
   r:=public.solar_receipt_delete_requests('request',gen_random_uuid(),payload);
   perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414902',true);
   d:=public.solar_warehouse_orders('@id:'||new_id,'')->'rows'->0;
   if d->>'canCancel' is distinct from 'false' then raise exception 'overlapping office request';end if;
   begin perform public.solar_warehouse_cancel_sale(new_id,d->>'token','اختبار',gen_random_uuid());raise exception 'overlapping reversal';
   exception when sqlstate 'PT409' then null;end;
   perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414900',true);
   d:=public.solar_receipt_delete_requests('get',(r->>'id')::uuid);
   perform public.solar_receipt_delete_requests('approve',(r->>'id')::uuid,jsonb_build_object('expectedToken',d->>'reviewToken'));
  else
   perform public.solar_receipt_delete_requests('delete_direct',gen_random_uuid(),payload);
  end if;
  if exists(select 1 from public.transactions where id=new_id) then raise exception 'system deletion suppressed';end if;
 end loop;
end$$;
reset role;
set constraints all immediate;
do $$begin
 if (select qty from public.products where id=-414902)<>50
   or (select qty from solar_private.warehouse_stocks where warehouse_id=1 and product_id=-414902)<>50
   or exists(select 1 from public.transactions t join solar_private.deleted_sales d on d.invoice_id=t.id where t.party_id=-414902) then
   raise exception 'office stock or archive mismatch';end if;
end$$;
rollback;
select 'PASS warehouse dispatch amendment and reversal, visibility, scope, locked cases, idempotence, linked invoice, valuation, audit and notifications' as result;
