import Dexie, { type Table } from 'dexie';
import { B, CHART, GOLIVE, missingAccrualMonths, rentAccrual, reverseTx, validateTx, type Tx, type User } from './core';

class FinDB extends Dexie {
  txs!: Table<Tx, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super('our-finance');
    this.version(1).stores({ txs: 'id, date, type, status, &idempotencyKey', meta: 'key' });
  }
}
export const db = new FinDB();

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const loadTxs = () => db.txs.toArray();
export async function getUser(): Promise<User> { return ((await db.meta.get('user'))?.value as User) ?? 'dio'; }
export const setUser = (u: User) => db.meta.put({ key: 'user', value: u });

/** Simpan transaksi: divalidasi dulu; kunci anti-duplikat mencegah simpan dua kali. */
export async function saveTx(tx: Tx): Promise<string[]> {
  const errs = validateTx(tx, CHART);
  if (errs.length) return errs;
  if (await db.txs.where('idempotencyKey').equals(tx.idempotencyKey).count()) return ['Transaksi ini sudah tersimpan (anti-duplikat).'];
  await db.txs.add(tx);
  return [];
}
/** Pembatalan: asli ditandai dibatalkan dan pembalik dibuat, keduanya dalam satu langkah. Tidak ada data yang dihapus. */
export async function cancelTx(id: string, reason: string, user: User): Promise<string[]> {
  const orig = await db.txs.get(id);
  if (!orig) return ['Transaksi tidak ditemukan.'];
  try {
    const { original, reversal } = reverseTx(orig, reason, { date: today() < GOLIVE ? GOLIVE : today(), description: orig.description, recordedBy: user });
    const errs = validateTx(reversal, CHART);
    if (errs.length) return errs;
    await db.transaction('rw', db.txs, async () => { await db.txs.put(original); await db.txs.add(reversal); });
    return [];
  } catch (e) { return [(e as Error).message]; }
}
export async function importOpening(json: unknown, user: User): Promise<string[]> {
  const j = json as { tanggal?: string; saldo?: Record<string, number> };
  if (!j || typeof j !== 'object' || !j.saldo) return ['Berkas tidak dikenali: kolom "saldo" tidak ada.'];
  if (await db.txs.where('idempotencyKey').equals('saldo-awal').count()) return ['Saldo awal sudah pernah diimpor. Gunakan pembatalan bila perlu mengulang.'];
  try {
    const tx = opening({ date: j.tanggal ?? GOLIVE, description: 'Saldo awal', recordedBy: user, balances: j.saldo });
    return await saveTx(tx);
  } catch (e) { return [(e as Error).message]; }
}
import { opening } from './core';
/** TX-20: membuat beban sewa bulan yang sudah berakhir dan belum tercatat (hanya setelah saldo awal ada). */
export async function ensureAccruals(): Promise<number> {
  const all = await db.txs.toArray();
  if (!all.some((t) => t.idempotencyKey === 'saldo-awal')) return 0;
  const months = missingAccrualMonths(all, today());
  for (const m of months) await db.txs.add(rentAccrual(m)).catch(() => undefined);
  return months.length;
}
export { B };
