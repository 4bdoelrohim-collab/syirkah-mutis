import * as XLSX from "xlsx";
const URL_ = import.meta.env.VITE_SUPABASE_URL, KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const K = "sm-session";
let session = null;
try { session = JSON.parse(localStorage.getItem(K)); } catch { /* abaikan */ }
let onLogout = () => {};
export const setLogoutHandler = (f) => (onLogout = f);
const save = (t) => { session = t && { at: t.access_token, rt: t.refresh_token, exp: Date.now() + (t.expires_in || 3600) * 1000 }; try { t ? localStorage.setItem(K, JSON.stringify(session)) : localStorage.removeItem(K); } catch { /* abaikan */ } };
export const hasSession = () => !!session;
async function call(path, body, token) {
  const r = await fetch(URL_ + path, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json", Authorization: "Bearer " + (token || KEY) }, body: JSON.stringify(body || {}) });
  const txt = await r.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) { const e = new Error(data?.message || data?.error_description || data?.msg || "Gagal terhubung ke server (" + r.status + ")"); e.status = r.status; throw e; }
  return data;
}
export async function login(email, password) { save(await call("/auth/v1/token?grant_type=password", { email, password })); }
export function logout() { save(null); onLogout(); }
let refreshing = null;
export async function rpc(fn, args) {
  if (!session) throw new Error("Silakan masuk kembali");
  if (Date.now() > session.exp - 60000) {
    refreshing = refreshing || call("/auth/v1/token?grant_type=refresh_token", { refresh_token: session.rt }).then(save).finally(() => (refreshing = null));
    try { await refreshing; } catch (e) { if (e.status) logout(); throw e; }
  }
  try { return await call("/rest/v1/rpc/" + fn, args, session.at); } catch (e) { if (e.status === 401) logout(); throw e; }
}

export const num = (n) => Math.round(Number(n) || 0).toLocaleString("id-ID");
export const rp = (n) => (Math.round(Number(n) || 0) < 0 ? "-Rp " : "Rp ") + num(Math.abs(n || 0));
export const qty = (n) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
export const tgl = (s) => (s ? new Date(s.slice(0, 10) + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "-");
export const monthStart = () => today().slice(0, 8) + "01";
export const yearStart = (d = today()) => d.slice(0, 4) + "-01-01";
export const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
export const sum = (a, f) => a.reduce((s, x) => s + Number(f(x) || 0), 0);
export function excel(name, aoa) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Laporan");
  XLSX.writeFile(wb, `${name}-${today()}.xlsx`);
}
