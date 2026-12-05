import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { B, CHART, balances, totals, type Tx } from '../src/core';
import { cancelTx, ensureAccruals, FinDB, importOpening, loadTxs, saveTx } from '../src/db';
import { RemoteError, syncNow, type Profile, type Remote } from '../src/sync';

const sql = (f: string) => readFileSync(`supabase/${f}`, 'utf8');
const DIO: Profile = { id: '11111111-1111-4111-8111-111111111111', email: 'dio@contoh.id', display_name: 'Dio', role: 'pengelola', owner_key: 'dio' };
const NOVI: Profile = { id: '22222222-2222-4222-8222-222222222222', email: 'novi@contoh.id', display_name: 'Novi', role: 'anggota', owner_key: 'novi' };
let pg: PGlite; let offline = false;
// Pengganti klien Supabase: memanggil fungsi SQL yang sama (post_transaction dan pull_changes) pada PostgreSQL.
const remote: Remote = {
  async postTx(p) {
    if (offline) throw new RemoteError('network', 'Failed to fetch');
    try { return (await pg.query<{ r: string }>('select post_transaction($1::jsonb) r', [JSON.stringify(p)])).rows[0].r; }
    catch (e) { throw new RemoteError('rejected', (e as Error).message); }
  },
  async pull(since) {
    if (offline) throw new RemoteError('network', 'Failed to fetch');
    return (await pg.query<{ r: any }>('select pull_changes($1::bigint) r', [since])).rows[0].r;
  },
};
const devA = new FinDB('perangkat-A'), devB = new FinDB('perangkat-B'), devC = new FinDB('perangkat-C');
const OPEN = { tanggal: '2026-12-01', saldo: { '1101': 1_000_000, '1102': 500_000, '1108': 2_000_000, '2101': 300_000 } };
const meta = { date: '2026-12-05', description: 'uji', recordedBy: 'dio' as const };
const exp = (desc: string, amt = 100_000) => B.expense({ ...meta, description: desc, amount: amt, from: '1101', category: '5101', designation: 'keluarga' });
const snap = async (d: FinDB) => { const t = await loadTxs(d); return { n: t.length, bal: [...balances(CHART, t)].filter(([, v]) => v !== 0).sort(), nw: totals(CHART, t).kekayaanBersih }; };

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`create schema auth; create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$; create role authenticated;`);
  await pg.exec(sql('migrations/20261201000000_core.sql')); await pg.exec(sql('migrations/20261202000000_sync.sql'));
  await pg.exec(sql('seed/chart_accounts.sql'));
  for (const p of [DIO, NOVI]) await pg.query(`insert into app_users(id,email,display_name,role,owner_key) values ($1,$2,$3,$4,$5)`, [p.id, p.email, p.display_name, p.role, p.owner_key]);
});
beforeEach(async () => {
  // TRUNCATE tidak memicu larangan hapus per baris; server uji dikosongkan agar tiap uji berdiri sendiri.
  await pg.exec('truncate transactions, journals, journal_lines restart identity cascade; alter sequence server_seq_seq restart');
  offline = false; for (const d of [devA, devB, devC]) { await d.txs.clear(); await d.meta.clear(); } });

