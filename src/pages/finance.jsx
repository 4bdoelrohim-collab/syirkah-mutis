import React, { useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { rpc, num, rp, tgl, today, days, sum, yearStart } from "../lib.js";
import { useApp, useData, useAction, Load, Table, Tabs, Head, Btn, F, Inp, Sel, Modal, VoidBtn, Stat, Badge, Receipt } from "../ui.jsx";
import { Akuntansi, KasBank } from "./reports.jsx";

const AKAD = [["Murabahah", "Murabahah (jual beli)"], ["Ijarah", "Ijarah (sewa/jasa)"], ["Multijasa", "Multijasa"]];
const sisa = (k) => sum(k.schedule, (j) => j.amount - j.paid);
const open = (k) => (k.status === "aktif" ? k.schedule.filter((j) => +j.paid < +j.amount) : []);
const total = (k) => +k.principal + +k.margin + +k.admin_fee;
const tangguhan = (k) => (sisa(k) * (+k.margin + +k.admin_fee)) / total(k);
const dueList = (contracts) => contracts.flatMap((k) => open(k).map((j) => ({ ...j, k, sisa: j.amount - j.paid, telat: days(j.due, today()) }))).sort((a, b) => (a.due < b.due ? -1 : 1));
const StatusBadge = ({ k }) => {
  const t = Math.max(0, ...open(k).map((j) => days(j.due, today())));
  return k.status === "diajukan" ? <Badge t="warn">Diajukan</Badge> : k.status === "lunas" ? <Badge t="ok">Lunas</Badge> : k.status === "aktif" ? (t > 30 ? <Badge t="bad">Macet</Badge> : t > 0 ? <Badge t="warn">Telat {t}h</Badge> : <Badge>Berjalan</Badge>) : <Badge t="bad">{k.status}</Badge>;
};
const Finance = ({ unit, children }) => { const q = useData("api_finance", { u: unit }); return <Load q={q}>{(d) => children(d, q.reload)}</Load>; };

export function DashboardFinance({ unit }) {
  const { units, accounts } = useApp(); const q = useData("api_ledger", { d_from: yearStart(), d_to: today(), u: unit });
  return <><Head title="Dashboard Pembiayaan" sub={units.find((x) => x.id === unit).name + " · " + tgl(today())} />
    <Finance unit={unit}>{(d) => <Load q={q}>{(l) => {
      const bal = (a) => sum(l.opening.filter((x) => x.a === a), (x) => x.b) + sum(l.lines.filter((x) => x.a === a), (x) => x.db - x.cr);
      const inc = (ls) => sum(ls.filter((x) => accounts.find((a) => a.code === x.a)?.grp === "Pendapatan"), (x) => x.cr - x.db);
      const month = today().slice(0, 7);
      const beban = sum(l.lines.filter((x) => x.d.startsWith(month) && ["Beban", "HPP"].includes(accounts.find((a) => a.code === x.a)?.grp)), (x) => x.db - x.cr);
      const chart = Array.from({ length: 6 }, (_, i) => { const t = new Date(today().slice(0, 7) + "-15"); t.setMonth(t.getMonth() - 5 + i); const k = t.toISOString().slice(0, 7); return { bulan: t.toLocaleDateString("id-ID", { month: "short" }), margin: Math.round(inc(l.lines.filter((x) => x.d.startsWith(k)))) }; });
      const due = dueList(d.contracts).filter((j) => j.telat >= -7);
      return <><div className="stats"><Stat t="p" l="Piutang pembiayaan (neto)" v={rp(bal("1301") + bal("1302"))} note="menurut buku besar" /><Stat l="Kas pembiayaan" v={rp(bal("1104"))} /><Stat l="Porsi Bank BSI unit ini" v={rp(bal("1101"))} />
        <Stat t="a" l="Pembayaran hari ini" v={rp(sum(d.payments.filter((p) => !p.voided && p.pdate === today()), (p) => p.amount))} /><Stat l="Laba bulan berjalan" v={rp(inc(l.lines.filter((x) => x.d.startsWith(month))) - beban)} /><Stat l="Akad aktif" v={d.contracts.filter((k) => k.status === "aktif").length} note={d.contracts.filter((k) => k.status === "diajukan").length + " menunggu persetujuan"} /></div>
        <div className="split"><div className="card pad"><h3>Pendapatan · 6 bulan terakhir</h3><div style={{ height: 240 }}><ResponsiveContainer><BarChart data={chart}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="bulan" /><YAxis width={55} tickFormatter={(v) => (v / 1e6).toFixed(0) + "jt"} /><Tooltip formatter={(v) => rp(v)} /><Bar dataKey="margin" name="Pendapatan" fill="#0F3D3A" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
          <div className="card pad" style={{ maxHeight: 310 }}><h3>Jatuh tempo & tunggakan ({due.length})</h3>{due.map((j, i) => <div key={i} className="row" style={{ justifyContent: "space-between", padding: "7px 0", borderBottom: "1px solid var(--line2)" }}><div>{j.k.customer}<div style={{ color: "var(--faint)", fontSize: 11 }}>{j.k.no} · ke-{j.no} · {tgl(j.due)}</div></div><Badge t={j.telat > 0 ? "bad" : "warn"}>{rp(j.sisa)}</Badge></div>)}</div></div></>;
    }}</Load>}</Finance></>;
}

const emptyC = { name: "", nik: "", no_kk: "", address: "", phone: "", job: "", employer: "", income: "", guarantor: "", guarantor_phone: "", guarantor_rel: "", note: "" };
function readImage(file, cb, toast) {
  if (!file) return; const img = new Image(); const url = URL.createObjectURL(file);
  img.onload = () => { const s = Math.min(1, 1200 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = img.width * s; c.height = img.height * s; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); cb(c.toDataURL("image/jpeg", 0.75)); };
  img.onerror = () => toast("Berkas bukan gambar", true); img.src = url;
}
export function Nasabah({ unit }) {
  const { me, toast } = useApp(); const boss = me.role !== "kasir";
  const [form, setForm] = useState(null); const [det, setDet] = useState(null); const [s, setS] = useState(""); const [run, busy] = useAction();
  return <Finance unit={unit}>{(d, reload) => {
    const full = async (c) => run(() => rpc("api_customer", { cid: c.id }), "");
    return <><Head title="Data Nasabah" sub={d.customers.length + " nasabah terdaftar"}>{boss && <Btn v="accent" onClick={() => setForm({ ...emptyC, unit_id: unit })}>+ Tambah Nasabah</Btn>}</Head>
      <input placeholder="Cari nama, NIK, atau telepon…" value={s} onChange={(e) => setS(e.target.value)} style={{ maxWidth: 320, marginBottom: 10 }} />
      <Table cols={["Nama", "NIK", "Telepon", "Pekerjaan", "Penjamin", "Akad Aktif"]} rows={d.customers.filter((c) => (c.name + c.nik + c.phone).toLowerCase().includes(s.toLowerCase())).map((c) => ({ key: c.id, onClick: async () => { const x = await full(c); if (x) setDet(x); },
        c: [c.name, c.nik || "-", c.phone || "-", c.job || "-", c.guarantor || "-", String(d.contracts.filter((k) => k.customer_id === c.id && k.status === "aktif").length)],
        act: boss ? <><Btn sm v="ghost" onClick={async () => { const x = await full(c); if (x) setForm(x); }}>Edit</Btn> {me.role === "super_admin" && <Btn sm v="danger" onClick={async () => { if (confirm("Hapus nasabah ini?") && (await run(() => rpc("api_customer_delete", { cid: c.id }), "Dihapus"))) reload(); }}>Hapus</Btn>}</> : null }))} />
      {form && <Modal title={form.id ? "Edit Nasabah" : "Tambah Nasabah"} onClose={() => setForm(null)} width={660}>
        <div className="grid2"><F l="Nama lengkap *"><Inp f={form} set={setForm} k="name" /></F><F l="NIK"><Inp f={form} set={setForm} k="nik" /></F><F l="No. Kartu Keluarga"><Inp f={form} set={setForm} k="no_kk" /></F><F l="No. Telepon"><Inp f={form} set={setForm} k="phone" /></F></div>
        <F l="Alamat"><textarea value={form.address || ""} onChange={(e) => setForm({ ...form, address: e.target.value })} /></F>
        <div className="grid2"><F l="Pekerjaan"><Inp f={form} set={setForm} k="job" /></F><F l="Instansi"><Inp f={form} set={setForm} k="employer" /></F><F l="Penghasilan per bulan"><Inp f={form} set={setForm} k="income" type="number" /></F><F l="Nama penjamin"><Inp f={form} set={setForm} k="guarantor" /></F><F l="Telepon penjamin"><Inp f={form} set={setForm} k="guarantor_phone" /></F><F l="Hubungan"><Inp f={form} set={setForm} k="guarantor_rel" /></F>
          {[["photo_ktp", "Foto KTP"], ["photo_kk", "Foto KK"]].map(([k, l]) => <F key={k} l={l}><input type="file" accept="image/*" onChange={(e) => readImage(e.target.files[0], (b) => setForm((x) => ({ ...x, [k]: b })), toast)} />{form[k] && <img src={form[k]} alt={l} style={{ maxWidth: "100%", maxHeight: 100, marginTop: 6 }} />}</F>)}</div>
        <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_customer_save", { f: { ...form, unit_id: unit } }))) { setForm(null); reload(); } }}>Simpan</Btn></div></Modal>}
      {det && <Modal title={det.name} onClose={() => setDet(null)}>
        <p>NIK: {det.nik || "-"} · KK: {det.no_kk || "-"}<br />Telepon: {det.phone || "-"}<br />Alamat: {det.address || "-"}<br />Pekerjaan: {det.job || "-"} {det.employer && `(${det.employer})`}<br />Penjamin: {det.guarantor || "-"} {det.guarantor_phone} {det.guarantor_rel && `(${det.guarantor_rel})`}</p>
        <div className="row">{[det.photo_ktp, det.photo_kk].filter(Boolean).map((p, i) => <img key={i} src={p} alt="dokumen" style={{ maxHeight: 130 }} />)}</div>
        <h3 style={{ margin: "12px 0 8px" }}>Riwayat pembiayaan</h3>
        <Table cols={["No. Akad", "Barang", "Nilai", "Sisa", "Status"]} rows={d.contracts.filter((k) => k.customer_id === det.id).map((k) => ({ key: k.id, c: [k.no, k.item || "-", +k.principal, sisa(k), <StatusBadge k={k} />] }))} /></Modal>}
    </>;
  }}</Finance>;
}

function AkadForm({ init, customers, onClose, onSaved }) {
  const [f, set] = useState(init); const [run, busy] = useAction(); const locked = f.id && f.status !== "diajukan";
  const pr = +f.principal || 0, mg = +f.margin || 0, tot = pr + mg + (+f.admin_fee || 0) - (+f.dp || 0);
  const p = { disabled: locked };
  return <Modal title={f.id ? "Akad " + f.no : "Pengajuan Pembiayaan Baru"} onClose={onClose} width={660}>
    {locked && <div className="note">Akad sudah diproses. Hanya catatan yang dapat diubah; kesalahan nilai diperbaiki dengan pembatalan oleh Super Admin.</div>}
    <div className="grid2"><F l="Nasabah *"><Sel f={f} set={set} k="customer_id" {...p} opts={[["", "Pilih nasabah…"], ...customers.map((c) => [c.id, c.name])]} /></F><F l="Jenis akad"><Sel f={f} set={set} k="akad" {...p} opts={AKAD} /></F>
      <F l="Barang / jasa"><Inp f={f} set={set} k="item" {...p} /></F><F l="Tanggal akad"><Inp f={f} set={set} k="adate" type="date" {...p} /></F>
      <F l="Harga modal / nilai pembiayaan *"><Inp f={f} set={set} k="principal" type="number" {...p} /></F>
      <F l={f.akad === "Murabahah" ? "Margin (Rp)" : "Ujrah (Rp)"} hint={pr ? `${((mg / pr) * 100).toFixed(2)}% dari modal` : ""}><Inp f={f} set={set} k="margin" type="number" {...p} /></F>
      {!locked && <F l="Hitung margin dari persen" hint="Opsional"><input type="number" placeholder="mis. 20" onChange={(e) => set({ ...f, margin: Math.round((pr * e.target.value) / 100) })} /></F>}
      <F l="Biaya admin (Rp)"><Inp f={f} set={set} k="admin_fee" type="number" {...p} /></F><F l="Uang muka / DP (Rp)"><Inp f={f} set={set} k="dp" type="number" {...p} /></F><F l="Tenor (bulan) *"><Inp f={f} set={set} k="tenor" type="number" {...p} /></F>
      <F l="Pencairan dari"><Sel f={f} set={set} k="method" {...p} opts={[["bank", "Bank BSI"], ["tunai", "Kas Pembiayaan"]]} /></F></div>
    <F l="Catatan"><textarea value={f.note || ""} onChange={(e) => set({ ...f, note: e.target.value })} /></F>
    {!locked && pr > 0 && f.tenor > 0 && <div className="note">Total tagihan setelah DP: <b>{rp(tot)}</b><br />Angsuran per bulan: <b>{rp(Math.floor(tot / f.tenor))}</b> (selisih pembulatan di angsuran terakhir)</div>}
    <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_contract_save", { f: { ...f, customer_id: f.customer_id || 0 } }), "Pengajuan tersimpan")) onSaved(); }}>Simpan</Btn></div>
  </Modal>;
}
function UbahNilai({ k, onClose, onSaved }) {
  const [f, set] = useState({ principal: +k.principal, margin: +k.margin, admin_fee: +k.admin_fee, lawan: "bank", reason: "" }); const [run, busy] = useAction();
  const sisaLama = sisa(k), tot0 = +k.principal + +k.margin + +k.admin_fee, tot = (+f.principal || 0) + (+f.margin || 0) + (+f.admin_fee || 0), sisaBaru = sisaLama + tot - tot0, dp = (+f.principal || 0) - +k.principal;
  const open = k.schedule.filter((j) => j.amount - j.paid > 0).length;
  return <Modal title={"Ubah nilai akad " + k.no} onClose={onClose} width={560}>
    <div className="note">Akad berjalan: <b>{k.customer}</b>. Angsuran yang sudah lunas tidak berubah; selisih dibagi rata ke {open} angsuran yang belum lunas. Jurnal koreksi dibuat otomatis dan tercatat di log.</div>
    <div className="grid2"><F l="Harga modal / nilai pembiayaan"><Inp f={f} set={set} k="principal" type="number" /></F>
      <F l={k.akad === "Murabahah" ? "Margin (Rp)" : "Ujrah (Rp)"}><Inp f={f} set={set} k="margin" type="number" /></F>
      <F l="Biaya admin (Rp)"><Inp f={f} set={set} k="admin_fee" type="number" /></F>
      {dp !== 0 && <F l={"Selisih modal " + (dp > 0 ? "(tambah)" : "(kurang)") + " dicatat ke"}><Sel f={f} set={set} k="lawan" opts={[["bank", "Bank BSI"], ["tunai", "Kas Pembiayaan"], ["ekuitas", "Saldo Laba (koreksi data awal, tanpa uang)"]]} /></F>}</div>
    <F l="Alasan perubahan *"><textarea value={f.reason} onChange={(e) => set({ ...f, reason: e.target.value })} /></F>
    <div className="note">Total akad: {rp(tot0)} → <b>{rp(tot)}</b><br />Sisa tagihan: {rp(sisaLama)} → <b>{rp(sisaBaru)}</b></div>
    <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (confirm("Simpan perubahan nilai akad " + k.no + "?") && (await run(() => rpc("api_contract_adjust", { cid: k.id, pr: +f.principal, mg: +f.margin || 0, ad: +f.admin_fee || 0, lawan: f.lawan, reason: f.reason }), "Nilai akad diperbarui"))) onSaved(); }}>Simpan Perubahan</Btn></div>
  </Modal>;
}
function Jadwal({ k, children }) {
  return <Table name={"jadwal-" + k.no.replaceAll("/", "-")} title={"Jadwal Angsuran " + k.no} sub={k.customer} cols={["Ke", "Jatuh Tempo", "Angsuran", "Dibayar", "Sisa", "Status"]} rows={k.schedule.map((j) => { const t = days(j.due, today()), r = j.amount - j.paid; return { key: j.no, c: [String(j.no), tgl(j.due), +j.amount, +j.paid, r, r <= 0 ? <Badge t="ok">Lunas</Badge> : k.status === "aktif" && t > 0 ? <Badge t="bad">Telat {t}h</Badge> : <Badge>Belum</Badge>], act: children?.(j) }; })} />;
}
export function Pengajuan({ unit }) {
  const { me } = useApp(); const [form, setForm] = useState(null); const [adj, setAdj] = useState(null); const [det, setDet] = useState(null); const [run, busy] = useAction(); const [t, setT] = useState("diajukan"); const [s, setS] = useState("");
  return <Finance unit={unit}>{(d, reload) => {
    const k = det && d.contracts.find((x) => x.id === det);
    const list = d.contracts.filter((x) => (t === "semua" || x.status === t) && (x.no + x.customer).toLowerCase().includes(s.toLowerCase()));
    const decide = async (x, ok) => { if (confirm(ok ? `Setujui & cairkan ${x.no} (${rp(x.principal)}) per ${tgl(x.adate)}?` : "Tolak pengajuan ini?") && (await run(() => rpc("api_contract_decide", { cid: x.id, approve: ok }), ok ? "Disetujui dan dicairkan" : "Ditolak"))) reload(); };
    return <><Head title="Pengajuan Pembiayaan" sub={d.contracts.length + " akad tercatat"}><Btn v="accent" disabled={!d.customers.length} onClick={() => setForm({ unit_id: unit, customer_id: "", akad: "Murabahah", item: "", principal: "", margin: "", admin_fee: "", dp: "", tenor: "", adate: today(), method: "bank", note: "" })}>+ Pengajuan Baru</Btn></Head>
      <Tabs v={t} set={setT} tabs={[["diajukan", "Menunggu persetujuan"], ["aktif", "Aktif"], ["lunas", "Lunas"], ["semua", "Semua"]]} />
      <input placeholder="Cari nasabah / no akad…" value={s} onChange={(e) => setS(e.target.value)} style={{ maxWidth: 320, marginBottom: 10 }} />
      <Table cols={["No. Akad", "Nasabah", "Jenis", "Barang", "Modal", "Margin", "Tenor", "Status"]} rows={list.map((x) => ({ key: x.id, onClick: () => setDet(x.id), c: [x.no, x.customer, x.akad, x.item || "-", +x.principal, +x.margin, x.tenor + " bln", <StatusBadge k={x} />],
        act: <>{x.status === "diajukan" && <><Btn sm v="accent" disabled={busy} onClick={() => decide(x, true)}>Setujui</Btn> <Btn sm v="danger" disabled={busy} onClick={() => decide(x, false)}>Tolak</Btn> </>}<Btn sm v="ghost" onClick={() => setForm(x)}>Edit</Btn> {x.status === "aktif" && me.role === "super_admin" && <><Btn sm v="ghost" onClick={() => setAdj(x.id)}>Ubah Nilai</Btn> </>}{["aktif", "lunas", "diajukan"].includes(x.status) && !x.imported && <VoidBtn kind="akad" id={x.id} done={reload} />}</> }))} />
      {form && <AkadForm init={form} customers={d.customers} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      {adj && d.contracts.find((x) => x.id === adj) && <UbahNilai k={d.contracts.find((x) => x.id === adj)} onClose={() => setAdj(null)} onSaved={() => { setAdj(null); reload(); }} />}
      {k && <Modal title={"Akad " + k.no} onClose={() => setDet(null)} width={760}><p>{k.customer} · {k.akad} · {k.item || "-"} · {tgl(k.adate)}<br />Modal {rp(k.principal)} · Margin {rp(k.margin)} · Admin {rp(k.admin_fee)} · DP {rp(k.dp)} · {k.tenor} bulan<br />{k.note}</p><Jadwal k={k} /></Modal>}
    </>;
  }}</Finance>;
}

const strukBayar = (p) => [["No", p.no], ["Tanggal", tgl(p.pdate)], ["Akad", p.contract_no], ["Nasabah", p.customer], "-", ["Dibayar", rp(p.amount)], ["Cara", p.method === "tunai" ? "Tunai" : p.method], ...(p.sisa != null ? [["Sisa tagihan", rp(p.sisa)]] : [])];
export function Pembayaran({ unit }) {
  const { me } = useApp(); const [sel, setSel] = useState(null); const [s, setS] = useState(""); const [pay, setPay] = useState(null); const [struk, setStruk] = useState(null); const [run, busy] = useAction();
  return <><Head title="Pembayaran Angsuran" sub="Catat pembayaran (boleh sebagian) dan cetak bukti. Tanpa denda." />
    <Finance unit={unit}>{(d, reload) => {
      const aktif = d.contracts.filter((k) => k.status === "aktif" && (k.customer + k.no).toLowerCase().includes(s.toLowerCase()));
      const k = d.contracts.find((x) => x.id === sel);
      return <><div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,2fr)" }}>
        <div><input placeholder="Cari nasabah / no akad…" value={s} onChange={(e) => setS(e.target.value)} style={{ marginBottom: 8 }} /><div className="card" style={{ maxHeight: 480 }}><table><tbody>{aktif.map((x) => <tr key={x.id} className={"click " + (x.id === sel ? "sel" : "")} onClick={() => setSel(x.id)}><td><b>{x.customer}</b><div style={{ fontSize: 11, color: "var(--faint)" }}>{x.no} · {x.item}</div></td><td className="num">{num(sisa(x))}</td></tr>)}</tbody></table>{!aktif.length && <div className="empty">Tidak ada akad berjalan.</div>}</div></div>
        <div>{!k ? <div className="card empty">Pilih akad di sebelah kiri.</div> : <><div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}><div><h3>{k.customer}</h3>{k.no} · sisa tagihan {rp(sisa(k))}</div>
          {k.status === "aktif" && <Btn v="accent" onClick={() => { const j = open(k)[0]; setPay({ amt: +(j.amount - j.paid).toFixed(2), d: today(), method: "tunai" }); }}>Bayar</Btn>}</div><Jadwal k={k} /></>}</div></div>
        <h3 style={{ margin: "20px 0 8px" }}>Riwayat pembayaran di aplikasi</h3>
        <Table cols={["Tanggal", "No. Bukti", "Akad", "Nasabah", "Cara", "Jumlah"]} limit={50} empty="Belum ada pembayaran. Riwayat sebelum impor ada di Jurnal Umum." rows={d.payments.filter((p) => !sel || p.contract_id === sel).map((p) => ({ key: p.id, c: [tgl(p.pdate), p.no, p.contract_no, p.customer, p.voided ? <Badge t="bad">Batal</Badge> : p.method, +p.amount], act: !p.voided && <><Btn sm v="ghost" onClick={() => setStruk(p)}>Struk</Btn> <VoidBtn kind="angsuran" id={p.id} done={reload} /></> }))} />
        {pay && k && <Modal title={"Terima angsuran " + k.customer} onClose={() => setPay(null)} width={400}>
          {me.role !== "kasir" && <F l="Tanggal bayar"><Inp f={pay} set={setPay} k="d" type="date" /></F>}
          <F l="Jumlah (Rp)" hint={"Maksimal " + rp(sisa(k)) + ". Kelebihan dari satu angsuran dialokasikan ke angsuran berikutnya."}><Inp f={pay} set={setPay} k="amt" type="number" /></F>
          <div className="row" style={{ marginBottom: 10 }}><Btn sm v="ghost" onClick={() => setPay({ ...pay, amt: +sisa(k).toFixed(2) })}>Lunasi semua</Btn></div>
          <F l="Cara bayar"><Sel f={pay} set={setPay} k="method" opts={[["tunai", "Tunai (Kas Pembiayaan)"], ["transfer", "Transfer (Bank BSI)"], ["qris", "QRIS (Bank BSI)"], ["potong_gaji", "Potong gaji (Bank BSI)"]]} /></F>
          <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { const r = await run(() => rpc("api_pay", { cid: k.id, d: pay.d, amt: +pay.amt, method_: pay.method }), "Pembayaran tersimpan"); if (r) { setPay(null); setStruk(r); reload(); } }}>Konfirmasi Bayar</Btn></div></Modal>}
        {struk && <Receipt lines={strukBayar(struk)} onClose={() => setStruk(null)} />}
      </>;
    }}</Finance></>;
}

