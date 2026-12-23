-- Retain the invoker API and its grants. Resolve the audience only on the
-- server. The actor id stays on the private audit record, never in the alert.
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='solar_private.admin_announcement(text,text,text,text,uuid)'::regprocedure)
    is distinct from '340d85ad9f69ab4642f7ae1938a83882' then
  raise exception 'Review current admin_announcement definition before updating';
 end if;
 if (select md5(prosrc) from pg_proc where oid='solar_private.notify_price_changes(uuid,uuid)'::regprocedure)
    is distinct from 'ce6a0bc94d90d505dd78580055261d89' then
  raise exception 'Review current notify_price_changes definition before updating';
 end if;
end $guard$;

create or replace function solar_private.admin_announcement(
 action text, target text default 'all', heading text default '', message text default '', request_id uuid default null
) returns jsonb language plpgsql security definer
set search_path to '' set lock_timeout to '5s'
as $function$
#variable_conflict use_variable
declare
 actor public.profiles;
 prior solar_private.finance_requests;
 request_body jsonb;
 result jsonb;
 chosen uuid[];
 audience uuid[];
 directory jsonb;
 signature constant text:='إدارة الشركة';
begin
 select * into actor from public.profiles where id=auth.uid() and active and is_admin and user_type not in('warehouse','installer');
 if actor.id is null then raise exception 'إرسال الرسائل متاح لإدارة البرنامج فقط' using errcode='42501';end if;
 if action='directory' then
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'name',solar_private.user_name(p.display_name,p.username,p.honorific),
   'type',case when p.user_type in('installer','warehouse') then p.user_type when p.is_admin then 'admin'
     when p.permissions->'wholesaleRep'='true' then 'wholesaleRep' when p.permissions->'retailRep'='true' then 'retailRep'
     when p.permissions->'wholesaleViewer'='true' or p.permissions->'retailViewer'='true' then 'viewer'
     else 'office' end) order by p.display_name,p.id),'[]'::jsonb)
  into directory from public.profiles p where p.active;
  return jsonb_build_object('users',directory,'sender',signature);
 end if;
 if action is null or action not in('preview','send') or target is null then
  raise exception 'اختر مستلمي الإشعار' using errcode='22023';
 end if;
 if left(target,9)='selected:' then
  if length(target)>37008 or length(target)=9 or exists(
   select 1 from unnest(string_to_array(substr(target,10),',')) x
   where x !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then raise exception 'اختر اسماً واحداً على الأقل من قائمة المستخدمين' using errcode='22023';end if;
  select array_agg(distinct x::uuid order by x::uuid) into chosen from unnest(string_to_array(substr(target,10),',')) x;
  target:='selected:'||array_to_string(chosen,',');
 elsif target not in('all','staff','admins','office','installers','warehouse') then
  raise exception 'اختر فئة المستلمين' using errcode='22023';
 end if;
 heading:=btrim(coalesce(heading,''),E' \t\n\r');message:=btrim(coalesce(message,''),E' \t\n\r');
 if length(heading)<1 or length(heading)>120 or length(message)<1 or length(message)>2000 then
  raise exception 'أدخل عنواناً حتى 120 حرفاً ورسالة حتى 2000 حرف' using errcode='22023';
 end if;
 request_body:=jsonb_build_object('target',target,'title',heading,'message',message);
 if action='send' then
  if request_id is null then raise exception 'معرّف الإرسال مطلوب' using errcode='22023';end if;
  perform pg_advisory_xact_lock(7311,1);
  select * into prior from solar_private.finance_requests r where r.request_id=admin_announcement.request_id;
  if found then
   if prior.actor_id=actor.id and prior.action='admin_announcement' and prior.payload=request_body then
    return prior.response||jsonb_build_object('sender',signature);
   end if;
   raise exception 'طلب الإرسال مستخدم ببيانات مختلفة' using errcode='PT409';
  end if;
 end if;
 -- Deactivation between preview and send must never silently change an
 -- explicitly selected list into a partial send or a broadcast.
 select coalesce(array_agg(u.id),'{}'::uuid[]) into audience from (
  select p.id from public.profiles p where p.active and (
   case when chosen is not null then p.id=any(chosen)
    when target='all' then true
    when target='staff' then p.user_type not in('installer','warehouse')
    when target='admins' then p.is_admin and p.user_type not in('installer','warehouse')
    when target='office' then p.user_type not in('installer','warehouse') and
     (p.is_admin or not exists(select 1 from unnest(array['wholesaleRep','retailRep','wholesaleViewer','retailViewer']) k
      where p.permissions->k='true'::jsonb))
    when target='installers' then p.user_type='installer'
    when target='warehouse' then p.user_type='warehouse'
    else false end
  ) order by p.id for share
 ) u;
 if chosen is not null and cardinality(chosen)<>cardinality(audience) then
  raise exception 'تغيّرت حالة أحد الحسابات المختارة. حدّث قائمة المستلمين وأعد الاختيار.' using errcode='22023';
 end if;
 result:=request_body||jsonb_build_object('recipients',cardinality(audience),'sender',signature);
 if action='preview' then return result;end if;
 if cardinality(audience)=0 then raise exception 'لا يوجد مستلمون فعّالون ضمن الفئة المختارة' using errcode='22023';end if;
 with notices as (
  insert into public.solar_notifications(user_id,event,title,body)
  select id,'admin_message',heading,message||E'\n— '||signature from unnest(audience) id
  returning id,user_id
 )
 insert into solar_private.push_deliveries(notification_id,endpoint)
 select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id;
 result:=result||jsonb_build_object('sent',true,'sentAt',now());
 insert into solar_private.finance_requests(request_id,actor_id,action,payload,response)
 values(request_id,actor.id,'admin_announcement',request_body,result);
 perform solar_private.wake_push();
 return result;
end $function$;

-- Keep the actual editor in price_change_history for authorised reviews.
CREATE OR REPLACE FUNCTION solar_private.notify_price_changes(save_id uuid, editor_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare total integer;
begin
 with batches as materialized (
  select case channel when 'system' then 'system_prices_updated' else 'wholesale_prices_updated' end as event,
   case channel when 'system' then 'تحديث أسعار المفرد للمنظومات' else 'تحديث أسعار بيع الجملة' end as title,
   case when exists(select 1 from public.profiles a where a.id=editor_id and a.is_admin) then 'إدارة الشركة' else coalesce(max(editor),'إدارة الأسعار') end as editor,
   jsonb_agg(jsonb_build_object('name',name,'category',category,'brand',brand,'minPrice',min_price,'enabled',enabled,
    'oldMinPrice',old_min_price,'oldEnabled',old_enabled) order by name,id) as items
  from solar_private.price_change_history where request_id=save_id and actor_id=editor_id
  group by channel
 ), notices as (
  insert into public.solar_notifications(user_id,event,title,body,details)
  select p.id,b.event,b.title,
   'عدد المواد المحدّثة '||jsonb_array_length(b.items)||'. افتح الإشعار لمراجعة الأسعار السابقة والجديدة.',
   jsonb_build_object('type',b.event,'currency','IQD','updatedByName',b.editor,'items',b.items)
  from batches b cross join public.profiles p
  where solar_private.material_notice_recipient_allowed(p.id,b.event,null)
  returning id,user_id
 ), deliveries as (
  insert into solar_private.push_deliveries(notification_id,endpoint)
  select n.id,s.endpoint from notices n join public.solar_push_subscriptions s on s.user_id=n.user_id
 )
 select count(*) into total from notices;
 if total>0 then perform solar_private.wake_push(); end if;
 return total;
end $function$;
