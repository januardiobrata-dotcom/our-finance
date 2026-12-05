# Tahap B — login, sinkron, offline

| Komponen | Status | Bukti |
|---|---|---|
| Migrasi sinkron (daftar email, `post_transaction`, `pull_changes`, `my_profile`) | Selesai, diuji di PostgreSQL (PGlite) | `tests/sync-sql.test.ts` (6 uji) |
| Mesin sinkron (kirim, tarik, anti-ganda, offline) | Selesai, diuji dengan SQL yang sama | `tests/sync.test.ts` (8 uji): S-01 offline lalu online, S-02 dua perangkat, S-03 kirim ulang, S-04 batal ganda, S-06 sewa ganda, saldo awal ganda, S-13 perangkat baru, penolakan server, batal saat offline |
| ID deterministik (uuid5) | Selesai | `tests/core.test.ts` |
| Mode offline (service worker) | Diuji di Chromium | halaman terbuka tanpa internet; impor saldo awal dan catat transaksi tanpa internet; kekayaan bersih Rp48.229.415 |
| Login Google | **Belum diuji** | butuh pengaturan Google Cloud dan Supabase milik Anda |
| Kebijakan RLS (Novi tidak dapat mengedit transaksi Dio) | **Belum diuji di Supabase** | uji S-10 dan S-12 bersama Anda |
| Safari iPhone (pasang di Layar Utama, offline, penyimpanan persisten) | **Belum diuji** | uji P-01 sampai P-07 bersama Anda |
