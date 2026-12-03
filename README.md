# OUR FINANCE

Aplikasi keuangan keluarga Dio dan Novi (PWA). Dokumen rancangan lengkap ada di Paket 1–3 dan Lembar Data Saldo Awal (Claude Docs).

**Status: Tahap A.** Sudah ada: pembukuan double-entry (jurnal selalu seimbang), catat transaksi, saldo, kekayaan bersih, pembatalan dengan jejak, beban sewa otomatis, impor saldo awal, dan cadangan lokal. Data tersimpan **hanya di HP/peramban yang dipakai** (belum ada login dan sinkron; itu Tahap B).

## Isi folder
| Lokasi | Isi |
|---|---|
| `src/core/` | Otak pembukuan: bagan akun, pembentuk jurnal, validasi, saldo, arus kas |
| `src/db.ts` | Penyimpanan lokal (IndexedDB) |
| `src/App.tsx`, `src/styles.css` | Tampilan |
| `supabase/migrations/` | Skema database cloud (dipakai mulai Tahap B) |
| `tests/` | 45 pengujian otomatis |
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

## Batas Tahap A (jujur)
- Data hanya di perangkat itu. **Dio dan Novi belum saling terhubung**; jangan mencatat transaksi sungguhan di dua HP sebelum Tahap B.
- Aplikasi belum bisa dibuka tanpa internet sama sekali (cache aplikasi datang di Tahap B). Data yang sudah tersimpan tetap ada.
- Unduh **cadangan lokal** di Pengaturan secara berkala; menghapus data Safari menghapus data aplikasi.
- Belum ada: split, banyak sumber dana di form, utang/piutang rinci, emas per batang, anggaran, grafik, foto nota, login, sinkron, backup Google Sheets.

## Untuk pengembang
`npm install` · `npm test` (45 pengujian) · `npm run dev` · `npm run build`.
