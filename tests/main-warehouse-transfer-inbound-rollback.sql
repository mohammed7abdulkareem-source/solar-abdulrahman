\set ON_ERROR_STOP on
begin;
insert into public.profiles(id,username,display_name,is_admin,user_type) values
 ('00000000-0000-0000-0000-000000414211','test4142_source_admin','Transfer issuer',true,'admin_staff'),
 ('00000000-0000-0000-0000-000000414212','test4142_preparer','Source keeper',false,'warehouse'),
 ('00000000-0000-0000-0000-000000414213','test4142_main','Main keeper',false,'warehouse');
insert into solar_private.inbound_managers(warehouse_id,manager_id) values(solar_private.primary_warehouse(),'00000000-0000-0000-0000-000000414213')
 on conflict (warehouse_id) do update set manager_id=excluded.manager_id;
insert into solar_private.warehouse_access(user_id,warehouse_ids) select '00000000-0000-0000-0000-000000414212',array[id] from solar_private.warehouses where code='SAYADA';
insert into public.products(id,code,name,qty,cost) values(-414299,'RECEIVE-TRANSFER','Receiving transfer item',20,400);
update solar_private.warehouse_stocks set qty=0 where product_id=-414299;
insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) select id,-414299,20 from solar_private.warehouses where code='SAYADA';

do $test$
declare main bigint:=solar_private.primary_warehouse(); source bigint; issuer uuid:='00000000-0000-0000-0000-000000414211';
 keeper uuid:='00000000-0000-0000-0000-000000414212'; reviewer uuid:='00000000-0000-0000-0000-000000414213';
 request uuid;dispatch uuid; route jsonb; args jsonb; r jsonb; receipt solar_private.inbound_receipts;
 mode text; already_received numeric:=0; rev bigint;
begin
 select id into strict source from solar_private.warehouses where code='SAYADA';
 insert into solar_private.warehouse_access(user_id,warehouse_ids,can_transfer,transfer_to_primary)
 values(reviewer,array[source,main],true,true);
 foreach mode in array array['approve','cancel','direct','direct_by_manager'] loop
  if mode='direct_by_manager' then issuer:=reviewer;end if;
  perform set_config('request.jwt.claim.sub',issuer::text,true);
  select revision into rev from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414299;
  route:=jsonb_build_object('fromId',source,'toId',main,'directInbound',mode in('direct','direct_by_manager'),'items',jsonb_build_array(jsonb_build_object('productId',-414299,'qty',2.5,'revision',rev)));
  request:=gen_random_uuid();
  r:=public.solar_inventory('transfer',request,route);
  assert r->>'status'='pending' and not exists(select from solar_private.inbound_receipts where source_id=request::text);
  perform set_config('request.jwt.claim.sub',keeper::text,true);
  dispatch:=gen_random_uuid();args:=jsonb_build_object('id',request,'expectedRevision',0);
  r:=public.solar_inventory('prepare_transfer',dispatch,args);
  assert r=public.solar_inventory('prepare_transfer',dispatch,args),'duplicate dispatch changed';
  select * into strict receipt from solar_private.inbound_receipts where source_type='transfer' and source_id=request::text;
  assert receipt.items='[{"id":-414299,"name":"Receiving transfer item","code":"RECEIVE-TRANSFER","qty":2.5}]'::jsonb;
  assert r->>'status'=case when mode in('direct','direct_by_manager') then 'posted' else 'awaiting_receipt' end;
  if mode in('direct','direct_by_manager') then
   already_received:=already_received+2.5;
   assert receipt.status='direct' and receipt.responsible_id=issuer;
   if issuer=reviewer then
    assert not exists(select from public.solar_notifications where user_id=reviewer and stock_transfer_id=request and event='stock_transfer_prepared');
   end if;
  else
   assert receipt.status='pending' and receipt.responsible_id is null;
   assert (select reserved_qty from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414299)=2.5;
   assert (select qty from solar_private.warehouse_stocks where warehouse_id=main and product_id=-414299)=already_received;
   begin
    perform public.solar_inbound_receipts('accept',receipt.id,null,receipt.revision);
    raise exception 'source keeper accepted destination delivery';
   exception when insufficient_privilege then null;end;
   if mode='approve' then
    perform set_config('request.jwt.claim.sub',reviewer::text,true);
    r:=public.solar_inbound_receipts('accept',receipt.id,null,receipt.revision);
    assert r#>>'{receipt,status}'='accepted' and r#>>'{receipt,responsibleId}'=reviewer::text;
    assert r=public.solar_inbound_receipts('accept',receipt.id,null,receipt.revision),'duplicate acceptance changed';
    already_received:=already_received+2.5;
   else
    perform set_config('request.jwt.claim.sub',issuer::text,true);
    r:=public.solar_inventory('cancel_transfer',gen_random_uuid(),jsonb_build_object('id',request,'expectedRevision',1));
    assert r->>'status'='cancelled';
    perform set_config('request.jwt.claim.sub',reviewer::text,true);
    begin
     perform public.solar_inbound_receipts('accept',receipt.id,null,receipt.revision);
     raise exception 'cancelled transfer was accepted';
    exception when sqlstate 'PT409' then null;end;
   end if;
  end if;
  assert (select reserved_qty from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414299)=0;
  assert (select qty from solar_private.warehouse_stocks where warehouse_id=main and product_id=-414299)=already_received;
  if mode<>'cancel' then
   perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000414211',true);
   select revision into rev from solar_private.stock_transfers where id=request;
   r:=public.solar_inventory('reverse_transfer',gen_random_uuid(),jsonb_build_object('id',request,'expectedRevision',rev));
   assert r->>'status'='reversed';
   assert (select status from solar_private.inbound_receipts where id=receipt.id)='cancelled';
   already_received:=already_received-2.5;
  end if;
  assert (select qty from solar_private.warehouse_stocks where warehouse_id=source and product_id=-414299)=20-already_received;
 end loop;
 assert not has_function_privilege('authenticated','solar_private.accept_other_inbound(text,text)','execute');
end $test$;
set constraints all immediate;
rollback;
