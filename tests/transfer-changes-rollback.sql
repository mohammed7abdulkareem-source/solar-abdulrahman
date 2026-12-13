\set ON_ERROR_STOP on
begin;
do $test$
declare
 admin_id uuid:=gen_random_uuid();source_keeper uuid:=gen_random_uuid();receiver uuid:=gen_random_uuid();
 source bigint;destination bigint:=solar_private.primary_warehouse();test_transfer_id uuid;request_id uuid;
 base jsonb;edit jsonb;r jsonb;incoming solar_private.inbound_receipts;rev bigint;scenario text;
begin
 insert into public.profiles(id,display_name,username,is_admin,user_type) values
  (admin_id,'Transfer owner','transfer_owner4149',true,'admin_staff'),
  (source_keeper,'Source manager','transfer_source4149',false,'warehouse'),
  (receiver,'Destination manager','transfer_dest4149',false,'warehouse');
 insert into solar_private.warehouses(name,code) values('مخزن تجهيز النقل','WH-4149') returning id into source;
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values (source_keeper,array[source]),(receiver,array[destination]);
 insert into solar_private.inbound_managers(warehouse_id,manager_id) values(destination,receiver)
 on conflict (warehouse_id) do update set manager_id=excluded.manager_id;
 insert into public.products(id,code,name,qty,cost) values (-414901,'WH4149-A','Panel',20,400),(-414902,'WH4149-B','Inverter',20,900);
 update solar_private.warehouse_stocks set qty=0 where product_id in(-414901,-414902);
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values (source,-414901,20),(source,-414902,20);
 assert not has_function_privilege('authenticated','solar_private.cancel_transfer_inbound(uuid,text)','execute');
 assert not has_function_privilege('authenticated','solar_private.revise_reserved_transfer(solar_private.stock_transfers,jsonb,text)','execute');
 assert not has_table_privilege('authenticated','solar_private.stock_transfer_edits','select');

 foreach scenario in array array['source_cancel','dispatch_cancel','receive_cancel','posted'] loop
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  test_transfer_id:=gen_random_uuid();request_id:=gen_random_uuid();
  select revision into rev from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414901;
  base:=jsonb_build_object('fromId',source,'toId',destination,
   'items',jsonb_build_array(jsonb_build_object('productId',-414901,'qty',4,'revision',rev)));
  perform public.solar_inventory('transfer',test_transfer_id,base);
  base:=jsonb_build_object('id',test_transfer_id,'expectedRevision',0,'note','Wrong quantity');
  select base||jsonb_build_object('items',jsonb_agg(jsonb_build_object('productId',product_id,'qty',2.5,'revision',revision,'unitCost',1) order by product_id desc))
   into edit from solar_private.warehouse_stocks where warehouse_id=source;
  perform set_config('request.jwt.claim.sub',receiver::text,true);
  begin perform public.solar_inventory('edit_transfer',gen_random_uuid(),edit);raise exception 'destination edited source transfer';exception when insufficient_privilege then null;end;
  begin perform public.solar_inventory('cancel_transfer',gen_random_uuid(),base);raise exception 'destination cancelled source transfer';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',source_keeper::text,true);
  r:=public.solar_inventory('transfer_get',null,base);
  assert r->>'canEdit'='true' and r->>'canCancel'='true' and r->>'canPrepare'='true';
  begin perform public.solar_inventory('edit_transfer',request_id,jsonb_set(edit,'{items,1,qty}','22'));raise exception 'insufficient stock';exception when sqlstate 'PT409' then null;end;
  begin perform public.solar_inventory('edit_transfer',request_id,jsonb_set(edit,'{items,1,revision}','-10'));raise exception 'stale balance';exception when sqlstate 'PT409' then null;end;
  begin perform public.solar_inventory('edit_transfer',request_id,jsonb_set(edit,'{items,1,qty}','0.0001'));raise exception 'precision';exception when sqlstate '22023' then null;end;
  begin perform public.solar_inventory('edit_transfer',request_id,jsonb_set(edit,'{items,1,productId}','-414901'));raise exception 'duplicate';exception when sqlstate '22023' then null;end;
  assert (select reserved_qty from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414901)=4;
  r:=public.solar_inventory('edit_transfer',request_id,edit);
  assert r->>'revision'='1' and r=public.solar_inventory('edit_transfer',request_id,edit);
  assert (select count(*) from public.solar_notifications where stock_transfer_id=test_transfer_id and user_id=admin_id and event='stock_transfer_edited')=1;
  assert (select count(*) from solar_private.warehouse_stocks where warehouse_id=source and qty=17.5 and reserved_qty=2.5)=2;
  assert (select (items#>>'{1,unitCost}')::numeric from solar_private.stock_transfers where id=test_transfer_id)=900;
  r:=public.solar_inventory('transfer_get',null,base);
  assert r->>'status'='pending' and r#>>'{lastEdit,reason}'='Wrong quantity' and r::text not like '%unitCost%' and r::text not like '%costBasis%';
  begin perform public.solar_inventory('prepare_transfer',gen_random_uuid(),base);raise exception 'stale prepare';exception when sqlstate 'PT409' then null;end;
  begin perform public.solar_inventory('cancel_transfer',gen_random_uuid(),base);raise exception 'stale cancel';exception when sqlstate 'PT409' then null;end;
  base:=base||'{"expectedRevision":1}'::jsonb;
  if scenario='source_cancel' then
   r:=public.solar_inventory('cancel_transfer',gen_random_uuid(),base);
   assert r->>'status'='cancelled';
  else
   r:=public.solar_inventory('prepare_transfer',gen_random_uuid(),base);
   assert r->>'status'='awaiting_receipt';
   select * into strict incoming from solar_private.inbound_receipts where source_id=test_transfer_id::text and source_type='transfer';
   base:=base||'{"expectedRevision":2}'::jsonb;
   r:=public.solar_inventory('edit_transfer',gen_random_uuid(),base||'{"items":[{"productId":-414901,"qty":2}]}'::jsonb);
   assert r->>'revision'='3' and r->>'status'='awaiting_receipt';
   assert (select revision=incoming.revision+1 and jsonb_array_length(items)=1 and items#>>'{0,qty}'='2' from solar_private.inbound_receipts where id=incoming.id);
   perform set_config('request.jwt.claim.sub',receiver::text,true);
   begin perform public.solar_inbound_receipts('accept',incoming.id,null,incoming.revision);raise exception 'stale inbound';exception when sqlstate 'PT409' then null;end;
   base:=base||'{"expectedRevision":3}'::jsonb;
   if scenario='receive_cancel' then
    perform solar_private.cancel_transfer_inbound(test_transfer_id,'Declined at receipt');
   elsif scenario='dispatch_cancel' then
    perform set_config('request.jwt.claim.sub',source_keeper::text,true);
    perform public.solar_inventory('cancel_transfer',gen_random_uuid(),base);
   else
    perform public.solar_inbound_receipts('accept',incoming.id,null,incoming.revision+1);
    perform set_config('request.jwt.claim.sub',source_keeper::text,true);
    r:=public.solar_inventory('transfer_get',null,base);
    assert r->>'status'='posted' and not(r->>'canReverse')::boolean and not(r->>'canEdit')::boolean and not(r->>'canCancel')::boolean;
    base:=base||'{"expectedRevision":4}'::jsonb;
    begin perform public.solar_inventory('reverse_transfer',gen_random_uuid(),base);raise exception 'worker reversed posted transfer';exception when insufficient_privilege then null;end;
    perform set_config('request.jwt.claim.sub',admin_id::text,true);
    perform public.solar_inventory('reverse_transfer',gen_random_uuid(),base);
   end if;
   assert (select status='cancelled' from solar_private.inbound_receipts where id=incoming.id);
  end if;
  assert (select count(*) from solar_private.warehouse_stocks where warehouse_id=source and reserved_qty=0 and qty=20)=2;
  assert not exists(select 1 from solar_private.warehouse_stocks where warehouse_id=destination and product_id in(-414901,-414902) and qty<>0);
  assert not exists(select 1 from public.solar_notifications where stock_transfer_id=test_transfer_id and event in('stock_transfer_pending','stock_transfer_edited','stock_transfer_prepared'));
 end loop;
end $test$;
set constraints all immediate;
rollback;
