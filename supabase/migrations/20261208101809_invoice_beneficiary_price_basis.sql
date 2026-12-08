-- Preserve who qualified when a sale was issued and the first price of each
-- line. An approved transfer can adopt this basis without rewriting the sale.
create table solar_private.invoice_transfer_price_basis(
 invoice_id bigint primary key references public.transactions(id) on delete cascade,
 eligible_users uuid[] not null,
 prices jsonb not null default '{}' check(jsonb_typeof(prices)='object')
);
alter table solar_private.invoice_transfer_price_basis enable row level security;
revoke all on solar_private.invoice_transfer_price_basis from public,anon,authenticated,service_role;
alter table solar_private.invoice_profit_owners add column uses_transfer_prices boolean not null default false;
alter table solar_private.profit_handoff_requests add column source_amount numeric;

-- Reconstruct selection only from recorded settings at the original save. Receipt dates
-- may be backdated. An archived edit can refresh a quote, so its latest price is not
-- evidence of the price in effect when a material first appeared.
with grant_changes as materialized (
 select (s->>'id')::uuid user_id,f.created_at,(s->>'enabled')::boolean enabled
 from solar_private.finance_requests f cross join lateral jsonb_array_elements(
    case when jsonb_typeof(f.response->'after')='array' then f.response->'after' else '[]'::jsonb end) s
 where f.action='personal_price_users'
 union all
 select r.target_id,r.created_at,coalesce(r.action<>'remove' and
    (r.response#>>'{user,active}')::boolean and not (r.response#>>'{user,is_admin}')::boolean
    and r.response#>>'{user,user_type}' not in ('installer','warehouse')
    and (r.response#>'{user,permissions}') @> '{"profitUsesWholesalePrice":true}',false)
 from solar_private.staff_admin_requests r where r.action in ('finalize','save_details','remove')
), saves as materialized (
 select t.id,t.kind,r.created_at,r.payload,
     nullif(r.payload->>'invoiceId','') is null and nullif(r.payload->>'id','') is null as is_creation
 from solar_private.invoice_requests r join public.transactions t on r.result->>'id'=t.id::text and r.payload->>'kind'=t.kind
 where t.kind in ('system','sale') and not exists(
    select from solar_private.personal_price_receipts s where s.invoice_id=t.id)
), issued as (
 select id,kind,min(created_at) issued_at from saves where is_creation group by id,kind
), eligibility as materialized (
 select i.id,i.kind,i.issued_at,array(
    select c.user_id from (
       select distinct on (user_id) user_id,bool_and(enabled) enabled,created_at
       from grant_changes where created_at<=i.issued_at group by user_id,created_at
       order by user_id,created_at desc
    ) c where c.enabled order by c.user_id
 ) as eligible_users from issued i
), first_item_use as materialized (
 select s.id,p.item->>'id' product_key,min(s.created_at) first_use
 from saves s cross join lateral jsonb_array_elements(
    case when jsonb_typeof(s.payload->'items')='array' then s.payload->'items' else '[]'::jsonb end) p(item)
 group by s.id,p.item->>'id'
), material_ids as (
 -- Keep the first decision for temporarily removed materials as well.
 select x.id,x.product_key::bigint product_id from first_item_use x where case when x.product_key ~ '^-?[0-9]{1,19}$' then x.product_key::numeric end
    between -9223372036854775808::numeric and 9223372036854775807::numeric
 union
 select l.transaction_id,l.product_id from public.transaction_items l
 join eligibility e on e.id=l.transaction_id where l.product_id is not null
), lines as materialized (
 select e.id,e.kind,l.product_id,l.product_id::text product_key,u.first_use
 from eligibility e join material_ids l on l.id=e.id
 left join first_item_use u on u.id=e.id and u.product_key=l.product_id::text
 where cardinality(e.eligible_users)>0
), historical as (
 select l.id,l.product_key,l.first_use,previous.at as previous_at,following.at as following_at,
    case when previous.at is not null then previous.val else following.val end audited,
    case when l.kind='sale' then (
       select p from solar_private.wholesale_invoice_pricing w
       cross join lateral jsonb_array_elements(w.prices_snapshot) p
       where w.invoice_id=l.id and w.accepted_at=l.first_use and p->>'productId'=l.product_key limit 1
    ) when not exists(select from saves s where s.id=l.id and s.created_at>l.first_use) then (
       select jsonb_build_object('floorSource',q.prices->l.product_key->'source',
          'effectiveMinPrice',q.prices->l.product_key->'price')
       from solar_private.system_receipt_material_prices q where q.invoice_id=l.id and q.prices ? l.product_key
    ) end as recorded_quote
 from lines l
 left join lateral (
    select a.created_at as at,a.after_value as val from solar_private.wholesale_pricing_audit a
    where a.action='product' and a.product_id=l.product_id and a.created_at<=l.first_use
    order by a.created_at desc,a.id desc limit 1
 ) previous on true
 left join lateral (
    select a.created_at as at,a.before_value as val from solar_private.wholesale_pricing_audit a
    where previous.at is null and a.action='product' and a.product_id=l.product_id and a.created_at>l.first_use
    order by a.created_at,a.id limit 1
 ) following on true
), prices as (
 select id,jsonb_object_agg(product_key,case
    when first_use is null then '"unknown"'::jsonb
    when audited->>'enabled'='false' or (following_at is not null and audited is null) then 'null'::jsonb
    when audited->>'enabled'='true' and jsonb_typeof(coalesce(audited->'minPrice',audited->'minimum_price'))='number'
       then case when coalesce(audited->>'minPrice',audited->>'minimum_price')::numeric>0
         then coalesce(audited->'minPrice',audited->'minimum_price') else 'null'::jsonb end
    when recorded_quote->>'floorSource'='cost' or recorded_quote->>'enabled'='false' then 'null'::jsonb
    when recorded_quote->>'floorSource'='configured' and jsonb_typeof(recorded_quote->'effectiveMinPrice')='number'
      and (recorded_quote->>'effectiveMinPrice')::numeric>0 then recorded_quote->'effectiveMinPrice'
    when recorded_quote->>'enabled'='true' and jsonb_typeof(recorded_quote->'minPrice')='number'
      and (recorded_quote->>'minPrice')::numeric>0 then recorded_quote->'minPrice'
    else '"unknown"'::jsonb end) as prices
 from historical group by id
)
insert into solar_private.invoice_transfer_price_basis(invoice_id,eligible_users,prices)
 select e.id,e.eligible_users,coalesce(p.prices,'{}'::jsonb)
 from eligibility e left join prices p on p.id=e.id where cardinality(e.eligible_users)>0
 on conflict (invoice_id) do nothing;

create function solar_private.capture_transfer_price_eligibility() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not solar_private.personal_price_enabled(coalesce(new.created_by,new.cashbox_user_id)) then
  insert into solar_private.invoice_transfer_price_basis(invoice_id,eligible_users)
   select new.id,array_agg(p.id order by p.id) from public.profiles p
   where p.active and not p.is_admin and p.user_type not in ('warehouse','installer')
     and p.permissions @> '{"profitUsesWholesalePrice":true}' having count(*)>0;
 end if;
 return null;
end $$;
create trigger capture_transfer_price_eligibility after insert on public.transactions
 for each row when (new.kind in ('sale','system')) execute function solar_private.capture_transfer_price_eligibility();

create function solar_private.capture_transfer_item_price() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update solar_private.invoice_transfer_price_basis b
 set prices=b.prices||jsonb_build_object(new.product_id::text,solar_private.personal_product_price(new.product_id))
 where b.invoice_id=new.transaction_id and not b.prices ? new.product_id::text;
 return null;
end $$;
create trigger capture_transfer_item_price after insert or update of transaction_id,product_id on public.transaction_items
 for each row when (new.product_id is not null) execute function solar_private.capture_transfer_item_price();

-- Already-personal receipts continue to use their original per-line decisions
-- on every subsequent transfer, even if the new owner has a different policy.
create function solar_private.assigned_material_prices(receipt_id bigint, recipient uuid default null)
returns jsonb language sql stable set search_path='' as $$
 select b.prices from solar_private.invoice_transfer_price_basis b
 where b.invoice_id=receipt_id and (recipient=any(b.eligible_users) or exists(
   select from solar_private.invoice_profit_owners a where a.invoice_id=b.invoice_id and a.uses_transfer_prices))
$$;
create function solar_private.material_cost_from_prices(receipt_id bigint, prices jsonb)
returns numeric language plpgsql stable set search_path='' as $$
declare amount numeric; complete boolean;
begin
 select round(sum(i.qty*case when jsonb_typeof(prices->i.product_id::text)='number'
    then (prices->>i.product_id::text)::numeric else i.cost end),2),
   bool_and(coalesce(jsonb_typeof(prices->i.product_id::text) in ('number','null'),false))
 into amount,complete from public.transaction_items i where i.transaction_id=receipt_id;
 if complete is distinct from true or amount is null then
  raise exception 'تعذّر التحقق من سعر المواد المقرّر وقت إصدار هذا الوصل.' using errcode='PT409';
 end if;
 return amount;
end $$;

-- Keep the existing accounting formula, including invoice/installation
-- expenses, FX decisions, editable historical costs and seller snapshots.
create function solar_private.profit_for_beneficiary(t public.transactions, recipient uuid)
returns numeric language plpgsql stable set search_path='' as $$
declare prices jsonb; real_material_cost numeric;
begin
 prices:=solar_private.assigned_material_prices(t.id,recipient);
 if prices is null then return solar_private.receipt_profit_on_basis(t,true);end if;
 if t.kind='system' or t.fx_pricing then real_material_cost:=coalesce(t.cost,0);
 else select coalesce(sum(i.qty*i.cost),0) into real_material_cost from public.transaction_items i where i.transaction_id=t.id;
 end if;
 return solar_private.receipt_profit_on_basis(t,false)+real_material_cost
         -solar_private.material_cost_from_prices(t.id,prices);
end $$;
create function solar_private.ledger_receipt_profit(t public.transactions, personal boolean)
returns numeric language sql stable set search_path='' as $$
 select case when personal then solar_private.profit_for_beneficiary(t,null)
        else solar_private.receipt_profit_on_basis(t,false) end
$$;
-- The amount is attached to the beneficiary, leaving the original receipt and
-- inventory/cash document projections on their issuance basis.
create function solar_private.record_beneficiary_price_basis() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.uses_transfer_prices:=solar_private.assigned_material_prices(new.invoice_id,new.owner_id) is not null;
 return new;
end $$;
create trigger record_beneficiary_price_basis before insert or update of owner_id on solar_private.invoice_profit_owners
 for each row execute function solar_private.record_beneficiary_price_basis();

-- The personal report's breakdown uses the same material cost as its ledger.
-- Original invoice documents and company reporting keep their own basis.
create function solar_private.profit_material_cost(receipt_id bigint,actual_total numeric) returns numeric
language sql stable set search_path='' as $$
 select case when b.prices is null then solar_private.personal_material_cost(receipt_id,actual_total)
        else solar_private.material_cost_from_prices(receipt_id,b.prices) end
 from (select solar_private.assigned_material_prices(receipt_id) as prices)b
$$;
create function solar_private.profit_uses_material_prices(receipt_id bigint) returns boolean
language sql stable set search_path='' as $$
 select solar_private.personal_receipt_priced(receipt_id) or solar_private.assigned_material_prices(receipt_id) is not null
$$;
create function solar_private.profit_line_has_price(receipt_id bigint,product_id bigint) returns boolean
language sql stable set search_path='' as $$
 select solar_private.personal_line_has_price(receipt_id,product_id) or
   coalesce(jsonb_typeof(solar_private.assigned_material_prices(receipt_id)->product_id::text)='number',false)
$$;
create function solar_private.profit_line_cost(receipt_id bigint,product_id bigint,actual_cost numeric) returns numeric
language sql stable set search_path='' as $$
 select case when jsonb_typeof(p)='number' then (p#>>'{}')::numeric
   else solar_private.personal_line_cost(receipt_id,product_id,actual_cost) end
 from (select solar_private.assigned_material_prices(receipt_id)->product_id::text as p)line
$$;
create function solar_private.profit_has_hidden_cost(receipt_id bigint,viewer uuid) returns boolean
language sql stable set search_path='' as $$
 select solar_private.personal_price_enabled(viewer) and (not solar_private.profit_uses_material_prices(receipt_id) or exists(
   select from public.transaction_items i where i.transaction_id=receipt_id and not solar_private.profit_line_has_price(receipt_id,i.product_id)))
$$;

do $report$
declare src text;
begin
 src:=pg_get_functiondef('solar_private.profit_rows_on_basis(uuid,boolean)'::regprocedure);
 if strpos(src,'solar_private.receipt_profit_on_basis(t,personal)')=0 then raise exception 'Review profit ledger sources';end if;
 execute replace(src,'solar_private.receipt_profit_on_basis(t,personal)','solar_private.ledger_receipt_profit(t,personal)');
 src:=pg_get_functiondef('solar_private.retained_profit_on_basis(uuid,boolean)'::regprocedure);
 if strpos(src,'solar_private.receipt_profit_on_basis(t,personal)')=0 then raise exception 'Review retained profits';end if;
 execute replace(src,'solar_private.receipt_profit_on_basis(t,personal)','solar_private.ledger_receipt_profit(t,personal)');
 src:=pg_get_functiondef('solar_private.profit_balance(jsonb)'::regprocedure);
 if strpos(src,'solar_private.personal_material_cost(t.id,t.cost)')=0 then raise exception 'Review profit balance comparison';end if;
 src:=replace(src,'solar_private.personal_material_cost(t.id,t.cost)','solar_private.profit_material_cost(t.id,t.cost)');
 execute replace(src,'solar_private.personal_receipt_priced(t.id)','solar_private.profit_uses_material_prices(t.id)');
 src:=pg_get_functiondef('solar_private.profit_detail_on_basis(text,uuid,boolean)'::regprocedure);
 if strpos(src,'solar_private.personal_line_cost(')=0 or strpos(src,'solar_private.receipt_has_hidden_cost(')=0 then
  raise exception 'Review personal report detail before updating material basis';end if;
 src:=replace(src,'solar_private.personal_material_cost(','solar_private.profit_material_cost(');
 src:=replace(src,'solar_private.personal_receipt_priced(','solar_private.profit_uses_material_prices(');
 src:=replace(src,'solar_private.personal_line_cost(','solar_private.profit_line_cost(');
 src:=replace(src,'solar_private.personal_line_has_price(','solar_private.profit_line_has_price(');
 execute replace(src,'solar_private.receipt_has_hidden_cost(','solar_private.profit_has_hidden_cost(');
 -- For a reopened system whose receipt custody and profit are both delegated,
 -- the responsible user's provisional details follow their posted price basis.
 src:=pg_get_functiondef('solar_private.pending_systems(uuid,date,date)'::regprocedure);
 if strpos(src,'solar_private.personal_material_cost(t.id,t.cost)')=0 then raise exception 'Review delegated system projections';end if;
 src:=replace(src,'solar_private.personal_material_cost(t.id,t.cost)','solar_private.profit_material_cost(t.id,t.cost)');
 src:=replace(src,'solar_private.personal_receipt_priced(t.id)','solar_private.profit_uses_material_prices(t.id)');
 execute replace(src,'solar_private.receipt_has_hidden_cost(t.id,p.id)','solar_private.profit_has_hidden_cost(t.id,p.id)');
end $report$;

-- Targeted picker quotes run only for a receipt already visible to its current
-- profit owner and an eligible recipient. Eligibility/withdrawal guards still
-- use the amount which will actually leave the sender's ledger.
do $consent$
declare def text;
begin
 def:=pg_get_functiondef('solar_private.profit_handoff_picker(uuid,jsonb)'::regprocedure);
 if strpos(def,'''amount'',amount,''receiptRestricted''')=0 then raise exception 'Review system picker projection';end if;
 def:=replace(def,'solar_private.receipt_profit_on_basis(t,true)','solar_private.profit_for_beneficiary(t,null)');
 execute replace(def,'''amount'',amount,''receiptRestricted''',$new$'amount',case when payload ? 'recipientId'
   then round(solar_private.profit_for_beneficiary(invoice,(payload->>'recipientId')::uuid),2) else amount end,'receiptRestricted'$new$);
 def:=pg_get_functiondef('solar_private.profit_handoff(text,uuid,jsonb)'::regprocedure);
 if strpos(def,'return solar_private.profit_handoff_picker(actor.id,payload);')=0 then raise exception 'Review transfer dispatch';end if;
 execute replace(def,'return solar_private.profit_handoff_picker(actor.id,payload);',$new$
  if payload ? 'recipientId' then
   if not (payload ? 'invoiceId') or not exists(select from public.profiles target
    where target.id=(payload->>'recipientId')::uuid and target.id<>actor.id and solar_private.profit_handoff_actor_enabled(target)) then
    raise exception 'اختر المنظومة والمستخدم المستلم.' using errcode='22023';
   end if;
   return solar_private.profit_handoff_picker(actor.id,payload)||jsonb_build_object('recipientId',(payload->>'recipientId')::uuid);
  end if;
  return solar_private.profit_handoff_picker(actor.id,payload);$new$);
 def:=pg_get_functiondef('solar_private.profit_handoff_write(text,uuid,jsonb)'::regprocedure);
 if strpos(def,'if (payload->>''amount'')::numeric is distinct from current_amount then')=0
  or strpos(def,'or rev<>offer.owner_revision or current_amount is distinct from offer.amount')=0 then raise exception 'Review consent writer';end if;
 def:=replace(def,'solar_private.receipt_profit_on_basis(inv,true)','solar_private.profit_for_beneficiary(inv,null)');
 def:=replace(def,'current_amount numeric;','current_amount numeric; offered_amount numeric;');
 def:=replace(def,'if (payload->>''amount'')::numeric is distinct from current_amount then',$new$
  offered_amount:=round(solar_private.profit_for_beneficiary(inv,target_id),2);
  if (payload->>'amount')::numeric is distinct from offered_amount then$new$);
 def:=replace(def,'recipient_id,amount,owner_revision,note)','recipient_id,source_amount,amount,owner_revision,note)');
 def:=replace(def,'actor.id,target_id,current_amount,rev','actor.id,target_id,current_amount,offered_amount,rev');
 def:=replace(def,'if not solar_private.profit_handoff_actor_enabled(sender)',$new$
    begin
     offered_amount:=round(solar_private.profit_for_beneficiary(inv,offer.recipient_id),2);
    exception when sqlstate 'PT409' then
     -- A legacy offer whose historical price cannot be verified must expire.
     offered_amount:=null;
    end;
    if not solar_private.profit_handoff_actor_enabled(sender)$new$);
 def:=replace(def,'or rev<>offer.owner_revision or current_amount is distinct from offer.amount',$new$or rev<>offer.owner_revision or current_amount is distinct from coalesce(offer.source_amount,offer.amount)
      or offered_amount is distinct from offer.amount$new$);
 execute def;
end $consent$;

do $admin$
declare def text:=pg_get_functiondef('solar_private.profit_transfer(text,uuid,jsonb)'::regprocedure);
begin
 if strpos(def,'amount:=(item->>''value'')::numeric;total:=total+amount;')=0 or strpos(def,'sum((x->>''profit'')::numeric) value')=0
 then raise exception 'Review administrator transfer preview and withdrawal guard';end if;
 def:=replace(def,'amount:=(item->>''value'')::numeric;total:=total+amount;',
   'amount:=round(solar_private.profit_for_beneficiary(inv,target.id),2);total:=total+amount;');
 def:=replace(def,'''profit'',amount,''revision'',rev','''sourceProfit'',(item->>''value'')::numeric,''profit'',amount,''revision'',rev');
 execute replace(def,'sum((x->>''profit'')::numeric) value','sum((x->>''sourceProfit'')::numeric) value');
end $admin$;

revoke all on function solar_private.capture_transfer_price_eligibility(),solar_private.capture_transfer_item_price(),
 solar_private.assigned_material_prices(bigint,uuid),solar_private.material_cost_from_prices(bigint,jsonb),
 solar_private.ledger_receipt_profit(public.transactions,boolean),solar_private.profit_for_beneficiary(public.transactions,uuid),
 solar_private.record_beneficiary_price_basis(),solar_private.profit_uses_material_prices(bigint),
 solar_private.profit_material_cost(bigint,numeric),solar_private.profit_line_has_price(bigint,bigint),
 solar_private.profit_line_cost(bigint,bigint,numeric),solar_private.profit_has_hidden_cost(bigint,uuid)
 from public,anon,authenticated,service_role;

do $reset$
declare src text;
begin
 src:=pg_get_functiondef('solar_private.reset_snapshot()'::regprocedure);
 if strpos(src,'''solar_private.personal_price_receipts''')=0 then raise exception 'Review reset backup';end if;
 execute replace(src,'''solar_private.personal_price_receipts''','''solar_private.invoice_transfer_price_basis'',''solar_private.personal_price_receipts''');
 src:=pg_get_functiondef('solar_private.lock_reset_tables()'::regprocedure);
 if strpos(src,'solar_private.personal_price_receipts,')=0 then raise exception 'Review reset locks';end if;
 execute replace(src,'solar_private.personal_price_receipts,','solar_private.invoice_transfer_price_basis,solar_private.personal_price_receipts,');
end $reset$;
notify pgrst,'reload schema';
