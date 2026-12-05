import type { Designation, Line, Meta, Tx, TxCode } from './types';
import { CHART } from './coa';
import { uuid5 } from './uuid';

const uid = () => crypto.randomUUID();
export const L = (accountId: string, side: 'D' | 'K', amount: number, designation?: Designation): Line =>
  designation ? { accountId, side, amount, designation } : { accountId, side, amount };

function mk(type: TxCode, m: Meta, journals: Line[][]): Tx {
  const id = m.id ?? uid();
  return {
    id, type, date: m.date, description: m.description, recordedBy: m.recordedBy,
    onBehalfOf: m.onBehalfOf ?? m.recordedBy, eventId: m.eventId, status: 'aktif',
    source: m.source ?? 'manual', idempotencyKey: m.idempotencyKey ?? id,
    clientCreatedAt: m.now ?? new Date().toISOString(), note: m.note,
    journals: journals.map((lines) => ({ id: uid(), lines })),
  };
}
const ACC = { pasangan: '2105', piutangPasangan: '1302', sewa: '5120', utangSewa: '2103', usahaKantong: '1106',
  utangUsaha: '2106', labaUsaha: '4109', alokasi: '5150', ekuitas: '3101', belumMasuk: '4190', belumKeluar: '5190',
  gain: '4112', loss: '5170' };

type B2 = Meta & { amount: number };
type Cat = { category: string; amount: number; designation: Designation };

