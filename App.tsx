import { useCallback, useEffect, useMemo, useState } from 'react';
import { B, CHART, GOLIVE, bankBalances, balances, cashflow, formatRupiah, parseRupiah, totals, type Designation, type Tx, type User } from './core';
import { cancelTx, ensureAccruals, getUser, importOpening, loadTxs, saveTx, setUser, today } from './db';

type Tab = 'beranda' | 'transaksi' | 'catat' | 'pengaturan';
const NAMES: Record<string, string> = { 'TX-01': 'Pemasukan', 'TX-02': 'Pengeluaran', 'TX-03': 'Pengeluaran campuran', 'TX-04': 'Transfer', 'TX-05': 'Beli emas',
  'TX-06': 'Jual emas', 'TX-07': 'Beli aset', 'TX-08': 'Jual aset', 'TX-09': 'Terima pinjaman', 'TX-10': 'Bayar utang', 'TX-11': 'Beri pinjaman',
  'TX-12': 'Terima piutang', 'TX-13': 'Pinjaman internal', 'TX-14': 'Uang usaha', 'TX-15': 'Alokasi pribadi', 'TX-16': 'Bayar sewa', 'TX-17': 'Penyesuaian',
  'TX-18': 'Saldo awal', 'TX-19': 'Pembatalan', 'TX-20': 'Beban sewa otomatis' };
const mainAmount = (t: Tx) => {
  const lines = t.journals.flatMap((j) => j.lines), cls = (id: string) => CHART.find((a) => a.id === id)?.cls;
  if (t.type === 'TX-01') return lines.filter((l) => l.side === 'K' && cls(l.accountId) === 'pendapatan').reduce((s, l) => s + l.amount, 0);
  if (['TX-02', 'TX-03', 'TX-15', 'TX-20'].includes(t.type)) return lines.filter((l) => l.side === 'D').reduce((s, l) => s + l.amount, 0);
  return t.journals[0].lines.filter((l) => l.side === 'D').reduce((s, l) => s + l.amount, 0);
};
const sign = (t: Tx) => (t.type === 'TX-01' ? '+' : ['TX-02', 'TX-03', 'TX-15', 'TX-20', 'TX-10'].includes(t.type) ? '−' : '');

export default function App() {
  const [tab, setTab] = useState<Tab>('beranda');
  const [txs, setTxs] = useState<Tx[]>([]);
  const [user, setU] = useState<User>('dio');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const reload = useCallback(async () => { await ensureAccruals(); setTxs(await loadTxs()); }, []);
  useEffect(() => { getUser().then(setU); reload(); }, [reload]);
  const hasOpening = txs.some((t) => t.idempotencyKey === 'saldo-awal');
  const nav = (t: Tab, label: string) => <button className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setMsg(null); }}>{label}</button>;
  return (
    <div className="app">
      {msg && <div className={msg.ok ? 'ok' : 'err'} role="status" style={{ marginTop: 12 }}>{msg.text}</div>}
      {tab === 'beranda' && <Beranda txs={txs} hasOpening={hasOpening} user={user} go={setTab} />}
      {tab === 'transaksi' && <Daftar txs={txs} user={user} onCancel={async (id) => {
        const reason = window.prompt('Alasan pembatalan (wajib):') ?? '';
        const e = await cancelTx(id, reason, user); setMsg(e.length ? { ok: false, text: e.join(' ') } : { ok: true, text: 'Dibatalkan. Transaksi asli tetap tersimpan.' }); reload();
      }} />}
      {tab === 'catat' && <Catat user={user} hasOpening={hasOpening} onSaved={async () => { setMsg({ ok: true, text: 'Tersimpan di HP ini.' }); await reload(); setTab('transaksi'); }} />}
      {tab === 'pengaturan' && <Pengaturan txs={txs} user={user} setUser={async (u) => { await setUser(u); setU(u); }} onImport={async (f) => {
        try { const e = await importOpening(JSON.parse(await f.text()), user); setMsg(e.length ? { ok: false, text: e.join(' ') } : { ok: true, text: 'Saldo awal berhasil diimpor.' }); reload(); }
        catch { setMsg({ ok: false, text: 'Berkas bukan JSON yang valid.' }); }
      }} />}
      <nav className="nav" aria-label="Navigasi utama">
        {nav('beranda', 'Beranda')}{nav('transaksi', 'Transaksi')}
        <button className="plus" aria-label="Catat transaksi" onClick={() => { setTab('catat'); setMsg(null); }}>+</button>
        {nav('pengaturan', 'Pengaturan')}
      </nav>
    </div>
  );
}

