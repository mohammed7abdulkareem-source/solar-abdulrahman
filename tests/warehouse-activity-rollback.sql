-- Synthetic local data only. One refusal may cancel two linked records.
\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,display_name,is_admin,user_type) values
 ('00000000-0000-0000-0000-000000494101','مدير النشاط',true,'admin_staff'),
 ('00000000-0000-0000-0000-000000494102','أمين تجريبي',false,'warehouse'),
 ('00000000-0000-0000-0000-000000494103','أمين آخر',false,'warehouse');
do $$
declare
 owner_id uuid:='00000000-0000-0000-0000-000000494101';
 keeper uuid:='00000000-0000-0000-0000-000000494102';
 other_user uuid:='00000000-0000-0000-0000-000000494103';
 destination bigint:=solar_private.primary_warehouse(); source bigint;
 ref uuid; at_time timestamptz:='2024-06-02 21:00Z';
begin
 select id into strict source from solar_private.warehouses where id<>destination order by id limit 1;
 insert into solar_private.deleted_sales(invoice_id,invoice,items,deleted_by,deleted_at)
 values(-494101,'{"kind":"sale","receipt_no":9491,"warehouse_name":"المخزن","notes":"hidden snapshot"}','[]',keeper,at_time);
 insert into solar_private.warehouse_audit(invoice_id,actor_id,action,before_items,after_items,created_at)
 values(-494101,keeper,'cancel','[{"name":"hidden item","cost":891741}]','[]',at_time),
       (-494101,keeper,'save','[]','[]',at_time+interval '1 day'),
       (-494101,other_user,'cancel','[]','[]',at_time);
 for n in 1..2 loop
  ref:=gen_random_uuid();
  insert into solar_private.stock_transfers(id,receipt_no,from_id,to_id,from_name,to_name,items,actor_id,actor_name,status,
    created_at,cancelled_at,cancelled_by,cancellation_note) overriding system value
  values(ref,-494110-n,source,destination,'المصدر','الرئيسي','[]',owner_id,'الإدارة','cancelled',at_time,at_time,keeper,'hidden cancellation');
  -- Origin is known from the explicit intake reason. The source action
  -- remains a transfer cancellation even for a manager of both locations.
  insert into solar_private.inbound_receipts(source_type,source_id,receipt_no,warehouse_id,issuer_id,manager_id,status,items,cancelled_at,cancelled_by,cancellation_reason)
  values('transfer',ref::text,(-494110-n)::text,destination,owner_id,keeper,'cancelled','[]',at_time,keeper,case when n=2 then 'hidden refusal' end);
 end loop;
 insert into solar_private.stock_transfer_edits(transfer_id,revision,actor_id,actor_name,edited_at,reason,prior_items,revised_items)
 select ref,i,keeper,'أمين',at_time,'hidden edit','[]','[{"name":"hidden product","unitCost":49112}]' from generate_series(1,2)i;
 insert into solar_private.inbound_receipts(source_type,source_id,receipt_no,warehouse_id,issuer_id,manager_id,status,items,cancelled_at,cancelled_by,cancellation_reason)
 values('purchase','-494120','494120',destination,owner_id,keeper,'cancelled','[]',at_time,keeper,'hidden purchase');
end$$;
set constraints all immediate;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000494101',true);
do $$
declare
 req jsonb:='{"ownerId":"00000000-0000-0000-0000-000000494102","from":"2024-06-03","to":"2024-06-03"}';
 ops jsonb; rows jsonb;
begin
 ops:=public.solar_user_activity(req)->'operations';
 assert ops->'warehouse' @> '{"prepared":0,"edited":0,"reopened":0,"cancelled":1,"transfersEdited":2,"transfersCancelled":1,"inboundDeclined":2}'::jsonb,ops;
 rows:=ops->'recent';
 assert jsonb_array_length(rows)=6 and (select count(distinct e->>'id') from jsonb_array_elements(rows)e)=6,rows;
 assert rows @> '[{"kind":"warehouse_cancel","archived":true,"receiptNo":9491},{"kind":"purchase_declined"},{"kind":"transfer_declined"},{"kind":"transfer_cancel"}]'::jsonb;
 assert ops::text !~ 'hidden|unitCost|891741|49112|reason|before_items|revised_items';
 assert not exists(select from jsonb_array_elements(rows)e where nullif(e->>'label','') is null);
 assert not has_function_privilege('authenticated','solar_private.user_activity_operations(uuid,date,date)','EXECUTE');
 perform set_config('request.jwt.claim.sub',req->>'ownerId',true);
 begin
  perform public.solar_user_activity(req);
  raise exception 'warehouse user opened admin operations';
 exception when insufficient_privilege then null;end;
end$$;
rollback;
