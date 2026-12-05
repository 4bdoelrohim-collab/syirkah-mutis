import React, { useState } from "react";
import { rpc, num, rp, tgl, today, monthStart, yearStart, sum } from "../lib.js";
import { useApp, useData, useAction, Load, Table, Range, Tabs, Head, Btn, F, Modal, VoidBtn, Stat } from "../ui.jsx";

const PL = ["Pendapatan", "HPP", "Beban"];
const useAcc = () => { const { accounts } = useApp(); return Object.fromEntries(accounts.map((a) => [a.code, a])); };
// saldo (debet positif) per "unit|akun"
function balances(d, parts = ["opening", "lines"]) {
  const m = {};
  const add = (u, a, v) => { m[u + "|" + a] = (m[u + "|" + a] || 0) + v; };
  if (parts.includes("opening")) d.opening.forEach((o) => add(o.u, o.a, +o.b));
  if (parts.includes("lines")) d.lines.forEach((l) => add(l.u, l.a, l.db - l.cr));
  return (a, u) => (u != null ? m[u + "|" + a] || 0 : Object.entries(m).reduce((s, [k, v]) => (k.split("|")[1] === a ? s + v : s), 0));
}
// kolom laporan: per unit + total (gabungan), atau satu kolom
function columns(units, unit, split) {
  if (unit != null || !split) return [{ id: unit, name: "Jumlah" }];
  return [...units.map((u) => ({ id: u.id, name: u.name })), { id: null, name: "Total" }];
}