function Beranda({ txs, hasOpening, user, go }: { txs: Tx[]; hasOpening: boolean; user: User; go: (t: Tab) => void }) {
  const tt = useMemo(() => totals(CHART, txs), [txs]);
  const banks = useMemo(() => bankBalances(CHART, txs), [txs]);
  const bal = useMemo(() => balances(CHART, txs), [txs]);
  const month = today().slice(0, 7), cf = useMemo(() => cashflow(CHART, txs, `${month}-01`, `${month}-31`), [txs, month]);
  const cash = banks.flatMap((b) => b.pockets).filter((p) => p.account.countsAsFamilyCash).reduce((s, p) => s + p.balance, 0);
  return (<>
    <div className="top"><div><h1>OUR FINANCE</h1><div className="sub">Halo, {user === 'dio' ? 'Dio' : 'Novi'} · tersimpan di HP ini</div></div><span className="pill">Tahap A</span></div>
    {!hasOpening && <div className="card"><div className="t">Saldo awal belum ada</div><div className="m" style={{ margin: '4px 0 10px' }}>Impor berkas saldo awal di Pengaturan agar saldo dan kekayaan bersih tampil.</div><button className="bt sec" onClick={() => go('pengaturan')}>Buka Pengaturan</button></div>}
    <div className="hero"><div style={{ fontSize: 12, fontWeight: 600 }}>Kekayaan bersih keluarga</div><div className="big" style={{ margin: '4px 0 12px' }}>{formatRupiah(tt.kekayaanBersih)}</div>
      <div style={{ display: 'flex', gap: 8 }}><div className="mn">Aset<b>{formatRupiah(tt.aset)}</b></div><div className="mn">Utang pihak luar<b>{formatRupiah(tt.kewajiban)}</b></div></div></div>
    <div className="card"><div className="rw"><div className="x"><div className="m">Kas keluarga</div><div className="t" style={{ fontSize: 17 }}>{formatRupiah(cash)}</div></div>
      <div className="r"><div className="m">Dana Darurat</div><div className="t">{formatRupiah(bal.get('1102') ?? 0)}</div></div></div></div>
    <div className="lb">Arus kas bulan ini</div>
    <div className="card">
      <div className="rw"><div className="x t">Pemasukan</div><div className="r g">{formatRupiah(cf.pemasukan)}</div></div>
      <div className="rw"><div className="x t">Pengeluaran konsumtif</div><div className="r d">{formatRupiah(cf.konsumtif)}</div></div>
      <div className="rw"><div className="x t">Alokasi pribadi</div><div className="r">{formatRupiah(cf.alokasiPribadi)}</div></div>
      <div className="rw"><div className="x t">Ditabung atau dialihkan ke aset</div><div className="r">{formatRupiah(cf.ditabung)}</div></div>
      <div className="rw"><div className="x t">Bayar utang</div><div className="r">{formatRupiah(cf.bayarUtang)}</div></div></div>
    <div className="lb">Rekening</div>
    <div className="card">{banks.map((b) => <div className="rw" key={b.bank}><div className="x"><div className="t">{b.bank}</div>
      <div className="m">{b.pockets.length > 1 ? b.pockets.map((p) => `${p.account.name.split('–').pop()!.trim()} ${formatRupiah(p.balance)}`).join(' · ') : b.pockets[0].account.name.split('–').pop()!.trim()}</div></div><div className="r">{formatRupiah(b.total)}</div></div>)}</div>
  </>);
}

