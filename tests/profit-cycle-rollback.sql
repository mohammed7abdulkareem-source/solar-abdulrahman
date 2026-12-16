-- Disposable test database only. All reads use the authenticated public RPCs.
\set ON_ERROR_STOP on
begin;
set local timezone='Asia/Baghdad';
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions,phone) values
 ('00000000-0000-0000-0000-000000415001','إدارة التقارير',true,true,'admin_staff','{}','07700000001'),
 ('00000000-0000-0000-0000-000000415002','بائع الاختبار',false,true,'admin_staff','{"profit":true,"profitUsesWholesalePrice":true,"sale":true,"system":true,"installations":true}','07700000002'),
 ('00000000-0000-0000-0000-000000415003','صاحب خسارة',false,true,'admin_staff','{"profit":true}','07700000003'),
 ('00000000-0000-0000-0000-000000415004','حساب موقوف',true,false,'admin_staff','{}','07700000004'),
 ('00000000-0000-0000-0000-000000415005','مخزن',true,true,'warehouse','{}','07700000005'),
 ('00000000-0000-0000-0000-000000415006','مهندس',false,true,'installer','{"installations":true}','07700000006'),
 ('00000000-0000-0000-0000-000000415007','مستخدم بلا أرباح',false,true,'admin_staff','{}','07700000007');

-- A previously settled sale, an unselected sale before approval and a
-- reversed sale which has only its 30 IQD checkpoint left.
insert into public.transactions(id,kind,total,subtotal,profit,fx_pricing,payment_mode,created_by,created_at) values
 (-415001,'sale',500,500,400,true,'credit','00000000-0000-0000-0000-000000415002','2025-01-01 08:00Z'),
 (-415002,'sale',170,170,70,true,'credit','00000000-0000-0000-0000-000000415002','2025-01-03 09:58Z');
insert into solar_private.profit_settlements(id,owner_id,date_to,snapshot,profit,status,share,receipt,decided_at,settlement_model,supplier_amount_iqd) values
 ('00000000-0000-0000-0000-000000415021','00000000-0000-0000-0000-000000415002','2025-01-02','[]',430,'approved',0,'{}','2025-01-03 10:00Z','owner_debit_supplier_charge',430),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','2025-01-03','[]',20,'cancelled',null,null,'2025-01-03 14:00Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','2025-01-03','[]',21,'rejected',null,null,'2025-01-03 15:00Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','2025-01-03','[]',22,'pending',null,null,null,null,null);
insert into solar_private.profit_checkpoints(owner_id,source_key,value,row_data,settlement_id) values
 ('00000000-0000-0000-0000-000000415002','tx:-415001',400,'{"date":"2025-01-01T08:00Z","kind":"sale","label":"تمت تسويتها"}','00000000-0000-0000-0000-000000415021'),
 ('00000000-0000-0000-0000-000000415002','tx:-415099',30,'{"date":"2025-01-02T08:00Z","kind":"sale","label":"فاتورة معكوسة"}','00000000-0000-0000-0000-000000415021');

-- Price snapshots for a sale and closed installation. The sale is one
-- second after approval. Its customer margin is 250 vs 400 on company cost.
insert into public.customers(id,name,customer_type,owner_id) values
 (-415001,'شركة تجريبية','wholesale','00000000-0000-0000-0000-000000415002'),
 (-415002,'زبون تجريبي','system','00000000-0000-0000-0000-000000415002');
insert into public.products(id,code,name,qty,cost) values(-415001,'CYCLE-TEST','لوح اختبار',10,100);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-415001,10)
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-415001,true,250);
insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values(-415001,true,250);
do $receipts$
declare
 seller constant text:='00000000-0000-0000-0000-000000415002';
 installer constant text:='00000000-0000-0000-0000-000000415006';
 receipt_id bigint;
