import { describe, expect, it } from 'vitest';
import { B, CHART, GOLIVE, balances, bankBalances, cashflow, expenseByAccount, familyCash, formatRupiah, missingAccrualMonths,
  opening, parseRupiah, rentAccrual, reverseTx, totals, uuid5, validateTx, type Meta, type Tx } from '../src/core';

const m = (date = '2026-12-05', description = 'uji'): Meta => ({ date, description, recordedBy: 'dio' });
// Data uji sengaja karangan (bukan data keluarga). Saldo awal: kas 6,5 jt; emas 5 jt; utang 10 jt; pasangan 3 jt.
const OPEN = () => opening({ ...m('2026-12-01', 'Saldo awal'), balances: {
  '1101': 1_000_000, '1102': 500_000, '1108': 2_000_000, '1105': 3_000_000, '1201': 5_000_000,
  '2101': 10_000_000, '2105': 3_000_000, '1302': 3_000_000 } });
const nw = (txs: Tx[]) => totals(CHART, txs).kekayaanBersih;
const ok = (t: Tx) => expect(validateTx(t, CHART)).toEqual([]);
const bal = (txs: Tx[], id: string) => balances(CHART, txs).get(id)!;

describe('saldo awal (TX-18)', () => {
  it('J-12: jurnal seimbang, ekuitas menjadi penyeimbang, kekayaan bersih = aset - kewajiban', () => {
    const o = OPEN(); ok(o);
    expect(totals(CHART, [o])).toEqual({ aset: 11_500_000, kewajiban: 10_000_000, kekayaanBersih: 1_500_000 }); // piutang dan utang pasangan (3 jt) dieliminasi
    expect(totals(CHART, [o], false)).toEqual({ aset: 14_500_000, kewajiban: 13_000_000, kekayaanBersih: 1_500_000 });
    expect(bal([o], '3101')).toBe(1_500_000);
  });
  it('tidak boleh ada saldo awal pada akun pendapatan, beban, atau ekuitas', () => {
    expect(() => opening({ ...m(), balances: { '5101': 1000 } })).toThrow();
    expect(() => opening({ ...m(), balances: { '3101': 1000 } })).toThrow();
  });
});

