# OUR FINANCE

Aplikasi keuangan keluarga Dio dan Novi (PWA). Dokumen rancangan lengkap ada di Paket 1–3 dan Lembar Data Saldo Awal (Claude Docs).

**Status: Tahap B.** Sudah ada: pembukuan double-entry (jurnal selalu seimbang), catat transaksi, saldo, kekayaan bersih, pembatalan dengan jejak, beban sewa otomatis, impor saldo awal, cadangan lokal, **login Google (dua akun terdaftar), sinkron antar-perangkat lewat Supabase, dan mode offline (PWA)**.

## Isi folder
| Lokasi | Isi |
|---|---|
| `src/core/` | Otak pembukuan: bagan akun, pembentuk jurnal, validasi, saldo, arus kas |
| `src/db.ts` | Penyimpanan lokal (IndexedDB) |
| `src/App.tsx`, `src/styles.css` | Tampilan |
| `supabase/migrations/` | Skema database cloud (dipakai mulai Tahap B) |
| `src/sync.ts`, `src/remote.ts`, `src/config.ts` | Sinkronisasi, klien Supabase, alamat proyek (kunci publishable, bukan rahasia) |
| `tests/` | 62 pengujian otomatis |
| `.github/workflows/deploy.yml` | Penerbitan otomatis ke GitHub Pages |

## Menerbitkan ke GitHub (tanpa memakai perintah)
1. Masuk ke github.com, klik **New repository**. Nama: `our-finance`. Pilih **Public**. Jangan centang README. Klik **Create repository**.
   Aman dibuat publik: di dalamnya **tidak ada data keuangan, kata sandi, atau kunci**. Data Anda hanya ada di HP.
2. Di komputer, ekstrak `our-finance-tahap-a.zip`. Di halaman repositori klik **uploading an existing file**, lalu seret **semua isi folder** (kecuali folder `.github` jika tidak terlihat) dan klik **Commit changes**.
3. Folder `.github` biasanya tersembunyi. Buat manual: **Add file → Create new file**, ketik nama `.github/workflows/deploy.yml`, tempel isi berkas `deploy.yml` dari zip, lalu **Commit changes**.
4. Buka **Settings → Pages → Build and deployment → Source**, pilih **GitHub Actions**.
5. Buka tab **Actions**; tunggu tanda centang hijau (sekitar 2–3 menit). Alamat aplikasi: `https://januardiobrata-dotcom.github.io/our-finance/`
6. Bila ada tanda silang merah, kirimkan tangkapan layar halaman itu kepada saya.

## Memasang di iPhone
Buka alamat di **Safari** → tombol Bagikan → **Tambah ke Layar Utama**. Buka dari ikon itu.

## Mulai memakai
1. **Pengaturan → Pengguna**: pilih Dio atau Novi.
2. **Pengaturan → Impor saldo awal**: pilih `saldo-awal-dio-novi.json` (berkas pribadi; kirim ke iPhone lewat AirDrop atau Files). **Jangan unggah berkas itu ke GitHub.**
3. Kekayaan bersih awal harus **Rp48.229.415** dan kas keluarga **Rp9.473.571**. Bila berbeda, jangan lanjut dan beri tahu saya.

## Tahap B: pengaturan Supabase dan Google (sekali saja)

**Urutan wajib.** Semua SQL dijalankan di Supabase: **SQL Editor → New query → tempel → Run**. Hasil yang benar: tulisan *Success* tanpa pesan merah.
1. Berkas `supabase/migrations/20261201000000_core.sql` (bila belum pernah dijalankan).
2. Berkas `supabase/migrations/20261202000000_sync.sql`.
3. Berkas `supabase/seed/chart_accounts.sql`.
4. Berkas pribadi `supabase-izinkan-email-PRIBADI.sql` (berisi dua email; **jangan** diunggah ke GitHub).

**Google Cloud (agar tombol "Masuk dengan Google" bekerja):**
1. Buka console.cloud.google.com, masuk dengan akun Google Anda, buat proyek baru bernama `our-finance`.
2. Cari **Google Auth Platform** → **Get started**. Nama aplikasi `OUR FINANCE`, email dukungan: email Anda. Audience: **External**. Selesaikan.
3. Menu **Audience → Test users → Add users**: tambahkan email Dio dan email Novi.
4. Menu **Clients → Create client**: jenis **Web application**, nama `our-finance`. Pada **Authorized redirect URIs** isi: `https://pkjqbvdqzfyfxwsotowg.supabase.co/auth/v1/callback`. Klik **Create**, lalu salin **Client ID** dan **Client secret**.
5. Di Supabase: **Authentication → Sign In / Providers → Google**, aktifkan, tempel Client ID dan Client secret, **Save**. (Client secret hanya ditempel di sini; **jangan dikirim ke chat**.)
6. Di Supabase: **Authentication → URL Configuration**: **Site URL** = alamat aplikasi di GitHub Pages (`https://januardiobrata-dotcom.github.io/our-finance/`) dan tambahkan alamat yang sama di **Redirect URLs**. **Save**.

**Mulai memakai:**
1. Perbarui berkas di GitHub dengan isi zip Tahap B (unggah folder `src`, `supabase`, `public`, `tests`, `docs`, dan berkas di luar folder; timpa yang lama), lalu tunggu centang hijau di tab Actions.
2. Buka aplikasi di Safari, **Masuk dengan Google** memakai akun Dio. Tambahkan ke Layar Utama.
3. Dio: **Pengaturan → Impor saldo awal** (hanya sekali). Novi cukup masuk dengan akunnya; saldo awal tiba lewat sinkron.
4. Cek: Beranda menampilkan kekayaan bersih **Rp48.229.415** di kedua HP, dan status **Tersinkron**.

## Cara kerja sinkron (ringkas)
Setiap transaksi disimpan dulu di HP, lalu dikirim ke server bila ada internet. Kirim ulang tidak membuat transaksi ganda. Dibatalkan = dibuat transaksi pembalik; tidak ada yang dihapus. Di iPhone, sinkron berjalan **saat aplikasi dibuka** (iPhone tidak mengizinkan sinkron di latar belakang): buka aplikasi minimal sekali sehari dan pastikan status **Tersinkron** sebelum menutup.

## Batas Tahap B (jujur)
- Login Google dan kebijakan keamanan Supabase **belum diuji di Supabase asli**; keduanya diuji pertama kali bersama Anda.
- Mode offline diuji di Chromium; **belum diuji di Safari iPhone**.
- Belum ada: split dan banyak sumber dana di form, utang/piutang rinci, emas per batang, anggaran, grafik, foto nota, notifikasi, backup Google Sheets.
- Menghapus data Safari menghapus salinan di HP (data di server aman). Unduh cadangan lokal sesekali.

## Untuk pengembang
`npm install` · `npm test` (62 pengujian) · `npm run dev` · `npm run build`.
