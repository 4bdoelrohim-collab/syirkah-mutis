import React, { useState, useRef } from "react";
import { rpc, num, rp, qty, tgl, today, monthStart, sum } from "../lib.js";
import { useApp, useData, useAction, Load, Table, Range, Tabs, Head, Btn, F, Inp, Sel, Modal, VoidBtn, Stat, Badge, Receipt } from "../ui.jsx";
import { LabaRugi, NeracaSaldo, ArusKas, Neraca } from "./reports.jsx";

const METHOD = { tunai: "Tunai", transfer: "Transfer", qris: "QRIS", bon: "Bon/Utang", tempo: "Tempo", potong_gaji: "Potong gaji" };

const strukSale = (s) => [["No", s.no], ["Tanggal", tgl(s.sdate)], ["Kasir", s.cashier_name || "-"], ...(s.customer ? [["Pelanggan", s.customer]] : []), "-",
  ...(s.items || []).flatMap((i) => [[i.name, ""], [`  ${qty(i.qty)} x ${num(i.price)}`, num(i.qty * i.price)]]), "-",
  ...(+s.discount ? [["Subtotal", num(s.subtotal)], ["Diskon", "-" + num(s.discount)]] : []), ["TOTAL", rp(s.total)], ["Bayar", METHOD[s.method] + (s.salary_cut ? " (potong gaji)" : "")],
  ...(s.method === "tunai" ? [["Diterima", num(s.tendered)], ["Kembali", num(s.tendered - s.total)]] : [])];

