-- POS foundation: additive migration. Existing MoMo Ledger tables are intentionally preserved.
create extension if not exists pgcrypto;

create table if not exists public.pos_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  parent_id uuid references public.pos_categories(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (business_id, name)
);

create table if not exists public.pos_products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.pos_categories(id) on delete set null,
  name text not null,
  description text,
  sku text,
  barcode text,
  unit_price_pesewas bigint not null default 0 check (unit_price_pesewas >= 0),
  cost_price_pesewas bigint not null default 0 check (cost_price_pesewas >= 0),
  stock_quantity numeric(14,3) not null default 0,
  low_stock_threshold numeric(14,3) not null default 0,
  is_service boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, sku),
  unique (business_id, barcode)
);

create table if not exists public.pos_customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  full_name text not null,
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.pos_sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.pos_customers(id) on delete set null,
  receipt_number text not null,
  subtotal_pesewas bigint not null check (subtotal_pesewas >= 0),
  discount_pesewas bigint not null default 0 check (discount_pesewas >= 0),
  tax_pesewas bigint not null default 0 check (tax_pesewas >= 0),
  total_pesewas bigint not null check (total_pesewas >= 0),
  payment_method text not null check (payment_method in ('CASH','CARD','ELECTRONIC','SPLIT')),
  payment_details jsonb not null default '{}'::jsonb,
  status text not null default 'COMPLETED' check (status in ('COMPLETED','REFUNDED','CANCELLED')),
  client_transaction_id text not null,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (business_id, client_transaction_id),
  unique (business_id, receipt_number)
);

create table if not exists public.pos_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.pos_sales(id) on delete cascade,
  product_id uuid references public.pos_products(id) on delete set null,
  product_name text not null,
  sku text,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price_pesewas bigint not null check (unit_price_pesewas >= 0),
  discount_pesewas bigint not null default 0 check (discount_pesewas >= 0),
  tax_pesewas bigint not null default 0 check (tax_pesewas >= 0),
  line_total_pesewas bigint not null check (line_total_pesewas >= 0)
);

create table if not exists public.pos_stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.pos_products(id) on delete restrict,
  quantity_delta numeric(14,3) not null,
  reason text not null check (reason in ('PURCHASE','SALE','RETURN','ADJUSTMENT','DAMAGE','OPENING')),
  reference_id uuid,
  note text,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists pos_products_business_active_idx on public.pos_products(business_id, is_active, name);
create index if not exists pos_products_barcode_idx on public.pos_products(business_id, barcode);
create index if not exists pos_sales_business_created_idx on public.pos_sales(business_id, created_at desc);
create index if not exists pos_stock_movements_product_idx on public.pos_stock_movements(business_id, product_id, created_at desc);

alter table public.pos_categories enable row level security;
alter table public.pos_products enable row level security;
alter table public.pos_customers enable row level security;
alter table public.pos_sales enable row level security;
alter table public.pos_sale_items enable row level security;
alter table public.pos_stock_movements enable row level security;

drop policy if exists "POS members read categories" on public.pos_categories;
create policy "POS members read categories" on public.pos_categories for select using (public.is_business_member(business_id));
drop policy if exists "POS owners manage categories" on public.pos_categories;
create policy "POS owners manage categories" on public.pos_categories for all using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

drop policy if exists "POS members read products" on public.pos_products;
create policy "POS members read products" on public.pos_products for select using (public.is_business_member(business_id));
drop policy if exists "POS members manage products" on public.pos_products;
create policy "POS members manage products" on public.pos_products for all using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

drop policy if exists "POS members read customers" on public.pos_customers;
create policy "POS members read customers" on public.pos_customers for select using (public.is_business_member(business_id));
drop policy if exists "POS members manage customers" on public.pos_customers;
create policy "POS members manage customers" on public.pos_customers for all using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

drop policy if exists "POS members read sales" on public.pos_sales;
create policy "POS members read sales" on public.pos_sales for select using (public.is_business_member(business_id));
drop policy if exists "POS members create sales" on public.pos_sales;
create policy "POS members create sales" on public.pos_sales for insert with check (public.is_business_member(business_id) and recorded_by = auth.uid());
drop policy if exists "POS owners update sales" on public.pos_sales;
create policy "POS owners update sales" on public.pos_sales for update using (public.is_business_owner(business_id)) with check (public.is_business_owner(business_id));

create policy "POS members read sale items" on public.pos_sale_items for select using (exists (select 1 from public.pos_sales s where s.id = sale_id and public.is_business_member(s.business_id)));
create policy "POS members create sale items" on public.pos_sale_items for insert with check (exists (select 1 from public.pos_sales s where s.id = sale_id and public.is_business_member(s.business_id)));

create policy "POS members read stock movements" on public.pos_stock_movements for select using (public.is_business_member(business_id));
create policy "POS members create stock movements" on public.pos_stock_movements for insert with check (public.is_business_member(business_id) and recorded_by = auth.uid());

grant select, insert, update, delete on public.pos_categories, public.pos_products, public.pos_customers, public.pos_sales, public.pos_sale_items, public.pos_stock_movements to authenticated;
