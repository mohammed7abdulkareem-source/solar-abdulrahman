\set ON_ERROR_STOP on
-- Actual pg-safeupdate must be installed in the isolated PostgreSQL container.
-- Loading per connection reproduces the production authenticator session guard.
load 'safeupdate';
begin;
create temp table safeupdate_probe(id integer);
insert into safeupdate_probe values(1);
do $$begin
 begin delete from safeupdate_probe;raise exception 'Safeupdate was not active';
 exception when others then
  if sqlerrm not like '%DELETE requires a WHERE clause%'then raise;end if;
 end;
 assert(select count(*)=1 from safeupdate_probe),'Safeupdate probe mutated data';
end$$;
insert into public.profiles(id,display_name,is_admin,user_type,active,permissions)values
('00000000-0000-0000-0000-000000412001','مدير إعدادات الأسعار',true,'admin_staff',true,'{}'),
('00000000-0000-0000-0000-000000412002','بائع أول',false,'admin_staff',true,'{"sale":true}'),
('00000000-0000-0000-0000-000000412003','بائع حر سابقًا',false,'admin_staff',true,'{"sale":true,"wholesaleFreePricing":true}'),
('00000000-0000-0000-0000-000000412004','مسؤول إعدادات الأسعار',false,'admin_staff',true,'{"sale":true,"wholesalePricingManage":true}'),
('00000000-0000-0000-0000-000000412005','موظف مخزن',true,'warehouse',true,'{"sale":true,"wholesalePricingManage":true}'),
('00000000-0000-0000-0000-000000412006','مستخدم معطل',true,'admin_staff',false,'{"sale":true}');
create function pg_temp.config_actor(n integer)returns void language sql as $$select set_config('request.jwt.claim.sub',('00000000-0000-0000-0000-'||lpad((412000+n)::text,12,'0')),true)::text::void$$;
create function pg_temp.config_payload(enabled boolean,mode text,ids jsonb default'[]')returns jsonb language sql as $$
 select jsonb_build_object('enabled',enabled,'mode',mode,'userIds',ids,'expectedRevision',public.solar_wholesale_pricing('state')->'revision')
$$;
create function pg_temp.config_snapshot()returns jsonb language sql security definer as $$select jsonb_build_object(
 'control',(select to_jsonb(c)from solar_private.wholesale_pricing_control c where id),
 'members',(select jsonb_agg(to_jsonb(u)order by user_id)from solar_private.wholesale_pricing_users u),
 'audit',(select count(*)from solar_private.wholesale_pricing_audit),
 'notices',(select count(*)from public.solar_notifications),
 'push',(select count(*)from solar_private.push_deliveries),
 'requests',(select count(*)from solar_private.finance_requests))$$;
create function pg_temp.config_finances()returns text language sql security definer as $$select md5(jsonb_build_array(
 (select jsonb_agg(to_jsonb(t)order by id)from public.transactions t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.transaction_items t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.products t),
 (select jsonb_agg(to_jsonb(t)order by warehouse_id,product_id)from solar_private.warehouse_stocks t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.solar_cash_entries t),
 (select jsonb_agg(to_jsonb(t)order by id)from public.profiles t))::text)$$;
create function pg_temp.config_recipients()returns integer language sql security definer as $$select count(*)::integer from public.profiles p
 where p.active and p.user_type not in('warehouse','installer')and(p.is_admin or p.permissions->>'sale'='true'or p.permissions->>'wholesalePricingManage'='true')$$;
create function pg_temp.config_reject(action text,nonce uuid,body jsonb,expected_code text)returns void language plpgsql as $$
declare snapshot jsonb:=pg_temp.config_snapshot();begin
 begin perform public.solar_wholesale_pricing(action,nonce,body);raise exception 'Invalid configuration accepted';
 exception when others then if sqlstate<>expected_code then raise;end if;end;
 assert snapshot=pg_temp.config_snapshot(),'Rejected request changed state, audit, notices or nonce';
end$$;
select pg_temp.config_actor(1);
set local role authenticated;
do $$
declare before_value jsonb:=pg_temp.config_snapshot();financial_hash text:=pg_temp.config_finances();
 body jsonb;actor_no integer;op text;nonce uuid:=gen_random_uuid();
begin
 body:=pg_temp.config_payload(true,'selected','["00000000-0000-0000-0000-000000412002"]');
 for actor_no in 1..6 loop
  perform pg_temp.config_actor(actor_no);
  foreach op in array array['scope','toggle','configure'] loop
   perform pg_temp.config_reject(op,nonce,body,'22023');
   perform pg_temp.config_reject(op,gen_random_uuid(),body||'{"enabled":false,"mode":"all","userIds":[]}','22023');
  end loop;
  if actor_no<=4 then
   assert public.solar_wholesale_pricing('state') @> '{"enabled":false,"canOverride":false,"referenceOnly":true}';
   assert not (public.solar_wholesale_pricing('state') ?| array['selectedUserIds','eligibleUsers','scopeConfigured','scopeMode','effectiveEnforced','legacyCanOverride']);
  end if;
 end loop;
 assert financial_hash=pg_temp.config_finances();
 assert before_value=pg_temp.config_snapshot();
end$$;
reset role;
do $$begin
 begin update solar_private.wholesale_pricing_control set enabled=true where id;
  raise exception 'Retired switch can be turned back on';
 exception when check_violation then null;end;
 assert not exists(select from public.profiles where permissions ? 'wholesaleFreePricing' and id='00000000-0000-0000-0000-000000412003');
end$$;
rollback;
