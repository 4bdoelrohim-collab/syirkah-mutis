import React, { useState } from "react";
import { rpc, num, rp, tgl, today, yearStart, sum } from "../lib.js";
import { useApp, useData, useAction, Load, Table, Head, Btn, F, Inp, Sel, Modal, Stat, Badge } from "../ui.jsx";
import { neracaRows, labaRugiRows, arusKas } from "./reports.jsx";

// buku besar gabungan awal tahun s.d. tanggal + data tambahan
function Year({ children }) {
  const { accounts } = useApp(); const [to, set] = useState(today());
  const q = useData("api_ledger", { d_from: yearStart(to), d_to: to, u: null }); const x = useData("api_extra", {});
  return <><div className="row noprint" style={{ marginBottom: 12 }}>Per tanggal <input type="date" value={to} onChange={(e) => e.target.value && set(e.target.value)} /></div>
    <Load q={q}>{(d) => <Load q={x}>{(e) => {
      const cols = [{ id: null, name: "Jumlah" }];
      const bal = (a, part = "all") => (part !== "lines" ? sum(d.opening.filter((o) => o.a === a), (o) => o.b) : 0) + (part !== "opening" ? sum(d.lines.filter((l) => l.a === a), (l) => l.db - l.cr) : 0);
      return children({ d, e, to, bal, lr: labaRugiRows(d, accounts, cols), nr: neracaRows(d, accounts, cols), ak: arusKas(d, accounts, cols), reload: () => { q.reload(); x.reload(); } });
    }}</Load>}</Load></>;
}
function PayModal({ init, onClose, done }) {
  const [f, set] = useState({ d: today(), kas: "1101", ...init }); const [run, busy] = useAction(); const { units, accounts } = useApp();
  return <Modal title={f.title} onClose={onClose} width={420}><F l="Tanggal"><Inp f={f} set={set} k="d" type="date" /></F><F l="Dari rekening"><Sel f={f} set={set} k="kas" opts={accounts.filter((a) => a.is_cash).map((a) => [a.code, a.name])} /></F><F l="Jumlah (Rp)"><Inp f={f} set={set} k="amt" type="number" /></F><F l="Keterangan"><Inp f={f} set={set} k="memo" /></F>
    <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_cash_txn", { u: units.find((u) => u.type === "umum").id, d: f.d, tipe: "pengeluaran", kas: f.kas, lawan: f.lawan, amt: +f.amt, memo_: f.memo }), "Pembayaran dicatat")) done(); }}>Catat Pembayaran</Btn></div></Modal>;
}

