-- POS controls: atomic purchasing, sale stock deductions, and role-aware permissions.
create or replace function public.pos_has_permission(p_business_id uuid, p_permission text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_role text;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then return false; end if;
  if public.is_business_owner(p_business_id) then return true; end if;
  select role into v_role from public.pos_staff_roles where business_id = p_business_id and user_id = auth.uid() and active = true;
  return case p_permission
    when 'checkout' then v_role in ('ADMIN','MANAGER','CASHIER')
    when 'inventory_write' then v_role in ('ADMIN','MANAGER')
    when 'purchasing' then v_role in ('ADMIN','MANAGER')
    when 'returns' then v_role in ('ADMIN','MANAGER','CASHIER')
    when 'shifts' then v_role in ('ADMIN','MANAGER','CASHIER')
    when 'staff_admin' then v_role = 'ADMIN'
    else false
  end;
end;
$$;

create or replace function public.pos_receive_purchase(
  p_business_id uuid,
  p_supplier_id uuid,
  p_reference text,
  p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_item jsonb;
  v_product public.pos_products%rowtype;
  v_qty numeric;
  v_cost bigint;
  v_total bigint := 0;
begin
  if not public.pos_has_permission(p_business_id, 'purchasing') then raise exception 'You do not have permission to receive purchases'; end if;
  if trim(coalesce(p_reference, '')) = '' or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Purchase reference and at least one item are required'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.pos_suppliers where id = p_supplier_id and business_id = p_business_id and is_active) then raise exception 'Supplier does not belong to this business'; end if;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::numeric;
    v_cost := (v_item->>'unit_cost_pesewas')::bigint;
    select * into v_product from public.pos_products where id = (v_item->>'product_id')::uuid and business_id = p_business_id and is_active for update;
    if not found or v_product.is_service then raise exception 'Invalid inventory product'; end if;
    if v_qty <= 0 or v_cost < 0 then raise exception 'Invalid purchase quantity or cost'; end if;
    v_total := v_total + round(v_qty * v_cost);
  end loop;
  insert into public.pos_purchases(business_id, supplier_id, reference, total_pesewas, recorded_by)
  values (p_business_id, p_supplier_id, trim(p_reference), v_total, auth.uid()) returning id into v_purchase_id;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::numeric; v_cost := (v_item->>'unit_cost_pesewas')::bigint;
    insert into public.pos_purchase_items(purchase_id, product_id, quantity, unit_cost_pesewas, line_total_pesewas)
    values (v_purchase_id, (v_item->>'product_id')::uuid, v_qty, v_cost, round(v_qty * v_cost));
    update public.pos_products set stock_quantity = stock_quantity + v_qty, cost_price_pesewas = v_cost, updated_at = now()
    where id = (v_item->>'product_id')::uuid and business_id = p_business_id;
    insert into public.pos_stock_movements(business_id, product_id, quantity_delta, reason, reference_id, note, recorded_by)
    values (p_business_id, (v_item->>'product_id')::uuid, v_qty, 'PURCHASE', v_purchase_id, 'Received supplier purchase', auth.uid());
  end loop;
  return v_purchase_id;
exception when unique_violation then raise exception 'Purchase reference already exists';
end;
$$;

create or replace function public.pos_record_sale(p_business_id uuid, p_sale jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_id uuid := (p_sale->>'id')::uuid;
  v_item jsonb;
  v_product public.pos_products%rowtype;
  v_qty numeric;
  v_existing uuid;
begin
  if not public.pos_has_permission(p_business_id, 'checkout') then raise exception 'You do not have permission to complete sales'; end if;
  select id into v_existing from public.pos_sales where business_id = p_business_id and client_transaction_id = p_sale->>'id';
  if v_existing is not null then return v_existing; end if;
  for v_item in select value from jsonb_array_elements(p_sale->'items')
  loop
    v_qty := (v_item->>'quantity')::numeric;
    select * into v_product from public.pos_products where id = (v_item->>'id')::uuid and business_id = p_business_id and is_active for update;
    if not found then raise exception 'Product is no longer available'; end if;
    if not v_product.is_service and v_product.stock_quantity < v_qty then raise exception 'Insufficient stock for %', v_product.name; end if;
  end loop;
  insert into public.pos_sales(id, business_id, receipt_number, subtotal_pesewas, discount_pesewas, tax_pesewas, total_pesewas, payment_method, payment_details, client_transaction_id, recorded_by)
  values (v_sale_id, p_business_id, p_sale->>'receiptNumber', (p_sale->>'subtotalPesewas')::bigint, (p_sale->>'discountPesewas')::bigint, (p_sale->>'taxPesewas')::bigint, (p_sale->>'totalPesewas')::bigint, p_sale->>'paymentMethod', coalesce(p_sale->'paymentDetails','{}'::jsonb), p_sale->>'id', auth.uid());
  for v_item in select value from jsonb_array_elements(p_sale->'items')
  loop
    v_qty := (v_item->>'quantity')::numeric;
    insert into public.pos_sale_items(sale_id, product_id, product_name, sku, quantity, unit_price_pesewas, discount_pesewas, tax_pesewas, line_total_pesewas)
    values (v_sale_id, (v_item->>'id')::uuid, v_item->>'name', nullif(v_item->>'sku',''), v_qty, (v_item->>'unitPricePesewas')::bigint, 0, 0, ((v_item->>'unitPricePesewas')::bigint * v_qty));
    update public.pos_products set stock_quantity = stock_quantity - v_qty, updated_at = now()
    where id = (v_item->>'id')::uuid and business_id = p_business_id and not is_service;
    insert into public.pos_stock_movements(business_id, product_id, quantity_delta, reason, reference_id, note, recorded_by)
    select p_business_id, (v_item->>'id')::uuid, -v_qty, 'SALE', v_sale_id, 'POS sale', auth.uid()
    where not v_product.is_service;
  end loop;
  return v_sale_id;
end;
$$;

grant execute on function public.pos_has_permission(uuid,text), public.pos_receive_purchase(uuid,uuid,text,jsonb), public.pos_record_sale(uuid,jsonb) to authenticated;

-- Replace broad member-write policies with role-aware policies for operational tables.
drop policy if exists "POS members manage suppliers" on public.pos_suppliers;
create policy "POS authorized manage suppliers" on public.pos_suppliers for all using (public.pos_has_permission(business_id, 'purchasing')) with check (public.pos_has_permission(business_id, 'purchasing'));
drop policy if exists "POS members create purchases" on public.pos_purchases;
create policy "POS authorized create purchases" on public.pos_purchases for insert with check (public.pos_has_permission(business_id, 'purchasing') and recorded_by = auth.uid());
drop policy if exists "POS members create purchase items" on public.pos_purchase_items;
create policy "POS authorized create purchase items" on public.pos_purchase_items for insert with check (exists (select 1 from public.pos_purchases p where p.id = purchase_id and public.pos_has_permission(p.business_id, 'purchasing')));
drop policy if exists "POS members create adjustments" on public.pos_inventory_adjustments;
create policy "POS authorized create adjustments" on public.pos_inventory_adjustments for insert with check (public.pos_has_permission(business_id, 'inventory_write') and created_by = auth.uid());
drop policy if exists "POS members manage products" on public.pos_products;
create policy "POS authorized manage products" on public.pos_products for all using (public.pos_has_permission(business_id, 'inventory_write')) with check (public.pos_has_permission(business_id, 'inventory_write'));
drop policy if exists "POS members create sales" on public.pos_sales;
create policy "POS authorized create sales" on public.pos_sales for insert with check (public.pos_has_permission(business_id, 'checkout') and recorded_by = auth.uid());
drop policy if exists "POS members create sale items" on public.pos_sale_items;
create policy "POS authorized create sale items" on public.pos_sale_items for insert with check (exists (select 1 from public.pos_sales s where s.id = sale_id and public.pos_has_permission(s.business_id, 'checkout')));
drop policy if exists "POS members create shifts" on public.pos_shifts;
create policy "POS authorized create shifts" on public.pos_shifts for insert with check (public.pos_has_permission(business_id, 'shifts') and opened_by = auth.uid());
drop policy if exists "POS members update shifts" on public.pos_shifts;
create policy "POS authorized update shifts" on public.pos_shifts for update using (public.pos_has_permission(business_id, 'shifts'));
drop policy if exists "POS members create returns" on public.pos_returns;
create policy "POS authorized create returns" on public.pos_returns for insert with check (public.pos_has_permission(business_id, 'returns') and created_by = auth.uid());
drop policy if exists "POS members create return items" on public.pos_return_items;
create policy "POS authorized create return items" on public.pos_return_items for insert with check (exists (select 1 from public.pos_returns r where r.id = return_id and public.pos_has_permission(r.business_id, 'returns')));
