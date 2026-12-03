import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// Menguji migrasi SQL pada PostgreSQL sungguhan (PGlite). Kebijakan RLS dibuat tetapi belum diuji di Supabase.
const MIGRATION = readFileSync('supabase/migrations/20261201000000_core.sql', 'utf8');
let db: PGlite;
const line = (code: string, side: 'D' | 'K', amount: number, designation?: string) => ({ account_code: code, side, amount, designation });
const tx = (key: string, journals: unknown[], extra: Record<string, unknown> = {}) => ({
  tx_type_code: 'TX-02', tx_date: '2026-12-05', description: 'uji', on_behalf_of: 'dio', idempotency_key: key, journals, ...extra });
const post = (p: unknown) => db.query<{ post_transaction: string }>('select post_transaction($1::jsonb)', [JSON.stringify(p)]);
const bal = async (code: string) => Number((await db.query<{ balance: string }>('select balance from v_account_balance where code=$1', [code])).rows[0].balance);
const fails = async (p: Promise<unknown>, re: RegExp) => { await expect(p).rejects.toThrow(re); };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$; create role authenticated;`);
  await db.exec(MIGRATION);
  await db.exec(`insert into chart_accounts(code,name,account_class,bank_account) values
    ('1101','Mandiri Payroll','aset','Mandiri Payroll'),('1108','BSI 2 Haji','aset','BSI 2'),('2101','Utang BPR','kewajiban',null),
    ('4101','Gaji','pendapatan',null),('5101','Makanan','beban',null),('3101','Ekuitas Saldo Awal','ekuitas',null)`);
});

describe('migrasi inti', () => {
  it('jurnal seimbang tersimpan dan saldo dihitung dari jurnal', async () => {
    await post(tx('k1', [{ seq: 1, lines: [line('1101', 'D', 6_330_000), line('4101', 'K', 6_330_000, 'pribadi_dio')] }], { tx_type_code: 'TX-01' }));
    await post(tx('k2', [{ seq: 1, lines: [line('5101', 'D', 450_000, 'keluarga'), line('1101', 'K', 450_000)] }]));
    expect(await bal('1101')).toBe(5_880_000); expect(await bal('5101')).toBe(450_000); expect(await bal('4101')).toBe(6_330_000);
  });
  it('jurnal tidak seimbang ditolak dan tidak ada baris yang tersimpan', async () => {
    await fails(post(tx('bad1', [{ seq: 1, lines: [line('5101', 'D', 100, 'keluarga'), line('1101', 'K', 90)] }])), /tidak seimbang/);
    expect((await db.query('select 1 from transactions where idempotency_key=$1', ['bad1'])).rows).toHaveLength(0);
  });
  it('jurnal satu baris atau tanpa baris ditolak', async () => {
    await fails(post(tx('bad2', [{ seq: 1, lines: [line('1101', 'D', 100)] }])), /tidak seimbang|dua baris/);
    await fails(post(tx('bad3', [{ seq: 1, lines: [] }])), /tidak punya baris/);
  });
  it('nominal nol atau negatif ditolak', async () => {
    await fails(post(tx('bad4', [{ seq: 1, lines: [line('5101', 'D', 0, 'keluarga'), line('1101', 'K', 0)] }])), /amount|check/i);
  });
  it('tanggal sebelum tanggal mulai ditolak', async () => {
    await fails(post(tx('bad5', [{ seq: 1, lines: [line('5101', 'D', 5, 'keluarga'), line('1101', 'K', 5)] }], { tx_date: '2026-11-30' })), /sebelum tanggal mulai/);
  });
  it('peruntukan: wajib untuk beban dan pendapatan, dilarang untuk aset', async () => {
    await fails(post(tx('bad6', [{ seq: 1, lines: [line('5101', 'D', 5), line('1101', 'K', 5)] }])), /Peruntukan wajib/);
    await fails(post(tx('bad7', [{ seq: 1, lines: [line('1108', 'D', 5, 'keluarga'), line('1101', 'K', 5)] }], { tx_type_code: 'TX-04' })), /Peruntukan tidak boleh/);
  });
  it('anti-duplikat: kunci sama mengembalikan transaksi yang sama', async () => {
    const p = tx('dup', [{ seq: 1, lines: [line('1108', 'D', 300_000), line('1101', 'K', 300_000)] }], { tx_type_code: 'TX-04' });
    const a = (await post(p)).rows[0].post_transaction, b = (await post(p)).rows[0].post_transaction;
    expect(a).toBe(b);
    expect((await db.query('select count(*)::int n from transactions where idempotency_key=$1', ['dup'])).rows[0]).toEqual({ n: 1 });
    expect(await bal('1108')).toBe(300_000);
  });
  it('tidak ada penghapusan; jurnal dan isi keuangan tidak dapat diubah', async () => {
    await fails(db.exec('delete from transactions'), /tidak boleh diubah atau dihapus/);
    await fails(db.exec('delete from journal_lines'), /tidak boleh diubah atau dihapus/);
    await fails(db.exec('update journal_lines set amount = 1'), /tidak boleh diubah atau dihapus/);
    await fails(db.exec(`update transactions set tx_date = '2026-12-06'`), /tidak boleh diubah/);
    await db.exec(`insert into audit_log(table_name,row_id,action) values ('transactions', gen_random_uuid(), 'insert')`);
    await fails(db.exec(`update audit_log set reason='x'`), /tidak boleh diubah atau dihapus/);
    await fails(db.exec(`delete from audit_log`), /tidak boleh diubah atau dihapus/);
  });
  it('pembatalan: butuh alasan, tidak bisa dibuka kembali, hanya satu pembalik per transaksi', async () => {
    const orig = (await post(tx('orig', [{ seq: 1, lines: [line('5101', 'D', 70_000, 'keluarga'), line('1101', 'K', 70_000)] }]))).rows[0].post_transaction;
    await fails(db.query(`update transactions set status='dibatalkan' where id=$1`, [orig]), /check|cancel_reason/i);
    const rev = (j: string) => tx(j, [{ seq: 1, lines: [line('1101', 'D', 70_000), line('5101', 'K', 70_000, 'keluarga')] }], { tx_type_code: 'TX-19', reversal_of: orig });
    await post(rev('pembalik:orig'));
    await fails(post(rev('pembalik:orig-2')), /unique|duplicate/i);
    await db.query(`update transactions set status='dibatalkan', cancel_reason='salah' where id=$1`, [orig]);
    await fails(db.query(`update transactions set status='aktif' where id=$1`, [orig]), /tidak dapat dibuka kembali/);
    expect(await bal('5101')).toBe(450_000); // 450.000 + 70.000 - 70.000
  });
  it('server_seq naik pada tiap perubahan (untuk sinkronisasi)', async () => {
    const r = await db.query<{ s: string }>('select max(server_seq)::text s from transactions');
    expect(Number(r.rows[0].s)).toBeGreaterThan(3);
  });
});
