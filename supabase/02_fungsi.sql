-- Fungsi aplikasi. Aman dijalankan ulang.
create or replace function _me() returns profiles language plpgsql stable security definer set search_path=public as $$
declare p profiles; begin
  select * into p from profiles where id=auth.uid() and active;
  if p.id is null then raise exception 'Akun tidak aktif atau belum terdaftar'; end if; return p; end $$;
-- peran minimum: 1 kasir, 2 kepala unit, 3 super admin
create or replace function _need(lvl int, u int default null) returns profiles language plpgsql stable security definer set search_path=public as $$
declare p profiles:=_me(); r int; begin
  r:=case p.role when 'super_admin' then 3 when 'kepala_unit' then 2 else 1 end;
  if r<lvl then raise exception 'Anda tidak memiliki hak akses untuk tindakan ini'; end if;
  if r<3 and u is distinct from p.unit_id then raise exception 'Anda tidak memiliki akses ke unit ini'; end if;
  return p; end $$;
create or replace function _log(a text, d jsonb) returns void language sql security definer set search_path=public as $$ insert into audit_log(user_id,action,detail) values(auth.uid(),a,d) $$;
create or replace function _no(prefix text, d date) returns text language sql security definer set search_path=public as $$ select prefix||'/'||to_char(d,'YYYYMM')||'/'||lpad(nextval('doc_seq')::text,5,'0') $$;
create or replace function _date(d date) returns date language plpgsql as $$ begin
  if d is null then raise exception 'Tanggal wajib diisi'; end if;
  if d > (now() at time zone 'Asia/Jakarta')::date then raise exception 'Tanggal tidak boleh melebihi hari ini'; end if; return d; end $$;

-- lines: [[akun, debet, kredit], ...]
create or replace function _post(d date, no_ text, memo_ text, u int, src text, ref bigint, lines jsonb) returns bigint
language plpgsql security definer set search_path=public as $$
declare j bigint; l jsonb; td numeric:=0; tc numeric:=0; n int:=0; begin
  for l in select * from jsonb_array_elements(lines) loop
    if round((l->>1)::numeric,2)<0 or round((l->>2)::numeric,2)<0 then raise exception 'Nilai jurnal tidak boleh negatif'; end if;
    td:=td+round((l->>1)::numeric,2); tc:=tc+round((l->>2)::numeric,2); end loop;
  if td<>tc then raise exception 'Jurnal tidak seimbang (% / %)',td,tc; end if;
  if td=0 then return null; end if;
  insert into journals(jdate,no,memo,unit_id,source,ref_id,created_by) values(d,no_,memo_,u,src,ref,auth.uid()) returning id into j;
  insert into journal_lines(journal_id,account,debit,credit)
    select j, e->>0, round((e->>1)::numeric,2), round((e->>2)::numeric,2) from jsonb_array_elements(lines) e
    where round((e->>1)::numeric,2)+round((e->>2)::numeric,2)>0;
  return j; end $$;
create or replace function _pair(d date,no_ text,memo_ text,u int,src text,ref bigint,dr text,cr text,amt numeric) returns bigint
language sql security definer set search_path=public as $$
  select _post(d,no_,memo_,u,src,ref,jsonb_build_array(jsonb_build_array(dr,amt,0),jsonb_build_array(cr,0,amt))) $$;
-- akun penerimaan/pengeluaran uang: tunai = kas unit; transfer & QRIS = Bank BSI
create or replace function _cashacc(u int, m text) returns text language plpgsql stable security definer set search_path=public as $$
begin
  if m='tunai' then return (select cash_acc from units where id=u);
  elsif m in('transfer','qris','bank','potong_gaji') then return '1101';
  end if; raise exception 'Metode pembayaran tidak dikenal: %',m; end $$;
create or replace function _unit(u int, t text) returns units language plpgsql stable security definer set search_path=public as $$
declare x units; begin select * into x from units where id=u and active;
  if x.id is null or x.type<>t then raise exception 'Unit tidak sesuai'; end if; return x; end $$;

-- ============ umum ============
create or replace function api_bootstrap() returns jsonb language plpgsql security definer set search_path=public as $$
declare p profiles:=_me(); begin
  return jsonb_build_object('me',to_jsonb(p),
    'units',(select coalesce(jsonb_agg(u order by u.id),'[]') from units u where p.role='super_admin' or u.id=p.unit_id),
    'accounts',(select jsonb_agg(a order by a.code) from accounts a),
    'company',(select data from company where id=1),
    'today',(now() at time zone 'Asia/Jakarta')::date); end $$;

-- saldo awal sebelum d_from + baris jurnal pada rentang; semua laporan dihitung dari sini
create or replace function api_ledger(d_from date, d_to date, u int default null) returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(case when u is null then 3 else 2 end,u);
  return jsonb_build_object(
   'opening',(select coalesce(jsonb_agg(x),'[]') from (select j.unit_id u,l.account a,sum(l.debit-l.credit) b from journals j join journal_lines l on l.journal_id=j.id
        where not j.voided and (j.jdate<d_from or (j.source='saldo_awal' and j.jdate=d_from)) and (u is null or j.unit_id=u) group by 1,2) x),
   'lines',(select coalesce(jsonb_agg(x order by x.d,x.j,x.i),'[]') from (select j.id j,l.id i,j.jdate d,j.no n,j.memo m,j.unit_id u,j.source s,j.ref_id r,l.account a,l.debit db,l.credit cr
        from journals j join journal_lines l on l.journal_id=j.id where not j.voided and j.jdate between d_from and d_to
        and not (j.source='saldo_awal' and j.jdate=d_from) and (u is null or j.unit_id=u)) x)); end $$;

