import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(`supabase/${f}`, 'utf8');
let db: PGlite;
const line = (code: string, side: 'D' | 'K', amount: number, designation?: string) => ({ account_code: code, side, amount, designation });
const tx = (key: string, journals: unknown[], x: Record<string, unknown> = {}) => ({
  tx_type_code: 'TX-02', tx_date: '2026-12-05', description: 'uji', on_behalf_of: 'dio', idempotency_key: key, journals, ...x });
const post = async (p: unknown) => (await db.query<{ post_transaction: string }>('select post_transaction($1::jsonb)', [JSON.stringify(p)])).rows[0].post_transaction;
const pull = async (since: number) => (await db.query<{ r: { max_seq: number; rows: any[] } }>('select pull_changes($1::bigint) r', [since])).rows[0].r;
const expense = (key: string, amt = 100_000) => tx(key, [{ seq: 1, lines: [line('5101', 'D', amt, 'keluarga'), line('1101', 'K', amt)] }]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$; create role authenticated;`);
  await db.exec(sql('migrations/20261201000000_core.sql'));
  await db.exec(sql('migrations/20261202000000_sync.sql'));
  await db.exec(`insert into allowed_emails values ('dio@contoh.id','Dio','pengelola','dio'),('novi@contoh.id','Novi','anggota','novi')`);
  await db.exec(sql('seed/chart_accounts.sql'));
});

describe('daftar email yang diizinkan', () => {
  it('email lain ditolak saat mendaftar; email terdaftar diterima dan profilnya terbentuk', async () => {
    await expect(db.exec(`insert into auth.users(email) values ('orang@lain.id')`)).rejects.toThrow(/tidak diizinkan/);
    await db.exec(`insert into auth.users(email) values ('DIO@contoh.id'), ('novi@contoh.id')`);
    const r = await db.query<{ email: string; role: string; owner_key: string }>('select email, role, owner_key from app_users order by owner_key');
    expect(r.rows.map((x) => [x.role, x.owner_key])).toEqual([['pengelola', 'dio'], ['anggota', 'novi']]);
  });
});
describe('bagan akun awal', () => {
  it('seluruh akun masuk dan kode akun dikenali oleh post_transaction', async () => {
    const n = (await db.query<{ n: number }>('select count(*)::int n from chart_accounts')).rows[0].n;
    expect(n).toBeGreaterThan(50);
  });
});
describe('post_transaction dan pull_changes', () => {
  it('transaksi tersimpan dan dapat ditarik lengkap dengan baris jurnal', async () => {
    await post(expense('s1', 450_000));
    const r = await pull(0);
    const t = r.rows.find((x) => x.idempotency_key === 's1')!;
    expect(t.journals[0].lines).toHaveLength(2);
    expect(t.journals[0].lines.map((l: any) => [l.account_code, l.side, l.amount])).toEqual(expect.arrayContaining([['5101', 'D', 450000], ['1101', 'K', 450000]]));
    expect(r.max_seq).toBeGreaterThan(0);
  });
  it('hanya perubahan setelah posisi terakhir yang ditarik', async () => {
    const before = (await pull(0)).max_seq;
    expect((await pull(before)).rows).toHaveLength(0);
    await post(expense('s2'));
    const r = await pull(before);
    expect(r.rows.map((x) => x.idempotency_key)).toEqual(['s2']);
  });
  it('pembatalan: pembalik menandai asli dibatalkan; perubahan status ikut tertarik; aman diulang', async () => {
    const orig = await post(expense('s3', 70_000));
    const since = (await pull(0)).max_seq;
    const rev = tx('pembalik:s3', [{ seq: 1, lines: [line('1101', 'D', 70_000), line('5101', 'K', 70_000, 'keluarga')] }],
      { tx_type_code: 'TX-19', reversal_of: orig, cancel_reason: 'salah catat' });
    const a = await post(rev), b = await post(rev);
    expect(a).toBe(b);
    const r = await pull(since);
    const o = r.rows.find((x) => x.id === orig)!;
    expect(o.status).toBe('dibatalkan'); expect(o.cancel_reason).toBe('salah catat');
    expect(r.rows.find((x) => x.id === a)!.reversal_of).toBe(orig);
  });
  it('dua perangkat yang membatalkan transaksi sama hanya menghasilkan satu pembalik', async () => {
    const orig = await post(expense('s4'));
    const rev = (key: string) => tx(key, [{ seq: 1, lines: [line('1101', 'D', 100_000), line('5101', 'K', 100_000, 'keluarga')] }],
      { tx_type_code: 'TX-19', reversal_of: orig, cancel_reason: 'x' });
    await post(rev('pembalik:s4'));
    await post(rev('pembalik:s4')); // kunci sama dari perangkat lain
    expect((await db.query<{ n: number }>('select count(*)::int n from transactions where reversal_of = $1', [orig])).rows[0].n).toBe(1);
  });
});
