-- Akun Super Admin pertama. GANTI email, kata sandi, dan nama di bawah, lalu jalankan SEKALI.
do $$
declare
  v_email    text := 'admin@contoh.com';
  v_password text := 'GANTI-KATA-SANDI';
  v_nama     text := 'Super Admin';
  v uuid;
begin
  if v_password = 'GANTI-KATA-SANDI' or length(v_password) < 8 then raise exception 'Ganti kata sandi dulu (minimal 8 karakter)'; end if;
  v := _new_login(lower(v_email), v_password);
  insert into profiles(id,name,email,role) values (v, v_nama, lower(v_email), 'super_admin');
end $$;
