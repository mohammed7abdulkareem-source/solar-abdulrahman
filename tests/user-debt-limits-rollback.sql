\set ON_ERROR_STOP on
-- Rollback fixture for an isolated application database.
begin;
insert into public.profiles(id,display_name,is_admin,user_type,permissions) values
 ('00000000-0000-0000-0000-000000423001','اختبار الإدارة',true,'admin_staff','{}'),
 ('00000000-0000-0000-0000-000000423002','مسؤول الحساب',false,'admin_staff','{"system":true,"sale":true,"customerPayment":true,"systemPayment":true,"customerStatement":true}'),
 ('00000000-0000-0000-0000-000000423003','مسؤول ثان',false,'admin_staff','{"customerPayment":true,"system":true}'),
 ('00000000-0000-0000-0000-000000423004','مشاهد',false,'admin_staff','{"stock":true}');
insert into public.customers(id,name,customer_type,owner_id) values
 (-42301,'جملة السقف','wholesale','00000000-0000-0000-0000-000000423002'),
 (-42302,'منظومات السقف','system','00000000-0000-0000-0000-000000423002'),
 (-42303,'رصيد دائن للسقف','wholesale','00000000-0000-0000-0000-000000423002'),
 (-42304,'حساب مسؤول آخر','system','00000000-0000-0000-0000-000000423003'),
 (-42305,'زبون المشاهد','system','00000000-0000-0000-0000-000000423004');
-- The cashier is intentionally different from the customer owner.
insert into public.transactions(id,kind,party_type,party_id,party_name,total,cash,payment_mode,created_by,cashbox_user_id)
 select id,k,'customer',cid,party,amount,paid,mode,
 '00000000-0000-0000-0000-000000423001','00000000-0000-0000-0000-000000423001'
 from (values
 (-42301,'sale',-42301,'جملة السقف',400,false,'credit'),
 (-42302,'system',-42302,'منظومات السقف',600,false,'credit'),
 (-42303,'customer_payment',-42303,'رصيد دائن للسقف',500,false,'opening_balance'),
 (-42304,'sale',-42301,'جملة السقف',900,true,'cash'),
 (-42305,'customer_payment',null,'جملة السقف',-50,false,'opening_balance'),
 (-42306,'system_payment',-42304,'حساب مسؤول آخر',-60,false,'charge_other')
 ) r(id,k,cid,party,amount,paid,mode);
