import React, { useState } from "react";
import { rpc, today } from "../lib.js";
import { useApp, useData, useAction, Load, Table, Head, Btn, F, Inp, Sel, Modal, Badge, Tabs } from "../ui.jsx";

export const ROLES = { super_admin: "Super Admin", kepala_unit: "Kepala Unit", kasir: "Kasir" };
function Users() {
  const { units } = useApp(); const q = useData("api_users", {}); const [f, set] = useState(null); const [run, busy] = useAction();
  return <><div className="row end" style={{ marginBottom: 8 }}><Btn v="accent" onClick={() => set({ name: "", email: "", password: "", role: "kasir", unit_id: "", active: true })}>+ Tambah User</Btn></div>
    <Load q={q}>{(l) => <Table cols={["Nama", "Email", "Role", "Unit", "Status"]} rows={l.map((u) => ({ key: u.id, c: [u.name, u.email, ROLES[u.role], units.find((x) => x.id === u.unit_id)?.name || "Semua unit", u.active ? <Badge t="ok">Aktif</Badge> : <Badge t="bad">Nonaktif</Badge>], act: <Btn sm v="ghost" onClick={() => set({ ...u, password: "", unit_id: u.unit_id || "" })}>Edit</Btn> }))} />}</Load>
    {f && <Modal title={f.id ? "Edit User" : "Tambah User"} onClose={() => set(null)} width={460}><F l="Nama"><Inp f={f} set={set} k="name" /></F><F l="Email (untuk masuk)"><Inp f={f} set={set} k="email" type="email" disabled={!!f.id} /></F>
      <F l={f.id ? "Kata sandi baru (kosongkan bila tidak diubah)" : "Kata sandi (min. 8 karakter)"}><Inp f={f} set={set} k="password" type="password" autoComplete="new-password" /></F>
      <F l="Role"><Sel f={f} set={set} k="role" opts={Object.entries(ROLES)} /></F>
      {f.role !== "super_admin" && <F l="Unit"><Sel f={f} set={set} k="unit_id" opts={[["", "Pilih unit…"], ...units.filter((u) => u.type !== "umum" && u.active).map((u) => [u.id, u.name])]} /></F>}
      <F l="Status"><label className="row"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} /> Aktif</label></F>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_user_save", { f }))) { set(null); q.reload(); } }}>Simpan</Btn></div></Modal>}</>;
}
const TYPE = { umum: "Umum (pusat)", dagang: "Toko / dagang", pembiayaan: "Pembiayaan" };
function Units() {
  const { units, reloadBoot } = useApp(); const [f, set] = useState(null); const [run, busy] = useAction();
  return <><div className="row end" style={{ marginBottom: 8 }}><Btn v="accent" onClick={() => set({ code: "", name: "", type: "dagang", active: true })}>+ Tambah Unit</Btn></div>
    <Table cols={["Kode", "Nama", "Jenis", "Status"]} rows={units.map((u) => ({ key: u.id, c: [u.code, u.name, TYPE[u.type], u.active ? <Badge t="ok">Aktif</Badge> : <Badge t="bad">Nonaktif</Badge>], act: <Btn sm v="ghost" onClick={() => set({ ...u })}>Edit</Btn> }))} />
    {f && <Modal title={f.id ? "Edit Unit" : "Tambah Unit"} onClose={() => set(null)} width={440}><F l="Kode"><Inp f={f} set={set} k="code" /></F><F l="Nama unit"><Inp f={f} set={set} k="name" /></F>
      {!f.id && <F l="Jenis" hint="Akun kas, persediaan, penjualan, dan HPP unit dibuat otomatis."><Sel f={f} set={set} k="type" opts={[["dagang", TYPE.dagang], ["pembiayaan", TYPE.pembiayaan]]} /></F>}
      {f.id && <F l="Status"><label className="row"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} /> Aktif</label></F>}
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (await run(() => rpc("api_unit_save", { f }))) { set(null); reloadBoot(); } }}>Simpan</Btn></div></Modal>}</>;
}
function Company() {
  const { company, reloadBoot } = useApp(); const [f, set] = useState(company); const [run, busy] = useAction();
  const fields = [["nama", "Nama syirkah"], ["alamat", "Alamat"], ["kota", "Kota"], ["ketua", "Ketua pengurus harian"], ["bendahara", "Bagian keuangan"], ["pct_cadangan", "% dana cadangan"], ["pct_pengelola", "% honor pengelola"], ["pct_deviden", "% deviden"], ["harga_emas", "Harga emas per gram"], ["nisab_gram", "Nisab (gram)"], ["tarif_zakat", "Tarif zakat (%)"]];
  return <div className="card pad" style={{ maxWidth: 700 }}><div className="grid2">{fields.map(([k, l]) => <F key={k} l={l}><Inp f={f} set={set} k={k} /></F>)}<F l="Lebar kertas struk"><Sel f={f} set={set} k="struk_mm" opts={[["58", "58 mm"], ["80", "80 mm"]]} /></F></div>
    <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (+f.pct_cadangan + +f.pct_pengelola + +f.pct_deviden !== 100) return alert("Persentase pembagian laba harus berjumlah 100."); const g = { ...f }; delete g.calk; ["pct_cadangan", "pct_pengelola", "pct_deviden", "harga_emas", "nisab_gram", "tarif_zakat"].forEach((k) => (g[k] = +g[k])); if (await run(() => rpc("api_company_save", { f: g }))) reloadBoot(); }}>Simpan</Btn></div></div>;
}
function Accounts() {
  const { accounts, reloadBoot } = useApp(); const [f, set] = useState(null); const [run, busy] = useAction();
  const G = ["Aset Lancar", "Aset Tetap", "Liabilitas", "Ekuitas", "Pendapatan", "HPP", "Beban"], CF = [["OP", "Operasi"], ["INV", "Investasi"], ["FIN", "Pendanaan"]];
  return <><div className="row end" style={{ marginBottom: 8 }}><Btn v="accent" onClick={() => set({ code: "", name: "", grp: "Beban", cf: "OP" })}>+ Akun</Btn></div>
    <Table name="daftar-akun" title="Daftar Akun" cols={["Kode", "Nama", "Kelompok", "Arus Kas"]} rows={accounts.map((a) => ({ key: a.code, c: [a.code, a.name, a.grp, CF.find((x) => x[0] === a.cf)[1]], act: <Btn sm v="ghost" onClick={() => set({ ...a, old: true })}>Edit</Btn> }))} />
    {f && <Modal title="Akun" onClose={() => set(null)} width={420}><F l="Kode (4 angka)"><Inp f={f} set={set} k="code" disabled={f.old} /></F><F l="Nama"><Inp f={f} set={set} k="name" /></F><F l="Kelompok"><Sel f={f} set={set} k="grp" opts={G.map((g) => [g, g])} /></F><F l="Kategori arus kas"><Sel f={f} set={set} k="cf" opts={CF} /></F>
      <div className="row end"><Btn v="accent" disabled={busy} onClick={async () => { if (!f.old && accounts.some((a) => a.code === f.code)) return alert("Kode akun sudah dipakai."); if (await run(() => rpc("api_account_save", { f }))) { set(null); reloadBoot(); } }}>Simpan</Btn></div></Modal>}</>;
}
function Backup() {
  const [run, busy] = useAction();
  return <div className="card pad" style={{ maxWidth: 560 }}><p>Unduh seluruh data sebagai berkas JSON. Simpan di tempat aman karena berisi data pribadi nasabah dan pemegang saham.</p>
    <Btn v="accent" disabled={busy} onClick={async () => { const d = await run(() => rpc("api_backup"), "Backup diunduh"); if (!d) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: "application/json" })); a.download = `backup-syirkah-${today()}.json`; a.click(); }}>Unduh Backup</Btn></div>;
}
export default function Settings() {
  const [t, set] = useState("user"); const C = { user: Users, unit: Units, co: Company, akun: Accounts, bk: Backup }[t];
  return <><Head title="Pengaturan" /><Tabs v={t} set={set} tabs={[["user", "User & Role"], ["unit", "Unit Usaha"], ["co", "Profil & Parameter"], ["akun", "Daftar Akun"], ["bk", "Backup"]]} /><C /></>;
}
