import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { B, CHART, GOLIVE, bankBalances, balances, cashflow, formatRupiah, parseRupiah, totals, type Designation, type Tx, type User } from './core';
import { cancelTx, db, ensureAccruals, getMeta, importOpening, loadTxs, resetLocal, saveTx, setMeta, today } from './db';
import { fetchProfile, signInGoogle, signOut, supabase, supabaseRemote } from './remote';
import { syncNow, type Profile } from './sync';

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
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [denied, setDenied] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [net, setNet] = useState<'ok' | 'offline' | 'idle'>('idle');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const syncing = useRef(false);
  const user: User = profile?.owner_key ?? 'dio';
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();

  const reload = useCallback(async () => { await ensureAccruals(); setTxs(await loadTxs()); }, []);
  const runSync = useCallback(async () => {
    if (syncing.current || !profile) return;
    syncing.current = true; setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      setSignedIn(!!data.session);
      if (!data.session) { setNet('idle'); return; }
      await ensureAccruals();
      const r = await syncNow(supabaseRemote, profile);
      setNet(r.state);
      if (r.message && r.state === 'ok') setMsg({ ok: false, text: r.message });
    } finally { syncing.current = false; setBusy(false); setTxs(await loadTxs()); }
  }, [profile]);

  const acceptProfile = useCallback(async (p: Profile) => { setProfile(p); await setMeta('profile', p); }, []);
  const checkProfile = useCallback(async () => {
    const p = await fetchProfile().catch(() => 'offline' as const);
    if (p === 'offline') return;
    if (p === null) { setDenied('Akun Google ini belum terdaftar di OUR FINANCE.'); return; }
    setDenied(null); await acceptProfile(p);
  }, [acceptProfile]);

  useEffect(() => {
    (async () => {
      const cached = await getMeta<Profile | null>('profile', null);
      if (cached) setProfile(cached);
      const { data } = await supabase.auth.getSession();
      setSignedIn(!!data.session);
      if (data.session) await checkProfile();
      await reload(); setReady(true);
      navigator.storage?.persist?.().catch(() => undefined);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { setSignedIn(!!session); if (session) void checkProfile(); });
    return () => sub.subscription.unsubscribe();
  }, [reload, checkProfile]);

  useEffect(() => {
    if (!profile) return;
    void runSync();
    const on = () => void runSync(), vis = () => { if (document.visibilityState === 'visible') void runSync(); };
    window.addEventListener('online', on); document.addEventListener('visibilitychange', vis);
    const iv = setInterval(() => void runSync(), 60_000);
    return () => { window.removeEventListener('online', on); document.removeEventListener('visibilitychange', vis); clearInterval(iv); };
  }, [profile, signedIn, runSync]);

  const pending = txs.filter((t) => t.sync !== 'synced' && !(t as { syncError?: string }).syncError).length;
  const rejected = txs.filter((t) => (t as { syncError?: string }).syncError).length;
  const status = !signedIn ? 'Belum masuk' : net === 'offline' || !navigator.onLine ? 'Offline' : busy ? 'Menyinkron…' : pending > 0 ? `Menunggu ${pending}` : 'Tersinkron';
  const hasOpening = txs.some((t) => t.idempotencyKey === 'saldo-awal');
  const after = async (text: string) => { setMsg({ ok: true, text }); await reload(); void runSync(); };

  if (!ready) return <div className="app"><div className="top"><h1>OUR FINANCE</h1></div></div>;
  if (denied) return <div className="app"><div className="top"><h1>Akses ditolak</h1></div><div className="err">{denied}</div><div className="form"><button className="bt sec" onClick={async () => { await signOut(); await setMeta('profile', null); setDenied(null); setProfile(null); }}>Keluar dan coba akun lain</button></div></div>;
  if (!profile) return (
    <div className="app">
      <div className="top"><div><h1>OUR FINANCE</h1><div className="sub">Keuangan keluarga Dio dan Novi</div></div></div>
      <div className="card"><div className="t">Masuk</div><div className="m" style={{ margin: '4px 0 12px' }}>Hanya dua akun Google yang terdaftar yang bisa masuk. Login pertama butuh internet.</div>
        <button className="bt" onClick={() => void signInGoogle()}>Masuk dengan Google</button></div>
    </div>);
  const nav = (t: Tab, label: string) => <button className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setMsg(null); }}>{label}</button>;
  return (
    <div className="app">
      {needRefresh && <div className="ok" style={{ marginTop: 12 }}>Versi baru tersedia. <button className="small" onClick={() => void updateServiceWorker(true)}>Muat ulang</button></div>}
      {msg && <div className={msg.ok ? 'ok' : 'err'} role="status" style={{ marginTop: 12 }}>{msg.text}</div>}
      {tab === 'beranda' && <Beranda txs={txs} hasOpening={hasOpening} user={user} status={status} go={setTab} />}
      {tab === 'transaksi' && <Daftar txs={txs} user={user} onCancel={async (id) => {
        const reason = window.prompt('Alasan pembatalan (wajib):') ?? '';
        const e = await cancelTx(id, reason, user);
        if (e.length) setMsg({ ok: false, text: e.join(' ') }); else await after('Dibatalkan. Transaksi asli tetap tersimpan.');
      }} />}
      {tab === 'catat' && <Catat user={user} hasOpening={hasOpening} onSaved={async () => { await after('Tersimpan di HP ini dan dikirim saat online.'); setTab('transaksi'); }} />}
      {tab === 'pengaturan' && <Pengaturan profile={profile} signedIn={signedIn} status={status} pending={pending} rejected={rejected} txs={txs} busy={busy}
        onSync={() => void runSync()}
        onLogin={() => void signInGoogle()}
        onLogout={async () => { await signOut(); await setMeta('profile', null); setProfile(null); setSignedIn(false); }}
        onImport={async (f) => {
          try { const e = await importOpening(JSON.parse(await f.text()), user); if (e.length) setMsg({ ok: false, text: e.join(' ') }); else await after('Saldo awal berhasil diimpor.'); }
          catch { setMsg({ ok: false, text: 'Berkas bukan JSON yang valid.' }); }
        }}
        onReset={async () => {
          if ((window.prompt('Ini mengosongkan salinan di HP ini (data di server aman). Ketik HAPUS untuk lanjut:') ?? '') !== 'HAPUS') return;
          await resetLocal(); await reload(); setMsg({ ok: true, text: 'Salinan lokal dikosongkan. Data akan ditarik ulang dari server.' }); void runSync();
        }} />}
      <nav className="nav" aria-label="Navigasi utama">
        {nav('beranda', 'Beranda')}{nav('transaksi', 'Transaksi')}
        <button className="plus" aria-label="Catat transaksi" onClick={() => { setTab('catat'); setMsg(null); }}>+</button>
        {nav('pengaturan', 'Pengaturan')}
      </nav>
    </div>
  );
}