create or replace function api_cash_txn(u int, d date, tipe text, kas text, lawan text, amt numeric, memo_ text) returns void
language plpgsql security definer set search_path=public as $$
declare p profiles:=_need(2,u); ucash text; k accounts; o accounts; n text; begin
  d:=_date(d); if coalesce(amt,0)<=0 then raise exception 'Jumlah harus lebih dari 0'; end if;
  select cash_acc into ucash from units where id=u;
  select * into k from accounts where code=kas; select * into o from accounts where code=lawan;
  if not coalesce(k.is_cash,false) then raise exception 'Akun kas/bank tidak valid'; end if;
  if o.code is null or o.code=kas then raise exception 'Akun lawan tidak valid'; end if;
  if p.role<>'super_admin' then
    if kas not in('1101',ucash) then raise exception 'Hanya kas unit sendiri atau Bank BSI'; end if;
    if tipe='transfer' and lawan not in('1101',ucash) then raise exception 'Transfer hanya antara kas unit dan Bank BSI'; end if;
    if tipe<>'transfer' and not (o.grp in('Beban','Pendapatan') or o.code in('1601','2201')) then raise exception 'Akun ini hanya boleh dipakai Super Admin'; end if;
  end if;
  if (tipe='transfer') <> o.is_cash then raise exception 'Transfer harus antar rekening kas/bank'; end if;
  if tipe not in('penerimaan','pengeluaran','transfer') then raise exception 'Tipe tidak valid'; end if;
  n:=_no(case tipe when 'penerimaan' then 'KM' when 'pengeluaran' then 'KK' else 'TR' end,d);
  if tipe='penerimaan' then perform _pair(d,n,coalesce(nullif(memo_,''),o.name),u,'kas',null,kas,lawan,amt);
  else perform _pair(d,n,coalesce(nullif(memo_,''),o.name),u,'kas',null,lawan,kas,amt); end if;
  perform _log('kas',jsonb_build_object('no',n,'jumlah',amt)); end $$;

create or replace function api_journal_manual(u int, d date, memo_ text, lines jsonb) returns void language plpgsql security definer set search_path=public as $$
declare n text; begin perform _need(3); d:=_date(d); n:=_no('JU',d);
  if _post(d,n,memo_,u,'manual',null,lines) is null then raise exception 'Jurnal kosong'; end if; perform _log('jurnal',jsonb_build_object('no',n)); end $$;

-- ============ produk & stok ============
create or replace function api_products(u int) returns jsonb language plpgsql security definer set search_path=public as $$
declare p profiles:=_need(1,u); begin
  return (select coalesce(jsonb_agg((to_jsonb(x) - case when p.role='kasir' then 'cost' else '' end)
    || jsonb_build_object('parts',(select coalesce(jsonb_agg(jsonb_build_object('part_id',pp.part_id,'qty',pp.qty)),'[]') from product_parts pp where pp.product_id=x.id)) order by x.name),'[]')
    from products x where x.unit_id=u); end $$;

create or replace function api_product_save(f jsonb) returns int language plpgsql security definer set search_path=public as $$
declare u int:=(f->>'unit_id')::int; i int:=nullif(f->>'id','')::int; r jsonb; begin
  perform _need(2,u); perform _unit(u,'dagang');
  if coalesce(trim(f->>'name'),'')='' then raise exception 'Nama barang wajib diisi'; end if;
  if i is null then
    insert into products(unit_id,name,kind) values(u,f->>'name',coalesce(f->>'kind','barang')) returning id into i;
  elsif not exists(select 1 from products where id=i and unit_id=u) then raise exception 'Barang tidak ditemukan';
  elsif exists(select 1 from products where id=i and stock<>0 and kind<>f->>'kind') then raise exception 'Jenis tidak dapat diubah selama stok belum nol'; end if;
  update products set name=trim(f->>'name'), sku=coalesce(f->>'sku',''), barcode=coalesce(trim(f->>'barcode'),''), uom=coalesce(nullif(f->>'uom',''),'pcs'),
    kind=coalesce(f->>'kind','barang'), price=coalesce(nullif(f->>'price','')::numeric,0), min_stock=coalesce(nullif(f->>'min_stock','')::numeric,0),
    active=coalesce((f->>'active')::boolean,true) where id=i;
  delete from product_parts where product_id=i;
  for r in select * from jsonb_array_elements(coalesce(f->'parts','[]')) loop
    if f->>'kind'<>'jasa' then raise exception 'Hanya jasa/paket yang memakai bahan'; end if;
    if not exists(select 1 from products where id=(r->>'part_id')::int and unit_id=u and kind='barang') then raise exception 'Bahan harus barang stok di unit yang sama'; end if;
    insert into product_parts values(i,(r->>'part_id')::int,(r->>'qty')::numeric);
  end loop; return i; end $$;

-- stok opname / stok awal. contra: akun lawan selisih nilai persediaan
create or replace function api_stock_adjust(pid int, d date, qty_new numeric, cost_new numeric, contra text, note_ text) returns void
language plpgsql security definer set search_path=public as $$
declare x products; un units; p profiles; diff numeric; c numeric; n text; begin
  select * into x from products where id=pid for update; p:=_need(2,x.unit_id); d:=_date(d);
  if x.kind<>'barang' then raise exception 'Hanya barang yang memiliki stok'; end if;
  if qty_new<0 then raise exception 'Stok tidak boleh negatif'; end if;
  select * into un from units where id=x.unit_id;
  contra:=coalesce(nullif(contra,''),un.cogs_acc);
  if p.role<>'super_admin' and contra<>un.cogs_acc then raise exception 'Stok awal dengan akun lain hanya oleh Super Admin'; end if;
  c:=coalesce(cost_new,x.cost); if c<0 then raise exception 'Harga modal tidak valid'; end if;
  diff:=round(qty_new*c,2)-round(x.stock*x.cost,2); n:=_no('SO',d);
  if diff>0 then perform _pair(d,n,'Penyesuaian stok: '||x.name,x.unit_id,'opname',pid,un.stock_acc,contra,diff);
  elsif diff<0 then perform _pair(d,n,'Penyesuaian stok: '||x.name,x.unit_id,'opname',pid,contra,un.stock_acc,-diff); end if;
  insert into stock_moves(product_id,mdate,qty,kind,note) values(pid,d,qty_new-x.stock,'opname',note_);
  update products set stock=qty_new,cost=c where id=pid; perform _log('opname',jsonb_build_object('produk',x.name,'stok',qty_new)); end $$;

create or replace function api_stock_moves(pid int) returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(2,(select unit_id from products where id=pid));
  return (select coalesce(jsonb_agg(m order by m.mdate desc,m.id desc),'[]') from (select * from stock_moves where product_id=pid order by id desc limit 200) m); end $$;

