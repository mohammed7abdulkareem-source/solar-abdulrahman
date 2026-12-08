-- Create independent, closed system receipts on a disposable local database.
-- Its schema dump should include the normal authenticated UPDATE(read_at) notification grant.
\set ON_ERROR_STOP on
begin;
do $$begin
 if current_database()<>'solar_v4145_consent_browser' or exists(select from public.transactions) then
  raise exception 'Use a new empty local solar_v4145_consent_browser database';
 end if;
end$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,phone,permissions) values
 ('00000000-0000-0000-0000-000000400101','مدير التحويلات','admin_staff',true,true,'07700000101','{}'),
 ('00000000-0000-0000-0000-000000400102','مرسل المنظومات','admin_staff',false,true,'07700000102','{"system":true,"sale":true,"profit":true,"profitSettlement":true,"installations":true,"customers":true,"profitUsesWholesalePrice":true}'),
 ('00000000-0000-0000-0000-000000400103','مستلم أرباح المنظومات','admin_staff',false,true,'07700000103','{"system":true,"sale":true,"profit":true,"profitSettlement":true,"customers":true}'),
 ('00000000-0000-0000-0000-000000400105','مهندس الأنظمة','installer',false,true,'07700000105','{"installations":true}')
on conflict(id) do update set display_name=excluded.display_name,user_type=excluded.user_type,is_admin=excluded.is_admin,
 active=excluded.active,phone=excluded.phone,permissions=excluded.permissions;
insert into public.products(id,code,name,qty,cost) values(-414501,'CONSENT-SYSTEM','مواد منظومة تجريبية',20,110000);
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(1,-414501,20) on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
insert into solar_private.wholesale_product_prices(product_id,enabled,minimum_price) values(-414501,true,130000);
do $fixture$
declare
 sender constant uuid:='00000000-0000-0000-0000-000000400102';
 engineer constant uuid:='00000000-0000-0000-0000-000000400105';
 names constant text[]:=array['منظومة قبول','منظومة رفض','منظومة إلغاء','منظومة إدارة','منظومة قيد التركيب'];
 client_id bigint;saved_id bigint;idx integer;saved jsonb;
begin
 for idx in 1..5 loop
  client_id:=-414500-idx;
  insert into public.customers(id,name,customer_type,owner_id) values(client_id,names[idx],'system',sender);
  perform set_config('request.jwt.claim.sub',sender::text,true);
  saved:=public.solar_invoice_save(gen_random_uuid(),jsonb_build_object('kind','system','mode','credit','partyId',client_id,
   'party',names[idx],'warehouseId',1,'installerId',engineer,'customerAddress','عنوان اختبار','total',210000+1000*idx,
   'items','[{"id":-414501,"qty":1,"price":0}]'::jsonb));
  saved_id:=(saved->>'id')::bigint;
  if idx<5 then
   update public.transactions set warehouse_status='ready' where id=saved_id;
   perform set_config('request.jwt.claim.sub',engineer::text,true);
   perform public.solar_installation_action(saved_id,0,'start','{}');
   perform public.solar_installation_action(saved_id,1,'complete','{"notes":"تم التنصيب","checks":{"materials":true,"tested":true,"handover":true},"expenses":[]}');
   perform set_config('request.jwt.claim.sub',sender::text,true);
   perform public.solar_installation_action(saved_id,2,'close','{"amount":10000}');
  end if;
 end loop;
end $fixture$;
set constraints all immediate;
commit;
