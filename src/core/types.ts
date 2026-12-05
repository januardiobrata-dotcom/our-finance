// Tipe data inti OUR FINANCE (sesuai Paket 2). Semua nominal = rupiah bulat.
export type Side = 'D' | 'K'; // D = debit, K = kredit
export type Designation = 'keluarga' | 'pribadi_dio' | 'pribadi_novi';
export type Owner = 'dio' | 'novi' | 'bersama';
export type User = 'dio' | 'novi';
export type AccountClass = 'aset' | 'kewajiban' | 'ekuitas' | 'pendapatan' | 'beban';
export type TxCode =
  | 'TX-01' | 'TX-02' | 'TX-03' | 'TX-04' | 'TX-05' | 'TX-06' | 'TX-07' | 'TX-08' | 'TX-09' | 'TX-10'
  | 'TX-11' | 'TX-12' | 'TX-13' | 'TX-14' | 'TX-15' | 'TX-16' | 'TX-17' | 'TX-18' | 'TX-19' | 'TX-20';
export type TxStatus = 'aktif' | 'dibatalkan';
export type TxSource = 'manual' | 'templat' | 'sistem' | 'susulan';

export interface Account {
  id: string;
  code: string;
  name: string;
  cls: AccountClass;
  bank?: string; // diisi untuk kantong (akun aset yang menempel pada rekening)
  owner?: Owner;
  countsAsFamilyCash: boolean;
  savings?: boolean; // kantong tabungan atau tujuan
  active: boolean;
  systemKey?: string;
}
export interface Line {
  accountId: string;
  side: Side;
  amount: number;
  designation?: Designation;
  memo?: string;
}
export interface Journal { id: string; lines: Line[]; }
export interface Tx {
  id: string;
  type: TxCode;
  date: string; // YYYY-MM-DD
  description: string;
  recordedBy: User;
  onBehalfOf: Owner;
  eventId?: string;
  status: TxStatus;
  reversalOf?: string;
  cancelReason?: string;
  source: TxSource;
  idempotencyKey: string;
  clientCreatedAt: string;
  note?: string;
  journals: Journal[];
  sync?: 'pending' | 'synced'; // khusus di perangkat: status kirim ke server
  cancelSync?: 'pending' | 'synced';
}
export interface Meta {
  date: string;
  description: string;
  recordedBy: User;
  onBehalfOf?: Owner;
  source?: TxSource;
  idempotencyKey?: string;
  id?: string;
  eventId?: string;
  note?: string;
  now?: string;
}