-- ============ pembelian ============
create or replace function api_purchase(u int, d date, supplier_ text, method_ text, items jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare un units; r jsonb; x products; i bigint; tot numeric:=0; q numeric; c numeric; n text; begin
  perform _need(2,u); un:=_unit(u,'dagang'); d:=_date(d);
  if jsonb_array_length(coalesce(items,'[]'))=0 then raise exception 'Belum ada barang'; end if;
  if method_ not in('tunai','transfer','tempo') then raise exception 'Cara bayar tidak valid'; end if;
  n:=_no('PB',d); insert into purchases(unit_id,pdate,no,supplier,method,total) values(u,d,n,supplier_,method_,0) returning id into i;
  for r in select * from jsonb_array_elements(items) loop
    select * into x from products where id=(r->>'product_id')::int and unit_id=u and kind='barang' for update;
    q:=(r->>'qty')::numeric; c:=(r->>'cost')::numeric;
    if x.id is null or coalesce(q,0)<=0 or coalesce(c,-1)<0 then raise exception 'Baris pembelian tidak valid'; end if;
    update products set cost=(greatest(stock,0)*cost+q*c)/(greatest(stock,0)+q), stock=stock+q where id=x.id;
    insert into purchase_items(purchase_id,product_id,qty,cost) values(i,x.id,q,c);
    insert into stock_moves(product_id,mdate,qty,kind,note) values(x.id,d,q,'pembelian',n);
    tot:=tot+round(q*c,2);
  end loop;
  update purchases set total=tot, paid_date=case when method_='tempo' then null else d end where id=i;
  perform _pair(d,n,'Pembelian barang'||coalesce(' - '||nullif(supplier_,''),''),u,'pembelian',i,un.stock_acc,case when method_='tempo' then '2101' else _cashacc(u,method_) end,tot);
  perform _log('pembelian',jsonb_build_object('no',n,'total',tot)); return i; end $$;

create or replace function api_purchase_pay(pid bigint, d date, method_ text) returns void language plpgsql security definer set search_path=public as $$
declare x purchases; begin
  select * into x from purchases where id=pid for update; perform _need(2,x.unit_id); d:=_date(d);
  if x.voided or x.paid_date is not null then raise exception 'Pembelian sudah lunas atau dibatalkan'; end if;
  perform _pair(d,_no('BU',d),'Pelunasan utang pembelian '||x.no,x.unit_id,'bayar_utang',pid,'2101',_cashacc(x.unit_id,method_),x.total);
  update purchases set paid_date=d where id=pid; end $$;

create or replace function api_purchases(u int, d_from date, d_to date) returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(2,u);
  return (select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('items',(select jsonb_agg(jsonb_build_object('name',x.name,'qty',i.qty,'cost',i.cost)) from purchase_items i join products x on x.id=i.product_id where i.purchase_id=p.id)) order by p.pdate desc,p.id desc),'[]')
    from purchases p where p.unit_id=u and (p.pdate between d_from and d_to or (p.paid_date is null and not p.voided))); end $$;

-- ============ penjualan / kasir ============
create or replace function _sale_json(i bigint, show_cost boolean) returns jsonb language sql security definer set search_path=public as $$
  select to_jsonb(s)||jsonb_build_object('cashier_name',(select name from profiles where id=s.cashier),
    'items',(select jsonb_agg((to_jsonb(t) - case when show_cost then '' else 'cost_total' end) order by t.id) from sale_items t where t.sale_id=s.id)) from sales s where s.id=i $$;

create or replace function api_sale(u int, d date, method_ text, customer_ text, salary_cut_ boolean, discount_ numeric, tendered_ numeric, items jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare un units; p profiles; r jsonb; x products; pt record; i bigint; sub numeric:=0; hpp numeric:=0; line_cost numeric; q numeric; pr numeric; tot numeric; n text; begin
  p:=_need(1,u); un:=_unit(u,'dagang'); d:=_date(d); discount_:=coalesce(discount_,0);
  if jsonb_array_length(coalesce(items,'[]'))=0 then raise exception 'Keranjang kosong'; end if;
  if method_ not in('tunai','transfer','qris','bon') then raise exception 'Cara bayar tidak valid'; end if;
  if method_='bon' and coalesce(trim(customer_),'')='' then raise exception 'Nama pelanggan wajib untuk bon'; end if;
  if p.role='kasir' and d<>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Kasir hanya dapat bertransaksi pada hari ini'; end if;
  n:=_no('PJ',d);
  insert into sales(unit_id,sdate,no,method,customer,salary_cut,total,cashier) values(u,d,n,method_,coalesce(trim(customer_),''),method_='bon' and coalesce(salary_cut_,false),0,auth.uid()) returning id into i;
  for r in select * from jsonb_array_elements(items) loop
    select * into x from products where id=(r->>'product_id')::int and unit_id=u and active;
    q:=(r->>'qty')::numeric;
    if x.id is null or coalesce(q,0)<=0 then raise exception 'Barang tidak valid'; end if;
    pr:=x.price; line_cost:=0;
    for pt in select y.id,y.name,case when x.kind='barang' then q else q*pp.qty end need
       from products y left join product_parts pp on pp.part_id=y.id and pp.product_id=x.id
       where (x.kind='barang' and y.id=x.id and pp.product_id is null) or (x.kind='jasa' and pp.product_id=x.id) order by y.id loop
      declare s numeric; c numeric; begin
        select stock,cost into s,c from products where id=pt.id for update;
        if s<pt.need then raise exception 'Stok % tidak cukup (tersedia %)',pt.name,trim_scale(s); end if;
        update products set stock=stock-pt.need where id=pt.id;
        insert into sale_usage values(i,pt.id,pt.need,c);
        insert into stock_moves(product_id,mdate,qty,kind,note) values(pt.id,d,-pt.need,'penjualan',n);
        line_cost:=line_cost+round(pt.need*c,2);
      end;
    end loop;
    insert into sale_items(sale_id,product_id,name,qty,price,cost_total) values(i,x.id,x.name,q,pr,line_cost);
    sub:=sub+round(q*pr,2); hpp:=hpp+line_cost;
  end loop;
  tot:=sub-discount_;
  if discount_<0 or tot<=0 then raise exception 'Diskon tidak valid atau total nol (periksa harga jual)'; end if;
  if method_='tunai' and coalesce(tendered_,0)<tot then raise exception 'Uang diterima kurang'; end if;
  update sales set subtotal=sub,discount=discount_,total=tot,tendered=case when method_='tunai' then tendered_ else 0 end,settled=case when method_='bon' then 0 else tot end where id=i;
  perform _pair(d,n,'Penjualan '||un.name,u,'penjualan',i,case when method_='bon' then '1303' else _cashacc(u,method_) end,un.sales_acc,tot);
  perform _pair(d,n,'HPP penjualan '||n,u,'penjualan',i,un.cogs_acc,un.stock_acc,hpp);
  return _sale_json(i,p.role<>'kasir'); end $$;

create or replace function api_sales(u int, d_from date, d_to date) returns jsonb language plpgsql security definer set search_path=public as $$
declare p profiles:=_need(1,u); t date:=(now() at time zone 'Asia/Jakarta')::date; begin
  return (select coalesce(jsonb_agg(_sale_json(s.id,p.role<>'kasir') order by s.sdate desc,s.id desc),'[]') from sales s where s.unit_id=u
    and case when p.role='kasir' then (s.sdate=t and s.cashier=p.id) or (s.method='bon' and s.settled<s.total and not s.voided) else s.sdate between d_from and d_to or (s.method='bon' and s.settled<s.total and not s.voided) end); end $$;

create or replace function api_sale_settle(sid bigint, d date, amt numeric, method_ text) returns void language plpgsql security definer set search_path=public as $$
declare s sales; i bigint; begin
  select * into s from sales where id=sid for update; perform _need(1,s.unit_id); d:=_date(d);
  if s.voided or s.method<>'bon' then raise exception 'Bukan bon aktif'; end if;
  if coalesce(amt,0)<=0 or amt>s.total-s.settled then raise exception 'Jumlah melebihi sisa bon'; end if;
  insert into settlements(sale_id,sdate,amount,method) values(sid,d,amt,method_) returning id into i;
  perform _pair(d,_no('BB',d),'Pelunasan bon '||s.no||' - '||s.customer||case when method_='potong_gaji' then ' (potong gaji)' else '' end,s.unit_id,'pelunasan_bon',i,_cashacc(s.unit_id,method_),'1303',amt);
  update sales set settled=settled+amt where id=sid; end $$;

-- ============ pembiayaan ============
create or replace function api_finance(u int) returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(1,u); perform _unit(u,'pembiayaan');
  return jsonb_build_object(
   'customers',(select coalesce(jsonb_agg(to_jsonb(c) - 'photo_ktp' - 'photo_kk' order by c.name),'[]') from customers c where unit_id=u),
   'contracts',(select coalesce(jsonb_agg(to_jsonb(k)||jsonb_build_object('customer',c.name,
        'schedule',(select coalesce(jsonb_agg(jsonb_build_object('no',i.no,'due',i.due,'amount',i.amount,'paid',i.paid,'paid_date',i.paid_date) order by i.no),'[]') from installments i where i.contract_id=k.id)) order by k.adate desc,k.id desc),'[]')
        from contracts k join customers c on c.id=k.customer_id where k.unit_id=u),
   'payments',(select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('contract_no',k.no,'customer',c.name) order by p.pdate desc,p.id desc),'[]')
        from payments p join contracts k on k.id=p.contract_id join customers c on c.id=k.customer_id where k.unit_id=u)); end $$;
