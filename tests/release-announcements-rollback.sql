-- Only for a disposable fixture where network delivery is stubbed.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database() not like 'solar_v%_browser' and current_database() not like 'solar_v4156_%' then
  raise exception 'Use a local release fixture';
 end if;
end $$;
insert into public.profiles(id,display_name,is_admin,active,user_type,permissions)
 values ('00000000-0000-0000-0000-000000415660','حساب معطل',false,false,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000415661','مشاهد',false,true,'admin_staff','{"retailViewer":true}');
insert into public.solar_push_subscriptions(endpoint,user_id,p256dh,auth_key)
 values ('https://fcm.googleapis.com/fcm/send/release-test','00000000-0000-0000-0000-000000415661','test-key','test-auth');
do $$
declare
 payload jsonb:='{"version":"4.1.56","releaseNotes":{"version":"4.1.56","features":["متابعة تجهيز المواد","تقرير المهندس واعتماد المصاريف"]}}';
 n integer:=(select count(*) from public.profiles where active);
begin
 assert not has_function_privilege('authenticated','solar_private.publish_app_release(jsonb)','execute');
 assert not has_function_privilege('anon','solar_private.check_app_release()','execute');
 assert not solar_private.publish_app_release('{"version":"4.1.55"}');
 assert not solar_private.publish_app_release(payload||'{"version":"4.1.57"}');
 assert not solar_private.publish_app_release(jsonb_set(payload,'{releaseNotes,features}','[]'));
 assert not solar_private.publish_app_release(jsonb_set(payload,'{releaseNotes,features}','["<html>"]'));
 assert not solar_private.publish_app_release(jsonb_set(payload,'{releaseNotes,features}','["https://example.com"]'));
 assert solar_private.publish_app_release(payload);
 assert not solar_private.publish_app_release(payload);
 assert not solar_private.publish_app_release(replace(payload::text,'4.1.56','4.1.9')::jsonb);
 assert (select count(*)=n and count(distinct user_id)=n from public.solar_notifications where event='admin_message' and title='تحديث عبدالرحمن سولار 4.1.56');
 assert not exists(select from public.solar_notifications where user_id='00000000-0000-0000-0000-000000415660');
 assert exists(select from solar_private.app_release_log where version='4.1.56' and recipients=n and devices>=1);
 assert (select count(*)=1 from solar_private.push_deliveries where endpoint='https://fcm.googleapis.com/fcm/send/release-test');
 assert solar_private.publish_app_release(replace(payload::text,'4.1.56','4.1.100')::jsonb);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000415661',true);
do $$begin
 assert (select count(*)=1 from public.solar_notifications where title='تحديث عبدالرحمن سولار 4.1.56');
end $$;
rollback;
