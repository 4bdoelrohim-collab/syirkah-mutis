-- Jalankan sekali di SQL Editor Supabase (aman diulang).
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

