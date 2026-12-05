-- OUR FINANCE — sinkronisasi dan daftar email yang diizinkan (Tahap B). Jalankan SETELAH berkas inti (20261201...).

-- 1) Daftar email yang boleh masuk. Isinya Anda masukkan sendiri lewat berkas SQL pribadi (bukan di repositori).
create table allowed_emails (
  email text primary key,
  display_name text not null,
  role text not null check (role in ('pengelola','anggota')),
  owner_key owner_type not null check (owner_key in ('dio','novi'))
);
alter table allowed_emails enable row level security;   -- tanpa kebijakan: tidak bisa dibaca dari aplikasi

create function enforce_allowlist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from allowed_emails a where lower(a.email) = lower(new.email)) then
    raise exception 'Email % tidak diizinkan memakai OUR FINANCE', new.email using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_allowlist before insert on auth.users for each row execute function enforce_allowlist();

create function sync_app_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into app_users(id, email, display_name, role, owner_key)
  select new.id, a.email, a.display_name, a.role, a.owner_key from allowed_emails a where lower(a.email) = lower(new.email)
  on conflict (id) do nothing;
  return null;
end $$;
create trigger trg_sync_app_user after insert on auth.users for each row execute function sync_app_user();

-- 2) Profil pengguna yang sedang masuk
create function my_profile() returns jsonb language sql stable as $$
  select to_jsonb(u) - 'is_active' from app_users u where u.id = auth.uid() and u.is_active $$;

-- 3) post_transaction versi lengkap: pembalik otomatis menandai transaksi asli dibatalkan; aman diulang
create or replace function post_transaction(p_tx jsonb) returns uuid language plpgsql as $$
declare tid uuid; jid uuid; j jsonb; l jsonb; existing uuid;
begin
  select id into existing from transactions where idempotency_key = p_tx->>'idempotency_key';
  if existing is not null then return existing; end if;
  insert into transactions(id, tx_type_code, tx_date, description, recorded_by, on_behalf_of, source, idempotency_key,
                           client_created_at, reversal_of, note, cancel_reason)
  values (coalesce((p_tx->>'id')::uuid, gen_random_uuid()), p_tx->>'tx_type_code', (p_tx->>'tx_date')::date, p_tx->>'description',
          coalesce(nullif(p_tx->>'recorded_by','')::uuid, auth.uid()), (p_tx->>'on_behalf_of')::owner_type, coalesce(p_tx->>'source','manual'),
          p_tx->>'idempotency_key', coalesce((p_tx->>'client_created_at')::timestamptz, now()),
          nullif(p_tx->>'reversal_of','')::uuid, p_tx->>'note', null)
  returning id into tid;
  for j in select * from jsonb_array_elements(p_tx->'journals') loop
    insert into journals(transaction_id, seq) values (tid, coalesce((j->>'seq')::smallint, 1)) returning id into jid;
    for l in select * from jsonb_array_elements(j->'lines') loop
      insert into journal_lines(journal_id, chart_account_id, side, amount, designation)
      values (jid, (select id from chart_accounts where code = l->>'account_code'), l->>'side', (l->>'amount')::bigint,
              nullif(l->>'designation','')::designation);
    end loop;
  end loop;
  if nullif(p_tx->>'reversal_of','') is not null then
    update transactions set status = 'dibatalkan', cancel_reason = coalesce(nullif(p_tx->>'cancel_reason',''), 'dibatalkan')
    where id = (p_tx->>'reversal_of')::uuid and status = 'aktif';
  end if;
  return tid;
end $$;

-- 4) Tarik perubahan sejak server_seq tertentu (transaksi baru dan transaksi yang berubah status)
create function pull_changes(p_since bigint, p_limit int default 200) returns jsonb language sql stable as $$
  with t as (
    select * from transactions where server_seq > p_since order by server_seq limit p_limit
  )
  select jsonb_build_object(
    'max_seq', coalesce((select max(server_seq) from t), p_since),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'tx_type_code', t.tx_type_code, 'tx_date', t.tx_date, 'description', t.description,
        'on_behalf_of', t.on_behalf_of, 'status', t.status, 'reversal_of', t.reversal_of, 'cancel_reason', t.cancel_reason,
        'source', t.source, 'idempotency_key', t.idempotency_key, 'client_created_at', t.client_created_at, 'note', t.note,
        'server_seq', t.server_seq,
        'recorded_by_owner', (select u.owner_key from app_users u where u.id = t.recorded_by),
        'journals', (select coalesce(jsonb_agg(jsonb_build_object('seq', j.seq, 'lines',
            (select jsonb_agg(jsonb_build_object('account_code', a.code, 'side', l.side, 'amount', l.amount, 'designation', l.designation)
               order by l.id) from journal_lines l join chart_accounts a on a.id = l.chart_account_id where l.journal_id = j.id)
          ) order by j.seq), '[]'::jsonb) from journals j where j.transaction_id = t.id)
      ) order by t.server_seq) from t), '[]'::jsonb)
  ) $$;
