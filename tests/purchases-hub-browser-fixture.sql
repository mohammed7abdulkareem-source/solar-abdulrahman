-- Isolated local browser clone solar_activity_customers_4147
\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'solar_v4148_purchase_browser' then raise exception 'isolated only'; end if; end $$;
update profiles set phone='0770'||right(id::text,7) where id::text like '00000000-0000-0000-0000-00000040010%';
update profiles set permissions='{"purchase":true}' where id='00000000-0000-0000-0000-000000400102';
update profiles set permissions='{"purchase":true,"profitUsesWholesalePrice":true,"ownProfit":true}' where id='00000000-0000-0000-0000-000000400103';
insert into suppliers(id,name,account_currency) values
(-414801,'مورد في السوق','IQD'),(-414802,'مؤسسة الكهرباء لتجارة أدوات الطاقة الشمسية واللوازم الزراعية','USD'),(-414803,'مورد مستلزمات البناء','IQD'),(-414804,'ABDULRAHMAN','USD');
update suppliers set admin_only=true where id=-414804;
insert into products(id,code,name,category)values
(-414801,'0481','BMS','مستلزمات'),
(-414802,'0482','HYBRID-6.6KW-3PHASE-V2026-DOUBLE-LONG-FULLMAX','انفيرتر'),
(-414803,'0483','بطارية 16KW','بطارية'),
(-414804,'0484','لوح 610 واط','ألواح'),
(-414805,'0485','انفيرتر ثلاثي الطور','انفيرتر');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000400101',true);
select public.solar_cash_save(gen_random_uuid(),'{"ownerId":"00000000-0000-0000-0000-000000400101","mode":"deposit","currency":"IQD","amount":500000000,"note":"تجربة"}');
select public.solar_cash_save(gen_random_uuid(),'{"ownerId":"00000000-0000-0000-0000-000000400101","mode":"deposit","currency":"USD","rate":1500,"marketRate":1500,"amount":100000,"note":"تجربة"}');
do $$
declare bid jsonb:='{"kind":"purchase","mode":"credit","warehouseId":1,"accountRevision":0,"sourceCurrency":"IQD","cashCurrency":"IQD","marketRate":1500,"expenses":0,"items":[{"id":-414804,"qty":5,"price":120000}]}'; usd jsonb:='{"kind":"purchase","mode":"credit","partyId":-414802,"warehouseId":1,"accountRevision":0,"sourceCurrency":"USD","cashCurrency":"USD","marketRate":1500,"exchangeRate":1500,"expenses":0,"items":[{"id":-414803,"qty":3,"price":1200}]}';r jsonb; i int; sold date:= (now() at time zone 'Asia/Baghdad')::date;
begin
 for i in 1..18 loop
  r:=public.solar_invoice_save(gen_random_uuid(),bid||jsonb_build_object('partyId',-414803,'party',(select name from suppliers where id=-414803),'warehouseId',2,'notes','qa4148-'||i));
  perform set_config('solar.fx_context',jsonb_build_object('accountRevision',0,'marketRate',1500,'cashCurrency','IQD')::text,true);
  update transactions set created_at=(sold-i)::timestamp at time zone 'Asia/Baghdad' where id=(r->>'id')::bigint;
  perform set_config('solar.fx_context','',true);
 end loop;
 r:=public.solar_invoice_save(gen_random_uuid(),usd||jsonb_build_object('partyId',-414804,'party',(select name from suppliers where id=-414804),'warehouseId',2,'notes','private-v4148'));
 r:=public.solar_invoice_save(gen_random_uuid(),usd||jsonb_build_object('party',(select name from suppliers where id=-414802),'notes','qa4148-await'));
 r:=public.solar_invoice_save(gen_random_uuid(),bid||jsonb_build_object('partyId',-414801,'party',(select name from suppliers where id=-414801),'items','[{"id":-414805,"qty":12.5,"price":11000}]'::jsonb,'notes','qa4148-accepted'));
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000400104',true);
 perform public.solar_inbound_receipts('accept',(r->'inboundReceipt'->>'id')::uuid,null,(r->'inboundReceipt'->>'revision')::bigint);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000400101',true);
 r:=public.solar_invoice_save(gen_random_uuid(),usd||jsonb_build_object('mode','cash','party',(select name from suppliers where id=-414802),'directInbound',true,'items','[{"id":-414802,"qty":1500,"price":12.25},{"id":-414803,"qty":3,"price":1200}]'::jsonb,'notes','qa4148-usd'));
 r:=public.solar_invoice_save(gen_random_uuid(),bid||jsonb_build_object('mode','cash','partyId',-414801,'party',(select name from suppliers where id=-414801),'directInbound',true,'items','[{"id":-414801,"qty":1,"price":225000}]'::jsonb,'notes','qa4148-iqd'));
end $$;
commit;
select id,kind,receipt_no,notes,total,source_currency,source_subtotal from transactions order by id desc limit 7;