function Daftar({ txs, user, onCancel }: { txs: Tx[]; user: User; onCancel: (id: string) => void }) {
  const list = [...txs].sort((a, b) => (b.date + b.clientCreatedAt).localeCompare(a.date + a.clientCreatedAt));
  return (<>
    <div className="top"><div><h1>Transaksi</h1><div className="sub">{list.length} transaksi · tidak ada yang dihapus</div></div></div>
    <div className="card">{list.length === 0 && <div className="m">Belum ada transaksi.</div>}
      {list.map((t) => <div className="rw" key={t.id}><div className="x"><div className="t">{t.description}{t.status === 'dibatalkan' && <span className="badge">Dibatalkan</span>}{t.reversalOf && <span className="badge">Pembalik</span>}</div>
        <div className="m">{t.date} · {NAMES[t.type]} · dicatat {t.recordedBy === 'dio' ? 'Dio' : 'Novi'}</div></div>
        <div style={{ textAlign: 'right' }}><div className={`t ${sign(t) === '+' ? 'g' : sign(t) === '−' ? 'd' : ''}`}>{sign(t)}{formatRupiah(mainAmount(t))}</div>
          {t.status === 'aktif' && !t.reversalOf && t.type !== 'TX-18' && (user === 'dio' || t.recordedBy === user) && <button className="small" onClick={() => onCancel(t.id)}>Batalkan</button>}</div></div>)}</div>
  </>);
}

type Kind = 'pengeluaran' | 'pemasukan' | 'transfer' | 'bayar_utang' | 'beli_emas';
const KINDS: [Kind, string][] = [['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Pemasukan'], ['transfer', 'Transfer / Tabung'], ['bayar_utang', 'Bayar utang'], ['beli_emas', 'Beli emas']];
const POCKETS = CHART.filter((a) => a.bank && a.active);
const DEBTS = CHART.filter((a) => ['2101', '2102', '2104', '2199'].includes(a.id));
const EXP = CHART.filter((a) => a.cls === 'beban' && !a.systemKey);
const INC = CHART.filter((a) => a.cls === 'pendapatan' && a.id !== '4190');