create or replace function api_customer(cid bigint) returns jsonb language plpgsql security definer set search_path=public as $$
declare c customers; begin select * into c from customers where id=cid; perform _need(1,c.unit_id); return to_jsonb(c); end $$;

create or replace function api_customer_save(f jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare u int:=(f->>'unit_id')::int; i bigint:=nullif(f->>'id','')::bigint; begin
  perform _need(2,u); perform _unit(u,'pembiayaan');
  if coalesce(trim(f->>'name'),'')='' then raise exception 'Nama wajib diisi'; end if;
  if i is null then insert into customers(unit_id,name) values(u,f->>'name') returning id into i;
  elsif not exists(select 1 from customers where id=i and unit_id=u) then raise exception 'Nasabah tidak ditemukan'; end if;
  update customers set name=trim(f->>'name'),nik=coalesce(f->>'nik',''),no_kk=coalesce(f->>'no_kk',''),address=coalesce(f->>'address',''),phone=coalesce(f->>'phone',''),
    job=coalesce(f->>'job',''),employer=coalesce(f->>'employer',''),income=nullif(f->>'income','')::numeric,guarantor=coalesce(f->>'guarantor',''),
    guarantor_phone=coalesce(f->>'guarantor_phone',''),guarantor_rel=coalesce(f->>'guarantor_rel',''),
    photo_ktp=coalesce(f->>'photo_ktp',photo_ktp),photo_kk=coalesce(f->>'photo_kk',photo_kk),note=coalesce(f->>'note','') where id=i;
  return i; end $$;
create or replace function api_customer_delete(cid bigint) returns void language plpgsql security definer set search_path=public as $$
begin perform _need(3);
  if exists(select 1 from contracts where customer_id=cid) then raise exception 'Nasabah memiliki riwayat pembiayaan dan tidak dapat dihapus'; end if;
  delete from customers where id=cid; end $$;

-- pengajuan (status diajukan). Hanya bisa diubah sebelum disetujui; sesudahnya hanya catatan.
create or replace function api_contract_save(f jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare u int:=(f->>'unit_id')::int; i bigint:=nullif(f->>'id','')::bigint; k contracts; pr numeric; mg numeric; ad numeric; dp_ numeric; tn int; d date; code text; n text; begin
  perform _need(2,u); perform _unit(u,'pembiayaan');
  if i is not null then select * into k from contracts where id=i and unit_id=u;
    if k.id is null then raise exception 'Akad tidak ditemukan'; end if;
    if k.status<>'diajukan' then update contracts set note=coalesce(f->>'note','') where id=i; return i; end if; end if;
  pr:=coalesce(nullif(f->>'principal','')::numeric,0); mg:=coalesce(nullif(f->>'margin','')::numeric,0); ad:=coalesce(nullif(f->>'admin_fee','')::numeric,0);
  dp_:=coalesce(nullif(f->>'dp','')::numeric,0); tn:=coalesce(nullif(f->>'tenor','')::int,0); d:=_date((f->>'adate')::date);
  if pr<=0 or tn<=0 or mg<0 or ad<0 or dp_<0 or dp_>=pr+mg+ad then raise exception 'Periksa nilai pembiayaan, margin, DP, dan tenor'; end if;
  if not exists(select 1 from customers where id=(f->>'customer_id')::bigint and unit_id=u) then raise exception 'Pilih nasabah'; end if;
  if coalesce(f->>'akad','') not in('Murabahah','Ijarah','Multijasa') then raise exception 'Jenis akad tidak valid'; end if;
  if i is null then
    code:=case f->>'akad' when 'Murabahah' then 'MRB' when 'Ijarah' then 'IJR' else 'MLJ' end;
    n:=_no('MF/'||code,d);
    insert into contracts(unit_id,no,customer_id,akad,principal,tenor,adate,created_by) values(u,n,(f->>'customer_id')::bigint,f->>'akad',pr,tn,d,auth.uid()) returning id into i;
  end if;
  update contracts set customer_id=(f->>'customer_id')::bigint,akad=f->>'akad',item=coalesce(f->>'item',''),principal=pr,margin=mg,admin_fee=ad,dp=dp_,tenor=tn,adate=d,
    method=case when f->>'method'='tunai' then 'tunai' else 'bank' end,note=coalesce(f->>'note','') where id=i;
  return i; end $$;

create or replace function api_contract_decide(cid bigint, approve boolean) returns void language plpgsql security definer set search_path=public as $$
declare k contracts; acc text; tot numeric; due_total numeric; per numeric; i int; mdp numeric; adp numeric; nm text; begin
  select * into k from contracts where id=cid for update; perform _need(2,k.unit_id);
  if k.status<>'diajukan' then raise exception 'Pengajuan sudah diproses'; end if;
  if not approve then update contracts set status='ditolak',approved_by=auth.uid() where id=cid; perform _log('tolak',jsonb_build_object('akad',k.no)); return; end if;
  select name into nm from customers where id=k.customer_id;
  acc:=_cashacc(k.unit_id,k.method); tot:=k.principal+k.margin+k.admin_fee; due_total:=tot-k.dp;
  perform _pair(k.adate,k.no,'Pencairan pembiayaan '||k.no||' - '||nm,k.unit_id,'akad',cid,'1301',acc,k.principal);
  perform _pair(k.adate,k.no,'Margin & admin ditangguhkan '||k.no,k.unit_id,'akad',cid,'1301','1302',k.margin+k.admin_fee);
  if k.dp>0 then
    mdp:=round(k.dp*k.margin/tot,2); adp:=round(k.dp*k.admin_fee/tot,2);
    perform _pair(k.adate,k.no,'Uang muka '||k.no||' - '||nm,k.unit_id,'akad',cid,acc,'1301',k.dp);
    perform _pair(k.adate,k.no,'Pengakuan margin uang muka '||k.no,k.unit_id,'akad',cid,'1302',case when k.akad='Murabahah' then '4201' else '4202' end,mdp);
    perform _pair(k.adate,k.no,'Pengakuan admin uang muka '||k.no,k.unit_id,'akad',cid,'1302','4203',adp);
  end if;
  per:=floor(due_total/k.tenor);
  for i in 1..k.tenor loop
    insert into installments(contract_id,no,due,amount) values(cid,i,(k.adate+make_interval(months=>i))::date,case when i=k.tenor then due_total-per*(k.tenor-1) else per end);
  end loop;
  update contracts set status='aktif',approved_by=auth.uid() where id=cid; perform _log('setujui',jsonb_build_object('akad',k.no)); end $$;

-- ubah nilai akad yang sudah berjalan (khusus Super Admin). DP & tenor tetap; selisih disebar ke angsuran yang belum lunas.
create or replace function api_contract_adjust(cid bigint, pr numeric, mg numeric, ad numeric, lawan text, reason text) returns void language plpgsql security definer set search_path=public as $$
declare k contracts; tot numeric; tot2 numeric; rest numeric; rest2 numeric; paid_ numeric; nr int; need numeric; per numeric; r record; n int:=0;
  cur_m numeric; cur_a numeric; tgt_m numeric; tgt_a numeric; inc_m numeric; inc_a numeric; la text; lines jsonb:='[]'; d date:=(now() at time zone 'Asia/Jakarta')::date; num text; begin
  perform _need(3);
  select * into k from contracts where id=cid for update;
  if k.id is null then raise exception 'Akad tidak ditemukan'; end if;
  if k.status<>'aktif' then raise exception 'Hanya akad yang masih berjalan (aktif) yang dapat diubah nilainya'; end if;
  if coalesce(trim(reason),'')='' then raise exception 'Alasan perubahan wajib diisi'; end if;
  pr:=round(coalesce(pr,0),2); mg:=round(coalesce(mg,0),2); ad:=round(coalesce(ad,0),2);
  if pr<=0 or mg<0 or ad<0 then raise exception 'Periksa nilai pembiayaan, margin, dan admin'; end if;
  if pr=k.principal and mg=k.margin and ad=k.admin_fee then raise exception 'Tidak ada perubahan nilai'; end if;
  tot:=k.principal+k.margin+k.admin_fee; tot2:=pr+mg+ad;
  select coalesce(sum(amount-paid),0),coalesce(sum(paid),0) into rest,paid_ from installments where contract_id=cid;
  rest2:=rest+(tot2-tot);
  if tot2<=k.dp or rest2<=0 then raise exception 'Nilai baru tidak boleh lebih kecil dari yang sudah dibayar (dibayar %)',trim_scale(paid_+k.dp); end if;
  -- jurnal koreksi: piutang vs lawan (modal), margin ditangguhkan, dan pengakuan pendapatan susulan
  cur_m:=round(rest*k.margin/tot,2); cur_a:=round(rest*k.admin_fee/tot,2);
  tgt_m:=round(rest2*mg/tot2,2); tgt_a:=round(rest2*ad/tot2,2);
  inc_m:=(mg-k.margin)-(tgt_m-cur_m); inc_a:=(ad-k.admin_fee)-(tgt_a-cur_a);
  la:=case lawan when 'tunai' then _cashacc(k.unit_id,'tunai') when 'ekuitas' then '3301' else '1101' end;
  for r in select * from (values('1301',tot2-tot),(la,-(pr-k.principal)),('1302',-((tgt_m+tgt_a)-(cur_m+cur_a))),
      (case when k.akad='Murabahah' then '4201' else '4202' end,-inc_m),('4203',-inc_a)) v(a,s) where s<>0 loop
    lines:=lines||jsonb_build_array(jsonb_build_array(r.a,greatest(r.s,0),greatest(-r.s,0))); end loop;
  num:=_no('KRK',d);
  perform _post(d,num,'Koreksi nilai akad '||k.no||': '||reason,k.unit_id,'koreksi_akad',cid,lines);
  -- jadwal: angsuran yang sudah lunas tetap; sisanya dibagi rata
  select count(*),coalesce(sum(paid),0) into nr,need from installments where contract_id=cid and paid<amount;
  if nr=0 then raise exception 'Tidak ada angsuran tersisa'; end if;
  need:=need+rest2; per:=floor(need/nr);
  for r in select no from installments where contract_id=cid and paid<amount order by no loop
    n:=n+1; update installments set amount=case when n=nr then need-per*(nr-1) else per end where contract_id=cid and no=r.no; end loop;
  update contracts set principal=pr,margin=mg,admin_fee=ad where id=cid;
  perform _realloc(cid);
  perform _log('ubah_nilai_akad',jsonb_build_object('akad',k.no,'modal',jsonb_build_array(k.principal,pr),'margin',jsonb_build_array(k.margin,mg),'admin',jsonb_build_array(k.admin_fee,ad),'alasan',reason)); end $$;

-- alokasikan ulang seluruh pembayaran ke jadwal (angsuran tertua lebih dulu)
create or replace function _realloc(cid bigint) returns void language plpgsql security definer set search_path=public as $$
declare k contracts; r record; i record; rest numeric; take numeric; begin
  select * into k from contracts where id=cid;
  update installments set paid=0,paid_date=null where contract_id=cid;
  for r in select null::date d, k.opening_paid a, 0 o union all select pdate,amount,1 from payments where contract_id=cid and not voided order by o,d loop
    rest:=r.a;
    for i in select * from installments where contract_id=cid and paid<amount order by no loop
      exit when rest<=0; take:=least(rest,i.amount-i.paid);
      update installments set paid=paid+take, paid_date=case when paid+take>=amount then r.d end where contract_id=cid and no=i.no; rest:=rest-take;
    end loop;
  end loop;
  update contracts set status=case when exists(select 1 from installments where contract_id=cid and paid<amount) then 'aktif' else 'lunas' end where id=cid and status in('aktif','lunas'); end $$;

create or replace function api_pay(cid bigint, d date, amt numeric, method_ text) returns jsonb language plpgsql security definer set search_path=public as $$
declare k contracts; p profiles; rest numeric; tot numeric; mrem numeric; arem numeric; m numeric; a numeric; i bigint; n text; nm text; before int; begin
  select * into k from contracts where id=cid for update; p:=_need(1,k.unit_id); d:=_date(d); amt:=round(amt,2);
  if k.status<>'aktif' then raise exception 'Akad tidak aktif'; end if;
  if d<k.adate then raise exception 'Tanggal bayar sebelum tanggal akad'; end if;
  if p.role='kasir' and d<>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Kasir hanya dapat menerima pembayaran bertanggal hari ini'; end if;
  select coalesce(sum(amount-paid),0) into rest from installments where contract_id=cid;
  if coalesce(amt,0)<=0 or amt>rest then raise exception 'Jumlah harus antara 1 dan sisa tagihan (%)',trim_scale(rest); end if;
  tot:=k.principal+k.margin+k.admin_fee;
  -- margin & admin yang masih ditangguhkan pada akad ini
  mrem:=round((rest)*k.margin/tot,2); arem:=round((rest)*k.admin_fee/tot,2);
  if amt=rest then m:=mrem; a:=arem; else m:=round(amt*k.margin/tot,2); a:=round(amt*k.admin_fee/tot,2); end if;
  n:=_no('BYR',d); select name into nm from customers where id=k.customer_id;
  insert into payments(contract_id,no,pdate,amount,method,margin_part,admin_part,cashier) values(cid,n,d,amt,method_,m,a,auth.uid()) returning id into i;
  perform _pair(d,n,'Pembayaran angsuran '||k.no||' - '||nm,k.unit_id,'angsuran',i,_cashacc(k.unit_id,method_),'1301',amt);
  perform _pair(d,n,'Pengakuan margin '||k.no,k.unit_id,'angsuran',i,'1302',case when k.akad='Murabahah' then '4201' else '4202' end,m);
  perform _pair(d,n,'Pengakuan admin '||k.no,k.unit_id,'angsuran',i,'1302','4203',a);
  perform _realloc(cid);
  return (select to_jsonb(x)||jsonb_build_object('contract_no',k.no,'customer',nm,'sisa',rest-amt) from payments x where id=i); end $$;

-- ============ pembatalan (khusus Super Admin) ============
create or replace function api_void(kind text, rid bigint, reason text) returns void language plpgsql security definer set search_path=public as $$
declare s sales; pu purchases; py payments; st settlements; r record; srcs text[]; begin
  perform _need(3);
  if coalesce(trim(reason),'')='' then raise exception 'Alasan pembatalan wajib diisi'; end if;
  if kind='penjualan' then
    select * into s from sales where id=rid for update;
    if s.voided then raise exception 'Sudah dibatalkan'; end if;
    if exists(select 1 from settlements where sale_id=rid and not voided) then raise exception 'Batalkan dulu pelunasan bon (lewat Jurnal Umum)'; end if;
    for r in select * from sale_usage where sale_id=rid loop
      update products set cost=case when greatest(stock,0)+r.qty>0 then (greatest(stock,0)*cost+r.qty*r.cost)/(greatest(stock,0)+r.qty) else cost end, stock=stock+r.qty where id=r.product_id;
      insert into stock_moves(product_id,mdate,qty,kind,note) values(r.product_id,s.sdate,r.qty,'batal jual',s.no);
    end loop;
    update sales set voided=true where id=rid; srcs:=array['penjualan'];
  elsif kind='pembelian' then
    select * into pu from purchases where id=rid for update;
    if pu.voided then raise exception 'Sudah dibatalkan'; end if;
    if exists(select 1 from journals where source='bayar_utang' and ref_id=rid and not voided) then raise exception 'Batalkan dulu pelunasan utangnya (lewat Jurnal Umum)'; end if;
    for r in select * from purchase_items where purchase_id=rid loop
      if (select stock from products where id=r.product_id)<r.qty then raise exception 'Stok sudah terpakai, pembelian tidak dapat dibatalkan'; end if;
      update products set cost=case when stock-r.qty>0 then greatest(stock*cost-r.qty*r.cost,0)/(stock-r.qty) else cost end, stock=stock-r.qty where id=r.product_id;
      insert into stock_moves(product_id,mdate,qty,kind,note) values(r.product_id,pu.pdate,-r.qty,'batal beli',pu.no);
    end loop;
    update purchases set voided=true where id=rid; srcs:=array['pembelian'];
  elsif kind='angsuran' then
    select * into py from payments where id=rid for update;
    if py.voided then raise exception 'Sudah dibatalkan'; end if;
    update payments set voided=true where id=rid; perform _realloc(py.contract_id); srcs:=array['angsuran'];
  elsif kind='akad' then
    if exists(select 1 from contracts where id=rid and imported) then raise exception 'Akad hasil impor tidak dapat dibatalkan; gunakan jurnal koreksi'; end if;
    if exists(select 1 from payments where contract_id=rid and not voided) then raise exception 'Batalkan dulu pembayarannya'; end if;
    update contracts set status='batal' where id=rid; delete from installments where contract_id=rid; srcs:=array['akad','koreksi_akad'];
  elsif kind='jurnal' then
    select source,ref_id into r from journals where id=rid and not voided;
    if r.source is null then raise exception 'Jurnal tidak ditemukan'; end if;
    if r.source='pelunasan_bon' then
      select * into st from settlements where id=r.ref_id for update; update settlements set voided=true where id=st.id; update sales set settled=settled-st.amount where id=st.sale_id;
    elsif r.source='bayar_utang' then update purchases set paid_date=null where id=r.ref_id;
    elsif r.source not in('kas','manual','impor') then raise exception 'Batalkan lewat menu transaksi asalnya';
    end if;
    update journals set voided=true,void_reason=reason where id=rid;
    perform _log('batal',jsonb_build_object('jenis',kind,'id',rid,'alasan',reason)); return;
  else raise exception 'Jenis tidak dikenal'; end if;
  update journals set voided=true,void_reason=reason where source=any(srcs) and ref_id=rid;
  perform _log('batal',jsonb_build_object('jenis',kind,'id',rid,'alasan',reason)); end $$;

-- ============ dashboard ============
create or replace function api_dashboard(d_from date, d_to date) returns jsonb language plpgsql security definer set search_path=public as $$
declare p profiles:=_me(); u int; t date:=(now() at time zone 'Asia/Jakarta')::date; begin
  if p.role<>'super_admin' then u:=p.unit_id; end if;
  if p.role='kasir' then return jsonb_build_object(
    'sales_today',(select coalesce(sum(total),0) from sales where cashier=p.id and sdate=t and not voided),
    'pay_today',(select coalesce(sum(amount),0) from payments where cashier=p.id and pdate=t and not voided)); end if;
  return jsonb_build_object(
   -- arus uang masuk/keluar per unit (transfer antar kas tidak dihitung)
   'flow',(select coalesce(jsonb_agg(x),'[]') from (select unit_id u, to_char(jdate,'YYYY-MM') m, sum(greatest(net,0)) masuk, sum(greatest(-net,0)) keluar from (
        select j.id,j.unit_id,j.jdate,sum(case when a.is_cash then l.debit-l.credit else 0 end) net from journals j join journal_lines l on l.journal_id=j.id join accounts a on a.code=l.account
        where not j.voided and j.source<>'saldo_awal' and j.jdate between d_from and d_to and (u is null or j.unit_id=u) group by j.id) q group by 1,2) x),
   'pl',(select coalesce(jsonb_agg(x),'[]') from (select j.unit_id u, sum(case when a.grp='Pendapatan' then l.credit-l.debit else 0 end) pendapatan,
        sum(case when a.grp in('Beban','HPP') then l.debit-l.credit else 0 end) beban from journals j join journal_lines l on l.journal_id=j.id join accounts a on a.code=l.account
        where not j.voided and j.jdate between d_from and d_to and (u is null or j.unit_id=u) group by 1) x),
   'cash',(select coalesce(jsonb_agg(x order by x.a),'[]') from (select l.account a, sum(l.debit-l.credit) b from journals j join journal_lines l on l.journal_id=j.id join accounts a on a.code=l.account
        where a.is_cash and not j.voided and (u is null or j.unit_id=u) group by 1) x),
   'low_stock',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'stock',stock,'uom',uom,'u',unit_id) order by name),'[]') from products where active and kind='barang' and stock<=min_stock and (u is null or unit_id=u)),
   'due',(select coalesce(jsonb_agg(x order by x.due),'[]') from (select k.no,c.name,i.due,i.amount-i.paid sisa from installments i join contracts k on k.id=i.contract_id join customers c on c.id=k.customer_id
        where k.status='aktif' and i.paid<i.amount and i.due<=t+7 and (u is null or k.unit_id=u)) x),
   'pending',(select count(*) from contracts where status='diajukan' and (u is null or unit_id=u))); end $$;