export function Kasir({ unit }) {
  const q = useData("api_products", { u: unit }); const { toast, me } = useApp();
  const [cart, setCart] = useState([]); const [s, setS] = useState(""); const [run, busy] = useAction(); const [struk, setStruk] = useState(null);
  const blank = { method: "tunai", customer: "", cut: false, disc: "", paid: "", d: today() };
  const [f, setF] = useState(blank); const input = useRef();
  return <><Head title="Kasir" sub="Pindai barcode lalu tekan Enter, atau ketik nama barang / jasa" />
    <Load q={q}>{(products) => {
      const act = products.filter((p) => p.active);
      const found = act.filter((p) => (p.name + " " + p.sku + " " + p.barcode).toLowerCase().includes(s.toLowerCase()));
      const add = (p) => { setCart((c) => (c.some((x) => x.id === p.id) ? c.map((x) => (x.id === p.id ? { ...x, qty: +x.qty + 1 } : x)) : [...c, { id: p.id, name: p.name, price: p.price, qty: 1 }])); setS(""); input.current?.focus(); };
      const sub = sum(cart, (x) => x.qty * x.price), total = sub - (+f.disc || 0);
      const pay = async () => {
        const r = await run(() => rpc("api_sale", { u: unit, d: f.d, method_: f.method, customer_: f.customer, salary_cut_: f.cut, discount_: +f.disc || 0, tendered_: +f.paid || 0, items: cart.map((x) => ({ product_id: x.id, qty: +x.qty })) }), "Penjualan tersimpan");
        if (r) { setStruk(r); setCart([]); setF(blank); q.reload(); }
      };
      return <div className="split">
        <div><input ref={input} autoFocus placeholder="Barcode / kode / nama…" value={s} onChange={(e) => setS(e.target.value)}
          onKeyDown={(e) => { if (e.key !== "Enter" || !s.trim()) return; const k = s.trim().toLowerCase(); const hit = act.find((p) => p.barcode.toLowerCase() === k || p.sku.toLowerCase() === k) || (found.length === 1 ? found[0] : null); hit ? add(hit) : toast("Barang tidak ditemukan", true); }} />
          <div style={{ marginTop: 10 }}><Table cols={["Barang / Jasa", "Stok", "Harga"]} limit={60} empty="Belum ada barang. Tambahkan di menu Inventory." rows={found.map((p) => ({ key: p.id, onClick: () => add(p), c: [p.name, p.kind === "jasa" ? "jasa" : `${qty(p.stock)} ${p.uom}`, +p.price] }))} /></div></div>
        <div className="card pad"><h3>Keranjang</h3>
          {!cart.length && <div className="empty">Kosong</div>}
          {cart.map((x) => <div key={x.id} className="row" style={{ padding: "7px 0", borderBottom: "1px solid var(--line2)", flexWrap: "nowrap" }}><div style={{ flex: 1 }}>{x.name}<div style={{ color: "var(--faint)" }}>{rp(x.price)}</div></div>
            <input type="number" min="0" step="any" style={{ width: 72 }} value={x.qty} onChange={(e) => setCart(cart.map((y) => (y.id === x.id ? { ...y, qty: e.target.value } : y)))} />
            <b style={{ width: 90, textAlign: "right" }}>{num(x.qty * x.price)}</b><Btn v="danger" sm onClick={() => setCart(cart.filter((y) => y.id !== x.id))}>×</Btn></div>)}
          <div style={{ margin: "12px 0" }}><div className="grid2">
            <F l="Cara bayar"><Sel f={f} set={setF} k="method" opts={["tunai", "transfer", "qris", "bon"].map((m) => [m, METHOD[m]])} /></F>
            <F l="Diskon (Rp)"><Inp f={f} set={setF} k="disc" type="number" /></F>
            <F l={f.method === "bon" ? "Nama pelanggan (wajib)" : "Pelanggan (opsional)"}><Inp f={f} set={setF} k="customer" /></F>
            {f.method === "tunai" ? <F l="Uang diterima"><Inp f={f} set={setF} k="paid" type="number" /></F> : f.method === "bon" ? <F l="Pelunasan"><label className="row"><input type="checkbox" checked={f.cut} onChange={(e) => setF({ ...f, cut: e.target.checked })} /> Potong gaji</label></F> : <div />}
            {me.role !== "kasir" && <F l="Tanggal"><Inp f={f} set={setF} k="d" type="date" /></F>}
          </div></div>
          <div className="stat p"><span>Total</span><b>{rp(total)}</b>{f.method === "tunai" && f.paid !== "" && <i>Kembalian {rp(f.paid - total)}</i>}</div>
          {f.method === "tunai" && <div className="row" style={{ marginTop: 8 }}><Btn v="ghost" sm onClick={() => setF({ ...f, paid: total })}>Uang pas</Btn>{[20000, 50000, 100000].map((n) => <Btn key={n} v="ghost" sm onClick={() => setF({ ...f, paid: n })}>{num(n)}</Btn>)}</div>}
          <Btn v="accent" style={{ width: "100%", marginTop: 12 }} disabled={busy || !cart.length} onClick={pay}>Bayar & Simpan</Btn>
        </div></div>;
    }}</Load>
    {struk && <Receipt lines={strukSale(struk)} onClose={() => setStruk(null)} />}
  </>;
}