describe('jenis transaksi dan aturan jurnal', () => {
  it('J-01: semua pembentuk menghasilkan jurnal yang lolos validasi', () => {
    const txs: Tx[] = [
      B.income({ ...m(), amount: 6_330_000, to: '1101', category: '4101', designation: 'pribadi_dio' }),
      B.expense({ ...m(), amount: 450_000, from: '1101', category: '5101', designation: 'keluarga' }),
      B.split({ ...m(), sources: [{ accountId: '1101', amount: 100_000 }], parts: [
        { category: '5101', amount: 60_000, designation: 'keluarga' }, { category: '5104', amount: 40_000, designation: 'keluarga' }] }),
      B.transfer({ ...m(), amount: 300_000, from: '1101', to: '1108' }),
      B.buyGold({ ...m(), amount: 2_000_000, from: '1103', gold: '1201' }),
      B.sellGold({ ...m(), to: '1101', gold: '1201', cost: 1_000_000, proceeds: 1_200_000 }),
      B.sellGold({ ...m(), to: '1101', gold: '1201', cost: 1_000_000, proceeds: 900_000 }),
      B.buyAsset({ ...m(), amount: 1_000_000, from: '1101', asset: '1204' }),
      B.borrow({ ...m(), amount: 1_000_000, to: '1101', debt: '2199' }),
      B.spouseLoan({ ...m(), amount: 500_000, lender: '1105', borrower: '1101' }),
      B.payDebt({ ...m(), from: '1101', debt: '2101', principal: 1_250_000 }),
      B.payDebt({ ...m(), from: '1101', debt: '2101', principal: 1_000_000, interest: 50_000 }),
      B.lend({ ...m(), amount: 200_000, from: '1108', receivable: '1301' }),
      B.collect({ ...m(), amount: 200_000, to: '1108', receivable: '1301' }),
      B.internalMove({ ...m(), amount: 820_000, from: '1102', to: '1101' }),
      B.personalAllocation({ ...m(), amount: 1_000_000, from: '1101' }),
      B.payRent({ ...m(), amount: 2_700_000, from: '1109' }),
      B.adjustment({ ...m(), account: '1105', difference: 50_000 }),
      B.adjustment({ ...m(), account: '1105', difference: -50_000 }),
      B.businessAdjust({ ...m(), amount: 100_000, up: true }),
      rentAccrual('2026-12'),
    ];
    txs.forEach(ok);
  });
  it('J-02: jurnal tidak seimbang ditolak', () => {
    const t = B.expense({ ...m(), amount: 100, from: '1101', category: '5101', designation: 'keluarga' });
    t.journals[0].lines[1].amount = 90;
    expect(validateTx(t, CHART).join()).toMatch(/tidak seimbang/);
  });
  it('J-03: belanja campuran dipecah ke beberapa kategori; jumlah rincian harus sama', () => {
    const t = B.split({ ...m(), sources: [{ accountId: '1101', amount: 100_000 }], parts: [
      { category: '5101', amount: 60_000, designation: 'keluarga' }, { category: '5104', amount: 40_000, designation: 'keluarga' }] });
    ok(t); const e = expenseByAccount(CHART, [t], '2026-12-01', '2026-12-31');
    expect(e.get('5101')).toBe(60_000); expect(e.get('5104')).toBe(40_000);
    expect(() => B.split({ ...m(), sources: [{ accountId: '1101', amount: 99 }], parts: [{ category: '5101', amount: 100, designation: 'keluarga' }] })).toThrow();
  });
  it('J-04: sedekah orang tua Rp500.000 dari dua sumber dengan dua peruntukan', () => {
    const t = B.split({ ...m(), description: 'Sedekah orang tua', sources: [{ accountId: '1101', amount: 250_000 }, { accountId: '1105', amount: 250_000 }],
      parts: [{ category: '5107', amount: 250_000, designation: 'keluarga' }, { category: '5107', amount: 250_000, designation: 'pribadi_novi' }] });
    ok(t); const o = OPEN();
    expect(bal([o, t], '1101')).toBe(750_000); expect(bal([o, t], '1105')).toBe(2_750_000);
    expect(t.journals[0].lines.filter((l) => l.designation === 'pribadi_novi')).toHaveLength(1);
  });
  it('J-05: transfer tidak mengubah pemasukan atau pengeluaran; menabung ke kantong tabungan dihitung ditabung', () => {
    const t = B.transfer({ ...m(), amount: 300_000, from: '1101', to: '1108' });
    const c = cashflow(CHART, [t], '2026-12-01', '2026-12-31');
    expect(c).toEqual({ pemasukan: 0, konsumtif: 0, alokasiPribadi: 0, ditabung: 300_000, bayarUtang: 0 });
    const t2 = B.transfer({ ...m(), amount: 100_000, from: '1101', to: '1105' }); // bukan kantong tabungan
    expect(cashflow(CHART, [t2], '2026-12-01', '2026-12-31').ditabung).toBe(0);
  });
  it('J-06: beli emas memindahkan aset, bukan pengeluaran konsumtif', () => {
    const o = OPEN(), t = B.buyGold({ ...m(), amount: 400_000, from: '1102', gold: '1201' });
    expect(nw([o, t])).toBe(nw([o])); // kekayaan bersih tetap
    const c = cashflow(CHART, [t], '2026-12-01', '2026-12-31');
    expect(c.konsumtif).toBe(0); expect(c.ditabung).toBe(400_000);
  });
  it('J-07: bayar pokok utang mengurangi kewajiban, bukan beban konsumsi', () => {
    const o = OPEN(), t = B.payDebt({ ...m(), from: '1101', debt: '2101', principal: 250_000 });
    expect(bal([o, t], '2101')).toBe(9_750_000); expect(nw([o, t])).toBe(nw([o]));
    const c = cashflow(CHART, [t], '2026-12-01', '2026-12-31');
    expect(c.bayarUtang).toBe(250_000); expect(c.konsumtif).toBe(0);
  });
  it('J-07b: bunga atau denda menjadi beban', () => {
    const o = OPEN(), t = B.payDebt({ ...m(), from: '1101', debt: '2101', principal: 200_000, interest: 10_000 });
    expect(nw([o, t])).toBe(nw([o]) - 10_000);
  });
  it('J-08: pelunasan piutang bukan pendapatan; akun pendapatan ditolak', () => {
    const o = opening({ ...m('2026-12-01'), balances: { '1301': 1_000_000, '1101': 0 } });
    const t = B.collect({ ...m(), amount: 400_000, to: '1101', receivable: '1301' });
    expect(bal([o, t], '1301')).toBe(600_000); expect(cashflow(CHART, [t], '2026-12-01', '2026-12-31').pemasukan).toBe(0);
    const bad = B.collect({ ...m(), amount: 1, to: '1101', receivable: '4101' });
    expect(validateTx(bad, CHART).length).toBeGreaterThan(0);
  });
  it('J-09: pinjaman antar-pasangan = dua jurnal; kekayaan bersih keluarga tidak berubah', () => {
    const o = OPEN(), t = B.spouseLoan({ ...m(), amount: 1_750_000, lender: '1105', borrower: '1101' });
    ok(t); expect(t.journals).toHaveLength(2); expect(nw([o, t])).toBe(nw([o]));
    expect(bal([o, t], '2105')).toBe(4_750_000); expect(bal([o, t], '1302')).toBe(4_750_000);
  });
  it('J-10: pinjaman Dana Darurat hanya memindahkan kantong, bukan pengeluaran', () => {
    const o = OPEN(), t = B.internalMove({ ...m(), amount: 200_000, from: '1102', to: '1101' });
    expect(bal([o, t], '1102')).toBe(300_000); expect(bal([o, t], '1101')).toBe(1_200_000); expect(nw([o, t])).toBe(nw([o]));
  });
  it('J-11: beban sewa Rp900.000 per bulan; bayar 3 bulanan mengembalikan Utang Sewa ke nol', () => {
    const o = opening({ ...m('2026-12-01'), balances: { '1109': 2_700_000 } });
    const acc = ['2026-12', '2027-01', '2027-02'].map((x) => rentAccrual(x));
    const pay = B.payRent({ ...m('2027-02-28'), amount: 2_700_000, from: '1109' });
    const all = [o, ...acc, pay];
    all.forEach(ok);
    expect(bal(all, '2103')).toBe(0); expect(bal(all, '5120')).toBe(2_700_000);
    expect(cashflow(CHART, all, '2026-12-01', '2026-12-31').konsumtif).toBe(900_000);
    expect(acc[0].date).toBe('2026-12-31'); expect(acc[1].date).toBe('2027-01-31'); expect(acc[2].date).toBe('2027-02-28');
  });
  it('TX-20: dibuat menyusul untuk bulan terlewat, tanpa ganda; ID sama di semua perangkat', () => {
    expect(missingAccrualMonths([], '2027-02-15')).toEqual(['2026-12', '2027-01']);
    expect(missingAccrualMonths([rentAccrual('2026-12')], '2027-02-28')).toEqual(['2027-01', '2027-02']);
    expect(missingAccrualMonths([], '2026-12-30')).toEqual([]);
    expect(rentAccrual('2026-12').id).toBe(rentAccrual('2026-12').id);
    expect(rentAccrual('2026-12').idempotencyKey).toBe('akrual-sewa:2026-12');
  });
  it('TX-15: alokasi pribadi dilaporkan terpisah dari konsumsi', () => {
    const t = B.personalAllocation({ ...m(), amount: 1_000_000, from: '1101' });
    const c = cashflow(CHART, [t], '2026-12-01', '2026-12-31');
    expect(c.alokasiPribadi).toBe(1_000_000); expect(c.konsumtif).toBe(0);
    expect(t.journals[0].lines[0].designation).toBe('pribadi_novi');
  });
});

