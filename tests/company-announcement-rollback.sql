-- Use a disposable DB with the network push wake-up stubbed.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$begin
 if current_database() not like 'solar_v%_browser'
    or (select btrim(prosrc) from pg_proc where oid='solar_private.wake_push()'::regprocedure)<>'select' then
   raise exception 'Use only the disposable notification fixture';
 end if;
end$$;
create function pg_temp.person(n int) returns uuid language sql immutable as $$
 select ('00000000-0000-0000-0000-00000043000'||n)::uuid
$$;
create function pg_temp.login(n int) returns void language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.person(n)::text,true)
$$;
insert into public.profiles(id,display_name,user_type,is_admin,active,permissions) values
 (pg_temp.person(1),'المحرر التجريبي','admin_staff',true,true,'{}'),
 (pg_temp.person(2),'إداري','admin_staff',false,true,'{"salesOffice":true}'),
 (pg_temp.person(3),'مبيعات','admin_staff',false,true,'{"wholesaleRep":true}'),
 (pg_temp.person(4),'مشاهدة','admin_staff',false,true,'{"retailViewer":true}'),
 (pg_temp.person(5),'تجهيز','warehouse',true,true,'{}'),
 (pg_temp.person(6),'تنصيب','installer',false,true,'{}'),
 (pg_temp.person(7),'غير نشط','admin_staff',true,false,'{}');
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 select 'https://fcm.googleapis.com/fcm/send/test-notice-'||n,pg_temp.person(n),'test-key','test-auth'
 from generate_series(1,7) n;

set local role authenticated;
do $test$
declare
 selection text:='selected:'||pg_temp.person(6)||','||pg_temp.person(3)||','||pg_temp.person(6);
 disabled text:='selected:'||pg_temp.person(3)||','||pg_temp.person(7);
 req uuid:='00000000-0000-0000-0000-000000430099';
 result jsonb;
 n int;
begin
 foreach n in array array[2,3,4,5,6,7] loop
  perform pg_temp.login(n);
  begin
   perform public.solar_admin_announcement('directory');
   raise exception 'unexpected directory access';
  exception when insufficient_privilege then null;end;
  begin
   perform public.solar_admin_announcement('send',selection,'دراسة','تجريبي',req);
   raise exception 'unexpected send access';
  exception when insufficient_privilege then null;end;
 end loop;
 perform pg_temp.login(1);
 result:=public.solar_admin_announcement('directory');
 assert result->>'sender'='إدارة الشركة';
 assert not exists(select from jsonb_array_elements(result->'users') u where u->>'id'=pg_temp.person(7)::text);
 assert exists(select from jsonb_array_elements(result->'users') u where u->>'id'=pg_temp.person(3)::text and u->>'type'='wholesaleRep');
 assert not exists(select from jsonb_array_elements(result->'users') u where u-array['id','type','name']<>'{}');
 result:=public.solar_admin_announcement('preview',selection,' عنوان تجريبي ','رسالة');
 assert (result->>'recipients')::int=2 and not result?'sent';
 assert result->>'target'='selected:'||pg_temp.person(3)||','||pg_temp.person(6);
 foreach selection in array array['selected:','selected:bad',disabled,'unknown',null] loop
  begin
   perform public.solar_admin_announcement('send',selection,'غير مسموح','رسالة',req);
   raise exception 'invalid selection accepted';
  exception when invalid_parameter_value then null;end;
 end loop;
 result:=public.solar_admin_announcement('send',result->>'target','عنوان تجريبي','رسالة',req);
 assert result->'sent'='true'::jsonb and result->>'sender'='إدارة الشركة';
 assert public.solar_admin_announcement('send','selected:'||pg_temp.person(6)||','||pg_temp.person(3),'عنوان تجريبي','رسالة',req)=result;
 begin
  perform public.solar_admin_announcement('send','all','عنوان تجريبي','رسالة',req);
  raise exception 'duplicate send identifier allowed';
 exception when sqlstate 'PT409' then null;end;
 result:=public.solar_admin_announcement('send','office','مجموعة الإدارة','نص تجريبي',gen_random_uuid());
 assert result->'sent'='true'::jsonb;
 result:=public.solar_admin_announcement('send','selected:'||pg_temp.person(4),'إشعار فردي','نص تجريبي',gen_random_uuid());
 assert (result->>'recipients')::int=1;
end $test$;
reset role;
do $test$begin
 assert not exists(select from public.solar_notifications where title='غير مسموح');
 assert (select array_agg(user_id order by user_id)=array[pg_temp.person(3),pg_temp.person(6)]
  and bool_and(body=E'رسالة\n— إدارة الشركة') from public.solar_notifications where title='عنوان تجريبي');
 assert (select array_agg(user_id order by user_id)=array[pg_temp.person(1),pg_temp.person(2)]
  from public.solar_notifications where title='مجموعة الإدارة' and user_id between pg_temp.person(1) and pg_temp.person(7));
 assert (select count(*)=1 and bool_and(user_id=pg_temp.person(4)) from public.solar_notifications where title='إشعار فردي');
 assert (select count(*)=2 from solar_private.push_deliveries d join public.solar_notifications n on n.id=d.notification_id where title='عنوان تجريبي');
 assert (select actor_id=pg_temp.person(1) from solar_private.finance_requests where request_id='00000000-0000-0000-0000-000000430099');
end $test$;
rollback;
