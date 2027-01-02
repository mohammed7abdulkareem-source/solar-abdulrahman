-- Keep RLS in charge of both the recent IDs and the exact count. The
-- covering order matters when one job publishes several alerts at once.
create index if not exists solar_notifications_recent
 on public.solar_notifications (user_id, created_at desc, id desc);
create index if not exists solar_notifications_unread
 on public.solar_notifications (user_id) where read_at is null;

create or replace function public.solar_notification_badge()
returns jsonb
language sql stable security invoker set search_path = ''
as $$
 select jsonb_build_object(
  'viewer', (select auth.uid()),
  'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'read_at', n.read_at)
                     order by n.created_at desc, n.id desc)
    from (
     select id, read_at, created_at
     from public.solar_notifications
     where user_id = (select auth.uid())
     order by created_at desc, id desc limit 30
    ) n
   ), '[]'::jsonb),
  'unread', (select count(*) from public.solar_notifications
              where user_id = (select auth.uid()) and read_at is null)
 )
$$;
revoke all on function public.solar_notification_badge() from public, anon, authenticated;
grant execute on function public.solar_notification_badge() to authenticated;

-- Pick exactly the location the existing selector would choose. Delegate
-- permissions, costs, tier prices and available quantities to solar_inventory.
-- An empty list must never fall through to a combined stock read.
create or replace function public.solar_invoice_stock(invoice_kind text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
 args jsonb;
 inventory jsonb;
 chosen bigint;
begin
 if invoice_kind is null or invoice_kind not in ('sale', 'system', 'purchase') then
  raise exception 'نوع الفاتورة غير صالح.' using errcode = '22023';
 end if;
 if not exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.active and p.user_type not in ('warehouse','installer')
   and (p.is_admin or solar_private.receipt_feature(p.permissions, invoice_kind, true))
 ) then
  raise exception 'لا تملك صلاحية إنشاء هذه الفاتورة.' using errcode = '42501';
 end if;
 args := jsonb_build_object('invoiceKind', invoice_kind);
 inventory := public.solar_inventory('context', null, args);
 select (w->>'id')::bigint into chosen
 from jsonb_array_elements(inventory->'warehouses') with ordinality as allowed(w, position)
 where (w->>'active')::boolean order by position limit 1;
 if chosen is null then
  return inventory || jsonb_build_object('products', '[]'::jsonb, 'selectedWarehouseId', null);
 end if;
 inventory := public.solar_inventory('stock', null, args || jsonb_build_object('warehouseId', chosen));
 if not exists (
  select 1 from jsonb_array_elements(inventory->'warehouses') w
  where (w->>'id')::bigint = chosen and (w->>'active')::boolean
 ) then
  raise exception 'تغيّرت المخازن المتاحة. أعد المحاولة.' using errcode = 'PT409';
 end if;
 return inventory || jsonb_build_object('selectedWarehouseId', chosen);
end;
$$;
revoke all on function public.solar_invoice_stock(text) from public, anon, authenticated;
grant execute on function public.solar_invoice_stock(text) to authenticated;
