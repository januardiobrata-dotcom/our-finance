import { CHART, type Designation, type Owner, type Tx, type TxCode, type User } from './core';
import { db, getMeta, setMeta, type FinDB } from './db';

export interface Profile { id: string; email: string; display_name: string; role: 'pengelola' | 'anggota'; owner_key: User; }
export class RemoteError extends Error { constructor(public kind: 'network' | 'rejected', message: string) { super(message); } }
export interface RemoteTx {
  id: string; tx_type_code: TxCode; tx_date: string; description: string; on_behalf_of: Owner; status: 'aktif' | 'dibatalkan';
  reversal_of: string | null; cancel_reason: string | null; source: Tx['source']; idempotency_key: string;
  client_created_at: string; note: string | null; server_seq: number; recorded_by_owner: User | null;
  journals: { seq: number; lines: { account_code: string; side: 'D' | 'K'; amount: number; designation: Designation | null }[] }[];
}
export interface Remote {
  postTx(payload: Record<string, unknown>): Promise<string>;
  pull(since: number): Promise<{ rows: RemoteTx[]; max_seq: number }>;
}
export interface SyncResult { pushed: number; pulled: number; rejected: number; state: 'ok' | 'offline'; message?: string; }

export function toPayload(tx: Tx, profileId: string, cancelReason?: string): Record<string, unknown> {
  return {
    id: tx.id, tx_type_code: tx.type, tx_date: tx.date, description: tx.description, recorded_by: profileId, on_behalf_of: tx.onBehalfOf,
    source: tx.source, idempotency_key: tx.idempotencyKey, client_created_at: tx.clientCreatedAt, reversal_of: tx.reversalOf ?? null,
    cancel_reason: cancelReason ?? null, note: tx.note ?? null,
    journals: tx.journals.map((j, i) => ({ seq: i + 1, lines: j.lines.map((l) => ({ account_code: l.accountId, side: l.side, amount: l.amount, designation: l.designation ?? null })) })),
  };
}
const fromRemote = (r: RemoteTx): Tx => ({
  id: r.id, type: r.tx_type_code, date: r.tx_date, description: r.description, recordedBy: r.recorded_by_owner ?? (r.on_behalf_of === 'novi' ? 'novi' : 'dio'),
  onBehalfOf: r.on_behalf_of, status: r.status, reversalOf: r.reversal_of ?? undefined, cancelReason: r.cancel_reason ?? undefined, source: r.source,
  idempotencyKey: r.idempotency_key, clientCreatedAt: r.client_created_at, note: r.note ?? undefined, sync: 'synced',
  journals: r.journals.map((j) => ({ id: `${r.id}:${j.seq}`, lines: j.lines.map((l) => ({ accountId: l.account_code, side: l.side, amount: Number(l.amount), ...(l.designation ? { designation: l.designation } : {}) })) })),
});

/** Kirim semua transaksi yang menunggu: yang asli lebih dulu, pembalik sesudahnya. Aman diulang (kunci anti-duplikat). */
export async function push(remote: Remote, profile: Profile, d: FinDB = db): Promise<Pick<SyncResult, 'pushed' | 'rejected' | 'state' | 'message'>> {
  const all = await d.txs.toArray();
  const pending = all.filter((t) => t.sync !== 'synced' && !t.syncError)
    .sort((a, b) => Number(!!a.reversalOf) - Number(!!b.reversalOf) || a.clientCreatedAt.localeCompare(b.clientCreatedAt));
  console.log('[OUR FINANCE] Pemeriksaan push:', {
  jumlahTransaksi: all.length,
  jumlahPending: pending.length
});
  let pushed = 0, rejected = 0;
  for (const t of pending) {
    const reason = t.reversalOf ? all.find((x) => x.id === t.reversalOf)?.cancelReason : undefined;
    try {
      await remote.postTx(toPayload(t, profile.id, reason));
      await d.txs.update(t.id, { sync: 'synced' }); pushed++;
    } catch (e) {
      if (e instanceof RemoteError && e.kind === 'network') return { pushed, rejected, state: 'offline', message: e.message };
      await d.txs.update(t.id, { syncError: (e as Error).message }); rejected++;
    }
  }
  return { pushed, rejected, state: 'ok' };
}

/** Tarik perubahan sejak posisi terakhir dan gabungkan ke salinan lokal. */
export async function pull(remote: Remote, d: FinDB = db): Promise<{ pulled: number }> {
  let since = await getMeta<number>('lastPullSeq', 0, d), pulled = 0;
  for (;;) {
    const r = await remote.pull(since);
    for (const row of r.rows) {
      const incoming = fromRemote(row);
      const local = (await d.txs.get(incoming.id)) ?? (await d.txs.where('idempotencyKey').equals(incoming.idempotencyKey).first());
      if (local && local.id !== incoming.id) await d.txs.delete(local.id); // transaksi yang sama dibuat dua perangkat dengan ID berbeda
      if (local && local.id === incoming.id && local.status === 'dibatalkan') incoming.status = 'dibatalkan', incoming.cancelReason ??= local.cancelReason;
      await d.txs.put(incoming); pulled++;
    }
    if (r.max_seq > since) { since = r.max_seq; await setMeta('lastPullSeq', since, d); }
    if (r.rows.length < 200) break;
  }
  return { pulled };
}

export async function syncNow(remote: Remote, profile: Profile, d: FinDB = db): Promise<SyncResult> {
  try {
    const p = await push(remote, profile, d);
    if (p.state === 'offline') return { pushed: p.pushed, pulled: 0, rejected: p.rejected, state: 'offline', message: p.message };
    const q = await pull(remote, d);
    return { pushed: p.pushed, pulled: q.pulled, rejected: p.rejected, state: 'ok' };
  } catch (e) {
    if (e instanceof RemoteError && e.kind === 'network') return { pushed: 0, pulled: 0, rejected: 0, state: 'offline', message: e.message };
    return { pushed: 0, pulled: 0, rejected: 0, state: 'ok', message: (e as Error).message };
  }
}
export const accountCodes = new Set(CHART.map((a) => a.id));