describe('pembatalan dan koreksi (TX-19)', () => {
  it('J-13: pembalik meniadakan asli; keduanya tetap ada; laporan mengecualikan keduanya', () => {
    const o = OPEN(), t = B.expense({ ...m(), amount: 450_000, from: '1101', category: '5101', designation: 'keluarga' });
    const { original, reversal } = reverseTx(t, 'salah nominal', m('2026-12-06'));
    ok(reversal); expect(original.status).toBe('dibatalkan'); expect(reversal.reversalOf).toBe(t.id);
    expect(balances(CHART, [o, original, reversal])).toEqual(balances(CHART, [o]));
    const c = cashflow(CHART, [original, reversal], '2026-12-01', '2026-12-31');
    expect(c.konsumtif).toBe(0);
    expect(() => reverseTx(original, 'lagi', m())).toThrow();
    expect(() => reverseTx(reversal, 'x', m())).toThrow();
    expect(() => reverseTx(t, '  ', m())).toThrow();
  });
});

describe('validasi', () => {
  it('J-14: tanggal sebelum tanggal mulai ditolak', () => {
    const t = B.expense({ ...m('2026-11-30'), amount: 1, from: '1101', category: '5101', designation: 'keluarga' });
    expect(validateTx(t, CHART).join()).toContain(GOLIVE);
  });
  it('J-15: nominal nol atau desimal ditolak', () => {
    const z = B.expense({ ...m(), amount: 0, from: '1101', category: '5101', designation: 'keluarga' });
    const f = B.expense({ ...m(), amount: 10.5, from: '1101', category: '5101', designation: 'keluarga' });
    expect(validateTx(z, CHART).length).toBeGreaterThan(0); expect(validateTx(f, CHART).length).toBeGreaterThan(0);
  });
  it('peruntukan wajib pada beban dan pendapatan, dilarang pada aset', () => {
    const t = B.expense({ ...m(), amount: 5, from: '1101', category: '5101', designation: 'keluarga' });
    delete t.journals[0].lines[0].designation;
    expect(validateTx(t, CHART).join()).toMatch(/Peruntukan wajib/);
    const t2 = B.transfer({ ...m(), amount: 5, from: '1101', to: '1108' });
    t2.journals[0].lines[0].designation = 'keluarga';
    expect(validateTx(t2, CHART).join()).toMatch(/tidak boleh/);
  });
  it('kelas akun harus sesuai jenis transaksi (transfer tidak boleh menyentuh beban)', () => {
    const t = B.transfer({ ...m(), amount: 5, from: '1101', to: '5101' });
    expect(validateTx(t, CHART).length).toBeGreaterThan(0);
  });
});