describe('sinkronisasi dua pengguna, tiga perangkat', () => {
  it('S-01: dicatat saat offline, terkirim sekali saat online, saldo awal tiba di perangkat lain', async () => {
    await importOpening(OPEN, 'dio', devA);
    const t = exp('Belanja'); await saveTx(t, devA);
    offline = true;
    const off = await syncNow(remote, DIO, devA);
    expect(off.state).toBe('offline'); expect((await devA.txs.get(t.id))!.sync).toBe('pending');
    offline = false;
    const on = await syncNow(remote, DIO, devA);
    expect(on.state).toBe('ok'); expect(on.pushed).toBe(2); expect((await devA.txs.get(t.id))!.sync).toBe('synced');
    await syncNow(remote, NOVI, devB);
    expect(await snap(devB)).toEqual(await snap(devA));
  });
  it('S-02: dua perangkat mencatat transaksi berbeda saat offline; keduanya muncul di semua perangkat', async () => {
    await importOpening(OPEN, 'dio', devA); await syncNow(remote, DIO, devA); await syncNow(remote, NOVI, devB);
    await saveTx(exp('dari A', 111_000), devA); await saveTx({ ...exp('dari B', 222_000), recordedBy: 'novi' }, devB);
    for (const [p, d] of [[DIO, devA], [NOVI, devB], [DIO, devA], [NOVI, devB]] as const) await syncNow(remote, p, d);
    const a = await snap(devA), b = await snap(devB);
    expect(a).toEqual(b); expect(a.n).toBe(3);
    expect((await loadTxs(devA)).map((x) => x.description).sort()).toEqual(['Saldo awal', 'dari A', 'dari B']);
  });
  it('S-03: kirim ulang paket yang sama hanya menghasilkan satu transaksi di server', async () => {
    await importOpening(OPEN, 'dio', devA); const t = exp('sekali'); await saveTx(t, devA);
    await syncNow(remote, DIO, devA);
    await devA.txs.update(t.id, { sync: 'pending' }); // seolah balasan server hilang di jalan
    await syncNow(remote, DIO, devA);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from transactions where idempotency_key = $1`, [t.idempotencyKey])).rows[0].n).toBe(1);
  });
  it('S-04: dua perangkat membatalkan transaksi yang sama: satu pembalik, kedua perangkat konsisten', async () => {
    await importOpening(OPEN, 'dio', devA); const t = exp('salah'); await saveTx(t, devA);
    await syncNow(remote, DIO, devA); await syncNow(remote, NOVI, devB);
    await cancelTx(t.id, 'salah A', 'dio', devA); await cancelTx(t.id, 'salah B', 'novi', devB);
    for (const [p, d] of [[DIO, devA], [NOVI, devB], [DIO, devA], [NOVI, devB]] as const) await syncNow(remote, p, d);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from transactions where reversal_of = $1`, [t.id])).rows[0].n).toBe(1);
    const a = await snap(devA), b = await snap(devB); expect(a).toEqual(b);
    expect((await devB.txs.get(t.id))!.status).toBe('dibatalkan');
    expect(balances(CHART, await loadTxs(devB)).get('1101')).toBe(1_000_000); // kembali seperti semula
  });
  it('S-06: dua perangkat membuat beban sewa bulan yang sama: satu baris', async () => {
    await importOpening(OPEN, 'dio', devA); await syncNow(remote, DIO, devA); await syncNow(remote, NOVI, devB);
    await ensureAccruals(devA, '2027-01-31'); await ensureAccruals(devB, '2027-01-31');
    for (const [p, d] of [[DIO, devA], [NOVI, devB], [DIO, devA], [NOVI, devB]] as const) await syncNow(remote, p, d);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from transactions where tx_type_code = 'TX-20'`)).rows[0].n).toBe(2); // Des dan Jan
    expect(await snap(devA)).toEqual(await snap(devB));
  });
  it('saldo awal diimpor di dua perangkat: tetap satu (ID deterministik)', async () => {
    await importOpening(OPEN, 'dio', devA); await importOpening(OPEN, 'novi', devB);
    await syncNow(remote, DIO, devA); await syncNow(remote, NOVI, devB); await syncNow(remote, DIO, devA);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from transactions where tx_type_code = 'TX-18'`)).rows[0].n).toBe(1);
    expect((await loadTxs(devB)).filter((x) => x.type === 'TX-18')).toHaveLength(1);
  });
  it('S-13: perangkat baru menarik seluruh data dan saldonya sama', async () => {
    await importOpening(OPEN, 'dio', devA);
    for (let i = 0; i < 5; i++) await saveTx(exp(`t${i}`, 10_000 + i), devA);
    await syncNow(remote, DIO, devA); await syncNow(remote, NOVI, devC);
    expect(await snap(devC)).toEqual(await snap(devA)); expect((await snap(devC)).n).toBe(6);
  });
  it('transaksi yang ditolak server ditandai dan tidak menghambat yang lain', async () => {
    await importOpening(OPEN, 'dio', devA);
    const bad: Tx = { ...exp('terlalu lama'), date: '2026-11-30' }; // melewati validasi lokal dengan sengaja
    await devA.txs.add({ ...bad, sync: 'pending' }); await saveTx(exp('baik'), devA);
    const r = await syncNow(remote, DIO, devA);
    expect(r.rejected).toBe(1); expect(r.pushed).toBe(2);
    expect((await devA.txs.get(bad.id))!.syncError).toMatch(/sebelum tanggal mulai/);
  });
  it('pembatalan saat offline tidak tertimpa oleh tarikan data berikutnya', async () => {
    await importOpening(OPEN, 'dio', devA); const t = exp('x'); await saveTx(t, devA); await syncNow(remote, DIO, devA);
    await cancelTx(t.id, 'batal offline', 'dio', devA);
    offline = true; await syncNow(remote, DIO, devA); offline = false;
    expect((await devA.txs.get(t.id))!.status).toBe('dibatalkan');
    await syncNow(remote, DIO, devA);
    expect((await pg.query<{ s: string }>(`select status s from transactions where id = $1`, [t.id])).rows[0].s).toBe('dibatalkan');
  });
});