export function KasPembiayaan({ unit }) { return <><Head title="Kas & Bank" sub="Penerimaan, pengeluaran, dan transfer. Pencocokan dengan rekening koran ada di Laporan Gabungan." /><KasBank unit={unit} /></>; }
export function AkuntansiPembiayaan({ unit }) { return <><Head title="Akuntansi" sub="Jurnal otomatis dari seluruh transaksi unit" /><Akuntansi unit={unit} /></>; }

export function LaporanPembiayaan({ unit }) {
  const { accounts } = useApp(); const [t, set] = useState("nasabah"); const [bln, setBln] = useState(today().slice(0, 7));
  const m = ["margin", "rekap", "bulanan"].includes(t) ? bln : today().slice(0, 7);
  const from = m + "-01", to = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
  const q = useData("api_ledger", { d_from: from, d_to: to, u: unit });
  const monthly = ["margin", "rekap", "bulanan"].includes(t);
  return <><Head title="Laporan Pembiayaan" />
    <Tabs v={t} set={set} tabs={[["nasabah", "Daftar Nasabah"], ["jalan", "Piutang Berjalan"], ["macet", "Piutang Macet"], ["tempo", "Angsuran Jatuh Tempo"], ["margin", "Pendapatan Margin"], ["rekap", "Rekap Kas"], ["bulanan", "Laporan Bulanan"]]} />
    {monthly && <div className="row noprint" style={{ marginBottom: 10 }}>Bulan <input type="month" value={bln} onChange={(e) => e.target.value && setBln(e.target.value)} /></div>}
    <Finance unit={unit}>{(d) => <Load q={q}>{(l) => {
      const due = dueList(d.contracts), macet = due.filter((j) => j.telat > 30).sort((a, b) => b.telat - a.telat), jalan = d.contracts.filter((k) => k.status === "aktif");
      const grp = (x) => accounts.find((a) => a.code === x.a);
      const cash = l.lines.filter((x) => grp(x).is_cash), inc = l.lines.filter((x) => grp(x).grp === "Pendapatan"), exp = l.lines.filter((x) => ["Beban", "HPP"].includes(grp(x).grp));
      const income = sum(inc, (x) => x.cr - x.db), cost = sum(exp, (x) => x.db - x.cr), masuk = sum(cash, (x) => x.db), keluar = sum(cash, (x) => x.cr);
      const cair = sum(l.lines.filter((x) => x.s === "akad" && x.a === "1301" && x.m.startsWith("Pencairan")), (x) => x.db) + sum(l.lines.filter((x) => x.s === "impor" && x.a === "1401"), (x) => x.db);
      const terima = sum(l.lines.filter((x) => ["angsuran", "akad", "impor"].includes(x.s) && x.a === "1301"), (x) => x.cr);
      const per = bln;
      if (t === "nasabah") return <Table name="daftar-nasabah" title="Daftar Nasabah" cols={["Nama", "NIK", "Telepon", "Pekerjaan", "Alamat"]} rows={d.customers.map((c) => ({ key: c.id, c: [c.name, c.nik || "-", c.phone || "-", c.job || "-", c.address || "-"] }))} />;
      if (t === "jalan") return <><div className="note noprint">Sisa tagihan menurut jadwal akad: <b>{rp(sum(jalan, sisa))}</b>. {to >= today() && <>Piutang menurut buku besar (akun 1301): <b>{rp(sum(l.opening.filter((x) => x.a === "1301"), (x) => x.b) + sum(l.lines.filter((x) => x.a === "1301"), (x) => x.db - x.cr))}</b>. Selisih keduanya berasal dari data template sebelum impor dan perlu ditelusuri.</>}</div><Table name="piutang-berjalan" title="Piutang Berjalan" sub={"Per " + tgl(today())} cols={["No. Akad", "Nasabah", "Barang", "Sisa Tagihan", "Margin Belum Diakui", "Sisa Pokok", "Sisa Angsuran"]} rows={[...jalan.map((k) => ({ key: k.id, c: [k.no, k.customer, k.item, sisa(k), tangguhan(k), sisa(k) - tangguhan(k), open(k).length + " bln"] })), { s: "b", c: ["TOTAL", "", "", sum(jalan, sisa), sum(jalan, tangguhan), sum(jalan, (k) => sisa(k) - tangguhan(k)), ""] }]} /></>;
      if (t === "macet") return <Table name="piutang-macet" title="Piutang Macet" sub="Terlambat lebih dari 30 hari" empty="Tidak ada piutang macet." cols={["No. Akad", "Nasabah", "Angsuran ke", "Jatuh Tempo", "Nilai", "Terlambat"]} rows={[...macet.map((j, i) => ({ key: i, c: [j.k.no, j.k.customer, String(j.no), tgl(j.due), j.sisa, j.telat + " hari"] })), ...(macet.length ? [{ s: "b", c: ["TOTAL", "", "", "", sum(macet, (j) => j.sisa), ""] }] : [])]} />;
      if (t === "tempo") return <Table name="jatuh-tempo" title="Angsuran Jatuh Tempo" cols={["No. Akad", "Nasabah", "Angsuran ke", "Jatuh Tempo", "Nilai"]} rows={due.map((j, i) => ({ key: i, c: [j.k.no, j.k.customer, String(j.no), tgl(j.due), j.sisa] }))} />;
      if (t === "margin") return <Table name={"margin-" + per} title="Pendapatan Margin, Ujrah & Admin" sub={per} cols={["Tanggal", "No. Bukti", "Keterangan", "Akun", "Nilai"]} rows={[...inc.map((x) => ({ key: x.i, c: [tgl(x.d), x.n, x.m, grp(x).name, x.cr - x.db] })), { s: "b", c: ["TOTAL", "", "", "", income] }]} />;
      if (t === "rekap") return <Table name={"rekap-kas-" + per} title="Rekap Kas" sub={per} cols={["Keterangan", "Nilai"]} rows={[{ c: ["Total Penerimaan", masuk] }, { c: ["Total Pengeluaran", keluar] }, { s: "b", c: ["Selisih (Net)", masuk - keluar] }]} />;
      return <><div className="stats"><Stat l="Pencairan / belanja barang" v={rp(cair)} /><Stat l="Angsuran & DP diterima" v={rp(terima)} /><Stat t="p" l="Pendapatan" v={rp(income)} /><Stat l="Beban" v={rp(cost)} /><Stat t="a" l="Laba bersih" v={rp(income - cost)} /></div>
        <Table name={"bulanan-" + per} title="Laporan Bulanan Pembiayaan" sub={per} cols={["Keterangan", "Nilai"]} rows={[{ c: ["Pencairan / belanja barang pembiayaan", cair] }, { c: ["Angsuran & uang muka diterima", terima] }, { c: ["Pendapatan", income] }, { c: ["Beban", cost] }, { s: "b", c: ["Laba Bersih", income - cost] }]} /></>;
    }}</Load>}</Finance></>;
}