export const B = {
  /** TX-01 Pemasukan */
  income: (p: B2 & { to: string; category: string; designation: Designation }) =>
    mk('TX-01', p, [[L(p.to, 'D', p.amount), L(p.category, 'K', p.amount, p.designation)]]),
  /** TX-02 Pengeluaran */
  expense: (p: B2 & { from: string; category: string; designation: Designation }) =>
    mk('TX-02', p, [[L(p.category, 'D', p.amount, p.designation), L(p.from, 'K', p.amount)]]),
  /** TX-03 Pengeluaran campuran: banyak kategori/peruntukan, boleh banyak sumber dana */
  split: (p: Meta & { sources: { accountId: string; amount: number }[]; parts: Cat[] }) => {
    const out = p.sources.reduce((s, x) => s + x.amount, 0), inn = p.parts.reduce((s, x) => s + x.amount, 0);
    if (out !== inn) throw new Error(`Jumlah sumber dana (${out}) tidak sama dengan jumlah rincian (${inn}).`);
    return mk('TX-03', p, [[...p.parts.map((x) => L(x.category, 'D', x.amount, x.designation)),
      ...p.sources.map((x) => L(x.accountId, 'K', x.amount))]]);
  },
  /** TX-04 Transfer antar-rekening atau antar-kantong (termasuk menabung) */
  transfer: (p: B2 & { from: string; to: string }) =>
    mk('TX-04', p, [[L(p.to, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-05 Beli emas: perpindahan aset, bukan pengeluaran */
  buyGold: (p: B2 & { from: string; gold: string }) =>
    mk('TX-05', p, [[L(p.gold, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-06 Jual emas: selisih terhadap nilai perolehan menjadi laba atau rugi */
  sellGold: (p: Meta & { to: string; gold: string; cost: number; proceeds: number }) => {
    const lines = [L(p.to, 'D', p.proceeds), L(p.gold, 'K', p.cost)];
    if (p.proceeds > p.cost) lines.push(L(ACC.gain, 'K', p.proceeds - p.cost, 'keluarga'));
    if (p.proceeds < p.cost) lines.push(L(ACC.loss, 'D', p.cost - p.proceeds, 'keluarga'));
    return mk('TX-06', p, [lines]);
  },
  /** TX-07 Beli aset lain */
  buyAsset: (p: B2 & { from: string; asset: string }) =>
    mk('TX-07', p, [[L(p.asset, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-09 Terima pinjaman */
  borrow: (p: B2 & { to: string; debt: string }) =>
    mk('TX-09', p, [[L(p.to, 'D', p.amount), L(p.debt, 'K', p.amount)]]),
  /** TX-09 Pinjaman antar-pasangan: dua jurnal terhubung; di laporan keluarga saling meniadakan */
  spouseLoan: (p: B2 & { lender: string; borrower: string }) =>
    mk('TX-09', p, [
      [L(p.borrower, 'D', p.amount), L(ACC.pasangan, 'K', p.amount)],
      [L(ACC.piutangPasangan, 'D', p.amount), L(p.lender, 'K', p.amount)],
    ]),
  /** TX-10 Bayar pokok utang (bunga atau denda, bila ada, menjadi beban) */
  payDebt: (p: Meta & { from: string; debt: string; principal: number; interest?: number; designation?: Designation }) => {
    const lines = [L(p.debt, 'D', p.principal)];
    if (p.interest) lines.push(L('5160', 'D', p.interest, p.designation ?? 'keluarga'));
    lines.push(L(p.from, 'K', p.principal + (p.interest ?? 0)));
    return mk('TX-10', p, [lines]);
  },
  /** TX-11 Beri pinjaman (piutang) */
  lend: (p: B2 & { from: string; receivable: string }) =>
    mk('TX-11', p, [[L(p.receivable, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-12 Terima pelunasan piutang: bukan pendapatan */
  collect: (p: B2 & { to: string; receivable: string }) =>
    mk('TX-12', p, [[L(p.to, 'D', p.amount), L(p.receivable, 'K', p.amount)]]),
  /** TX-13 Pinjaman internal antar-kantong (mis. dari Dana Darurat) atau pengembaliannya */
  internalMove: (p: B2 & { from: string; to: string }) =>
    mk('TX-13', p, [[L(p.to, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-15 Alokasi pribadi ke istri */
  personalAllocation: (p: B2 & { from: string }) =>
    mk('TX-15', p, [[L(ACC.alokasi, 'D', p.amount, 'pribadi_novi'), L(p.from, 'K', p.amount)]]),
  /** TX-16 Bayar utang sewa (beban sudah diakui bulanan lewat TX-20) */
  payRent: (p: B2 & { from: string }) =>
    mk('TX-16', p, [[L(ACC.utangSewa, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  /** TX-17 Penyesuaian saldo: selisih lebih atau kurang menjadi "belum dirinci" */
  adjustment: (p: Meta & { account: string; difference: number }) => {
    if (p.difference === 0) throw new Error('Tidak ada selisih.');
    const n = Math.abs(p.difference);
    return mk('TX-17', p, [p.difference > 0
      ? [L(p.account, 'D', n), L(ACC.belumMasuk, 'K', n, 'keluarga')]
      : [L(ACC.belumKeluar, 'D', n, 'keluarga'), L(p.account, 'K', n)]]);
  },
  /** TX-17 Rekonsiliasi uang usaha di BCA: naik atau turun (netral terhadap kekayaan bersih) */
  businessAdjust: (p: B2 & { up: boolean }) =>
    mk('TX-17', p, [p.up ? [L(ACC.usahaKantong, 'D', p.amount), L(ACC.utangUsaha, 'K', p.amount)]
      : [L(ACC.utangUsaha, 'D', p.amount), L(ACC.usahaKantong, 'K', p.amount)]]),
  /** TX-14 skenario uang usaha (Paket 2, bagian 5) */
  bizSpendCash: (p: B2 & { category: string; designation: Designation }) =>
    mk('TX-14', p, [[L(p.category, 'D', p.amount, p.designation), L(ACC.utangUsaha, 'K', p.amount)]]),
  bizSpendPocket: (p: B2 & { category: string; designation: Designation }) =>
    mk('TX-14', p, [[L(p.category, 'D', p.amount, p.designation), L(ACC.usahaKantong, 'K', p.amount)]]),
  bizRepayToPocket: (p: B2 & { from: string }) =>
    mk('TX-14', p, [[L(ACC.usahaKantong, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  bizRepayCash: (p: B2 & { from: string }) =>
    mk('TX-14', p, [[L(ACC.utangUsaha, 'D', p.amount), L(p.from, 'K', p.amount)]]),
  bizProfitTaken: (p: B2 & { to: string }) =>
    mk('TX-14', p, [[L(p.to, 'D', p.amount), L(ACC.utangUsaha, 'D', p.amount),
      L(ACC.labaUsaha, 'K', p.amount, 'pribadi_novi'), L(ACC.usahaKantong, 'K', p.amount)]]),
  bizPaidByProfit: (p: B2 & { category: string; designation: Designation }) =>
    mk('TX-14', p, [[L(p.category, 'D', p.amount, p.designation), L(ACC.labaUsaha, 'K', p.amount, 'pribadi_novi')]]),
};

/** TX-20 Beban sewa bulanan: dibuat sistem pada hari terakhir bulan; ID dihitung dari bulannya (anti-ganda). */
export function rentAccrual(month: string, amount = 900_000, recordedBy: 'dio' | 'novi' = 'dio'): Tx {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const key = `akrual-sewa:${month}`;
  return mk('TX-20', {
    id: uuid5(key), idempotencyKey: key, source: 'sistem', recordedBy,
    date: `${month}-${String(last).padStart(2, '0')}`, description: `Beban sewa ${month} (otomatis)`,
  }, [[L(ACC.sewa, 'D', amount, 'keluarga'), L(ACC.utangSewa, 'K', amount)]]);
}
/** Bulan yang sudah berakhir (<= hari ini) dan belum punya TX-20: dibuat menyusul saat aplikasi dibuka. */
export function missingAccrualMonths(existing: Tx[], today: string, firstMonth = '2026-12'): string[] {
  const have = new Set(existing.map((t) => t.idempotencyKey));
  const out: string[] = [];
  let [y, m] = firstMonth.split('-').map(Number);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (`${month}-${String(last).padStart(2, '0')}` > today) break;
    if (!have.has(`akrual-sewa:${month}`)) out.push(month);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** TX-18 Saldo awal. balances: id akun -> saldo menurut sifat akun (aset dan utang bernilai positif). */
export function opening(p: Meta & { balances: Record<string, number>; chart?: typeof CHART }): Tx {
  const chart = p.chart ?? CHART;
  const lines: Line[] = [];
  for (const [id, v] of Object.entries(p.balances)) {
    const acc = chart.find((a) => a.id === id);
    if (!acc) throw new Error(`Akun ${id} tidak dikenal.`);
    if (acc.cls === 'pendapatan' || acc.cls === 'beban' || acc.cls === 'ekuitas') throw new Error(`Akun ${acc.name} tidak boleh punya saldo awal.`);
    if (v === 0) continue;
    const debitNormal = acc.cls === 'aset';
    lines.push(L(id, (v > 0) === debitNormal ? 'D' : 'K', Math.abs(v)));
  }
  const d = lines.filter((l) => l.side === 'D').reduce((s, l) => s + l.amount, 0);
  const k = lines.filter((l) => l.side === 'K').reduce((s, l) => s + l.amount, 0);
  if (d !== k) lines.push(L(ACC.ekuitas, d > k ? 'K' : 'D', Math.abs(d - k)));
  const key = p.idempotencyKey ?? 'saldo-awal';
  return mk('TX-18', { ...p, id: p.id ?? uuid5(key), idempotencyKey: key, source: p.source ?? 'sistem' }, [lines]);
}

/** TX-19 Pembatalan: asli ditandai dibatalkan, pembalik dibuat (sisi ditukar). Tidak ada yang dihapus. */
export function reverseTx(orig: Tx, reason: string, m: Meta): { original: Tx; reversal: Tx } {
  if (orig.status === 'dibatalkan') throw new Error('Transaksi sudah dibatalkan.');
  if (orig.reversalOf) throw new Error('Transaksi pembalik tidak dapat dibatalkan; buat transaksi baru.');
  if (!reason.trim()) throw new Error('Alasan pembatalan wajib diisi.');
  const reversal = mk('TX-19', { ...m, id: m.id ?? uuid5(`pembalik:${orig.id}`), description: `Pembalik: ${orig.description}`, idempotencyKey: `pembalik:${orig.id}` },
    orig.journals.map((j) => j.lines.map((l) => ({ ...l, side: (l.side === 'D' ? 'K' : 'D') as 'D' | 'K' }))));
  reversal.reversalOf = orig.id;
  return { original: { ...orig, status: 'dibatalkan', cancelReason: reason }, reversal };
}