set local role authenticated;
do $$
declare admin uuid:='00000000-0000-0000-0000-000000423001';
 seller uuid:='00000000-0000-0000-0000-000000423002';
 other uuid:='00000000-0000-0000-0000-000000423003';
 key uuid:=gen_random_uuid(); r jsonb; account jsonb; payload jsonb; result jsonb;
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 assert public.solar_customer_debt_status(-42301)->'limitIQD'='null'::jsonb;
 begin perform public.solar_user_debt_limits();raise exception 'staff read other limits';exception when insufficient_privilege then null;end;
 begin perform public.solar_set_user_debt_limit(seller,0,0,key);raise exception 'staff changed limit';exception when insufficient_privilege then null;end;
 begin perform public.solar_customer_debt_status(-42304);raise exception 'staff read other customer';exception when insufficient_privilege then null;end;
 begin perform 1 from solar_private.user_debt_limits;raise exception 'raw limits visible';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000423004',true);
 begin perform public.solar_customer_debt_status(-42305);raise exception 'viewer read debt';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin perform public.solar_set_user_debt_limit(seller,-1,0,key);raise exception 'negative cap';exception when invalid_parameter_value then null;end;
 begin perform public.solar_set_user_debt_limit(seller,0.5,0,key);raise exception 'fractional cap';exception when invalid_parameter_value then null;end;
 select x into r from jsonb_array_elements(public.solar_set_user_debt_limit(seller,1100,0,key)) x where x->>'userId'=seller::text;
 assert r @> '{"usedIQD":1050,"wholesaleIQD":450,"systemsIQD":600,"debtorCount":2,"revision":1,"limitIQD":1100}',r::text;
 perform public.solar_set_user_debt_limit(seller,1100,0,key);
 begin perform public.solar_set_user_debt_limit(seller,null,0,gen_random_uuid());raise exception 'stale edit';exception when sqlstate 'PT409' then null;end;
 begin perform public.solar_set_user_debt_limit(seller,10,1,key);raise exception 'conflicting retry';exception when sqlstate 'PT409' then null;end;
 perform public.solar_set_user_debt_limit(other,0,0,gen_random_uuid());
 perform set_config('request.jwt.claim.sub',seller::text,true);
 assert public.solar_customer_debt_status(-42303) @> '{"creditIQD":500,"limitIQD":1100,"usedIQD":1050}';
 account:=public.solar_system_payment_context(-42302);
 payload:=jsonb_build_object('customerId',-42302,'mode','charge_other','amount',50,'notes','تجربة','expectedToken',account->>'token');
 key:=gen_random_uuid();
 result:=public.solar_system_payment_save(key,payload);
 assert public.solar_system_payment_save(key,payload)->>'id'=result->>'id';
 assert public.solar_customer_debt_status(-42301) @> '{"usedIQD":1100}';
 account:=public.solar_customer_payment_context(-42301);
 payload:=jsonb_build_object('customerId',-42301,'mode','charge_other','amount',0.01,'notes','تجربة','expectedToken',account->>'token');
 begin perform public.solar_customer_payment_save(gen_random_uuid(),payload);raise exception 'exceeded across channels';
 exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%',sqlerrm;end;
 assert public.solar_customer_payment_context(-42301)->>'token'=account->>'token';
 perform public.solar_customer_payment_save(gen_random_uuid(),payload||'{"mode":"payment","amount":25}'::jsonb);
 assert public.solar_customer_debt_status(-42302) @> '{"usedIQD":1075}';
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.solar_set_user_debt_limit(seller,1000,1,gen_random_uuid());
 account:=public.solar_system_payment_context(-42302);
 payload:=jsonb_build_object('customerId',-42302,'mode','payment','amount',30,'expectedToken',account->>'token');
 perform public.solar_system_payment_save(gen_random_uuid(),payload);
 assert public.solar_customer_debt_status(-42302) @> '{"usedIQD":1045}';
 account:=public.solar_system_payment_context(-42302);
 begin
  perform public.solar_system_payment_save(gen_random_uuid(),payload||jsonb_build_object('mode','charge_other','notes','محاولة','expectedToken',account->>'token'));
  raise exception 'admin cashier overrode cap';
 exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%',sqlerrm;end;
end $$;
reset role;
do $$
declare seller uuid:='00000000-0000-0000-0000-000000423002';other uuid:='00000000-0000-0000-0000-000000423003';
begin
 assert (select count(*)=2 from solar_private.user_debt_limit_changes where owner_id=seller);
 assert (select checked_debt=1045 from solar_private.user_debt_limits where owner_id=seller);
 update public.transactions set total=5000 where id=-42304; -- cash sale
 update public.transactions set total=total-10 where id=-42301; -- still over, reduction allowed
 begin update public.transactions set total=total+1 where id=-42301;raise exception 'increased sale while over cap';
 exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%';end;
 begin update public.transactions set cash=false where id=-42304;raise exception 'converted cash to credit';
 exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%';end;
 begin update public.customers set owner_id=other where id=-42302;raise exception 'transferred account above zero cap';
 exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%';end;
 begin update public.transactions set total=total-1 where party_id=-42302 and kind='system_payment' and total>0;
  raise exception 'lowered receipt above limit';exception when sqlstate 'PT409' then assert sqlerrm like '%سقف الدين%';end;
 update public.transactions set total=total-40 where id=-42301;
 update public.transactions set total=total+5 where id=-42302;
 assert (select checked_debt=1000 from solar_private.user_debt_limits where owner_id=seller);
 perform public.solar_set_user_debt_limit(seller,null,2,gen_random_uuid());
 update public.transactions set total=total+1000000 where id=-42302;
 assert public.solar_customer_debt_status(-42301)->'limitIQD'='null'::jsonb;
end $$;
rollback;