-- ============ rekonsiliasi kas ============
create or replace function api_recon_save(d date, acc text, actual_ numeric, note_ text) returns void language plpgsql security definer set search_path=public as $$
begin perform _need(3);
  insert into cash_counts(cdate,account,system,actual,note,created_by) values(_date(d),acc,
    (select coalesce(sum(l.debit-l.credit),0) from journals j join journal_lines l on l.journal_id=j.id where not j.voided and j.jdate<=d and l.account=acc),actual_,note_,auth.uid()); end $$;

-- ============ data tambahan SAK EMKM & pengaturan (Super Admin) ============
create or replace function api_extra() returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(3); return jsonb_build_object(
  'shareholders',(select coalesce(jsonb_agg(s order by s.code,s.name),'[]') from shareholders s),
  'collaterals',(select coalesce(jsonb_agg(s order by s.id desc),'[]') from collaterals s),
  'counts',(select coalesce(jsonb_agg(s order by s.id desc),'[]') from (select * from cash_counts order by id desc limit 100) s),
  'subledger',(select coalesce(sum((i.amount-i.paid)),0) from installments i join contracts k on k.id=i.contract_id where k.status='aktif')); end $$;
create or replace function api_holder_save(f jsonb) returns void language plpgsql security definer set search_path=public as $$
declare i bigint:=nullif(f->>'id','')::bigint; begin perform _need(3);
  if coalesce(trim(f->>'name'),'')='' then raise exception 'Nama wajib diisi'; end if;
  if i is null then insert into shareholders(name) values(f->>'name') returning id into i; end if;
  update shareholders set code=coalesce(f->>'code',''),name=f->>'name',address=coalesce(f->>'address',''),phone=coalesce(f->>'phone',''),bank_no=coalesce(f->>'bank_no',''),
    price=coalesce(nullif(f->>'price','')::numeric,100000),shares=coalesce(nullif(f->>'shares','')::numeric,0),note=coalesce(f->>'note','') where id=i; end $$;
