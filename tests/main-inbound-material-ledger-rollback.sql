-- Private local regression: main-only receiver sees actual destination events and a later reversal.
begin;
do $test$
declare product bigint:=-474210; main bigint:=solar_private.primary_warehouse(); side bigint:=2;
 issuer uuid:='00000000-0000-0000-0000-000000474211';
 manager uuid:='00000000-0000-0000-0000-000000474212'; r solar_private.inbound_receipts; invoice bigint; q jsonb; row_data jsonb; transfer uuid; status_response jsonb;
begin
 insert into public.profiles(id,display_name,user_type,is_admin,active,permissions) values
   (issuer,'مُصدر فحص استلام المواد','admin_staff',true,true,'{}'),
   (manager,'مسؤول المخزن المختبر','warehouse',false,true,'{}');
 insert into solar_private.inbound_managers values(main,manager) on conflict(warehouse_id) do update set manager_id=excluded.manager_id;
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values(manager,array[main]) on conflict(user_id) do update set warehouse_ids=excluded.warehouse_ids;
 assert not solar_private.warehouse_access_allowed(manager,side);
 insert into public.products(id,code,name,qty,cost) values(product,'IG-474210','لوح استلام اختباري',20,1000);
 update solar_private.warehouse_stocks set qty=15 where warehouse_id=main and product_id=product;
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(side,product,5);
 insert into public.suppliers(id,name,account_currency) values(-474210,'مورد سجل المواد التجريبي','IQD');
 perform set_config('request.jwt.claim.sub',issuer::text,true);
 q:=public.solar_invoice_save(gen_random_uuid(),jsonb_build_object('kind','purchase','warehouseId',main,'party','مورد سجل المواد التجريبي','partyId',-474210,'mode','credit','sourceCurrency','IQD','exchangeRate',1,'marketRate',1660,'accountRevision',0,'items',jsonb_build_array(jsonb_build_object('id',product,'qty',4,'price',2000))));
 invoice:=(q->>'id')::bigint;
 select * into strict r from solar_private.inbound_receipts where source_type='purchase' and source_id=invoice::text;
 assert r.status='pending';
 assert (select qty from solar_private.warehouse_stocks where warehouse_id=main and product_id=product)=15;
 assert jsonb_array_length(public.solar_stock_movements(product))=0;
 perform set_config('request.jwt.claim.sub',manager::text,true);
 status_response:=public.solar_inbound_receipts('accept',r.id,null,r.revision);
 q:=public.solar_inventory('material_report',null,jsonb_build_object('productId',product,'warehouseId',main));
 row_data:=q->'rows'->0;
 assert q->>'currentQty'='19' and jsonb_array_length(q->'rows')=1;
 assert row_data->>'inboundMode'='accepted' and row_data->>'inboundResponsibleName'=row_data->>'executedByName';
 assert (row_data->>'date')::timestamptz=(status_response->'receipt'->>'acceptedAt')::timestamptz;
 -- now() is fixed throughout this rollback. Exercise a receipt reviewed on another day.
 update solar_private.inbound_receipts set accepted_at=now()+interval '1 day' where id=r.id;
 q:=public.solar_inventory('material_report',null,jsonb_build_object('productId',product,'warehouseId',main,
   'from',(now() at time zone 'Asia/Baghdad')::date+1,'to',(now() at time zone 'Asia/Baghdad')::date+1));
 assert jsonb_array_length(q->'rows')=1 and q->'rows'->0->>'inboundMode'='accepted';
 update solar_private.inbound_receipts set accepted_at=(status_response->'receipt'->>'acceptedAt')::timestamptz where id=r.id;
 perform set_config('request.jwt.claim.sub',issuer::text,true);
 transfer:=gen_random_uuid();
 q:=public.solar_inventory('transfer',transfer,jsonb_build_object('fromId',side,'toId',main,'items',jsonb_build_array(jsonb_build_object('productId',product,'qty',2,'revision',(select revision from solar_private.warehouse_stocks where warehouse_id=side and product_id=product)))));
 perform public.solar_inventory('prepare_transfer',gen_random_uuid(),jsonb_build_object('id',transfer,'expectedRevision',0));
 update solar_private.stock_transfers set prepared_at=now()-interval '3 hours' where id=transfer;
 select * into strict r from solar_private.inbound_receipts where source_type='transfer' and source_id=transfer::text;
 assert r.status='pending';
 assert not exists(select from jsonb_array_elements(public.solar_stock_movements(product)) v where v->>'kind'='transfer_in');
 perform set_config('request.jwt.claim.sub',manager::text,true);
 status_response:=public.solar_inbound_receipts('accept',r.id,null,r.revision);
 q:=public.solar_inventory('material_report',null,jsonb_build_object('productId',product,'warehouseId',main));
 select v into strict row_data from jsonb_array_elements(q->'rows') v where v->>'kind'='transfer_in';
 assert (q->>'currentQty')::numeric=21 and row_data->>'inboundMode'='accepted';
 assert (row_data->>'date')::timestamptz=(status_response->'receipt'->>'acceptedAt')::timestamptz;
 assert row_data->>'inboundResponsibleName'=row_data->>'executedByName' and row_data->>'inboundResponsibleName' is not null;
 perform set_config('request.jwt.claim.sub',issuer::text,true);
 select revision into strict invoice from solar_private.stock_transfers where id=transfer;
 perform public.solar_inventory('reverse_transfer',gen_random_uuid(),jsonb_build_object('id',transfer,'expectedRevision',invoice));
 perform set_config('request.jwt.claim.sub',manager::text,true);
 q:=public.solar_inventory('material_report',null,jsonb_build_object('productId',product,'warehouseId',main));
 assert (q->>'currentQty')::numeric=19;
 assert exists(select from jsonb_array_elements(q->'rows') v where v->>'kind'='transfer_in' and v->>'inboundMode'='accepted');
 assert exists(select from jsonb_array_elements(q->'rows') v where v->>'kind'='transfer_return_out' and (v->>'outQty')::numeric=2);
 assert not exists(select from jsonb_array_elements(q->'rows') v where v->>'warehouseId'<>main::text);
end $test$;
rollback;