function Beranda({ txs, hasOpening, user, status, go }: { txs: Tx[]; hasOpening: boolean; user: User; status: string; go: (t: Tab) => void }) {
  const tt = useMemo(() => totals(CHART, txs), [txs]);
  const banks = useMemo(() => bankBalances(CHART, txs), [txs]);
  const bal = useMemo(() => balances(CHART, txs), [txs]);
  const month = today().slice(0, 7), cf = useMemo(() => cashflow(CHART, txs, `${month}-01`, `${month}-31`), [txs, month]);
  const cash = banks.flatMap((b) => b.pockets).filter((p) => p.account.countsAsFamilyCash).reduce((s, p) => s + p.balance, 0);
  return (<>
    <div className="top"><div><h1>OUR FINANCE</h1><div className="sub">Halo, {user === 'dio' ? 'Dio' : 'Novi'}</div></div><span className="pill">{status}</span></div>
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

function Pengaturan(p: { profile: Profile; signedIn: boolean; status: string; pending: number; rejected: number; txs: Tx[]; busy: boolean;
  onSync: () => void; onLogin: () => void; onLogout: () => void; onImport: (f: File) => void; onReset: () => void }) {
  const download = (name: string, data: unknown) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = name; a.click(); };
  const [oldBackup, setOldBackup] = useState<unknown>(null);
  useEffect(() => { void getMeta<unknown>('tahapA_backup', null, db).then(setOldBackup); }, []);
  const manager = p.profile.role === 'pengelola';
  return (<>
    <div className="top"><div><h1>Pengaturan</h1><div className="sub">{p.profile.display_name} · {manager ? 'Pengelola' : 'Anggota'} · {p.profile.email}</div></div></div>
    <div className="card"><div className="t">Sinkronisasi: {p.status}</div>
      <div className="m" style={{ margin: '4px 0 10px' }}>{p.pending} menunggu kirim · {p.rejected} ditolak server. Di iPhone, sinkron berjalan saat aplikasi dibuka.</div>
      {!p.signedIn && <div className="err" style={{ margin: '0 0 10px' }}>Sesi login berakhir. Masuk lagi agar data terkirim.</div>}
      {p.signedIn ? <button className="bt sec" disabled={p.busy} onClick={p.onSync}>Sinkron sekarang</button> : <button className="bt" onClick={p.onLogin}>Masuk dengan Google</button>}</div>
    {manager && <div className="card"><div className="t">Impor saldo awal</div><div className="m" style={{ margin: '4px 0 10px' }}>Hanya sekali, di satu perangkat. Pilih saldo-awal-dio-novi.json (berkas pribadi, jangan diunggah ke GitHub). Perangkat lain menerimanya lewat sinkron.</div>
      <input type="file" accept="application/json" onChange={(e) => e.target.files?.[0] && p.onImport(e.target.files[0])} /></div>}
    <div className="card"><div className="t">Cadangan lokal</div><div className="m" style={{ margin: '4px 0 10px' }}>Unduh seluruh transaksi di HP ini. Backup otomatis ke Google Sheets datang di tahap H.</div>
      <button className="bt sec" onClick={() => download(`our-finance-cadangan-${today()}.json`, { versi: 2, txs: p.txs })}>Unduh cadangan</button></div>
    {oldBackup !== null && <div className="card"><div className="t">Data uji Tahap A</div><div className="m" style={{ margin: '4px 0 10px' }}>Data uji yang dulu ada di HP ini diamankan dan tidak ikut terkirim.</div>
      <button className="bt sec" onClick={() => download('our-finance-data-uji-tahap-a.json', oldBackup)}>Unduh data uji</button></div>}
    <div className="card"><div className="t">Akun</div><div className="chips" style={{ padding: '8px 0 0' }}><button onClick={p.onLogout}>Keluar</button><button onClick={p.onReset}>Kosongkan salinan lokal</button></div></div>
  </>);
}