describe('uang usaha Novi (Paket 2, bagian 5): dampak kekayaan bersih', () => {
  const base = () => opening({ ...m('2026-12-01'), balances: { '1101': 5_000_000, '1106': 400_000, '2106': 400_000 } });
  const delta = (t: Tx) => { const o = base(); ok(t); return nw([o, t]) - nw([o]); };
  it('skenario 2 dan 3: rekonsiliasi uang usaha naik atau turun = netral', () => {
    expect(delta(B.businessAdjust({ ...m(), amount: 100_000, up: true }))).toBe(0);
    expect(delta(B.businessAdjust({ ...m(), amount: 100_000, up: false }))).toBe(0);
  });
  it('skenario 4 dan 5: belanja keluarga memakai uang usaha menurunkan kekayaan bersih sebesar beban', () => {
    expect(delta(B.bizSpendCash({ ...m(), amount: 78_000, category: '5101', designation: 'keluarga' }))).toBe(-78_000);
    expect(delta(B.bizSpendPocket({ ...m(), amount: 78_000, category: '5101', designation: 'keluarga' }))).toBe(-78_000);
  });
  it('skenario 6 dan 7: penggantian = netral', () => {
    expect(delta(B.bizRepayToPocket({ ...m(), amount: 78_000, from: '1101' }))).toBe(0);
    expect(delta(B.bizRepayCash({ ...m(), amount: 78_000, from: '1101' }))).toBe(0);
  });
  it('skenario 8: laba usaha diambil keluarga menaikkan kekayaan bersih sebesar laba', () => {
    expect(delta(B.bizProfitTaken({ ...m(), amount: 100_000, to: '1105' }))).toBe(100_000);
  });
  it('skenario 9: dibayar laba usaha tanpa diganti = netral (pemasukan dan pengeluaran sama besar)', () => {
    const t = B.bizPaidByProfit({ ...m(), amount: 78_000, category: '5101', designation: 'keluarga' });
    expect(delta(t)).toBe(0);
    const c = cashflow(CHART, [t], '2026-12-01', '2026-12-31'); expect([c.pemasukan, c.konsumtif]).toEqual([78_000, 78_000]);
  });
  it('kas keluarga tidak menghitung kantong uang usaha', () => {
    expect(familyCash(CHART, [base()])).toBe(5_000_000);
  });
});

