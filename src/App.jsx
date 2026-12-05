import React, { useEffect, useState, useCallback } from "react";
import { LayoutDashboard, ShoppingCart, PackagePlus, Boxes, ClipboardList, History, Users as UsersI, FileSignature, Wallet, Landmark, BookOpen, Layers, Settings as Cog, LogOut, Menu } from "lucide-react";
import { rpc, login, logout, hasSession, setLogoutHandler } from "./lib.js";
import { Ctx } from "./ui.jsx";
import Dashboard from "./pages/dashboard.jsx";
import { Kasir, Penjualan, Pembelian, Inventory, Laporan } from "./pages/store.jsx";
import { DashboardFinance, Nasabah, Pengajuan, Pembayaran, KasPembiayaan, AkuntansiPembiayaan, LaporanPembiayaan } from "./pages/finance.jsx";
import { Gabungan, KasBank } from "./pages/reports.jsx";
import { Head } from "./ui.jsx";
import Extra from "./pages/extra.jsx";
import Settings, { ROLES } from "./pages/settings.jsx";

const KasToko = ({ unit }) => <><Head title="Kas & Biaya Unit" /><KasBank unit={unit} /></>;
// [id, label, ikon, komponen, peran minimum]
const STORE = [["pembelian", "Pembelian Barang", PackagePlus, Pembelian, 2], ["kasir", "Kasir", ShoppingCart, Kasir, 1], ["jual", "Riwayat & Bon", History, Penjualan, 1], ["inv", "Inventory", Boxes, Inventory, 2], ["kas", "Kas & Biaya", Landmark, KasToko, 2], ["lap", "Laporan", ClipboardList, Laporan, 2]];
const FIN = [["dash", "Dashboard", LayoutDashboard, DashboardFinance, 2], ["nasabah", "Data Nasabah", UsersI, Nasabah, 1], ["ajuan", "Pengajuan Pembiayaan", FileSignature, Pengajuan, 2], ["bayar", "Pembayaran Angsuran", Wallet, Pembayaran, 1], ["kas", "Kas & Bank", Landmark, KasPembiayaan, 2], ["akt", "Akuntansi", BookOpen, AkuntansiPembiayaan, 2], ["lap", "Laporan", ClipboardList, LaporanPembiayaan, 2]];
const GAB = [["rekon", "Rekonsiliasi Kas"], ["neraca", "Neraca"], ["arus", "Arus Kas"], ["labarugi", "Laba Rugi"], ["bulanan", "Laporan Bulanan"], ["jurnal", "Jurnal & Buku Besar"]];
const EXT = [["ekuitas", "Perubahan Ekuitas"], ["calk", "CALK"], ["saham", "Saham Investor"], ["deviden", "Deviden"], ["zakat", "Zakat Tijaroh"], ["jaminan", "Jaminan"], ["jurnal", "Jurnal Manual"]];

function menuFor(me, units) {
  const lvl = { kasir: 1, kepala_unit: 2, super_admin: 3 }[me.role];
  const groups = [{ title: "", items: [{ id: "home", label: "Dashboard", Icon: LayoutDashboard, el: () => <Dashboard /> }] }];
  units.filter((u) => u.type !== "umum" && u.active).forEach((u) => groups.push({ title: u.name, items: (u.type === "dagang" ? STORE : FIN).filter((m) => lvl >= m[4]).map(([id, label, Icon, C]) => ({ id: u.id + ":" + id, label, Icon, el: () => <C unit={u.id} /> })) }));
  if (lvl === 3) {
    groups.push({ title: "Laporan Gabungan", items: GAB.map(([id, label]) => ({ id: "g:" + id, label, Icon: Layers, el: () => <Gabungan tab={id} /> })) });
    groups.push({ title: "Ekuitas & SAK EMKM", items: EXT.map(([id, label]) => ({ id: "x:" + id, label, Icon: BookOpen, el: () => <Extra tab={id} /> })) });
    groups.push({ title: "Sistem", items: [{ id: "set", label: "Pengaturan", Icon: Cog, el: () => <Settings /> }] });
  }
  return groups;
}

function Login({ onDone, msg }) {
  const [f, set] = useState({ e: "", p: "" }); const [err, setErr] = useState(msg || ""); const [busy, setBusy] = useState(false);
  return <div className="login"><form onSubmit={async (ev) => { ev.preventDefault(); setBusy(true); setErr(""); try { await login(f.e.trim(), f.p); await onDone(); } catch (e) { setErr(e.message === "Invalid login credentials" ? "Email atau kata sandi salah." : e.message); } setBusy(false); }}>
    <h1>Syirkah Mutis</h1><p style={{ color: "var(--soft)" }}>Sistem keuangan multi-unit · SAK EMKM</p>{err && <div className="note">{err}</div>}
    <label className="f"><span>Email</span><input type="email" required value={f.e} onChange={(e) => set({ ...f, e: e.target.value })} /></label>
    <label className="f"><span>Kata sandi</span><input type="password" required value={f.p} onChange={(e) => set({ ...f, p: e.target.value })} /></label>
    <button className="btn" style={{ width: "100%" }} disabled={busy}>{busy ? "Memproses…" : "Masuk"}</button></form></div>;
}

export default function App() {
  const [boot, setBoot] = useState(null); const [state, setState] = useState(hasSession() ? "loading" : "out"); const [msg, setMsg] = useState("");
  const [page, setPage] = useState(() => location.hash.slice(1) || "home"); const [side, setSide] = useState(false); const [t, setT] = useState(null);
  const load = useCallback(async () => { try { setBoot(await rpc("api_bootstrap")); setState("in"); setMsg(""); } catch (e) { setMsg(e.message); setState("out"); } }, []);
  useEffect(() => { setLogoutHandler(() => { setBoot(null); setState("out"); }); if (hasSession()) load(); }, [load]);
  useEffect(() => { const h = () => setPage(location.hash.slice(1) || "home"); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);
  const toast = useCallback((m, bad) => { const id = Date.now(); setT({ m, bad, id }); setTimeout(() => setT((x) => (x?.id === id ? null : x)), bad ? 6000 : 2500); }, []);
  if (state === "loading") return <div className="empty">Memuat…</div>;
  if (state === "out" || !boot) return <Login onDone={load} msg={msg} />;
  const { me, units, accounts, company } = boot;
  const groups = menuFor(me, units); const all = groups.flatMap((g) => g.items);
  const cur = all.find((i) => i.id === page) || all[0];
  const unitTitle = groups.find((g) => g.items.includes(cur))?.title;
  return <Ctx.Provider value={{ me, units, accounts, company: company || {}, reloadBoot: load, toast }}>
    <div className="top"><button onClick={() => setSide(!side)} aria-label="Menu"><Menu /></button><b>{unitTitle || "Syirkah Mutis"} · {cur.label}</b></div>
    <div className="shell"><nav className={"side " + (side ? "open" : "")}><h2>Syirkah Mutis</h2><small>{me.name} · {ROLES[me.role]}</small>
      {groups.map((g) => <div key={g.title}>{g.title && <div className="grp">{g.title}</div>}{g.items.map((i) => <button key={i.id} className={i === cur ? "on" : ""} onClick={() => { location.hash = i.id; setSide(false); }}><i.Icon size={15} />{i.label}</button>)}</div>)}
      <div className="grp">Akun</div><button onClick={() => { location.hash = ""; logout(); }}><LogOut size={15} />Keluar</button></nav>
      <main className="main" key={cur.id}>{cur.el()}</main></div>
    {t && <div className={"toast " + (t.bad ? "bad" : "")}>{t.m}</div>}
  </Ctx.Provider>;
}