export function Penjualan({ unit }) {
  const { me } = useApp(); const [r, set] = useState({ from: today(), to: today() });
  const q = useData("api_sales", { u: unit, d_from: r.from, d_to: r.to });
  const [struk, setStruk] = useState(null); const [bon, setBon] = useState(null); const [run, busy] = useAction();
  return <><Head title="Riwayat Penjualan & Bon" sub={me.role === "kasir" ? "Transaksi Anda hari ini dan bon yang belum lunas" : "Bon yang belum lunas selalu ditampilkan"} />
    {me.role !== "kasir" && <Range r={r} set={set} />}
    <Load q={q}>{(list) => <Table cols={["Tanggal", "No", "Pelanggan", "Cara", "Total", "Sisa Bon", "Status"]} rows={list.map((s) => {
      const sisa = s.method === "bon" && !s.voided ? s.total - s.settled : 0;
      return { key: s.id, onClick: () => setStruk(s), c: [tgl(s.sdate), s.no, s.customer || "-", METHOD[s.method] + (s.salary_cut ? " · potong gaji" : ""), +s.total, sisa, s.voided ? <Badge t="bad">Batal</Badge> : sisa > 0 ? <Badge t="warn">Belum lunas</Badge> : <Badge t="ok">Lunas</Badge>],
        act: <>{sisa > 0 && <Btn sm v="accent" onClick={() => setBon({ s, d: today(), amt: sisa, method: s.salary_cut ? "potong_gaji" : "tunai" })}>Lunasi</Btn>} {!s.voided && <VoidBtn kind="penjualan" id={s.id} done={q.reload} />}</> };
    })} />}</Load>
    {struk && <Receipt lines={strukSale(struk)} onClose={() => setStruk(null)} />}
    {bon && <Modal title={"Pelunasan bon " + bon.s.customer} onClose={() => setBon(null)} width={400}>
      {me.role !== "kasir" && <F l="Tanggal"><Inp f={bon} set={setBon} k="d" type="date" /></F>}
      <F l="Jumlah"><Inp f={bon} set={setBon} k="amt" type="number" /></F>
      <F l="Cara" hint="Potong gaji dicatat masuk ke Bank BSI. Catat saat dananya benar-benar diterima."><Sel f={bon} set={setBon} k="method" opts={["tunai", "transfer", "qris", "potong_gaji"].map((m) => [m, METHOD[m]])} /></F>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_sale_settle", { sid: bon.s.id, d: bon.d, amt: +bon.amt, method_: bon.method }))) { setBon(null); q.reload(); } }}>Simpan</Btn></div></Modal>}
  </>;
}

export function Pembelian({ unit }) {
  const [r, set] = useState({ from: monthStart(), to: today() });
  const q = useData("api_purchases", { u: unit, d_from: r.from, d_to: r.to }); const pq = useData("api_products", { u: unit });
  const [form, setForm] = useState(null); const [pay, setPay] = useState(null); const [run, busy] = useAction();
  const open = () => setForm({ d: today(), supplier: "", method: "tunai", items: [{ product_id: "", qty: 1, cost: "" }] });
  const setItem = (i, v) => setForm({ ...form, items: form.items.map((x, k) => (k === i ? { ...x, ...v } : x)) });
  const goods = (pq.data || []).filter((p) => p.kind === "barang" && p.active);
  return <><Head title="Pembelian Barang"><Btn v="accent" onClick={open} disabled={!goods.length}>+ Pembelian Baru</Btn></Head>
    {pq.data && !goods.length && <div className="note">Daftarkan barang di menu Inventory terlebih dahulu.</div>}
    <Range r={r} set={set} />
    <Load q={q}>{(list) => <Table name="pembelian" title="Laporan Pembelian" sub={`${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Tanggal", "No", "Pemasok", "Rincian", "Cara", "Total", "Status"]} rows={list.map((p) => ({ key: p.id,
      c: [tgl(p.pdate), p.no, p.supplier || "-", (p.items || []).map((i) => `${i.name} × ${qty(i.qty)}`).join(", "), METHOD[p.method], +p.total, p.voided ? <Badge t="bad">Batal</Badge> : p.paid_date ? <Badge t="ok">Lunas</Badge> : <Badge t="warn">Utang</Badge>],
      act: <>{!p.voided && !p.paid_date && <Btn sm v="accent" onClick={() => setPay({ p, d: today(), method: "tunai" })}>Bayar</Btn>} {!p.voided && <VoidBtn kind="pembelian" id={p.id} done={() => { q.reload(); pq.reload(); }} />}</> }))} />}</Load>
    {form && <Modal title="Pembelian Barang" onClose={() => setForm(null)} width={680}>
      <div className="grid2"><F l="Tanggal"><Inp f={form} set={setForm} k="d" type="date" /></F><F l="Pemasok"><Inp f={form} set={setForm} k="supplier" /></F>
        <F l="Cara bayar"><Sel f={form} set={setForm} k="method" opts={["tunai", "transfer", "tempo"].map((m) => [m, METHOD[m]])} /></F></div>
      {form.items.map((x, i) => <div className="row" key={i} style={{ marginBottom: 7, flexWrap: "nowrap" }}>
        <select style={{ flex: 2, minWidth: 0 }} value={x.product_id} onChange={(e) => setItem(i, { product_id: e.target.value, cost: Math.round(goods.find((g) => g.id === +e.target.value)?.cost || 0) || "" })}><option value="">Pilih barang…</option>{goods.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.uom})</option>)}</select>
        <input style={{ flex: 1, minWidth: 0 }} type="number" placeholder="Jumlah" value={x.qty} onChange={(e) => setItem(i, { qty: e.target.value })} />
        <input style={{ flex: 1, minWidth: 0 }} type="number" placeholder="Harga beli/satuan" value={x.cost} onChange={(e) => setItem(i, { cost: e.target.value })} />
        <Btn v="danger" sm onClick={() => setForm({ ...form, items: form.items.filter((_, k) => k !== i) })}>×</Btn></div>)}
      <div className="row" style={{ justifyContent: "space-between", marginTop: 10 }}><Btn v="ghost" onClick={() => setForm({ ...form, items: [...form.items, { product_id: "", qty: 1, cost: "" }] })}>+ Baris</Btn>
        <b>Total {rp(sum(form.items, (x) => x.qty * x.cost))}</b>
        <Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_purchase", { u: unit, d: form.d, supplier_: form.supplier, method_: form.method, items: form.items.filter((x) => x.product_id).map((x) => ({ product_id: +x.product_id, qty: +x.qty, cost: x.cost === "" ? null : +x.cost })) }))) { setForm(null); q.reload(); pq.reload(); } }}>Simpan</Btn></div>
    </Modal>}
    {pay && <Modal title={"Bayar utang " + pay.p.no} onClose={() => setPay(null)} width={380}><F l="Tanggal"><Inp f={pay} set={setPay} k="d" type="date" /></F><F l="Cara"><Sel f={pay} set={setPay} k="method" opts={[["tunai", "Tunai"], ["transfer", "Transfer"]]} /></F><p>Jumlah: <b>{rp(pay.p.total)}</b></p>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_purchase_pay", { pid: pay.p.id, d: pay.d, method_: pay.method }))) { setPay(null); q.reload(); } }}>Bayar</Btn></div></Modal>}
  </>;
}

export function Inventory({ unit }) {
  const { me, units, accounts } = useApp(); const q = useData("api_products", { u: unit });
  const [form, setForm] = useState(null); const [op, setOp] = useState(null); const [mv, setMv] = useState(null); const [s, setS] = useState(""); const [run, busy] = useAction();
  const u = units.find((x) => x.id === unit);
  const edit = (p) => setForm(p ? { ...p, parts: p.parts.map((x) => ({ ...x })) } : { unit_id: unit, name: "", sku: "", barcode: "", uom: "pcs", kind: "barang", price: "", min_stock: 0, active: true, parts: [] });
  const contras = [u.cogs_acc, ...(me.role === "super_admin" ? ["1501", "3301", "3101"].filter((c) => c !== u.cogs_acc) : [])];
  return <><Head title="Inventory" sub="Barang stok, jasa per lembar, dan paket"><Btn v="accent" onClick={() => edit()}>+ Barang / Jasa</Btn></Head>
    <Load q={q}>{(list) => {
      const goods = list.filter((p) => p.kind === "barang");
      return <><div className="stats"><Stat t="p" l="Nilai persediaan" v={rp(sum(goods, (p) => p.stock * p.cost))} /><Stat l="Jumlah barang" v={goods.length} /><Stat t="a" l="Stok menipis" v={goods.filter((p) => p.active && +p.stock <= +p.min_stock).length} /></div>
        <input className="noprint" placeholder="Cari…" value={s} onChange={(e) => setS(e.target.value)} style={{ maxWidth: 300, marginBottom: 8 }} />
        <Table name="inventory" title={"Daftar Persediaan " + u.name} cols={["Kode/Barcode", "Nama", "Jenis", "Satuan", "Stok", "Harga Modal", "Harga Jual", "Nilai Stok"]} rows={list.filter((p) => (p.name + p.sku + p.barcode).toLowerCase().includes(s.toLowerCase())).map((p) => ({ key: p.id,
          c: [p.barcode || p.sku || "-", <>{p.name} {!p.active && <Badge>nonaktif</Badge>} {p.kind === "barang" && p.active && +p.stock <= +p.min_stock && <Badge t="bad">menipis</Badge>}</>, p.kind === "jasa" ? "Jasa/Paket" : "Barang", p.uom, p.kind === "barang" ? qty(p.stock) : "-", p.kind === "barang" ? +p.cost : "", +p.price, p.kind === "barang" ? p.stock * p.cost : ""],
          act: <><Btn sm v="ghost" onClick={() => edit(p)}>Edit</Btn> {p.kind === "barang" && <><Btn sm v="ghost" onClick={() => setOp({ p, d: today(), qty: +p.stock, cost: Math.round(p.cost * 100) / 100, contra: u.cogs_acc, note: "" })}>Opname</Btn> <Btn sm v="ghost" onClick={async () => { const m = await run(() => rpc("api_stock_moves", { pid: p.id }), ""); if (m) setMv({ p, m }); }}>Kartu</Btn></>}</> }))} /></>;
    }}</Load>
    {form && <Modal title={form.id ? "Edit " + form.name : "Barang / Jasa Baru"} onClose={() => setForm(null)} width={640}>
      <div className="grid2"><F l="Nama *"><Inp f={form} set={setForm} k="name" /></F><F l="Jenis"><Sel f={form} set={setForm} k="kind" opts={[["barang", "Barang (punya stok)"], ["jasa", "Jasa / Paket (fotokopi, jilid, paket)"]]} /></F>
        <F l="Barcode" hint="Klik kolom ini lalu pindai"><Inp f={form} set={setForm} k="barcode" /></F><F l="Kode barang"><Inp f={form} set={setForm} k="sku" /></F>
        <F l="Satuan"><Inp f={form} set={setForm} k="uom" placeholder="pcs, lembar, paket, rim" /></F><F l="Harga jual (Rp)"><Inp f={form} set={setForm} k="price" type="number" /></F>
        {form.kind === "barang" && <F l="Batas stok minimum"><Inp f={form} set={setForm} k="min_stock" type="number" /></F>}
        <F l="Status"><label className="row"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Aktif dijual</label></F></div>
      {form.kind === "jasa" && <div className="note"><b>Bahan yang berkurang tiap 1 {form.uom || "satuan"} terjual</b><div style={{ margin: "4px 0 8px" }}>Contoh fotokopi 1 lembar: kertas = 0,002 rim, toner = 0,0002 botol.</div>
        {form.parts.map((x, i) => <div className="row" key={i} style={{ marginBottom: 6, flexWrap: "nowrap" }}><select value={x.part_id} onChange={(e) => setForm({ ...form, parts: form.parts.map((y, k) => (k === i ? { ...y, part_id: +e.target.value } : y)) })} style={{ flex: 2 }}><option value="">Pilih bahan…</option>{(q.data || []).filter((p) => p.kind === "barang").map((p) => <option key={p.id} value={p.id}>{p.name} ({p.uom})</option>)}</select>
          <input type="number" step="any" style={{ flex: 1 }} value={x.qty} onChange={(e) => setForm({ ...form, parts: form.parts.map((y, k) => (k === i ? { ...y, qty: e.target.value } : y)) })} /><Btn sm v="danger" onClick={() => setForm({ ...form, parts: form.parts.filter((_, k) => k !== i) })}>×</Btn></div>)}
        <Btn sm v="ghost" onClick={() => setForm({ ...form, parts: [...form.parts, { part_id: "", qty: 1 }] })}>+ Bahan</Btn></div>}
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_product_save", { f: { ...form, parts: form.kind === "jasa" ? form.parts.filter((x) => x.part_id) : [] } }))) { setForm(null); q.reload(); } }}>Simpan</Btn></div>
    </Modal>}
    {op && <Modal title={"Stok opname / stok awal: " + op.p.name} onClose={() => setOp(null)} width={440}>
      <div className="grid2"><F l="Tanggal"><Inp f={op} set={setOp} k="d" type="date" /></F><F l={`Stok sebenarnya (${op.p.uom})`}><Inp f={op} set={setOp} k="qty" type="number" /></F></div>
      <F l="Harga modal per satuan"><Inp f={op} set={setOp} k="cost" type="number" /></F>
      <F l="Akun lawan selisih nilai" hint="Selisih opname rutin: HPP. Stok awal fotokopi dari dana modal: 1501."><Sel f={op} set={setOp} k="contra" opts={contras.map((c) => [c, `${c} · ${accounts.find((a) => a.code === c)?.name}`])} /></F>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_stock_adjust", { pid: op.p.id, d: op.d, qty_new: +op.qty, cost_new: +op.cost, contra: op.contra, note_: op.note }))) { setOp(null); q.reload(); } }}>Simpan</Btn></div></Modal>}
    {mv && <Modal title={"Kartu stok: " + mv.p.name} onClose={() => setMv(null)}><Table cols={["Tanggal", "Jenis", "Keterangan", "Perubahan"]} rows={mv.m.map((m) => ({ key: m.id, c: [tgl(m.mdate), m.kind, m.note, qty(m.qty)] }))} /></Modal>}
  </>;
}

function LapPenjualan({ unit }) {
  const [r, set] = useState({ from: monthStart(), to: today() }); const q = useData("api_sales", { u: unit, d_from: r.from, d_to: r.to });
  const [v, setV] = useState("trx"); const sub = `${tgl(r.from)} s.d. ${tgl(r.to)}`;
  return <><Range r={r} set={set} /><Load q={q}>{(all) => {
    const list = all.filter((s) => !s.voided && s.sdate >= r.from && s.sdate <= r.to).reverse();
    const items = list.flatMap((s) => s.items || []); const per = {};
    items.forEach((i) => { const p = (per[i.name] = per[i.name] || { q: 0, v: 0, c: 0 }); p.q += +i.qty; p.v += i.qty * i.price; p.c += +i.cost_total; });
    const total = sum(list, (s) => s.total), hpp = sum(items, (i) => i.cost_total);
    return <><div className="stats"><Stat t="p" l="Total penjualan" v={rp(total)} note={list.length + " transaksi"} /><Stat l="HPP" v={rp(hpp)} /><Stat t="a" l="Laba kotor" v={rp(total - hpp)} />
      {["tunai", "transfer", "qris", "bon"].map((m) => <Stat key={m} l={METHOD[m]} v={rp(sum(list.filter((s) => s.method === m), (s) => s.total))} />)}</div>
      <Tabs v={v} set={setV} tabs={[["trx", "Per transaksi"], ["brg", "Per barang / jasa"]]} />
      {v === "trx" ? <Table name="penjualan" title="Laporan Penjualan" sub={sub} cols={["Tanggal", "No", "Pelanggan", "Cara", "Diskon", "Total"]} rows={[...list.map((s) => ({ key: s.id, c: [tgl(s.sdate), s.no, s.customer || "-", METHOD[s.method], +s.discount, +s.total] })), { s: "b", c: ["TOTAL", "", "", "", sum(list, (s) => s.discount), total] }]} />
        : <Table name="penjualan-barang" title="Penjualan per Barang" sub={sub} cols={["Barang / Jasa", "Jumlah", "Penjualan", "HPP", "Laba Kotor"]} rows={Object.entries(per).sort((a, b) => b[1].v - a[1].v).map(([n, p]) => ({ key: n, c: [n, qty(p.q), p.v, p.c, p.v - p.c] }))} />}</>;
  }}</Load></>;
}
export function Laporan({ unit }) {
  const [t, set] = useState("jual"); const C = { jual: LapPenjualan, lr: LabaRugi, ns: NeracaSaldo, kas: ArusKas, neraca: Neraca }[t];
  return <><Head title="Laporan Unit" /><Tabs v={t} set={set} tabs={[["jual", "Penjualan"], ["lr", "Laba Rugi"], ["ns", "Neraca Saldo"], ["kas", "Arus Kas"], ["neraca", "Neraca"]]} /><C key={t} unit={unit} /></>;
}
