import type { Account, Tx } from './types';

const debitNormal = (a: Account) => a.cls === 'aset' || a.cls === 'beban';

/** Saldo tiap akun menurut sifatnya (aset dan beban: debit dikurangi kredit; lainnya: kebalikannya). */
export function balances(chart: Account[], txs: Tx[]): Map<string, number> {
  const m = new Map(chart.map((a) => [a.id, 0]));
  const sign = new Map(chart.map((a) => [a.id, debitNormal(a) ? 1 : -1]));
  for (const t of txs) for (const j of t.journals) for (const l of j.lines) {
    if (!m.has(l.accountId)) continue;
    m.set(l.accountId, m.get(l.accountId)! + (l.side === 'D' ? 1 : -1) * sign.get(l.accountId)! * l.amount);
  }
  return m;
}
export interface BankGroup { bank: string; total: number; pockets: { account: Account; balance: number }[]; }
/** Saldo rekening = jumlah semua kantongnya. */
export function bankBalances(chart: Account[], txs: Tx[]): BankGroup[] {
  const b = balances(chart, txs);
  const out = new Map<string, BankGroup>();
  for (const a of chart) {
    if (!a.bank || a.cls !== 'aset') continue;
    const g = out.get(a.bank) ?? { bank: a.bank, total: 0, pockets: [] };
    const bal = b.get(a.id) ?? 0;
    g.total += bal; g.pockets.push({ account: a, balance: bal }); out.set(a.bank, g);
  }
  return [...out.values()];
}
export function familyCash(chart: Account[], txs: Tx[]): number {
  const b = balances(chart, txs);
  return chart.filter((a) => a.bank && a.countsAsFamilyCash).reduce((s, a) => s + (b.get(a.id) ?? 0), 0);
}
/** Total aset, kewajiban, dan kekayaan bersih. Tampilan keluarga (bawaan) meniadakan piutang dan utang antar-pasangan. */
export function totals(chart: Account[], txs: Tx[], eliminateSpouse = true) {
  const b = balances(chart, txs);
  const skip = (a: Account) => eliminateSpouse && (a.systemKey === 'piutang_pasangan' || a.systemKey === 'utang_pasangan');
  const sum = (c: Account['cls']) => chart.filter((a) => a.cls === c && !skip(a)).reduce((s, a) => s + (b.get(a.id) ?? 0), 0);
  const aset = sum('aset'), kewajiban = sum('kewajiban');
  return { aset, kewajiban, kekayaanBersih: aset - kewajiban };
}

export interface Cashflow { pemasukan: number; konsumtif: number; alokasiPribadi: number; ditabung: number; bayarUtang: number; }
/** Arus kas empat pos (ditambah alokasi pribadi). Transaksi dibatalkan dan pembaliknya tidak dihitung. */
export function cashflow(chart: Account[], txs: Tx[], from: string, to: string): Cashflow {
  const byId = new Map(chart.map((a) => [a.id, a]));
  const r: Cashflow = { pemasukan: 0, konsumtif: 0, alokasiPribadi: 0, ditabung: 0, bayarUtang: 0 };
  for (const t of txs) {
    if (t.status !== 'aktif' || t.reversalOf || t.date < from || t.date > to) continue;
    let savingsDelta = 0;
    for (const j of t.journals) for (const l of j.lines) {
      const a = byId.get(l.accountId); if (!a) continue;
      switch (t.type) {
        case 'TX-01': if (a.cls === 'pendapatan' && l.side === 'K') r.pemasukan += l.amount; break;
        case 'TX-02': case 'TX-03': case 'TX-20':
          if (a.cls === 'beban' && l.side === 'D') (a.systemKey === 'alokasi_pribadi' ? (r.alokasiPribadi += l.amount) : (r.konsumtif += l.amount));
          break;
        case 'TX-14':
          if (a.cls === 'pendapatan' && l.side === 'K') r.pemasukan += l.amount;
          if (a.cls === 'beban' && l.side === 'D') r.konsumtif += l.amount;
          break;
        case 'TX-15': if (a.cls === 'beban' && l.side === 'D') r.alokasiPribadi += l.amount; break;
        case 'TX-04': if (a.savings) savingsDelta += (l.side === 'D' ? 1 : -1) * l.amount; break;
        case 'TX-05': case 'TX-07': if (a.cls === 'aset' && l.side === 'D') r.ditabung += l.amount; break;
        case 'TX-10': if (a.cls === 'kewajiban' && l.side === 'D') r.bayarUtang += l.amount; break;
        default: break;
      }
    }
    if (savingsDelta > 0) r.ditabung += savingsDelta;
  }
  return r;
}
/** Realisasi per akun beban dalam rentang tanggal (untuk anggaran). */
export function expenseByAccount(chart: Account[], txs: Tx[], from: string, to: string): Map<string, number> {
  const byId = new Map(chart.map((a) => [a.id, a])), out = new Map<string, number>();
  for (const t of txs) {
    if (t.status !== 'aktif' || t.reversalOf || t.date < from || t.date > to) continue;
    for (const j of t.journals) for (const l of j.lines) {
      const a = byId.get(l.accountId);
      if (a?.cls === 'beban') out.set(a.id, (out.get(a.id) ?? 0) + (l.side === 'D' ? l.amount : -l.amount));
    }
  }
  return out;
}
