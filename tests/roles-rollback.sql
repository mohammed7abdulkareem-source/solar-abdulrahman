-- Isolated database with push delivery stubbed. Do not depend on any real account.
begin;
select set_config('solar_test.engineer',gen_random_uuid()::text,true);
select set_config('solar_test.admin',gen_random_uuid()::text,true);
select set_config('solar_test.staff',gen_random_uuid()::text,true);
select set_config('solar_test.other',gen_random_uuid()::text,true);
insert into public.profiles (id,display_name,is_admin,user_type,permissions) values
 (current_setting('solar_test.engineer')::uuid,'Test engineer',false,'installer','{}'),
 (current_setting('solar_test.admin')::uuid,'Test admin',true,'admin_staff','{}'),
 (current_setting('solar_test.staff')::uuid,'Test staff',false,'admin_staff','{"installations":true,"salesHistory":true,"cash":true,"system":true}'),
 (current_setting('solar_test.other')::uuid,'Test other staff',false,'admin_staff','{"installations":true,"salesHistory":true,"cash":true,"system":true}');
insert into public.transactions(id,kind,cash,total,cost,created_by,cashbox_user_id,installer_id,installation_status)
values
(-910001,'cash_income',true,500,0,current_setting('solar_test.admin')::uuid,current_setting('solar_test.staff')::uuid,null,'none'),
(-910002,'cash_income',true,900,0,current_setting('solar_test.other')::uuid,current_setting('solar_test.other')::uuid,null,'none'),
(-910003,'system',false,300,100,current_setting('solar_test.staff')::uuid,current_setting('solar_test.staff')::uuid,current_setting('solar_test.engineer')::uuid,'pending'),
(-910004,'system',false,800,400,current_setting('solar_test.other')::uuid,current_setting('solar_test.other')::uuid,null,'pending');
insert into public.transaction_items(id,transaction_id,product_name,qty,price,cost) values(-910001,-910003,'TEST MODULE',2,150,50),(-910002,-910004,'OTHER MODULE',1,800,400);
update public.transactions set warehouse_status='ready',warehouse_prepared_at=now() where id in (-910003,-910004);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('solar_test.engineer'),true);
do $$ declare jobs jsonb; begin
 if exists(select 1 from public.transactions) or exists(select 1 from public.products) or exists(select 1 from public.transaction_items) or exists(select 1 from public.cash_ledger) then raise exception 'FAIL engineer financial access'; end if;
 jobs:=public.solar_installation_jobs();
 if not exists(select 1 from jsonb_array_elements(jobs) j where (j->>'id')::bigint=-910003) then raise exception 'FAIL missing assigned job'; end if;
 if exists(select 1 from jsonb_array_elements(jobs) j where (j->>'id')::bigint=-910004 or j ?| array['total','cost','expenses','profit','cash','cashboxUserId','installationExpenses']) then raise exception 'FAIL leaked job finance'; end if;
 if exists(select 1 from jsonb_array_elements(jobs) j,jsonb_array_elements(j->'items') i where i ?| array['price','cost','landedCost']) then raise exception 'FAIL leaked item prices'; end if;
 begin perform public.solar_installation_action(-910004,0,'start');raise exception 'FAIL unassigned job started';exception when insufficient_privilege then null;end;
 perform public.solar_installation_action(-910003,0,'start');
 begin perform public.solar_installation_action(-910003,0,'start');raise exception 'FAIL stale revision accepted';exception when serialization_failure or sqlstate 'PT409' then null;end;
 begin perform public.solar_installation_action(-910003,1,'complete','{"notes":"test","checks":{},"expenses":[]}');raise exception 'FAIL unchecked completion';exception when raise_exception then if sqlerrm like 'FAIL%' then raise;end if;end;
 perform public.solar_installation_action(-910003,1,'complete','{"notes":"Test commissioning complete","checks":{"materials":true,"tested":true,"handover":true},"expenses":[{"description":"transport","amount":20}]}');
 begin perform public.solar_installation_action(-910003,2,'close','{"amount":20}');raise exception 'FAIL engineer closed finances';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('solar_test.staff'),true);
do $$ begin
 if (select count(*) from public.transactions where id between -910004 and -910001)<>2 then raise exception 'FAIL staff row scope';end if;
 if (select sum(total) from public.transactions where cash and id between -910004 and -910001)<>500 then raise exception 'FAIL assigned cash not included';end if;
 if (select count(*) from public.transaction_items where id in (-910001,-910002))<>1 then raise exception 'FAIL item isolation';end if;
 begin insert into public.transactions(id,kind,created_by,cashbox_user_id) values(-910005,'cash_income',auth.uid(),current_setting('solar_test.other')::uuid);raise exception 'FAIL spoofed cashbox';exception when insufficient_privilege then null;end;
 begin update public.transactions set installation_status='closed' where id=-910003;raise exception 'FAIL generic stage bypass';exception when raise_exception then if sqlerrm like 'FAIL%' then raise;end if;end;
 perform public.solar_installation_action(-910003,2,'close','{"amount":20}');
 if (select profit from public.transactions where id=-910003)<>180 then raise exception 'FAIL final profit';end if;
 begin perform public.solar_installation_action(-910004,0,'close','{"amount":0}');raise exception 'FAIL other staff file mutation';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('solar_test.other'),true);
do $$ begin
 if exists(select 1 from public.transactions where id=-910001) then raise exception 'FAIL other staff cash readable';end if;
 if exists(select 1 from jsonb_array_elements(public.solar_installation_jobs()) j where (j->>'id')::bigint=-910003) then raise exception 'FAIL other staff report readable';end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('solar_test.admin'),true);
do $$ begin
 if (select count(*) from public.transactions where id between -910004 and -910001)<>4 then raise exception 'FAIL admin access';end if;
 perform public.solar_installation_action(-910003,3,'reopen');
 perform public.solar_installation_action(-910003,4,'close','{"amount":40,"notes":"approved extra transport"}');
 if (select profit from public.transactions where id=-910003)<>160 then raise exception 'FAIL expenses double counted on reopen';end if;
end $$;
reset role;
select 'PASS: engineer redaction, assigned jobs, staff cash ownership, cross-user denial, state sequence, stale revision, report checks, close/reopen profit' as verification;
rollback;
