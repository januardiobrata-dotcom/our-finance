import type { Account, AccountClass, Tx, TxCode } from './types';
import { isRupiah } from './money';

export const GOLIVE = '2026-12-01';
const ALL: AccountClass[] = ['aset', 'kewajiban', 'ekuitas', 'pendapatan', 'beban'];

/** Kelas akun yang boleh dipakai pada tiap sisi, per jenis transaksi (Paket 2, aturan 6). */
export const RULES: Record<TxCode, { D: AccountClass[]; K: AccountClass[] }> = {
  'TX-01': { D: ['aset'], K: ['pendapatan'] },
  'TX-02': { D: ['beban'], K: ['aset'] },
  'TX-03': { D: ['beban'], K: ['aset'] },
  'TX-04': { D: ['aset'], K: ['aset'] },
  'TX-05': { D: ['aset'], K: ['aset'] },
  'TX-06': { D: ['aset', 'beban'], K: ['aset', 'pendapatan'] },
  'TX-07': { D: ['aset'], K: ['aset'] },
  'TX-08': { D: ['aset', 'beban'], K: ['aset', 'pendapatan'] },
  'TX-09': { D: ['aset'], K: ['kewajiban', 'aset'] },
  'TX-10': { D: ['kewajiban', 'beban'], K: ['aset'] },
  'TX-11': { D: ['aset'], K: ['aset'] },
  'TX-12': { D: ['aset'], K: ['aset'] }, // pelunasan piutang bukan pendapatan
  'TX-13': { D: ['aset'], K: ['aset'] },
  'TX-14': { D: ['beban', 'aset', 'kewajiban'], K: ['aset', 'kewajiban', 'pendapatan'] },
  'TX-15': { D: ['beban'], K: ['aset'] },
  'TX-16': { D: ['kewajiban'], K: ['aset'] },
  'TX-17': { D: ['aset', 'beban', 'kewajiban'], K: ['aset', 'pendapatan', 'kewajiban'] },
  'TX-18': { D: ['aset', 'kewajiban', 'ekuitas'], K: ['aset', 'kewajiban', 'ekuitas'] },
  'TX-19': { D: ALL, K: ALL },
  'TX-20': { D: ['beban'], K: ['kewajiban'] },
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Mengembalikan daftar pesan galat; kosong = transaksi sah. */
export function validateTx(tx: Tx, chart: Account[], golive: string = GOLIVE): string[] {
  const err: string[] = [];
  const byId = new Map(chart.map((x) => [x.id, x]));
  if (!isDate(tx.date)) err.push('Tanggal tidak valid.');
  else if (tx.date < golive) err.push(`Tanggal tidak boleh sebelum ${golive}.`);
  if (!tx.description.trim()) err.push('Keterangan wajib diisi.');
  if (!tx.idempotencyKey) err.push('Kunci anti-duplikat kosong.');
  if (tx.journals.length < 1) err.push('Transaksi tanpa jurnal.');
  const rule = RULES[tx.type];
  tx.journals.forEach((j, ji) => {
    if (j.lines.length < 2) err.push(`Jurnal ${ji + 1}: minimal dua baris.`);
    let d = 0, k = 0;
    for (const l of j.lines) {
      const acc = byId.get(l.accountId);
      if (!acc) { err.push(`Akun ${l.accountId} tidak dikenal.`); continue; }
      if (!isRupiah(l.amount) || l.amount <= 0) err.push(`Nominal harus bilangan bulat lebih dari nol (${acc.name}).`);
      if (l.side === 'D') d += l.amount; else k += l.amount;
      if (rule && !rule[l.side].includes(acc.cls))
        err.push(`${tx.type}: akun ${acc.name} (${acc.cls}) tidak boleh di sisi ${l.side === 'D' ? 'debit' : 'kredit'}.`);
      const needsDes = acc.cls === 'pendapatan' || acc.cls === 'beban';
      if (needsDes && !l.designation) err.push(`Peruntukan wajib untuk ${acc.name}.`);
      if (!needsDes && l.designation) err.push(`Peruntukan tidak boleh untuk ${acc.name}.`);
    }
    if (d !== k) err.push(`Jurnal ${ji + 1} tidak seimbang (debit ${d}, kredit ${k}).`);
  });
  return err;
}
