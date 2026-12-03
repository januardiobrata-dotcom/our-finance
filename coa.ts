import type { Account, AccountClass, Owner } from './types';

const a = (
  code: string, name: string, cls: AccountClass,
  o: Partial<Account> = {},
): Account => ({ id: code, code, name, cls, countsAsFamilyCash: false, active: true, ...o });
const pocket = (code: string, name: string, bank: string, owner: Owner, o: Partial<Account> = {}): Account =>
  a(code, name, 'aset', { bank, owner, countsAsFamilyCash: true, ...o });

/** Bagan akun awal (Paket 2, bagian 6, revisi 2). Id akun = kode akun. */
export const CHART: Account[] = [
  pocket('1101', 'Mandiri Payroll – Operasional dan Gaji', 'Mandiri Payroll', 'dio'),
  pocket('1102', 'Mandiri Ops – Dana Darurat', 'Mandiri Ops', 'dio', { savings: true }),
  pocket('1103', 'Mandiri Ops – Dana Emas', 'Mandiri Ops', 'dio', { savings: true }),
  pocket('1105', 'BCA Novi – Campuran (belum dipecah)', 'BCA Novi', 'novi'),
  pocket('1106', 'BCA Novi – Uang Usaha', 'BCA Novi', 'novi', { countsAsFamilyCash: false }),
  pocket('1107', 'BSI 1 – Tabungan Pribadi Novi', 'BSI 1', 'novi', { savings: true }),
  pocket('1108', 'BSI 2 – Tabungan Haji', 'BSI 2', 'bersama', { savings: true }),
  pocket('1109', 'BPD Dio – Kontrakan', 'BPD Dio', 'bersama', { savings: true }),
  pocket('1110', 'BPD Dio – Jaspol Dio (singgah)', 'BPD Dio', 'dio'),
  pocket('1111', 'BPD Novi 1 – Jalan-jalan', 'BPD Novi 1', 'bersama', { savings: true }),
  pocket('1112', 'BPD Novi 1 – Jaspol Novi (singgah)', 'BPD Novi 1', 'novi'),
  a('1201', 'Emas Batangan', 'aset', { owner: 'bersama' }),
  a('1202', 'Perhiasan', 'aset', { owner: 'bersama' }),
  a('1203', 'Tanah', 'aset', { owner: 'bersama' }),
  a('1204', 'Kendaraan', 'aset'),
  a('1301', 'Piutang', 'aset'),
  a('1302', 'Piutang antar-pasangan', 'aset', { systemKey: 'piutang_pasangan' }),
  a('2101', 'Utang BPR (Angsuran Tanah)', 'kewajiban'),
  a('2102', 'Utang Yayasan/Sekolah', 'kewajiban'),
  a('2103', 'Utang Sewa', 'kewajiban', { systemKey: 'utang_sewa' }),
  a('2104', 'Utang ke Aries', 'kewajiban'),
  a('2105', 'Utang antar-pasangan', 'kewajiban', { systemKey: 'utang_pasangan' }),
  a('2106', 'Utang ke Usaha Novi', 'kewajiban', { systemKey: 'utang_usaha' }),
  a('2199', 'Utang lain-lain', 'kewajiban'),
  a('3101', 'Ekuitas Saldo Awal', 'ekuitas', { systemKey: 'ekuitas_awal' }),
  a('4101', 'Gaji', 'pendapatan'), a('4102', 'Gaji 13', 'pendapatan'), a('4103', 'THR', 'pendapatan'),
  a('4104', 'Insentif', 'pendapatan'), a('4105', 'Jaspol', 'pendapatan'),
  a('4106', 'Honor TPA Dio', 'pendapatan'), a('4107', 'Honor TPA Novi', 'pendapatan'),
  a('4108', 'Honor lain-lain', 'pendapatan'), a('4109', 'Laba Usaha Novi', 'pendapatan'),
  a('4110', 'Bunga bank', 'pendapatan'), a('4111', 'Pemasukan lain', 'pendapatan'),
  a('4112', 'Laba penjualan emas/aset', 'pendapatan'),
  a('4190', 'Pemasukan belum dirinci', 'pendapatan', { systemKey: 'pemasukan_belum_dirinci' }),
  a('5101', 'Makanan', 'beban'), a('5102', 'Belanja Bulanan', 'beban'), a('5103', 'Transportasi', 'beban'),
  a('5104', 'Hiburan', 'beban'), a('5105', 'Perbaikan Kendaraan', 'beban'), a('5106', 'Skincare', 'beban'),
  a('5107', 'Sedekah', 'beban'), a('5108', 'Chiko', 'beban'), a('5109', 'Gas & Galon', 'beban'),
  a('5110', 'Listrik', 'beban'), a('5111', 'Air', 'beban'), a('5112', 'Internet & Kuota', 'beban'),
  a('5113', 'Kesehatan', 'beban'),
  a('5120', 'Sewa', 'beban', { systemKey: 'beban_sewa' }),
  a('5130', 'Admin Bank', 'beban'), a('5140', 'Biaya Tidak Terduga', 'beban'),
  a('5150', 'Alokasi Pribadi', 'beban', { systemKey: 'alokasi_pribadi' }),
  a('5160', 'Bunga/denda', 'beban'), a('5170', 'Rugi penjualan', 'beban'),
  a('5190', 'Pengeluaran belum dirinci', 'beban', { systemKey: 'pengeluaran_belum_dirinci' }),
];
export const accountById = (id: string, chart: Account[] = CHART) => chart.find((x) => x.id === id);