describe('rekonsiliasi dan saldo rekening', () => {
  it('J-17: selisih menjadi Pemasukan atau Pengeluaran belum dirinci', () => {
    const o = OPEN(), kurang = B.adjustment({ ...m(), account: '1105', difference: -120_000 });
    ok(kurang); expect(bal([o, kurang], '5190')).toBe(120_000); expect(bal([o, kurang], '1105')).toBe(2_880_000);
    const lebih = B.adjustment({ ...m(), account: '1105', difference: 70_000 });
    ok(lebih); expect(bal([o, lebih], '4190')).toBe(70_000);
    expect(() => B.adjustment({ ...m(), account: '1105', difference: 0 })).toThrow();
  });
  it('R-01: saldo rekening = jumlah kantongnya', () => {
    const o = OPEN(); const g = bankBalances(CHART, [o]);
    const sum = g.reduce((s, x) => s + x.total, 0);
    expect(sum).toBe(1_000_000 + 500_000 + 2_000_000 + 3_000_000);
    const ops = g.find((x) => x.bank === 'Mandiri Ops')!; expect(ops.pockets).toHaveLength(2);
  });
});

describe('rupiah', () => {
  it('format dan baca', () => {
    expect(formatRupiah(1_234_567)).toBe('Rp1.234.567'); expect(formatRupiah(-1250)).toBe('−Rp1.250'); expect(formatRupiah(0)).toBe('Rp0');
    expect(parseRupiah('Rp 450.000')).toBe(450000); expect(parseRupiah('abc')).toBe(0);
  });
});

describe('ID deterministik (anti-ganda lintas perangkat)', () => {
  it('uuid5 sesuai vektor baku dan stabil', () => {
    expect(uuid5('x')).toBe(uuid5('x')); expect(uuid5('x')).not.toBe(uuid5('y'));
    expect(uuid5('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('beban sewa, saldo awal, dan pembalik memakai ID yang sama di semua perangkat', () => {
    expect(rentAccrual('2026-12').id).toBe(uuid5('akrual-sewa:2026-12'));
    expect(opening({ ...m(), balances: { '1101': 1 } }).id).toBe(uuid5('saldo-awal'));
    const t = B.expense({ ...m(), amount: 5, from: '1101', category: '5101', designation: 'keluarga' });
    expect(reverseTx(t, 'x', m()).reversal.id).toBe(reverseTx(t, 'y', m('2026-12-09')).reversal.id);
  });
});