export function labaRugiRows(d, accounts, cols) {
  const b = balances(d, ["lines"]); const rows = []; const tot = {};
  PL.forEach((g) => {
    const list = accounts.filter((a) => a.grp === g && cols.some((c) => Math.abs(b(a.code, c.id)) > 0.004));
    const sign = g === "Pendapatan" ? -1 : 1;
    rows.push({ s: "h", c: [g === "HPP" ? "Harga Pokok Penjualan" : g === "Beban" ? "Beban Operasional" : g, ...cols.map(() => "")] });
    list.forEach((a) => rows.push({ c: [a.name, ...cols.map((c) => sign * b(a.code, c.id) + 0)] }));
    tot[g] = cols.map((c) => sum(list, (a) => sign * b(a.code, c.id)));
    rows.push({ s: "b", c: ["Jumlah " + (g === "HPP" ? "HPP" : g), ...tot[g]] });
    if (g === "HPP") rows.push({ s: "b", c: ["LABA KOTOR", ...cols.map((_, i) => tot.Pendapatan[i] - tot.HPP[i])] });
  });
  const net = cols.map((_, i) => tot.Pendapatan[i] - tot.HPP[i] - tot.Beban[i]);
  rows.push({ s: "b", c: ["LABA / (RUGI) BERSIH", ...net] });
  return { rows, tot, net };
}
// d harus api_ledger(awal tahun, tanggal)
export function neracaRows(d, accounts, cols) {
  const b = balances(d), before = balances(d, ["opening"]), cur = balances(d, ["lines"]); const rows = [];
  const pl = accounts.filter((a) => PL.includes(a.grp));
  const section = (title, grps, sign) => {
    rows.push({ s: "h", c: [title, ...cols.map(() => "")] });
    const list = accounts.filter((a) => grps.includes(a.grp) && cols.some((c) => Math.abs(b(a.code, c.id)) > 0.004));
    list.forEach((a) => rows.push({ c: [a.name, ...cols.map((c) => sign * b(a.code, c.id) + 0)] }));
    return cols.map((c) => sum(list, (a) => sign * b(a.code, c.id)));
  };
  const aset = section("Aset", ["Aset Lancar", "Aset Tetap"], 1); rows.push({ s: "b", c: ["TOTAL ASET", ...aset] });
  const liab = section("Liabilitas", ["Liabilitas"], -1); rows.push({ s: "b", c: ["Jumlah Liabilitas", ...liab] });
  const eq = section("Ekuitas", ["Ekuitas"], -1);
  const prev = cols.map((c) => -sum(pl, (a) => before(a.code, c.id))), now = cols.map((c) => -sum(pl, (a) => cur(a.code, c.id)));
  if (prev.some((x) => Math.abs(x) > 0.5)) rows.push({ c: ["Laba tahun-tahun sebelumnya", ...prev] });
  rows.push({ c: ["Laba tahun berjalan", ...now] });
  const ekuitas = cols.map((_, i) => eq[i] + prev[i] + now[i]);
  rows.push({ s: "b", c: ["Jumlah Ekuitas", ...ekuitas] });
  rows.push({ s: "b", c: ["TOTAL LIABILITAS + EKUITAS", ...cols.map((_, i) => liab[i] + ekuitas[i])] });
  const diff = cols.map((_, i) => aset[i] - liab[i] - ekuitas[i]);
  rows.push({ c: [diff.every((x) => Math.abs(x) < 1) ? "✓ Seimbang" : "Selisih", ...diff.map((x) => (Math.abs(x) < 1 ? 0 : x))] });
  return { rows, aset, liab, ekuitas };
}
export function arusKas(d, accounts, cols) {
  const acc = Object.fromEntries(accounts.map((a) => [a.code, a]));
  const j = {}; d.lines.forEach((l) => (j[l.j] = j[l.j] || []).push(l));
  const flow = {};
  Object.values(j).forEach((ls) => { if (!ls.some((l) => acc[l.a].is_cash)) return; ls.filter((l) => !acc[l.a].is_cash).forEach((l) => { const k = l.u + "|" + l.a; flow[k] = (flow[k] || 0) + (l.cr - l.db); }); });
  const get = (a, u) => Object.entries(flow).reduce((s, [k, v]) => { const [ku, ka] = k.split("|"); return ka === a && (u == null || +ku === u) ? s + v : s; }, 0);
  const rows = []; const net = cols.map(() => 0);
  [["OP", "Aktivitas Operasi"], ["INV", "Aktivitas Investasi"], ["FIN", "Aktivitas Pendanaan"]].forEach(([cf, t]) => {
    const list = accounts.filter((a) => a.cf === cf && cols.some((c) => Math.abs(get(a.code, c.id)) > 0.004));
    rows.push({ s: "h", c: [t, ...cols.map(() => "")] });
    list.forEach((a) => rows.push({ c: [a.name, ...cols.map((c) => get(a.code, c.id))] }));
    const s = cols.map((c) => sum(list, (a) => get(a.code, c.id))); s.forEach((v, i) => (net[i] += v));
    rows.push({ s: "b", c: ["Kas neto " + t.toLowerCase(), ...s] });
  });
  const b = balances(d, ["opening"]), cash = accounts.filter((a) => a.is_cash);
  const awal = cols.map((c) => sum(cash, (a) => b(a.code, c.id)));
  rows.push({ s: "b", c: ["KENAIKAN / (PENURUNAN) KAS", ...net] }, { c: ["Kas & bank awal periode", ...awal] }, { s: "b", c: ["KAS & BANK AKHIR PERIODE", ...awal.map((v, i) => v + net[i])] });
  return { rows, net, awal };
}

function Ledger({ from, to, unit, children }) {
  const q = useData("api_ledger", { d_from: from, d_to: to, u: unit });
  return <Load q={q}>{(d) => children(d, q.reload)}</Load>;
}
const unitName = (units, u) => (u == null ? "Gabungan semua unit" : units.find((x) => x.id === u)?.name);