begin
 perform set_config('request.jwt.claim.sub',seller,true);
 receipt_id:=(public.solar_invoice_save(gen_random_uuid(),
  '{"kind":"sale","mode":"credit","warehouseId":1,"partyId":-415001,"party":"شركة تجريبية","items":[{"id":-415001,"qty":1,"price":500}]}')->>'id')::bigint;
 update public.transactions set created_at='2025-01-03 10:00:01Z' where id=receipt_id;
 receipt_id:=(public.solar_invoice_save(gen_random_uuid(),
  '{"kind":"system","mode":"credit","partyId":-415002,"party":"زبون تجريبي","warehouseId":1,"installerId":"00000000-0000-0000-0000-000000415006","customerAddress":"موقع تجريبي","total":460,"items":[{"id":-415001,"qty":1,"price":0}]}')->>'id')::bigint;
 update public.transactions set warehouse_status='ready',created_at='2025-01-03 10:01Z' where id=receipt_id;
 perform set_config('request.jwt.claim.sub',installer,true);
 perform public.solar_installation_action(receipt_id,0,'start');
 perform public.solar_installation_action(receipt_id,1,'complete','{"checks":{"materials":true,"tested":true,"handover":true},"notes":"تم تسليم المواد","expenses":[]}');
 perform set_config('request.jwt.claim.sub',seller,true);
 perform public.solar_installation_action(receipt_id,2,'close','{"amount":60}');
end $receipts$;
insert into public.transactions(id,kind,total,cash_purpose,created_by,created_at) values
 (-415003,'cash_income',100,'external_profit','00000000-0000-0000-0000-000000415002','2025-01-03 10:02Z'),
 (-415004,'cash_expense',25.5,'expense','00000000-0000-0000-0000-000000415002','2025-01-03 10:03Z'),
 (-415005,'profit_distribution',30,null,'00000000-0000-0000-0000-000000415002','2025-01-03 10:06Z'),
 (-415006,'cash_expense',17.25,'expense','00000000-0000-0000-0000-000000415003','2025-01-03 10:03Z');
insert into solar_private.wallet_fx_entries(owner_id,currency,delta,book_delta,rate,gain,entry_type,created_at) values
 ('00000000-0000-0000-0000-000000415002','USD',1,1400,1400,4.75,'exchange','2025-01-03 10:04Z');
insert into solar_private.profit_balance_adjustments(id,owner_id,actor_id,actor_name,before_amount,after_amount,delta,checkpoint_offset,note,created_at) values
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','00000000-0000-0000-0000-000000415001','المدير',500,508,8,0,'تعديل سابق','2025-01-03 09:59Z'),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','00000000-0000-0000-0000-000000415001','المدير',527.25,517,-10.25,0,'تعديل لاحق','2025-01-03 10:05Z');
set constraints all immediate;
set local role authenticated;

do $check_cycle$
declare
 manager constant text:='00000000-0000-0000-0000-000000415001';
 seller constant text:='00000000-0000-0000-0000-000000415002';
 own jsonb; report jsonb; entry jsonb; period jsonb; company jsonb; profile_id text;
