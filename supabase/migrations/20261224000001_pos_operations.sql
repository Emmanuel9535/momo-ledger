-- POS operations: suppliers, purchasing, staff roles, shifts and returns.
create table if not exists public.pos_suppliers (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null, phone text, email text, address text, notes text, is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.pos_purchases (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_id uuid references public.pos_suppliers(id) on delete set null, reference text not null, total_pesewas bigint not null check (total_pesewas >= 0), status text not null default 'RECEIVED' check (status in ('DRAFT','RECEIVED','CANCELLED')), purchased_at timestamptz not null default now(), recorded_by uuid not null references auth.users(id), unique (business_id, reference)
);
create table if not exists public.pos_purchase_items (
  id uuid primary key default gen_random_uuid(), purchase_id uuid not null references public.pos_purchases(id) on delete cascade, product_id uuid not null references public.pos_products(id) on delete restrict, quantity numeric(14,3) not null check (quantity > 0), unit_cost_pesewas bigint not null check (unit_cost_pesewas >= 0), line_total_pesewas bigint not null check (line_total_pesewas >= 0)
);
create table if not exists public.pos_staff_roles (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, role text not null check (role in ('ADMIN','MANAGER','CASHIER','STAFF')), active boolean not null default true, created_at timestamptz not null default now(), unique (business_id, user_id)
);
create table if not exists public.pos_shifts (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade, opened_by uuid not null references auth.users(id), closed_by uuid references auth.users(id), opening_cash_pesewas bigint not null default 0 check (opening_cash_pesewas >= 0), expected_cash_pesewas bigint, counted_cash_pesewas bigint, variance_pesewas bigint, status text not null default 'OPEN' check (status in ('OPEN','CLOSED')), opened_at timestamptz not null default now(), closed_at timestamptz
);
create unique index if not exists pos_one_open_shift_per_user on public.pos_shifts(business_id, opened_by) where status = 'OPEN';
create table if not exists public.pos_returns (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade, sale_id uuid references public.pos_sales(id) on delete set null, reference text not null, reason text not null, total_refund_pesewas bigint not null check (total_refund_pesewas >= 0), refund_method text not null check (refund_method in ('CASH','CARD','ELECTRONIC','ORIGINAL')), status text not null default 'COMPLETED' check (status in ('COMPLETED','CANCELLED')), created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), unique (business_id, reference)
);
create table if not exists public.pos_return_items (
  id uuid primary key default gen_random_uuid(), return_id uuid not null references public.pos_returns(id) on delete cascade, product_id uuid references public.pos_products(id) on delete set null, product_name text not null, quantity numeric(14,3) not null check (quantity > 0), refund_pesewas bigint not null check (refund_pesewas >= 0)
);
create table if not exists public.pos_inventory_adjustments (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade, product_id uuid not null references public.pos_products(id) on delete restrict, quantity_delta numeric(14,3) not null, reason text not null, created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);

create index if not exists pos_suppliers_business_idx on public.pos_suppliers(business_id, name);
create index if not exists pos_purchases_business_idx on public.pos_purchases(business_id, purchased_at desc);
create index if not exists pos_returns_business_idx on public.pos_returns(business_id, created_at desc);
create index if not exists pos_shifts_business_idx on public.pos_shifts(business_id, opened_at desc);

alter table public.pos_suppliers enable row level security; alter table public.pos_purchases enable row level security; alter table public.pos_purchase_items enable row level security; alter table public.pos_staff_roles enable row level security; alter table public.pos_shifts enable row level security; alter table public.pos_returns enable row level security; alter table public.pos_return_items enable row level security; alter table public.pos_inventory_adjustments enable row level security;

create policy "POS members read suppliers" on public.pos_suppliers for select using (public.is_business_member(business_id)); create policy "POS members manage suppliers" on public.pos_suppliers for all using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "POS members read purchases" on public.pos_purchases for select using (public.is_business_member(business_id)); create policy "POS members create purchases" on public.pos_purchases for insert with check (public.is_business_member(business_id) and recorded_by = auth.uid());
create policy "POS members read purchase items" on public.pos_purchase_items for select using (exists (select 1 from public.pos_purchases p where p.id = purchase_id and public.is_business_member(p.business_id))); create policy "POS members create purchase items" on public.pos_purchase_items for insert with check (exists (select 1 from public.pos_purchases p where p.id = purchase_id and public.is_business_member(p.business_id)));
create policy "POS members read staff roles" on public.pos_staff_roles for select using (public.is_business_member(business_id)); create policy "POS owners manage staff roles" on public.pos_staff_roles for all using (public.is_business_owner(business_id)) with check (public.is_business_owner(business_id));
create policy "POS members read shifts" on public.pos_shifts for select using (public.is_business_member(business_id)); create policy "POS members create shifts" on public.pos_shifts for insert with check (public.is_business_member(business_id) and opened_by = auth.uid()); create policy "POS members update shifts" on public.pos_shifts for update using (public.is_business_member(business_id));
create policy "POS members read returns" on public.pos_returns for select using (public.is_business_member(business_id)); create policy "POS members create returns" on public.pos_returns for insert with check (public.is_business_member(business_id) and created_by = auth.uid());
create policy "POS members read return items" on public.pos_return_items for select using (exists (select 1 from public.pos_returns r where r.id = return_id and public.is_business_member(r.business_id))); create policy "POS members create return items" on public.pos_return_items for insert with check (exists (select 1 from public.pos_returns r where r.id = return_id and public.is_business_member(r.business_id)));
create policy "POS members read adjustments" on public.pos_inventory_adjustments for select using (public.is_business_member(business_id)); create policy "POS members create adjustments" on public.pos_inventory_adjustments for insert with check (public.is_business_member(business_id) and created_by = auth.uid());

grant select, insert, update, delete on public.pos_suppliers, public.pos_purchases, public.pos_purchase_items, public.pos_staff_roles, public.pos_shifts, public.pos_returns, public.pos_return_items, public.pos_inventory_adjustments to authenticated;
