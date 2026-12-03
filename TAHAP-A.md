# Tahap A — hasil dan pengujian

| Komponen | Status | Bukti |
|---|---|---|
| Aturan jurnal TX-01..TX-20 (pembentuk jurnal) | Selesai | `tests/core.test.ts` (30 uji): seimbang, kelas akun, peruntukan, pembatalan, sewa otomatis, uang usaha (9 skenario), rekonsiliasi |
| Skema database inti (Supabase/PostgreSQL) | Selesai, diuji di PostgreSQL (PGlite) | `tests/sql.test.ts` (10 uji): jurnal seimbang dipaksa DB, tanpa hapus, anti-duplikat, tanggal mulai, peruntukan, satu pembalik per transaksi |
| Penyimpanan lokal | Selesai | `tests/db.test.ts` (5 uji) |
| Aplikasi (Beranda, Catat, Transaksi, Pengaturan) | Selesai, diuji di browser tanpa kepala | impor saldo awal → kekayaan bersih Rp48.229.415; catat; batalkan; saldo kembali |
| Kebijakan RLS Supabase | Dibuat, **belum diuji di Supabase** | diuji di Tahap B bersama login |
| Tampilan di iPhone nyata | **Belum diuji** | diuji bersama Anda |

Aturan yang ditegakkan: jumlah debit = kredit; tanggal tidak sebelum 1 Desember 2026; nominal bulat positif; peruntukan wajib untuk pendapatan dan beban; transfer, tabungan, beli emas, dan bayar pokok utang tidak dihitung sebagai pengeluaran konsumtif; pelunasan piutang bukan pendapatan; tidak ada penghapusan, hanya pembalik.