function Catat({ user, hasOpening, onSaved }: { user: User; hasOpening: boolean; onSaved: () => void }) {
  const [kind, setKind] = useState<Kind>('pengeluaran');
  const [date, setDate] = useState(today() < GOLIVE ? GOLIVE : today());
  const [desc, setDesc] = useState(''); const [amt, setAmt] = useState('');
  const [from, setFrom] = useState('1101'); const [to, setTo] = useState('1108');
  const [cat, setCat] = useState('5101'); const [inc, setInc] = useState('4101'); const [debt, setDebt] = useState('2101');
  const [des, setDes] = useState<Designation>('keluarga'); const [errs, setErrs] = useState<string[]>([]);
  const amount = parseRupiah(amt);
  const submit = async () => {
    const meta = { date, description: desc.trim() || ({ pengeluaran: 'Pengeluaran', pemasukan: 'Pemasukan', transfer: 'Transfer', bayar_utang: 'Bayar utang', beli_emas: 'Beli emas' })[kind],
      recordedBy: user, onBehalfOf: (CHART.find((a) => a.id === (kind === 'pemasukan' ? to : from))?.owner ?? user) as 'dio' | 'novi' | 'bersama' };
    const tx = kind === 'pengeluaran' ? B.expense({ ...meta, amount, from, category: cat, designation: des })
      : kind === 'pemasukan' ? B.income({ ...meta, amount, to: from, category: inc, designation: des })
      : kind === 'transfer' ? B.transfer({ ...meta, amount, from, to })
      : kind === 'bayar_utang' ? B.payDebt({ ...meta, from, debt, principal: amount })
      : B.buyGold({ ...meta, amount, from, gold: '1201' });
    const e = await saveTx(tx); setErrs(e); if (!e.length) onSaved();
  };
  const sel = (v: string, set: (s: string) => void, items: { id: string; name: string }[]) => <select className="f" value={v} onChange={(e) => set(e.target.value)}>{items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>;
  return (<>
    <div className="top"><div><h1>Catat Transaksi</h1><div className="sub">Disimpan di HP dulu</div></div><span className="pill">{user === 'dio' ? 'Dio' : 'Novi'}</span></div>
    {!hasOpening && <div className="err">Impor saldo awal dulu di Pengaturan agar saldo tidak keliru.</div>}
    <div className="chips">{KINDS.map(([k, n]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{n}</button>)}</div>
    <div className="form">
      <label>Nominal (Rp)</label><input className="f" inputMode="numeric" value={amount ? amount.toLocaleString('id-ID') : ''} onChange={(e) => setAmt(e.target.value)} placeholder="450.000" />
      <label>Keterangan</label><input className="f" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Belanja Superindo" />
      <label>Tanggal (mulai {GOLIVE})</label><input className="f" type="date" min={GOLIVE} value={date} onChange={(e) => setDate(e.target.value)} />
      <label>{kind === 'pemasukan' ? 'Masuk ke' : kind === 'transfer' ? 'Dari' : 'Bayar menggunakan'}</label>{sel(from, setFrom, POCKETS)}
      {kind === 'transfer' && <><label>Ke</label>{sel(to, setTo, POCKETS)}</>}
      {kind === 'pengeluaran' && <><label>Kategori</label>{sel(cat, setCat, EXP)}</>}
      {kind === 'pemasukan' && <><label>Jenis pemasukan</label>{sel(inc, setInc, INC)}</>}
      {kind === 'bayar_utang' && <><label>Utang</label>{sel(debt, setDebt, DEBTS)}</>}
      {(kind === 'pengeluaran' || kind === 'pemasukan') && <><label>Peruntukan</label><div className="chips" style={{ padding: '4px 0 10px' }}>{(['keluarga', 'pribadi_dio', 'pribadi_novi'] as Designation[]).map((d) => <button key={d} className={des === d ? 'on' : ''} onClick={() => setDes(d)}>{d === 'keluarga' ? 'Keluarga' : d === 'pribadi_dio' ? 'Pribadi Dio' : 'Pribadi Novi'}</button>)}</div></>}
      {errs.length > 0 && <div className="err" style={{ margin: '0 0 12px' }}>{errs.map((e, i) => <div key={i}>{e}</div>)}</div>}
      <button className="bt" onClick={submit}>Simpan Transaksi</button>
    </div></>);
}

function Pengaturan({ txs, user, setUser, onImport }: { txs: Tx[]; user: User; setUser: (u: User) => void; onImport: (f: File) => void }) {
  const exportAll = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ versi: 1, txs }, null, 2)], { type: 'application/json' })); a.download = `our-finance-cadangan-${today()}.json`; a.click(); };
  return (<>
    <div className="top"><div><h1>Pengaturan</h1><div className="sub">Tahap A · data hanya di HP ini</div></div></div>
    <div className="card"><div className="t">Pengguna di HP ini</div><div className="m" style={{ marginBottom: 8 }}>Sementara dipilih manual; login Google datang di tahap B.</div>
      <div className="chips" style={{ padding: 0 }}>{(['dio', 'novi'] as User[]).map((u) => <button key={u} className={user === u ? 'on' : ''} onClick={() => setUser(u)}>{u === 'dio' ? 'Dio (pengelola)' : 'Novi'}</button>)}</div></div>
    <div className="card"><div className="t">Impor saldo awal</div><div className="m" style={{ margin: '4px 0 10px' }}>Pilih berkas saldo-awal-dio-novi.json (berkas pribadi, jangan diunggah ke GitHub).</div>
      <input type="file" accept="application/json" onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} /></div>
    <div className="card"><div className="t">Cadangan lokal</div><div className="m" style={{ margin: '4px 0 10px' }}>Unduh seluruh transaksi sebagai berkas JSON dan simpan di tempat aman. Backup otomatis ke Google Sheets datang di tahap H.</div>
      <button className="bt sec" onClick={exportAll}>Unduh cadangan</button></div>
  </>);
}