create or replace function api_collateral_save(f jsonb) returns void language plpgsql security definer set search_path=public as $$
declare i bigint:=nullif(f->>'id','')::bigint; begin perform _need(3);
  if coalesce(trim(f->>'item'),'')='' or coalesce(trim(f->>'customer'),'')='' then raise exception 'Jaminan dan nama konsumen wajib diisi'; end if;
  if i is null then insert into collaterals(item,customer) values(f->>'item',f->>'customer') returning id into i; end if;
  update collaterals set item=f->>'item',customer=f->>'customer',received=nullif(f->>'received','')::date,returned=nullif(f->>'returned','')::date,note=coalesce(f->>'note','') where id=i; end $$;
create or replace function api_delete(kind text, rid bigint) returns void language plpgsql security definer set search_path=public as $$
begin perform _need(3);
  if kind='shareholder' then delete from shareholders where id=rid; elsif kind='collateral' then delete from collaterals where id=rid; else raise exception 'Tidak didukung'; end if;
  perform _log('hapus',jsonb_build_object('jenis',kind,'id',rid)); end $$;
create or replace function api_company_save(f jsonb) returns void language plpgsql security definer set search_path=public as $$
begin perform _need(3); update company set data=data||f where id=1; end $$;

create or replace function api_unit_save(f jsonb) returns void language plpgsql security definer set search_path=public as $$
declare i int:=nullif(f->>'id','')::int; t text:=f->>'type'; nm text:=trim(f->>'name'); cd text:=upper(trim(f->>'code')); k text; s text; h text; st text;
begin perform _need(3);
  if coalesce(nm,'')='' or coalesce(cd,'')='' then raise exception 'Kode dan nama unit wajib diisi'; end if;
  if i is not null then
    if not coalesce((f->>'active')::boolean,true) and exists(select 1 from units where id=i and type='umum') then raise exception 'Unit Umum tidak dapat dinonaktifkan'; end if;
    update units set name=nm,code=cd,active=coalesce((f->>'active')::boolean,true) where id=i; return; end if;
  if t not in('dagang','pembiayaan') then raise exception 'Jenis unit tidak valid'; end if;
  insert into units(code,name,type) values(cd,nm,t) returning id into i;
  k:=(select (max(code::int)+1)::text from accounts where code between '1100' and '1199');
  insert into accounts values(k,'Kas '||nm,'Aset Lancar','OP',true);
  if t='dagang' then
    st:=(select (max(code::int)+1)::text from accounts where code between '1200' and '1299');
    s:=(select (max(code::int)+1)::text from accounts where code between '4100' and '4199' or code between '4300' and '4899');
    h:=(select (max(code::int)+1)::text from accounts where code between '5100' and '5999');
    insert into accounts values(st,'Persediaan '||nm,'Aset Lancar','OP',false),(s,'Penjualan '||nm,'Pendapatan','OP',false),(h,'Harga Pokok Penjualan '||nm,'HPP','OP',false);
  end if;
  update units set cash_acc=k,stock_acc=st,sales_acc=s,cogs_acc=h where id=i; end $$;

