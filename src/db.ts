import Dexie, { type Table } from 'dexie';
import { CHART, GOLIVE, missingAccrualMonths, opening, rentAccrual, reverseTx, validateTx, type Tx, type User } from './core';

export class FinDB extends Dexie {
  txs!: Table<Tx & { syncError?: string }, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor(name = 'our-finance') {
    super(name);
    this.version(1).stores({ txs: 'id, date, type, status, &idempotencyKey', meta: 'key' });
    // Versi 2 (Tahap B): data uji Tahap A diamankan sebagai cadangan lalu dikosongkan,
    // supaya tidak ikut terkirim ke server dan tidak menggandakan saldo.
    this.version(2).stores({ txs: 'id, date, type, status, &idempotencyKey', meta: 'key' }).upgrade(async (t) => {
      const old = await t.table('txs').toArray();
      if (old.length) { await t.table('meta').put({ key: 'tahapA_backup', value: old }); await t.table('txs').clear(); }
    });
  }
}
export const db = new FinDB();

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const loadTxs = (d: FinDB = db) => d.txs.toArray();
export async function getMeta<T>(key: string, fallback: T, d: FinDB = db): Promise<T> { return ((await d.meta.get(key))?.value as T) ?? fallback; }
export const setMeta = (key: string, value: unknown, d: FinDB = db) => d.meta.put({ key, value });
export const getUser = (d: FinDB = db) => getMeta<User>('user', 'dio', d);
export const setUser = (u: User, d: FinDB = db) => setMeta('user', u, d);

/** Simpan transaksi: divalidasi dulu; kunci anti-duplikat mencegah simpan dua kali. Ditandai menunggu kirim. */
export async function saveTx(tx: Tx, d: FinDB = db): Promise<string[]> {
  const errs = validateTx(tx, CHART);
  if (errs.length) return errs;
  if (await d.txs.where('idempotencyKey').equals(tx.idempotencyKey).count()) return ['Transaksi ini sudah tersimpan (anti-duplikat).'];
  await d.txs.add({ ...tx, sync: 'pending' });
  return [];
}
/** Pembatalan: asli ditandai dibatalkan dan pembalik dibuat dalam satu langkah. Tidak ada data yang dihapus. */
export async function cancelTx(id: string, reason: string, user: User, d: FinDB = db): Promise<string[]> {
  const orig = await d.txs.get(id);
  if (!orig) return ['Transaksi tidak ditemukan.'];
  try {
    const { original, reversal } = reverseTx(orig, reason, { date: today() < GOLIVE ? GOLIVE : today(), description: orig.description, recordedBy: user });
    const errs = validateTx(reversal, CHART);
    if (errs.length) return errs;
    await d.transaction('rw', d.txs, async () => {
      await d.txs.put(original);
      if (!(await d.txs.where('idempotencyKey').equals(reversal.idempotencyKey).count())) await d.txs.add({ ...reversal, sync: 'pending' });
    });
    return [];
  } catch (e) { return [(e as Error).message]; }
}
export async function importOpening(json: unknown, user: User, d: FinDB = db): Promise<string[]> {
  const j = json as { tanggal?: string; saldo?: Record<string, number> };
  if (!j || typeof j !== 'object' || !j.saldo) return ['Berkas tidak dikenali: kolom "saldo" tidak ada.'];
  if (await d.txs.where('idempotencyKey').equals('saldo-awal').count()) return ['Saldo awal sudah ada (diimpor sebelumnya atau diterima dari perangkat lain).'];
  try {
    return await saveTx(opening({ date: j.tanggal ?? GOLIVE, description: 'Saldo awal', recordedBy: user, balances: j.saldo }), d);
  } catch (e) { return [(e as Error).message]; }
}
/** TX-20: membuat beban sewa bulan yang sudah berakhir dan belum tercatat (hanya setelah saldo awal ada). */
export async function ensureAccruals(d: FinDB = db, now: string = today()): Promise<number> {
  const all = await d.txs.toArray();
  if (!all.some((t) => t.idempotencyKey === 'saldo-awal')) return 0;
  const months = missingAccrualMonths(all, now);
  for (const m of months) await d.txs.add({ ...rentAccrual(m), sync: 'pending' }).catch(() => undefined);
  return months.length;
}
/** Hanya untuk uji coba: mengosongkan salinan lokal. Data di server tidak tersentuh. */
export async function resetLocal(d: FinDB = db): Promise<void> {
  await d.transaction('rw', d.txs, d.meta, async () => { await d.txs.clear(); await d.meta.delete('lastPullSeq'); });
}