export function LabaRugi({ unit, split }) {
  const { units, accounts } = useApp(); const [r, set] = useState({ from: yearStart(), to: today() });
  const cols = columns(units, unit, split), sub = `${unitName(units, unit)} · ${tgl(r.from)} s.d. ${tgl(r.to)}`;
  return <><Range r={r} set={set} /><Ledger {...r} unit={unit}>{(d) => <Table name="laba-rugi" title="Laporan Laba Rugi" sub={sub} cols={["Uraian", ...cols.map((c) => c.name)]} rows={labaRugiRows(d, accounts, cols).rows} />}</Ledger></>;
}
export function Neraca({ unit, split }) {
  const { units, accounts } = useApp(); const [to, set] = useState(today());
  const cols = columns(units, unit, split), sub = `${unitName(units, unit)} · per ${tgl(to)}`;
  return <><div className="row noprint" style={{ marginBottom: 12 }}>Per tanggal <input type="date" value={to} onChange={(e) => e.target.value && set(e.target.value)} /></div>
    {split && <div className="note noprint">Bank BSI dipakai bersama. Kolom unit menunjukkan porsi tiap unit; nilai minus berarti unit itu memakai dana bank lebih besar daripada yang disetorkannya. "Rekening Antar Unit" bernilai nol pada kolom Total.</div>}
    <Ledger from={yearStart(to)} to={to} unit={unit}>{(d) => <Table name="neraca" title="Neraca (Posisi Keuangan)" sub={sub} cols={["Uraian", ...cols.map((c) => c.name)]} rows={neracaRows(d, accounts, cols).rows} />}</Ledger></>;
}
export function ArusKas({ unit, split }) {
  const { units, accounts } = useApp(); const [r, set] = useState({ from: yearStart(), to: today() });
  const cols = columns(units, unit, split), sub = `${unitName(units, unit)} · ${tgl(r.from)} s.d. ${tgl(r.to)}`;
  return <><Range r={r} set={set} /><Ledger {...r} unit={unit}>{(d) => <Table name="arus-kas" title="Laporan Arus Kas" sub={sub} cols={["Uraian", ...cols.map((c) => c.name)]} rows={arusKas(d, accounts, cols).rows} />}</Ledger></>;
}
export function NeracaSaldo({ unit }) {
  const { units, accounts } = useApp(); const [r, set] = useState({ from: yearStart(), to: today() });
  return <><Range r={r} set={set} /><Ledger {...r} unit={unit}>{(d) => {
    const o = balances(d, ["opening"]), e = balances(d);
    const mv = (a, k) => sum(d.lines.filter((l) => l.a === a), (l) => l[k]);
    const list = accounts.map((a) => ({ a, o: o(a.code), db: mv(a.code, "db"), cr: mv(a.code, "cr"), e: e(a.code) })).filter((x) => x.o || x.db || x.cr);
    const rows = list.map((x) => ({ c: [x.a.code, x.a.name, x.o, x.db, x.cr, Math.max(x.e, 0), Math.max(-x.e, 0)] }));
    rows.push({ s: "b", c: ["", "TOTAL", sum(list, (x) => x.o), sum(list, (x) => x.db), sum(list, (x) => x.cr), sum(list, (x) => Math.max(x.e, 0)), sum(list, (x) => Math.max(-x.e, 0))] });
    return <Table name="neraca-saldo" title="Neraca Saldo" sub={`${unitName(units, unit)} · ${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Kode", "Akun", "Saldo Awal (D+/K−)", "Debet", "Kredit", "Saldo Debet", "Saldo Kredit"]} rows={rows} />;
  }}</Ledger></>;
}
const CANCELLABLE = ["kas", "manual", "impor", "pelunasan_bon", "bayar_utang"];
export function Jurnal({ unit }) {
  const { units, me } = useApp(); const acc = useAcc(); const [r, set] = useState({ from: monthStart(), to: today() });
  return <><Range r={r} set={set} /><Ledger {...r} unit={unit}>{(d, reload) => {
    const seen = new Set();
    const rows = d.lines.map((l) => { const first = !seen.has(l.j); seen.add(l.j); return { key: l.i, c: [tgl(l.d), l.n, l.m, acc[l.a]?.name, +l.db, +l.cr], act: first && me.role === "super_admin" && CANCELLABLE.includes(l.s) ? <VoidBtn kind="jurnal" id={l.j} done={reload} /> : null }; });
    rows.push({ s: "b", c: ["", "", "TOTAL", "", sum(d.lines, (l) => l.db), sum(d.lines, (l) => l.cr)] });
    return <Table name="jurnal-umum" title="Jurnal Umum" sub={`${unitName(units, unit)} · ${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Tanggal", "No. Bukti", "Keterangan", "Akun", "Debet", "Kredit"]} rows={rows} />;
  }}</Ledger></>;
}
export function BukuBesar({ unit }) {
  const { units, accounts } = useApp(); const [r, set] = useState({ from: monthStart(), to: today() }); const [a, setA] = useState("1101");
  const acc = accounts.find((x) => x.code === a);
  const credit = ["Liabilitas", "Ekuitas", "Pendapatan"].includes(acc.grp) ? -1 : 1;
  return <><div className="row noprint" style={{ marginBottom: 8 }}><select value={a} onChange={(e) => setA(e.target.value)}>{accounts.map((x) => <option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}</select></div><Range r={r} set={set} />
    <Ledger {...r} unit={unit}>{(d) => {
      let s = credit * balances(d, ["opening"])(a);
      const rows = [{ s: "b", c: [tgl(r.from), "", "Saldo awal", "", "", s] }];
      d.lines.filter((l) => l.a === a).forEach((l) => { s += credit * (l.db - l.cr); rows.push({ key: l.i, c: [tgl(l.d), l.n, l.m, +l.db, +l.cr, s] }); });
      return <Table name={"buku-besar-" + a} title={"Buku Besar " + acc.name} sub={`${unitName(units, unit)} · ${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Tanggal", "No. Bukti", "Keterangan", "Debet", "Kredit", "Saldo"]} rows={rows} />;
    }}</Ledger></>;
}

export function KasBank({ unit }) {
  const { units, accounts, me, reloadBoot } = useApp(); const acc = useAcc(); const [r, set] = useState({ from: monthStart(), to: today() });
  const [form, setForm] = useState(null); const [run, busy] = useAction(); const [ver, setVer] = useState(0);
  const u = units.find((x) => x.id === unit);
  const boss = me.role === "super_admin";
  const cash = accounts.filter((a) => a.is_cash && (boss || a.code === "1101" || a.code === u.cash_acc));
  const lawan = (t) => accounts.filter((a) => (t === "transfer" ? cash.includes(a) : !a.is_cash && (boss ? true : ["Beban", "Pendapatan"].includes(a.grp) || ["1601", "2201"].includes(a.code))));
  const open = (tipe) => setForm({ tipe, d: today(), kas: u.cash_acc, lawan: tipe === "transfer" ? cash.find((c) => c.code !== u.cash_acc)?.code : tipe === "pengeluaran" ? "6801" : "4901", amt: "", memo: "" });
  return <>
    <div className="row end noprint" style={{ marginBottom: 10 }}><Btn v="accent" onClick={() => open("pengeluaran")}>+ Pengeluaran</Btn><Btn onClick={() => open("penerimaan")}>+ Penerimaan</Btn><Btn v="ghost" onClick={() => open("transfer")}>Transfer Kas/Bank</Btn></div>
    <Range r={r} set={set} />
    <Ledger key={ver} {...r} unit={unit}>{(d, reload) => {
      const op = balances(d, ["opening"]), end = balances(d);
      const lines = d.lines.filter((l) => acc[l.a]?.is_cash);
      return <><div className="stats">{accounts.filter((a) => a.is_cash && (op(a.code) || end(a.code) || a.code === u.cash_acc)).map((a) => <Stat key={a.code} l={a.name} v={rp(end(a.code))} note={"Awal periode " + rp(op(a.code))} />)}</div>
        <Table name="kas-bank" title="Mutasi Kas & Bank" sub={`${u.name} · ${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Tanggal", "No. Bukti", "Keterangan", "Rekening", "Masuk", "Keluar"]}
          rows={[...lines].reverse().map((l) => ({ key: l.i, c: [tgl(l.d), l.n, l.m, acc[l.a].name, +l.db, +l.cr], act: CANCELLABLE.includes(l.s) ? <VoidBtn kind="jurnal" id={l.j} done={reload} /> : null }))} /></>;
    }}</Ledger>
    {form && <Modal title={{ penerimaan: "Penerimaan Kas/Bank", pengeluaran: "Pengeluaran / Biaya", transfer: "Transfer Antar Rekening" }[form.tipe]} onClose={() => setForm(null)} width={460}>
      <div className="grid2"><F l="Tanggal"><input type="date" value={form.d} onChange={(e) => setForm({ ...form, d: e.target.value })} /></F>
        <F l={form.tipe === "transfer" ? "Dari rekening" : "Rekening kas/bank"}><select value={form.kas} onChange={(e) => setForm({ ...form, kas: e.target.value })}>{cash.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select></F></div>
      <F l={form.tipe === "transfer" ? "Ke rekening" : "Kategori (akun)"}><select value={form.lawan} onChange={(e) => setForm({ ...form, lawan: e.target.value })}>{lawan(form.tipe).map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select></F>
      <F l="Jumlah (Rp)"><input type="number" min="0" value={form.amt} onChange={(e) => setForm({ ...form, amt: e.target.value })} /></F>
      <F l="Keterangan"><textarea value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} /></F>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_cash_txn", { u: unit, d: form.d, tipe: form.tipe, kas: form.kas, lawan: form.lawan, amt: +form.amt, memo_: form.memo }))) { setForm(null); setVer(ver + 1); reloadBoot(); } }}>Simpan</Btn></div>
    </Modal>}
  </>;
}

export function Akuntansi({ unit }) {
  const [t, set] = useState("jurnal");
  const C = { jurnal: Jurnal, besar: BukuBesar, ns: NeracaSaldo, lr: LabaRugi, neraca: Neraca, kas: ArusKas }[t];
  return <><Tabs v={t} set={set} tabs={[["jurnal", "Jurnal Umum"], ["besar", "Buku Besar"], ["ns", "Neraca Saldo"], ["lr", "Laba Rugi"], ["neraca", "Neraca"], ["kas", "Arus Kas"]]} /><C key={t + unit} unit={unit} /></>;
}

// ---------- Laporan gabungan ----------
function Rekon() {
  const { units, accounts, extraBump } = useApp(); const [r, set] = useState({ from: monthStart(), to: today() });
  const cash = accounts.filter((a) => a.is_cash);
  const [f, setF] = useState({ acc: "1101", actual: "", note: "" }); const [run, busy] = useAction(); const q = useData("api_extra", {});
  return <><Range r={r} set={set} /><Ledger {...r} unit={null}>{(d) => {
    const op = balances(d, ["opening"]), end = balances(d); const rows = [];
    cash.forEach((a) => {
      const per = units.map((u) => { const ls = d.lines.filter((l) => l.a === a.code && l.u === u.id); return { u, o: op(a.code, u.id), i: sum(ls, (l) => l.db), k: sum(ls, (l) => l.cr), e: end(a.code, u.id) }; }).filter((x) => x.o || x.i || x.k);
      if (!per.length) return;
      rows.push({ s: "h", c: [a.name, "", "", "", ""] }); per.forEach((x) => rows.push({ c: [x.u.name, x.o, x.i, x.k, x.e] }));
      rows.push({ s: "b", c: ["Jumlah " + a.name, sum(per, (x) => x.o), sum(per, (x) => x.i), sum(per, (x) => x.k), sum(per, (x) => x.e)] });
    });
    const all = d.lines.filter((l) => cash.some((a) => a.code === l.a));
    const o = sum(cash, (a) => op(a.code)), e = sum(cash, (a) => end(a.code));
    rows.push({ s: "b", c: ["TOTAL SEMUA KAS & BANK", o, sum(all, (l) => l.db), sum(all, (l) => l.cr), e] });
    return <Table name="rekonsiliasi-kas" title="Laporan Rekonsiliasi Kas Semua Unit" sub={`${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Rekening / Unit", "Saldo Awal", "Masuk", "Keluar", "Saldo Akhir"]} rows={rows} />;
  }}</Ledger>
    <div className="card pad noprint" style={{ margin: "14px 0" }}><h3 style={{ marginBottom: 10 }}>Cocokkan dengan uang fisik / rekening koran (per {tgl(r.to)})</h3>
      <div className="row"><select value={f.acc} onChange={(e) => setF({ ...f, acc: e.target.value })}>{cash.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select>
        <input type="number" placeholder="Saldo nyata (Rp)" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} /><input placeholder="Catatan" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <Btn v="accent" disabled={busy || f.actual === ""} onClick={async () => { if (await run(() => rpc("api_recon_save", { d: r.to, acc: f.acc, actual_: +f.actual, note_: f.note }))) { setF({ ...f, actual: "", note: "" }); q.reload(); } }}>Simpan Pencocokan</Btn></div></div>
    <Load q={q}>{(x) => <Table cols={["Per Tanggal", "Rekening", "Saldo Sistem", "Saldo Nyata", "Selisih", "Catatan"]} empty="Belum ada pencocokan." rows={x.counts.map((c) => ({ key: c.id, c: [tgl(c.cdate), accounts.find((a) => a.code === c.account)?.name, +c.system, +c.actual, c.actual - c.system, c.note] }))} />}</Load>
  </>;
}
function Bulanan() {
  const { units, accounts } = useApp(); const [r, set] = useState({ from: monthStart(), to: today() }); const [u, setU] = useState(units[1]?.id ?? units[0].id);
  const acc = useAcc(); const unit = units.find((x) => x.id === u);
  return <><div className="row noprint" style={{ marginBottom: 8 }}>Unit <select value={u} onChange={(e) => setU(+e.target.value)}>{units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div><Range r={r} set={set} />
    <Ledger {...r} unit={u}>{(d) => {
      const cols = [{ id: u, name: "Jumlah" }], lr = labaRugiRows(d, accounts, cols), ak = arusKas(d, accounts, cols);
      const cash = d.lines.filter((l) => acc[l.a]?.is_cash);
      const sub = `${unit.name} · ${tgl(r.from)} s.d. ${tgl(r.to)}`;
      return <><div className="stats"><Stat t="p" l="Pendapatan" v={rp(lr.tot.Pendapatan[0])} /><Stat l="HPP + Beban" v={rp(lr.tot.HPP[0] + lr.tot.Beban[0])} /><Stat t="a" l="Laba / Rugi" v={rp(lr.net[0])} /><Stat l="Uang Masuk" v={rp(sum(cash, (l) => l.db))} /><Stat l="Uang Keluar" v={rp(sum(cash, (l) => l.cr))} /></div>
        <Table name="laporan-bulanan" title="Laporan Periode Unit" sub={sub} cols={["Uraian", "Jumlah"]} rows={[{ s: "h", c: ["I. LABA RUGI", ""] }, ...lr.rows, { s: "h", c: ["II. ARUS KAS", ""] }, ...ak.rows,
          { s: "h", c: ["III. RINCIAN MUTASI KAS", ""] }, ...cash.map((l) => ({ key: "k" + l.i, c: [`${tgl(l.d)} · ${l.n} · ${l.m}`, l.db - l.cr] }))]} limit={600} /></>;
    }}</Ledger></>;
}
export function Gabungan({ tab }) {
  const titles = { rekon: "Rekonsiliasi Kas Semua Unit", neraca: "Neraca Semua Unit", arus: "Arus Kas Semua Unit", labarugi: "Laba Rugi Semua Unit", bulanan: "Laporan Periode per Unit", jurnal: "Jurnal & Buku Besar Gabungan" };
  return <><Head title={titles[tab]} />{tab === "rekon" ? <Rekon /> : tab === "neraca" ? <Neraca unit={null} split /> : tab === "arus" ? <ArusKas unit={null} split /> : tab === "labarugi" ? <LabaRugi unit={null} split /> : tab === "bulanan" ? <Bulanan /> : <Akuntansi unit={null} />}</>;
}
