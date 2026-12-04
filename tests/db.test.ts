import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { B, CHART, balances, totals } from '../src/core';
import { cancelTx, db, ensureAccruals, importOpening, loadTxs, saveTx } from '../src/db';

// Menguji penyimpanan lokal (IndexedDB tiruan). Data uji karangan, bukan data keluarga.
const OPEN = { tanggal: '2026-12-01', saldo: { '1101': 1_000_000, '1102': 500_000, '2101': 300_000 } };
const meta = { date: '2026-12-05', description: 'uji', recordedBy: 'dio' as const };
beforeEach(async () => { await db.txs.clear(); await db.meta.clear(); });

describe('penyimpanan lokal', () => {
  it('impor saldo awal hanya sekali', async () => {
    expect(await importOpening(OPEN, 'dio')).toEqual([]);
    expect((await importOpening(OPEN, 'dio')).join()).toMatch(/sudah pernah/);
    expect(totals(CHART, await loadTxs()).kekayaanBersih).toBe(1_200_000);
  });
  it('berkas saldo awal yang rusak ditolak dengan pesan jelas', async () => {
    expect((await importOpening({}, 'dio')).join()).toMatch(/saldo/);
    expect((await importOpening({ saldo: { '5101': 5 } }, 'dio')).join()).toMatch(/tidak boleh/);
  });
  it('simpan transaksi sah, tolak transaksi yang sama dua kali, tolak transaksi tidak sah', async () => {
    const t = B.expense({ ...meta, amount: 450_000, from: '1101', category: '5101', designation: 'keluarga' });
    expect(await saveTx(t)).toEqual([]);
    expect((await saveTx(t)).join()).toMatch(/anti-duplikat/);
    const bad = B.expense({ ...meta, date: '2026-11-30', amount: 1, from: '1101', category: '5101', designation: 'keluarga' });
    expect((await saveTx(bad)).length).toBeGreaterThan(0);
    expect(await db.txs.count()).toBe(1);
  });
  it('pembatalan: asli tetap ada, pembalik dibuat, saldo kembali; tidak bisa dibatalkan dua kali', async () => {
    await importOpening(OPEN, 'dio');
    const t = B.expense({ ...meta, amount: 450_000, from: '1101', category: '5101', designation: 'keluarga' });
    await saveTx(t);
    expect(balances(CHART, await loadTxs()).get('1101')).toBe(550_000);
    expect(await cancelTx(t.id, 'salah catat', 'dio')).toEqual([]);
    const all = await loadTxs();
    expect(all).toHaveLength(3); expect(all.find((x) => x.id === t.id)!.status).toBe('dibatalkan');
    expect(balances(CHART, all).get('1101')).toBe(1_000_000);
    expect((await cancelTx(t.id, 'lagi', 'dio')).join()).toMatch(/sudah dibatalkan/);
    expect((await cancelTx(t.id, '', 'dio')).length).toBeGreaterThan(0);
  });
  it('beban sewa bulanan dibuat otomatis hanya setelah saldo awal, tanpa ganda saat dijalankan berulang', async () => {
    expect(await ensureAccruals()).toBe(0);
    await importOpening(OPEN, 'dio');
    await ensureAccruals(); await ensureAccruals();
    const rent = (await loadTxs()).filter((x) => x.type === 'TX-20');
    expect(new Set(rent.map((x) => x.id)).size).toBe(rent.length);
  });
});