begin
 perform set_config('request.jwt.claim.sub',seller,true);
 own:=public.solar_profit_workspace('balance');
 -- 250 + 150 + 100 - 25.50 + 4.75 earned, 70 - 30 + 8 carried and
 -- -10.25 - 30 in balance adjustments, despite later pending/declined requests.
 assert own->'cycle' @> '{"kind":"approved","through":"2025-01-02","earned":479.25,"carried":48,"adjustments":-40.25,"available":487}';
 assert (own#>>'{cycle,at}')::timestamptz='2025-01-03 10:00Z'::timestamptz;
 assert own#>'{cycle,available}'=own#>'{period,available}' and own#>'{cycle,available}'=own->'remaining';
 assert not (own ? 'comparison') and not exists(
  select from jsonb_array_elements(own->'rows') r where r ?| array['beneficiaryProfit','ownerName','companyReceiptProfit','personalMaterialCost']
   or coalesce(r->>'cycleBucket','') not in ('earned','carried','adjustments'));
 assert exists(select from jsonb_array_elements(own->'rows') r where r @> '{"receiptRestricted":true,"deleted":true,"cycleBucket":"carried","available":-30}');
 assert exists(select from jsonb_array_elements(own->'rows') r where r @> '{"kind":"sale","cycleBucket":"earned","available":250}');
 for period in select value from jsonb_array_elements('[{"type":"sale"},{"from":"2025-01-03"},{"to":"2025-01-02"}]') loop
  report:=public.solar_profit_workspace('balance',null,period);
  assert not (report ? 'cycle') and not exists(select from jsonb_array_elements(report->'rows') r where r ? 'cycleBucket');
 end loop;
 begin
  perform public.solar_profit_workspace('balance',null,jsonb_build_object('ownerId',manager));
  raise exception 'A seller read another user’s earnings';
 exception when insufficient_privilege then null;
 end;

 perform set_config('request.jwt.claim.sub',manager,true);
 report:=public.solar_profit_report_users();
 select r into strict entry from jsonb_array_elements(report->'users') r where r->>'id'=seller;
 assert entry->'cycle'=own->'cycle' and entry @> '{"approvedCount":1,"comparison":{"companyEarned":1249.25,"personalEarned":949.25}}';
 assert exists(select from jsonb_array_elements(report->'users') r where r->>'id'='00000000-0000-0000-0000-000000415003'
  and r->'cycle' @> '{"kind":"beginning","through":null,"at":null,"available":-17.25,"earned":-17.25,"carried":0,"adjustments":0}');
 assert not exists(select from jsonb_array_elements(public.solar_profit_report_users(null,null,'sale')->'users') r where r->>'cycle' is not null);
 company:=public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
 assert not (company ? 'cycle');
 assert exists(select from jsonb_array_elements(company->'rows') r where r->>'ownerId'=seller
  and r @> '{"ownerName":"بائع الاختبار","kind":"sale","value":400,"beneficiaryProfit":250}');
 assert exists(select from jsonb_array_elements(company->'rows') r where r->>'ownerId'=seller
  and r @> '{"ownerName":"بائع الاختبار","kind":"system","value":300,"beneficiaryProfit":150}');
 assert not exists(select from jsonb_array_elements(company->'rows') r where r->>'ownerId'=seller
   and (r ? 'cycleBucket' or (r ? 'beneficiaryProfit') is distinct from (r->>'kind' in ('sale','system') and not (r->>'deleted')::boolean)));
 assert (select sum((r->>'value')::numeric) from jsonb_array_elements(company->'rows') r where r->>'ownerId'=seller)=1249.25;

 foreach profile_id in array array[seller,'00000000-0000-0000-0000-000000415004','00000000-0000-0000-0000-000000415005',
    '00000000-0000-0000-0000-000000415006','00000000-0000-0000-0000-000000415007'] loop
  perform set_config('request.jwt.claim.sub',profile_id,true);
  begin
   perform public.solar_profit_report_users();
   raise exception 'User % read the full directory',profile_id;
  exception when insufficient_privilege then null;
  end;
  begin
   perform public.solar_profit_workspace('balance',null,'{"ownerId":"all"}');
   raise exception 'User % read the company report',profile_id;
  exception when insufficient_privilege then null;
  end;
 end loop;
end $check_cycle$;

-- A later zero reset offsets the older rows. A subsequent nonzero adjustment
-- changes the amount due without moving the boundary or boosting earnings.
reset role;
insert into solar_private.profit_balance_adjustments(id,owner_id,actor_id,actor_name,before_amount,after_amount,delta,checkpoint_offset,note,created_at) values
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','00000000-0000-0000-0000-000000415001','المدير',487,0,-487,0,'تصفير','2025-01-04 08:00Z'),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000415002','00000000-0000-0000-0000-000000415001','المدير',0,30,30,0,'إضافة رصيد','2025-01-04 08:01Z');
insert into public.transactions(id,kind,total,cash_purpose,created_by,created_at) values
 (-415007,'cash_income',40,'external_profit','00000000-0000-0000-0000-000000415002','2025-01-04 08:02Z'),
 (-415008,'cash_expense',10.25,'expense','00000000-0000-0000-0000-000000415002','2025-01-04 08:03Z');
set local role authenticated;
do $reset$
declare
 seller constant text:='00000000-0000-0000-0000-000000415002';
 own jsonb; entry jsonb;
begin
 perform set_config('request.jwt.claim.sub',seller,true);
 own:=public.solar_profit_workspace('balance');
 assert own->'cycle' @> '{"kind":"reset","through":null,"earned":29.75,"carried":0,"adjustments":30,"available":59.75}';
 assert (own#>>'{cycle,at}')::timestamptz='2025-01-04 08:00Z'::timestamptz;
 assert own#>'{cycle,available}'=own#>'{period,available}' and own#>'{cycle,available}'=own->'remaining';
 assert exists(select from jsonb_array_elements(own->'rows') r where r @> '{"kind":"external_adjustment","cycleBucket":"carried","available":-487}');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415001',true);
 select r into strict entry from jsonb_array_elements(public.solar_profit_report_users()->'users') r where r->>'id'=seller;
 assert entry->'cycle'=own->'cycle' and entry#>'{comparison,companyEarned}'='1279'::jsonb;
end $reset$;
rollback;