create or replace function api_account_save(f jsonb) returns void language plpgsql security definer set search_path=public as $$
begin perform _need(3);
  if coalesce(f->>'code','') !~ '^[0-9]{4}$' or coalesce(trim(f->>'name'),'')='' then raise exception 'Kode 4 angka dan nama wajib diisi'; end if;
  insert into accounts(code,name,grp,cf) values(f->>'code',f->>'name',f->>'grp',coalesce(f->>'cf','OP'))
  on conflict(code) do update set name=excluded.name, cf=excluded.cf,
    grp=case when exists(select 1 from journal_lines where account=excluded.code) then accounts.grp else excluded.grp end; end $$;

create or replace function api_users() returns jsonb language plpgsql security definer set search_path=public as $$
begin perform _need(3); return (select coalesce(jsonb_agg(p order by p.name),'[]') from profiles p); end $$;

create or replace function _new_login(v_email text, v_password text) returns uuid language plpgsql security definer set search_path=public,extensions,auth as $$
declare v uuid:=gen_random_uuid(); begin
  insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
  values ('00000000-0000-0000-0000-000000000000',v,'authenticated','authenticated',v_email,crypt(v_password,gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
  insert into auth.identities (id,provider_id,user_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
  values (gen_random_uuid(),v::text,v,jsonb_build_object('sub',v::text,'email',v_email),'email',now(),now(),now());
  return v; end $$;

create or replace function api_user_save(f jsonb) returns void language plpgsql security definer set search_path=public,extensions,auth as $$
declare i uuid:=nullif(f->>'id','')::uuid; em text:=lower(trim(f->>'email')); pw text:=coalesce(f->>'password',''); rl text:=f->>'role'; un int:=nullif(f->>'unit_id','')::int; ac boolean:=coalesce((f->>'active')::boolean,true);
begin perform _need(3);
  if coalesce(trim(f->>'name'),'')='' then raise exception 'Nama wajib diisi'; end if;
  if rl not in('super_admin','kepala_unit','kasir') then raise exception 'Peran tidak valid'; end if;
  if rl='super_admin' then un:=null; elsif un is null or not exists(select 1 from units where id=un and type<>'umum') then raise exception 'Pilih unit usaha'; end if;
  if (i is null or pw<>'') and length(pw)<8 then raise exception 'Kata sandi minimal 8 karakter'; end if;
  if i is null then
    if coalesce(em,'') !~ '^[^@ ]+@[^@ ]+\.[^@ ]+$' then raise exception 'Email tidak valid'; end if;
    if exists(select 1 from auth.users where email=em) then raise exception 'Email sudah terdaftar'; end if;
    i:=_new_login(em,pw); insert into profiles(id,name,email,role,unit_id,active) values(i,f->>'name',em,rl,un,ac);
  else
    if i=auth.uid() and (rl<>'super_admin' or not ac) then raise exception 'Tidak dapat menurunkan atau menonaktifkan akun sendiri'; end if;
    update profiles set name=f->>'name',role=rl,unit_id=un,active=ac where id=i;
    if pw<>'' then update auth.users set encrypted_password=crypt(pw,gen_salt('bf')),updated_at=now() where id=i; end if;
  end if;
  perform _log('user',jsonb_build_object('id',i,'role',rl,'aktif',ac)); end $$;

create or replace function api_backup() returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb:='{}'; t text; x jsonb; begin perform _need(3);
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('select coalesce(jsonb_agg(q),''[]'') from public.%I q',t) into x; r:=r||jsonb_build_object(t,x); end loop; return r; end $$;

-- hanya fungsi api_* yang boleh dipanggil pengguna login
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
     where ns.nspname='public' and (p.proname like 'api\_%' or p.proname like '\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated',f.s);
    if f.n like 'api\_%' then execute format('grant execute on function %s to authenticated',f.s); end if;
  end loop; end $$;
