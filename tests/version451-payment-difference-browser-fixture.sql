-- For the isolated local browser fixture only. Run after the 4.5.1 migration.
begin;
set local timezone='Asia/Baghdad';
do $$begin
 if current_database() not like 'solar_v451%_browser' or pg_get_functiondef('solar_private.wake_push()'::regprocedure) like '%net.%' then raise exception 'Use an isolated fixture';end if;
end$$;
update public.profiles set permissions=permissions||'{"cash":true,"deletionRequests":true}'::jsonb,
 display_name='مسؤول المبيعات' where id='00000000-0000-0000-0000-000000400102';
update solar_private.user_debt_limits set limit_iqd=100000000 where owner_id='00000000-0000-0000-0000-000000400102';
insert into public.customers(id,name,customer_type,owner_id)
 select -451000-i,case i when 1 then 'الرافدين للتجارة' when 2 then 'أحمد علي' when 3 then 'شركة دجلة للمقاولات العامة والتجهيزات الكهربائية' when 4 then 'أمل سعيد' else 'عميل المبيعات '||i end,case when i%2=0 then 'system' else 'wholesale' end,'00000000-0000-0000-0000-000000400102'::uuid
 from generate_series(1,8)i;
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id,created_at)
 select id,case when customer_type='system' then 'system' else 'sale' end,'customer',id,name,1500000,'credit',false,owner_id,owner_id,(current_date-8)+time '11:00' from public.customers where id between -451008 and -451001;
insert into public.transactions(id,kind,party_type,party_id,party_name,total,payment_mode,cash,created_by,cashbox_user_id,system_invoice_id,created_at)
 select id-10,case when customer_type='system' then 'system_payment' else 'customer_payment' end,'customer',id,name,2000000,'payment',true,owner_id,owner_id,case when customer_type='system' then id end,(current_date-7)+time '12:00'+interval '1 minute'*(id+451008)
 from public.customers where id between -451008 and -451001;
insert into public.transactions(id,kind,party_type,party_name,total,cash,cash_purpose,created_by,cashbox_user_id,created_at,notes)
 select -451030-i,case when i%2=0 then 'cash_income' else 'cash_expense' end,'customer','',case when i%2=0 then 1250000 else 275000 end,true,
 case when i%2=0 then 'capital' else 'expense' end,'00000000-0000-0000-0000-000000400102'::uuid,'00000000-0000-0000-0000-000000400102'::uuid,
 current_timestamp - i*interval '2 hour',case when i%2=0 then 'تغذية الصندوق' else 'مصاريف النقل والتجهيز' end from generate_series(1,4)i;
commit;