function Saham() {
  const { accounts } = useApp(); const [f, set] = useState(null); const [run, busy] = useAction(); const [s, setS] = useState("");
  return <Year>{({ e, bal, reload }) => {
    const h = e.shareholders, total = sum(h, (x) => x.shares * x.price), lembar = sum(h, (x) => x.shares), modal = -bal("3101");
    return <><div className="stats"><Stat t="p" l="Total nominal saham" v={rp(total)} /><Stat l="Jumlah lembar" v={num(lembar)} /><Stat l="Modal saham di neraca" v={rp(modal)} /><Stat t="a" l="Selisih" v={rp(total - modal)} note="Setoran/penarikan modal dicatat lewat Jurnal Manual" /></div>
      <div className="row noprint" style={{ justifyContent: "space-between", marginBottom: 8 }}><input placeholder="Cari…" value={s} onChange={(ev) => setS(ev.target.value)} style={{ maxWidth: 260 }} /><Btn v="accent" onClick={() => set({ name: "", code: "", price: 100000, shares: 0, phone: "", bank_no: "", address: "", note: "" })}>+ Pemegang Saham</Btn></div>
      <Table name="pemegang-saham" title="Data Pemegang Saham" cols={["ID", "Nama", "No HP", "No Rekening", "Lembar", "Nominal", "Persentase"]} rows={h.filter((x) => x.name.toLowerCase().includes(s.toLowerCase())).map((x) => ({ key: x.id, c: [x.code, x.name, x.phone, x.bank_no, +x.shares, x.shares * x.price, (lembar ? (x.shares / lembar) * 100 : 0).toFixed(2) + "%"], act: <><Btn sm v="ghost" onClick={() => set(x)}>Edit</Btn> <Btn sm v="danger" onClick={async () => { if (confirm("Hapus " + x.name + "?") && (await run(() => rpc("api_delete", { kind: "shareholder", rid: x.id }), "Dihapus"))) reload(); }}>Hapus</Btn></> }))} />
      {f && <Modal title="Pemegang Saham" onClose={() => set(null)}><div className="grid2">{[["code", "ID saham"], ["name", "Nama *"], ["phone", "No HP"], ["bank_no", "No rekening"], ["price", "Harga per lembar"], ["shares", "Jumlah lembar"], ["address", "Alamat"], ["note", "Keterangan"]].map(([k, l]) => <F key={k} l={l}><Inp f={f} set={set} k={k} /></F>)}</div><div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_holder_save", { f }))) { set(null); reload(); } }}>Simpan</Btn></div></Modal>}
    </>;
  }}</Year>;
}
function Deviden() {
  const { company } = useApp(); const [pay, set] = useState(null);
  return <Year>{({ e, lr, bal, to, reload }) => {
    const laba = lr.net[0], base = Math.max(laba, 0), alok = [["Dana cadangan", company.pct_cadangan], ["Honor pengelola usaha", company.pct_pengelola], ["Deviden pemegang saham", company.pct_deviden]];
    const dev = (base * company.pct_deviden) / 100, lembar = sum(e.shareholders, (x) => x.shares), dibayar = bal("3401", "lines");
    return <><div className="stats"><Stat t="p" l="Laba bersih tahun berjalan" v={rp(laba)} /><Stat l="Honor & deviden sudah dibayar" v={rp(dibayar)} /></div>
      <div className="row noprint" style={{ marginBottom: 10 }}><Btn v="accent" onClick={() => set({ title: "Bayar honor / deviden", lawan: "3401", amt: "", memo: "Pembayaran deviden " + to.slice(0, 4) })}>Catat pembayaran honor/deviden</Btn></div>
      <Table cols={["Alokasi (atur persen di Pengaturan)", "Persen", "Nominal"]} rows={alok.map(([n, p]) => ({ key: n, c: [n, p + "%", (base * p) / 100] }))} />
      <div style={{ marginTop: 14 }}><Table name="deviden" title="Deviden per Pemegang Saham" sub={"Per " + tgl(to)} cols={["Nama", "No Rekening", "Lembar", "Deviden"]} rows={[...e.shareholders.filter((x) => +x.shares > 0).map((x) => ({ key: x.id, c: [x.name, x.bank_no, +x.shares, (dev * x.shares) / lembar] })), { s: "b", c: ["TOTAL", "", lembar, dev] }]} /></div>
      {pay && <PayModal init={pay} onClose={() => set(null)} done={() => { set(null); reload(); }} />}</>;
  }}</Year>;
}
function Zakat() {
  const { company } = useApp(); const [pay, set] = useState(null);
  return <Year>{({ nr, bal, to, reload }) => {
    const harta = nr.aset[0] - nr.liab[0], nisab = company.harga_emas * company.nisab_gram, wajib = harta >= nisab, z = wajib ? (harta * company.tarif_zakat) / 100 : 0, paid = bal("3501", "lines");
    return <><div className="stats"><Stat t="p" l="Zakat tijaroh terutang" v={rp(z)} /><Stat l="Sudah dibayar tahun ini" v={rp(paid)} /><Stat t="a" l="Belum dibayar / (lebih)" v={rp(z - paid)} /></div>
      <div className="row noprint" style={{ marginBottom: 10 }}><Btn v="accent" onClick={() => set({ title: "Bayar zakat tijaroh", lawan: "3501", amt: Math.max(0, Math.round(z - paid)), memo: "Zakat tijaroh " + to.slice(0, 4) })}>Catat pembayaran zakat</Btn></div>
      <Table name="zakat" title="Perhitungan Zakat Tijaroh" sub={"Per " + tgl(to)} cols={["Uraian", "Nilai"]} rows={[{ c: ["Harga emas per gram", +company.harga_emas] }, { c: [`Nisab (${company.nisab_gram} gram)`, nisab] }, { c: ["Total aset", nr.aset[0]] }, { c: ["Dikurangi liabilitas", nr.liab[0]] }, { s: "b", c: ["Harta wajib zakat", harta] }, { c: ["Memenuhi nisab?", wajib ? "YA" : "TIDAK"] }, { s: "b", c: [`Zakat ${company.tarif_zakat}%`, z] }]} />
      {pay && <PayModal init={pay} onClose={() => set(null)} done={() => { set(null); reload(); }} />}</>;
  }}</Year>;
}
function Ekuitas() {
  return <Year>{({ bal, lr, nr, to }) => {
    const acc = ["3101", "3201", "3301"]; const o = (a) => -bal(a, "opening"), m = (a) => -bal(a, "lines"), pl = nr.ekuitas[0] - lr.net[0] - sum(["3101", "3201", "3301", "3401", "3501", "3901"], (a) => -bal(a));
    const dist = (a) => -bal(a, "opening");
    const prior = pl + dist("3401") + dist("3501");
    const awal = [o("3101"), o("3201"), o("3301") + prior];
    const rows = [{ s: "b", c: ["Saldo awal periode", ...awal, sum(awal, (x) => x)] }, { c: ["Mutasi modal / cadangan / saldo laba", m("3101"), m("3201"), m("3301"), sum(acc, m)] }, { c: ["Laba bersih tahun berjalan", 0, 0, lr.net[0], lr.net[0]] }, { c: ["Honor pengelola & deviden dibayar", 0, 0, m("3401"), m("3401")] }, { c: ["Zakat tijaroh dibayar", 0, 0, m("3501"), m("3501")] }];
    const end = [awal[0] + m("3101"), awal[1] + m("3201"), awal[2] + m("3301") + lr.net[0] + m("3401") + m("3501")];
    rows.push({ s: "b", c: ["Saldo akhir periode", ...end, sum(end, (x) => x)] }, { c: [Math.abs(sum(end, (x) => x) - nr.ekuitas[0]) < 1 ? "✓ Cocok dengan neraca" : "Selisih dengan neraca", "", "", "", sum(end, (x) => x) - nr.ekuitas[0]] });
    return <Table name="perubahan-ekuitas" title="Laporan Perubahan Ekuitas" sub={`${tgl(yearStart(to))} s.d. ${tgl(to)}`} cols={["Uraian", "Modal Saham", "Dana Cadangan", "Saldo Laba", "Total"]} rows={rows} />;
  }}</Year>;
}
function Calk() {
  const { company, reloadBoot } = useApp(); const [edit, set] = useState(null); const [run, busy] = useAction();
  return <Year>{({ bal, lr, to }) => {
    const v = (...codes) => codes.map(([n, a, sg = 1]) => [n, sg * bal(a)]);
    const angka = { "Kas dan Bank": v(["Bank BSI", "1101"], ["Kas Mutistore", "1102"], ["Kas Fotokopi", "1103"], ["Kas Pembiayaan", "1104"]), Persediaan: v(["Persediaan Mutistore", "1201"], ["Persediaan Fotokopi & ATK", "1202"], ["Persediaan barang murabahah", "1401"]), "Piutang Murabahah": v(["Piutang bruto", "1301"], ["Margin ditangguhkan", "1302"]), "Aset Tetap": v(["Inventaris & peralatan", "1701"], ["Akumulasi penyusutan", "1702"]), "Modal Usaha Unit Fotokopi": v(["Dana dialokasikan", "1501"]), Ekuitas: [...v(["Modal saham", "3101", -1], ["Dana cadangan", "3201", -1], ["Saldo laba", "3301", -1]), ["Laba bersih tahun berjalan", lr.net[0]]], Pendapatan: [["Jumlah pendapatan", lr.tot.Pendapatan[0]]], "Beban Operasional": [["HPP", lr.tot.HPP[0]], ["Beban operasional", lr.tot.Beban[0]]] };
    const list = edit || company.calk || [];
    return <><div className="row end noprint" style={{ marginBottom: 10 }}>{edit ? <><Btn v="ghost" onClick={() => set(null)}>Batal</Btn><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_company_save", { f: { calk: edit } }))) { set(null); reloadBoot(); } }}>Simpan Catatan</Btn></> : <><Btn v="ghost" onClick={() => set(JSON.parse(JSON.stringify(company.calk || [])))}>Edit teks</Btn><Btn v="ghost" onClick={() => window.print()}>Cetak / PDF</Btn></>}</div>
      <div className="card pad"><h2>{company.nama}</h2><p><b>Catatan atas Laporan Keuangan</b><br />Per {tgl(to)}</p>
        {list.map((s, i) => <section key={i} style={{ marginBottom: 14 }}><h3>{i + 1}. {s.judul}</h3>{edit ? <textarea rows={4} value={s.isi} onChange={(ev) => set(edit.map((x, k) => (k === i ? { ...x, isi: ev.target.value } : x)))} /> : <div style={{ whiteSpace: "pre-wrap", margin: "5px 0" }}>{s.isi}</div>}
          {angka[s.judul] && <table style={{ maxWidth: 520 }}><tbody>{angka[s.judul].map(([n, x]) => <tr key={n}><td>{n}</td><td className="num">{num(x)}</td></tr>)}</tbody></table>}</section>)}
      </div></>;
  }}</Year>;
}
function Jaminan() {
  const q = useData("api_extra", {}); const [f, set] = useState(null); const [run, busy] = useAction();
  return <><div className="row end" style={{ marginBottom: 8 }}><Btn v="accent" onClick={() => set({ item: "", customer: "", received: today(), returned: "", note: "" })}>+ Jaminan</Btn></div>
    <Load q={q}>{(e) => <Table name="jaminan" title="Register Surat Jaminan" cols={["Jaminan", "Nama Konsumen", "Diterima", "Dikembalikan", "Keterangan", "Status"]} empty="Belum ada jaminan tercatat." rows={e.collaterals.map((x) => ({ key: x.id, c: [x.item, x.customer, tgl(x.received), tgl(x.returned), x.note, x.returned ? <Badge t="ok">Dikembalikan</Badge> : <Badge t="warn">Disimpan</Badge>], act: <><Btn sm v="ghost" onClick={() => set({ ...x, returned: x.returned || "", received: x.received || "" })}>Edit</Btn> <Btn sm v="danger" onClick={async () => { if (confirm("Hapus data jaminan?") && (await run(() => rpc("api_delete", { kind: "collateral", rid: x.id }), "Dihapus"))) q.reload(); }}>Hapus</Btn></> }))} />}</Load>
    {f && <Modal title="Jaminan" onClose={() => set(null)}><div className="grid2"><F l="Jaminan (mis. BPKB motor) *"><Inp f={f} set={set} k="item" /></F><F l="Nama konsumen *"><Inp f={f} set={set} k="customer" /></F><F l="Tanggal diterima"><Inp f={f} set={set} k="received" type="date" /></F><F l="Tanggal dikembalikan"><Inp f={f} set={set} k="returned" type="date" /></F></div><F l="Keterangan"><Inp f={f} set={set} k="note" /></F><div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_collateral_save", { f }))) { set(null); q.reload(); } }}>Simpan</Btn></div></Modal>}</>;
}
function JurnalManual() {
  const { units, accounts } = useApp(); const [run, busy] = useAction();
  const blank = { u: units.find((u) => u.type === "umum").id, d: today(), memo: "", l: [["6801", "", ""], ["1101", "", ""]] };
  const [f, set] = useState(blank); const db = sum(f.l, (x) => x[1]), cr = sum(f.l, (x) => x[2]);
  const line = (i, k, v) => set({ ...f, l: f.l.map((x, n) => (n === i ? x.map((y, m) => (m === k ? v : y)) : x)) });
  return <div className="card pad" style={{ maxWidth: 760 }}><div className="note">Untuk koreksi, penyusutan, setoran modal, dan penyesuaian. Jurnal yang salah dapat dibatalkan lewat Jurnal Umum.</div>
    <div className="grid2"><F l="Tanggal"><Inp f={f} set={set} k="d" type="date" /></F><F l="Unit"><Sel f={f} set={set} k="u" opts={units.map((u) => [u.id, u.name])} /></F></div><F l="Keterangan"><Inp f={f} set={set} k="memo" /></F>
    {f.l.map((x, i) => <div key={i} className="row" style={{ marginBottom: 7, flexWrap: "nowrap" }}><select style={{ flex: 2, minWidth: 0 }} value={x[0]} onChange={(e) => line(i, 0, e.target.value)}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select><input type="number" placeholder="Debet" style={{ flex: 1, minWidth: 0 }} value={x[1]} onChange={(e) => line(i, 1, e.target.value)} /><input type="number" placeholder="Kredit" style={{ flex: 1, minWidth: 0 }} value={x[2]} onChange={(e) => line(i, 2, e.target.value)} /></div>)}
    <div className="row" style={{ justifyContent: "space-between" }}><Btn v="ghost" onClick={() => set({ ...f, l: [...f.l, ["1101", "", ""]] })}>+ Baris</Btn><span>Debet {num(db)} · Kredit {num(cr)}</span>
      <Btn v="accent" disabled={busy || !db || Math.abs(db - cr) > 0.001 || !f.memo} onClick={async () => { if (await run(() => rpc("api_journal_manual", { u: +f.u, d: f.d, memo_: f.memo, lines: f.l.map((x) => [x[0], +x[1] || 0, +x[2] || 0]) }), "Jurnal diposting")) set(blank); }}>Posting</Btn></div></div>;
}
export default function Extra({ tab }) {
  const m = { saham: ["Saham Investor", Saham], deviden: ["Pembagian Laba & Deviden", Deviden], zakat: ["Zakat Tijaroh", Zakat], ekuitas: ["Perubahan Ekuitas", Ekuitas], calk: ["Catatan atas Laporan Keuangan", Calk], jaminan: ["Register Jaminan", Jaminan], jurnal: ["Jurnal Manual", JurnalManual] }[tab];
  const C = m[1]; return <><Head title={m[0]} /><C /></>;
}
