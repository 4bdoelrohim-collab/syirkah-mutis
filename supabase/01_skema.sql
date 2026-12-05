-- SYIRKAH MUTIS ERP : skema tabel. Jalankan pada project Supabase BARU/kosong.
create extension if not exists pgcrypto with schema extensions;

create table units(id serial primary key, code text unique not null, name text not null,
  type text not null check(type in('dagang','pembiayaan','umum')), active boolean not null default true,
  cash_acc text, sales_acc text, cogs_acc text, stock_acc text);
create table accounts(code text primary key, name text not null,
  grp text not null check(grp in('Aset Lancar','Aset Tetap','Liabilitas','Ekuitas','Pendapatan','HPP','Beban')),
  cf text not null default 'OP' check(cf in('OP','INV','FIN')), is_cash boolean not null default false);
create table company(id int primary key default 1 check(id=1), data jsonb not null default '{}');
create table profiles(id uuid primary key references auth.users(id) on delete cascade, name text not null, email text not null,
  role text not null check(role in('super_admin','kepala_unit','kasir')), unit_id int references units, active boolean not null default true,
  check(role='super_admin' or unit_id is not null));
create table journals(id bigserial primary key, jdate date not null, no text not null, memo text not null default '',
  unit_id int not null references units, source text not null, ref_id bigint,
  voided boolean not null default false, void_reason text, created_by uuid, created_at timestamptz default now());
create table journal_lines(id bigserial primary key, journal_id bigint not null references journals on delete cascade,
  account text not null references accounts, debit numeric(18,2) not null default 0, credit numeric(18,2) not null default 0);
create index on journals(jdate); create index on journals(unit_id,jdate); create index on journals(source,ref_id); create index on journal_lines(journal_id);
create sequence doc_seq;

create table products(id serial primary key, unit_id int not null references units, sku text not null default '', barcode text not null default '',
  name text not null, uom text not null default 'pcs', kind text not null default 'barang' check(kind in('barang','jasa')),
  price numeric(18,2) not null default 0, cost numeric(18,4) not null default 0, stock numeric(18,4) not null default 0,
  min_stock numeric(18,4) not null default 0, active boolean not null default true);
create unique index on products(unit_id,barcode) where barcode<>'';
create table product_parts(product_id int references products on delete cascade, part_id int references products, qty numeric(18,6) not null check(qty>0), primary key(product_id,part_id));
create table purchases(id bigserial primary key, unit_id int not null references units, pdate date not null, no text not null, supplier text default '',
  method text not null, total numeric(18,2) not null, paid_date date, voided boolean not null default false);
create table purchase_items(id bigserial primary key, purchase_id bigint references purchases on delete cascade, product_id int references products, qty numeric(18,4), cost numeric(18,4));
create table sales(id bigserial primary key, unit_id int not null references units, sdate date not null, no text not null, method text not null,
  customer text default '', salary_cut boolean default false, subtotal numeric(18,2), discount numeric(18,2) default 0, total numeric(18,2) not null,
  tendered numeric(18,2) default 0, settled numeric(18,2) not null default 0, cashier uuid, voided boolean not null default false, created_at timestamptz default now());
create table sale_items(id bigserial primary key, sale_id bigint references sales on delete cascade, product_id int references products, name text, qty numeric(18,4), price numeric(18,2), cost_total numeric(18,2));
create table sale_usage(sale_id bigint references sales on delete cascade, product_id int references products, qty numeric(18,6), cost numeric(18,4));
create table settlements(id bigserial primary key, sale_id bigint references sales, sdate date, amount numeric(18,2), method text, voided boolean not null default false);
create table stock_moves(id bigserial primary key, product_id int references products, mdate date, qty numeric(18,4), kind text, note text, created_at timestamptz default now());

create table customers(id bigserial primary key, unit_id int not null references units, name text not null, nik text default '', no_kk text default '',
  address text default '', phone text default '', job text default '', employer text default '', income numeric(18,2),
  guarantor text default '', guarantor_phone text default '', guarantor_rel text default '', photo_ktp text default '', photo_kk text default '', note text default '');
create table contracts(id bigserial primary key, unit_id int not null references units, no text unique not null, customer_id bigint not null references customers,
  akad text not null, item text default '', principal numeric(18,2) not null, margin numeric(18,2) not null default 0, admin_fee numeric(18,2) not null default 0,
  dp numeric(18,2) not null default 0, tenor int not null check(tenor>0), adate date not null, method text not null default 'bank',
  status text not null default 'diajukan' check(status in('diajukan','aktif','lunas','ditolak','batal')),
  opening_paid numeric(18,2) not null default 0, imported boolean not null default false, note text default '', approved_by uuid, created_by uuid);
create table installments(contract_id bigint references contracts on delete cascade, no int, due date not null, amount numeric(18,2) not null,
  paid numeric(18,2) not null default 0, paid_date date, primary key(contract_id,no));
create table payments(id bigserial primary key, contract_id bigint not null references contracts, no text not null, pdate date not null,
  amount numeric(18,2) not null check(amount>0), method text not null, margin_part numeric(18,2) not null default 0, admin_part numeric(18,2) not null default 0,
  voided boolean not null default false, cashier uuid);

create table shareholders(id bigserial primary key, code text default '', name text not null, address text default '', phone text default '', bank_no text default '', price numeric(18,2) default 100000, shares numeric(18,2) default 0, note text default '');
create table collaterals(id bigserial primary key, item text not null, customer text not null, received date, returned date, note text default '');
create table cash_counts(id bigserial primary key, cdate date not null, account text references accounts, system numeric(18,2), actual numeric(18,2), note text default '', created_by uuid, created_at timestamptz default now());
create table audit_log(id bigserial primary key, at timestamptz default now(), user_id uuid, action text, detail jsonb);

-- Semua akses lewat fungsi (SECURITY DEFINER); tabel tidak bisa dibaca/ditulis langsung.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
  end loop; end $$;
