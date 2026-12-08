-- Isolated synthetic data only. Validate public read permissions, Baghdad day
-- boundaries and the old retained-remainder and newer supplier-charge models.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions) values
 ('00000000-0000-0000-0000-000000414401','مدير التقرير',true,true,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000414402','صاحب الأرباح',false,true,'admin_staff','{"profit":true}'),
 ('00000000-0000-0000-0000-000000414403','مستخدم مؤرشف',true,false,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000414404','مسؤول مخزن',true,true,'warehouse','{}');
insert into public.transactions(id,kind,total,subtotal,profit,fx_pricing,cash,payment_mode,created_by,created_at) values
 (-414401,'sale',1000,1000,700,true,false,'credit','00000000-0000-0000-0000-000000414402','2024-06-01 21:00Z'),
 (-414402,'sale',500,500,300,true,false,'credit','00000000-0000-0000-0000-000000414402','2024-06-02 21:00Z');
insert into solar_private.profit_settlements(id,owner_id,date_to,snapshot,profit,status,share,receipt,decided_at,settlement_model,supplier_amount_iqd) values
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-05-01','[]',1000,'approved',200,'{}','2024-06-01 21:00:00Z','owner_debit_supplier_charge',800),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-05-02','[]',400,'approved',90,'{}','2024-06-02 20:59:59Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-05-02','[]',200,'approved',0,'{}','2024-06-02 11:00Z','owner_debit_supplier_charge',200),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-06-02','[]',70,'approved',70,'{}','2024-06-02 21:00:00Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-06-02','[]',20,'rejected',null,null,'2024-06-02 06:00Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-06-02','[]',20,'cancelled',null,null,'2024-06-02 06:00Z',null,null),
 (gen_random_uuid(),'00000000-0000-0000-0000-000000414402','2024-06-02','[]',30,'pending',null,null,null,null,null);
-- The settlement management inbox is capped at 100. Historical reports must
-- count every approval even for currently inactive beneficiaries.
insert into solar_private.profit_settlements(id,owner_id,date_to,snapshot,profit,status,share,receipt,decided_at)
 select gen_random_uuid(),'00000000-0000-0000-0000-000000414403','2024-05-01','[]',10,'approved',4,'{}','2024-06-02 09:00Z' from generate_series(1,105);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414401',true);
do $test$
declare report jsonb; owner_row jsonb; inactive_row jsonb; filtered jsonb;
begin
 report:=public.solar_profit_report_users('2024-06-02','2024-06-02','all');
 assert report->>'currency'='IQD' and report->>'from'='2024-06-02' and report->>'to'='2024-06-02';
 select r into strict owner_row from jsonb_array_elements(report->'users') r where r->>'id'='00000000-0000-0000-0000-000000414402';
 assert (owner_row#>>'{period,earned}')::numeric=700 and (owner_row#>>'{period,settled}')::numeric=0;
 assert (owner_row#>>'{comparison,companyEarned}')::numeric=700 and (owner_row#>>'{comparison,personalEarned}')::numeric=700 and (owner_row->>'invoiceCount')::int=1;
 assert owner_row @> '{"approvedCount":3,"approvedAmount":1600,"employeeShare":290,"supplierShare":1000,"legacyRetained":310}'::jsonb;
 select r into strict inactive_row from jsonb_array_elements(report->'users') r where r->>'id'='00000000-0000-0000-0000-000000414403';
 assert inactive_row @> '{"active":false,"approvedCount":105,"employeeShare":420,"legacyRetained":630,"invoiceCount":0}'::jsonb;
 assert not exists(select 1 from jsonb_array_elements(report->'users') r where r->>'id'='00000000-0000-0000-0000-000000414404');
 report:=public.solar_profit_report_users('2024-06-02','2024-06-02','system');
 select r into strict filtered from jsonb_array_elements(report->'users') r where r->>'id'=owner_row->>'id';
 assert (filtered#>>'{period,earned}')::numeric=0 and filtered->'remaining'=owner_row->'remaining';
 assert filtered->'approvedAmount'=owner_row->'approvedAmount' and filtered->'employeeShare'=owner_row->'employeeShare';
 report:=public.solar_profit_report_users(null,null);
 select r into strict filtered from jsonb_array_elements(report->'users') r where r->>'id'=owner_row->>'id';
 assert (filtered#>>'{period,earned}')::numeric=1000 and (filtered->>'approvedAmount')::numeric=1670;
 begin
  perform public.solar_profit_report_users('2024-06-02','2024-06-01');
  raise exception 'Inverted interval accepted';
 exception when invalid_parameter_value then null;
 end;
end $test$;

do $roles$
declare uid text;
begin
 foreach uid in array array['00000000-0000-0000-0000-000000414402','00000000-0000-0000-0000-000000414403','00000000-0000-0000-0000-000000414404'] loop
  perform set_config('request.jwt.claim.sub',uid,true);
  begin
   perform public.solar_profit_report_users();
   raise exception 'Non-admin role obtained company-wide figures';
  exception when insufficient_privilege then null;
  end;
 end loop;
 assert not has_function_privilege('anon','public.solar_profit_report_users(date,date,text)','execute');
 assert not has_table_privilege('authenticated','solar_private.profit_settlements','select');
end $roles$;
set constraints all immediate;
rollback;
