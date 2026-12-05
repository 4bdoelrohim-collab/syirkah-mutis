import React, { useEffect, useState, useCallback, createContext, useContext } from "react";
import { X, FileSpreadsheet, Printer } from "lucide-react";
import { rpc, num, excel, tgl, today } from "./lib.js";
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function useData(fn, args) {
  const [s, set] = useState({ data: null, err: null });
  const [n, setN] = useState(0);
  const key = fn + JSON.stringify(args);
  useEffect(() => {
    let alive = true; set({ data: null, err: null });
    rpc(fn, args).then((data) => alive && set({ data, err: null }), (e) => alive && set({ data: null, err: e.message }));
    return () => { alive = false; };
  }, [key, n]);
  return { ...s, reload: useCallback(() => setN((x) => x + 1), []) };
}
export const Load = ({ q, children }) => (q.err ? <div className="note">{q.err}</div> : q.data === null ? <div className="empty">Memuat…</div> : children(q.data));
// jalankan aksi tulis, cegah klik ganda, tampilkan hasil
export function useAction() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async (f, ok = "Tersimpan") => {
    if (busy) return false; setBusy(true);
    try { const r = await f(); if (ok) toast(ok); return r ?? true; } catch (e) { toast(e.message, true); return false; } finally { setBusy(false); }
  };
  return [run, busy];
}
export const Head = ({ title, sub, children }) => <div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row noprint">{children}</div></div>;
export const Btn = ({ v = "", sm, ...p }) => <button type="button" className={`btn ${v} ${sm ? "sm" : ""}`} {...p} />;
export const F = ({ l, hint, children }) => <label className="f"><span>{l}</span>{children}{hint && <small>{hint}</small>}</label>;
export const Inp = ({ f, set, k, ...p }) => <input value={f[k] ?? ""} onChange={(e) => set({ ...f, [k]: e.target.value })} {...p} />;
export const Sel = ({ f, set, k, opts, ...p }) => <select value={f[k] ?? ""} onChange={(e) => set({ ...f, [k]: e.target.value })} {...p}>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
export const Badge = ({ t, children }) => <span className={"badge " + (t || "")}>{children}</span>;
export const Stat = ({ l, v, t, note }) => <div className={"stat " + (t || "")}><span>{l}</span><b>{v}</b>{note && <i>{note}</i>}</div>;
export const Tabs = ({ tabs, v, set }) => <div className="tabs noprint">{tabs.map(([k, t]) => <button key={k} className={v === k ? "on" : ""} onClick={() => set(k)}>{t}</button>)}</div>;
export function Modal({ title, onClose, width = 560, children }) {
  return <div className="overlay"><div className="modal" style={{ maxWidth: width }}><header><h3>{title}</h3><button className="btn ghost sm noprint" onClick={onClose} aria-label="Tutup"><X size={14} /></button></header>{children}</div></div>;
}
export function Range({ r, set }) {
  return <div className="row noprint" style={{ marginBottom: 12 }}><input type="date" value={r.from} onChange={(e) => e.target.value && set({ ...r, from: e.target.value })} /><span>s.d.</span><input type="date" value={r.to} onChange={(e) => e.target.value && set({ ...r, to: e.target.value })} /></div>;
}
// Tabel laporan: cols = ["Judul", ...]; rows = [{c:[...], s:"b"|"h", onClick, act}] ; angka bertipe number diratakan kanan
export function Table({ cols, rows, empty = "Belum ada data.", name, title, sub, limit = 300 }) {
  const { company } = useApp();
  const [all, setAll] = useState(false);
  const isNum = cols.map((_, i) => rows.some((r) => typeof r.c[i] === "number"));
  const shown = all || rows.length <= limit ? rows : rows.slice(0, limit);
  const hasAct = rows.some((r) => r.act);
  return <div>
    {name && <div className="row end noprint" style={{ marginBottom: 10 }}>
      <Btn v="ghost" onClick={() => excel(name, [[company.nama], [title || name], [sub || ""], [], cols, ...rows.map((r) => r.c.map((x) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : typeof x === "string" || x == null ? x : "")))])}><FileSpreadsheet size={14} /> Excel</Btn>
      <Btn v="ghost" onClick={() => { setAll(true); setTimeout(() => window.print(), 100); }}><Printer size={14} /> Cetak / PDF</Btn></div>}
    {title && <div className="printonly" style={{ marginBottom: 10 }}><h2>{company.nama}</h2><b>{title}</b><div>{sub}</div><small>Dicetak {tgl(today())}</small></div>}
    <div className="card"><table><thead><tr>{cols.map((c, i) => <th key={i} className={isNum[i] ? "num" : ""}>{c}</th>)}{hasAct && <th className="noprint" />}</tr></thead>
      <tbody>{shown.map((r, k) => <tr key={r.key ?? k} className={(r.s || "") + (r.onClick ? " click" : "")} onClick={r.onClick}>
        {r.c.map((x, i) => <td key={i} className={isNum[i] ? "num" : ""}>{typeof x === "number" ? num(x) : x}</td>)}{hasAct && <td className="num noprint" onClick={(e) => e.stopPropagation()}>{r.act}</td>}</tr>)}</tbody></table>
      {!rows.length && <div className="empty">{empty}</div>}
      {shown.length < rows.length && <div className="empty"><Btn v="ghost" onClick={() => setAll(true)}>Tampilkan semua ({rows.length} baris)</Btn></div>}
    </div></div>;
}
export function VoidBtn({ kind, id, done, label = "Batalkan" }) {
  const { me } = useApp(); const [run, busy] = useAction();
  if (me.role !== "super_admin") return null;
  return <Btn v="danger" sm disabled={busy} onClick={async () => { const why = prompt("Alasan pembatalan:"); if (!why) return; if (await run(() => rpc("api_void", { kind, rid: id, reason: why }), "Transaksi dibatalkan")) done(); }}>{label}</Btn>;
}
export function Receipt({ lines, onClose }) {
  const { company } = useApp();
  const mm = company.struk_mm === "80" ? 80 : 58;
  useEffect(() => { document.body.classList.add("struk"); const s = document.createElement("style"); s.textContent = `@page{size:${mm}mm auto;margin:0}`; document.head.appendChild(s); return () => { document.body.classList.remove("struk"); s.remove(); }; }, [mm]);
  return <Modal title="Struk" onClose={onClose} width={420}>
    <div className="receipt" style={{ width: `${mm - 4}mm` }}><div style={{ textAlign: "center" }}><b>{company.nama}</b><br />{company.alamat}</div><hr />
      {lines.map((l, i) => l === "-" ? <hr key={i} /> : <div className="l" key={i}><span>{l[0]}</span><span>{l[1]}</span></div>)}
      <hr /><div style={{ textAlign: "center" }}>Terima kasih · Jazakumullah khairan</div></div>
    <div className="row end noprint" style={{ marginTop: 14 }}><Btn v="ghost" onClick={onClose}>Tutup</Btn><Btn v="accent" onClick={() => window.print()}><Printer size={14} /> Cetak {mm} mm</Btn></div>
  </Modal>;
}
