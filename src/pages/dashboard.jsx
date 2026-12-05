import React, { useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from "recharts";
import { rp, qty, tgl, today, yearStart, sum, days } from "../lib.js";
import { useApp, useData, Load, Table, Range, Head, Stat, Badge } from "../ui.jsx";

export default function Dashboard() {
  const { me, units, accounts } = useApp(); const [r, set] = useState({ from: yearStart(), to: today() });
  const q = useData("api_dashboard", { d_from: r.from, d_to: r.to });
  if (me.role === "kasir") return <><Head title={"Assalamu'alaikum, " + me.name} sub={tgl(today())} /><Load q={q}>{(d) => <div className="stats"><Stat t="p" l="Penjualan Anda hari ini" v={rp(d.sales_today)} /><Stat l="Angsuran Anda terima hari ini" v={rp(d.pay_today)} /></div>}</Load></>;
  const list = units;
  return <><Head title={me.role === "super_admin" ? "Dashboard Rekonsiliasi" : "Dashboard Unit"} sub="Pemasukan dan pengeluaran uang per unit (transfer antar kas tidak dihitung)" /><Range r={r} set={set} />
    <Load q={q}>{(d) => {
      const per = list.map((u) => { const f = d.flow.filter((x) => x.u === u.id), p = d.pl.find((x) => x.u === u.id) || {}; return { u, in: sum(f, (x) => x.masuk), out: sum(f, (x) => x.keluar), inc: +p.pendapatan || 0, exp: +p.beban || 0 }; });
      const t = (k) => sum(per, (x) => x[k]);
      const months = [...new Set(d.flow.map((x) => x.m))].sort().map((m) => ({ bulan: new Date(m + "-15").toLocaleDateString("id-ID", { month: "short", year: "2-digit" }), Pemasukan: Math.round(sum(d.flow.filter((x) => x.m === m), (x) => x.masuk)), Pengeluaran: Math.round(sum(d.flow.filter((x) => x.m === m), (x) => x.keluar)) }));
      return <><div className="stats"><Stat t="p" l="Total pemasukan" v={rp(t("in"))} /><Stat l="Total pengeluaran" v={rp(t("out"))} /><Stat t="a" l="Selisih arus kas" v={rp(t("in") - t("out"))} /><Stat l="Pendapatan (akrual)" v={rp(t("inc"))} /><Stat l="Laba bersih" v={rp(t("inc") - t("exp"))} />
        {d.cash.map((c) => <Stat key={c.a} l={accounts.find((a) => a.code === c.a)?.name + " (saldo kini)"} v={rp(c.b)} />)}</div>
        <Table name="rekonsiliasi-unit" title="Rekonsiliasi Pemasukan & Pengeluaran per Unit" sub={`${tgl(r.from)} s.d. ${tgl(r.to)}`} cols={["Unit", "Pemasukan Kas", "Pengeluaran Kas", "Selisih Kas", "Pendapatan", "HPP + Beban", "Laba / Rugi"]}
          rows={[...per.map((x) => ({ key: x.u.id, c: [x.u.name, x.in, x.out, x.in - x.out, x.inc, x.exp, x.inc - x.exp] })), { s: "b", c: ["TOTAL", t("in"), t("out"), t("in") - t("out"), t("inc"), t("exp"), t("inc") - t("exp")] }]} />
        <div className="card pad noprint" style={{ margin: "14px 0" }}><h3>Pemasukan vs pengeluaran per bulan</h3><div style={{ height: 260 }}><ResponsiveContainer><BarChart data={months}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="bulan" /><YAxis width={55} tickFormatter={(v) => (v / 1e6).toFixed(0) + "jt"} /><Tooltip formatter={(v) => rp(v)} /><Legend /><Bar dataKey="Pemasukan" fill="#0F3D3A" radius={[4, 4, 0, 0]} /><Bar dataKey="Pengeluaran" fill="#B9863E" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
        <div className="split"><div><h3 style={{ marginBottom: 8 }}>Angsuran jatuh tempo ≤ 7 hari & tunggakan ({d.due.length}){d.pending > 0 && <> · <Badge t="warn">{d.pending} pengajuan menunggu</Badge></>}</h3>
          <Table limit={15} cols={["Nasabah", "Akad", "Jatuh Tempo", "Sisa"]} rows={d.due.map((j, i) => ({ key: i, c: [j.name, j.no, <>{tgl(j.due)} {days(j.due, today()) > 0 && <Badge t="bad">telat</Badge>}</>, +j.sisa] }))} /></div>
          <div><h3 style={{ marginBottom: 8 }}>Stok menipis</h3><Table limit={15} empty="Tidak ada." cols={["Barang", "Unit", "Stok"]} rows={d.low_stock.map((p, i) => ({ key: i, c: [p.name, units.find((u) => u.id === p.u)?.name, `${qty(p.stock)} ${p.uom}`] }))} /></div></div></>;
    }}</Load></>;
}
