-- OUR FINANCE — inti buku besar (Paket 2). Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Prinsip: jurnal seimbang dipaksa database; tidak ada penghapusan; transaksi hanya dibatalkan lewat pembalik.

create type owner_type   as enum ('dio','novi','bersama');
create type designation  as enum ('keluarga','pribadi_dio','pribadi_novi');
create type account_class as enum ('aset','kewajiban','ekuitas','pendapatan','beban');
create type tx_status    as enum ('aktif','dibatalkan');

create sequence server_seq_seq;

create table app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
insert into app_settings(key,value) values ('golive_date','"2026-12-01"'), ('timezone','"Asia/Makassar"'), ('currency','"IDR"');

create table app_users (
  id uuid primary key,                       -- sama dengan id akun login Google (auth.users.id)
  email text not null unique,
  display_name text not null,
  role text not null check (role in ('pengelola','anggota')),
  owner_key owner_type not null check (owner_key in ('dio','novi')),
  is_active boolean not null default true
);

create table tx_types (
  code text primary key check (code ~ '^TX-[0-9]{2}$'),
  name text not null,
  cashflow_pillar text not null,
  system_only boolean not null default false
);
insert into tx_types(code,name,cashflow_pillar,system_only) values
 ('TX-01','Pemasukan','pemasukan',false),('TX-02','Pengeluaran','konsumtif',false),('TX-03','Pengeluaran campuran','konsumtif',false),
 ('TX-04','Transfer atau menabung','netral',false),('TX-05','Beli emas','ditabung_dialihkan',false),('TX-06','Jual emas','netral',false),
 ('TX-07','Beli aset lain','ditabung_dialihkan',false),('TX-08','Jual aset lain','netral',false),('TX-09','Terima pinjaman','netral',false),
 ('TX-10','Bayar pokok utang','bayar_utang',false),('TX-11','Beri pinjaman','netral',false),('TX-12','Terima pelunasan piutang','netral',false),
 ('TX-13','Pinjaman internal','netral',false),('TX-14','Uang usaha Novi','sesuai_skenario',false),('TX-15','Alokasi pribadi','alokasi_pribadi',false),
 ('TX-16','Bayar utang sewa','netral',false),('TX-17','Penyesuaian saldo','penyesuaian',false),('TX-18','Saldo awal','netral',true),
 ('TX-19','Pembatalan atau koreksi','netral',false),('TX-20','Beban sewa bulanan','konsumtif',true);

create table chart_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  account_class account_class not null,
  parent_id uuid references chart_accounts(id),
  bank_account text,                         -- nama rekening fisik untuk kantong (hanya kelas aset)
  owner_type owner_type,
  counts_as_family_cash boolean not null default false,
  budget_group text,
  system_key text unique,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  row_version int not null default 1, server_seq bigint not null default nextval('server_seq_seq'),
  check (bank_account is null or account_class = 'aset')
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  tx_type_code text not null references tx_types(code),
  tx_date date not null,
  description text not null check (length(btrim(description)) > 0),
  recorded_by uuid references app_users(id),
  on_behalf_of owner_type not null,
  event_id uuid,
  status tx_status not null default 'aktif',
  reversal_of uuid references transactions(id),
  cancel_reason text,
  source text not null default 'manual' check (source in ('manual','templat','sistem','susulan')),
  idempotency_key text not null unique,
  client_created_at timestamptz not null,
  note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  row_version int not null default 1, server_seq bigint not null default nextval('server_seq_seq'),
  check (status <> 'dibatalkan' or cancel_reason is not null)
);
create unique index transactions_one_reversal on transactions(reversal_of) where reversal_of is not null;

create table journals (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references transactions(id),
  seq smallint not null default 1,
  memo text,
  unique (transaction_id, seq)
);
create table journal_lines (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null references journals(id),
  chart_account_id uuid not null references chart_accounts(id),
  side char(1) not null check (side in ('D','K')),
  amount bigint not null check (amount > 0),
  designation designation,
  line_memo text
);
create index on journal_lines(journal_id);
create index on journal_lines(chart_account_id);

create table audit_log (
  id bigserial primary key, occurred_at timestamptz not null default now(),
  table_name text not null, row_id uuid not null, action text not null,
  old_values jsonb, new_values jsonb, reason text, changed_by uuid
);

-- 1) Jurnal wajib seimbang dan punya minimal dua baris (dicek saat COMMIT, jadi baris boleh dimasukkan satu per satu).
create function check_journal_balanced() returns trigger language plpgsql as $$
declare d bigint; k bigint; n int; jid uuid := coalesce(new.journal_id, old.journal_id);
begin
  select coalesce(sum(amount) filter (where side='D'),0), coalesce(sum(amount) filter (where side='K'),0), count(*)
    into d,k,n from journal_lines where journal_id = jid;
  if n > 0 and (n < 2 or d <> k) then
    raise exception 'Jurnal % tidak seimbang atau kurang dari dua baris (debit %, kredit %, baris %)', jid, d, k, n using errcode='23514';
  end if;
  return null;
end $$;
create constraint trigger trg_journal_balanced after insert or update on journal_lines
  deferrable initially deferred for each row execute function check_journal_balanced();

-- 2) Jurnal tanpa baris juga ditolak
create function check_journal_has_lines() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from journal_lines where journal_id = new.id) then
    raise exception 'Jurnal % tidak punya baris', new.id using errcode='23514';
  end if;
  return null;
end $$;
create constraint trigger trg_journal_has_lines after insert on journals
  deferrable initially deferred for each row execute function check_journal_has_lines();

-- 3) Tanggal tidak boleh sebelum tanggal mulai
create function check_tx_date() returns trigger language plpgsql as $$
declare g date := (select (value #>> '{}')::date from app_settings where key='golive_date');
begin
  if new.tx_date < g then raise exception 'Tanggal % sebelum tanggal mulai %', new.tx_date, g using errcode='23514'; end if;
  return new;
end $$;
create trigger trg_tx_date before insert on transactions for each row execute function check_tx_date();

-- 4) Peruntukan wajib untuk pendapatan dan beban, dilarang untuk akun lain
create function check_line_designation() returns trigger language plpgsql as $$
declare c account_class := (select account_class from chart_accounts where id = new.chart_account_id);
begin
  if c in ('pendapatan','beban') and new.designation is null then raise exception 'Peruntukan wajib untuk akun %', c using errcode='23514'; end if;
  if c not in ('pendapatan','beban') and new.designation is not null then raise exception 'Peruntukan tidak boleh untuk akun %', c using errcode='23514'; end if;
  return new;
end $$;
create trigger trg_line_designation before insert on journal_lines for each row execute function check_line_designation();

-- 5) Tidak ada penghapusan; jurnal tidak boleh diubah; transaksi hanya boleh berubah status dan catatan
create function forbid_change() returns trigger language plpgsql as $$
begin raise exception 'Data % tidak boleh diubah atau dihapus; gunakan pembatalan (TX-19)', tg_table_name using errcode='42501'; end $$;
create trigger trg_no_del_tx   before delete on transactions   for each row execute function forbid_change();
create trigger trg_no_del_j    before delete on journals       for each row execute function forbid_change();
create trigger trg_no_del_jl   before delete on journal_lines  for each row execute function forbid_change();
create trigger trg_no_upd_j    before update on journals       for each row execute function forbid_change();
create trigger trg_no_upd_jl   before update on journal_lines  for each row execute function forbid_change();
create trigger trg_no_audit_ch before update or delete on audit_log for each row execute function forbid_change();
create function guard_tx_update() returns trigger language plpgsql as $$
begin
  if (new.tx_type_code, new.tx_date, new.on_behalf_of, new.recorded_by, new.reversal_of, new.idempotency_key, new.source)
     is distinct from (old.tx_type_code, old.tx_date, old.on_behalf_of, old.recorded_by, old.reversal_of, old.idempotency_key, old.source) then
    raise exception 'Isi keuangan transaksi tidak boleh diubah; batalkan lalu buat pengganti' using errcode='42501';
  end if;
  if old.status = 'dibatalkan' and new.status <> 'dibatalkan' then raise exception 'Pembatalan tidak dapat dibuka kembali' using errcode='42501'; end if;
  new.updated_at := now(); new.row_version := old.row_version + 1; new.server_seq := nextval('server_seq_seq');
  return new;
end $$;
create trigger trg_tx_guard before update on transactions for each row execute function guard_tx_update();

-- 6) Satu paket: simpan transaksi + jurnal + baris secara atomik dan aman diulang (anti-duplikat)
-- p_tx = {"id","tx_type_code","tx_date","description","recorded_by","on_behalf_of","source","idempotency_key",
--         "client_created_at","reversal_of","note","journals":[{"seq":1,"lines":[{"account_code","side","amount","designation"}]}]}
create function post_transaction(p_tx jsonb) returns uuid language plpgsql as $$
declare tid uuid; jid uuid; j jsonb; l jsonb; existing uuid;
begin
  select id into existing from transactions where idempotency_key = p_tx->>'idempotency_key';
  if existing is not null then return existing; end if;
  insert into transactions(id, tx_type_code, tx_date, description, recorded_by, on_behalf_of, source, idempotency_key,
                           client_created_at, reversal_of, note)
  values (coalesce((p_tx->>'id')::uuid, gen_random_uuid()), p_tx->>'tx_type_code', (p_tx->>'tx_date')::date, p_tx->>'description',
          nullif(p_tx->>'recorded_by','')::uuid, (p_tx->>'on_behalf_of')::owner_type, coalesce(p_tx->>'source','manual'),
          p_tx->>'idempotency_key', coalesce((p_tx->>'client_created_at')::timestamptz, now()),
          nullif(p_tx->>'reversal_of','')::uuid, p_tx->>'note')
  returning id into tid;
  for j in select * from jsonb_array_elements(p_tx->'journals') loop
    insert into journals(transaction_id, seq) values (tid, coalesce((j->>'seq')::smallint, 1)) returning id into jid;
    for l in select * from jsonb_array_elements(j->'lines') loop
      insert into journal_lines(journal_id, chart_account_id, side, amount, designation)
      values (jid, (select id from chart_accounts where code = l->>'account_code'), l->>'side', (l->>'amount')::bigint,
              nullif(l->>'designation','')::designation);
    end loop;
  end loop;
  return tid;
end $$;

-- 7) Saldo dihitung dari jurnal; tidak ada kolom saldo yang dapat diubah
create view v_account_balance as
select a.id, a.code, a.name, a.account_class, a.bank_account,
  coalesce(sum(case when l.side = 'D' then l.amount else -l.amount end) * (case when a.account_class in ('aset','beban') then 1 else -1 end), 0)::bigint as balance
from chart_accounts a left join journal_lines l on l.chart_account_id = a.id
group by a.id;

-- 8) Keamanan per baris (Row Level Security): hanya dua pengguna terdaftar
alter table app_users enable row level security;       alter table chart_accounts enable row level security;
alter table transactions enable row level security;    alter table journals enable row level security;
alter table journal_lines enable row level security;   alter table audit_log enable row level security;
alter table app_settings enable row level security;    alter table tx_types enable row level security;
create function is_member() returns boolean language sql stable security definer as $$
  select exists (select 1 from app_users u where u.id = auth.uid() and u.is_active) $$;
create function is_manager() returns boolean language sql stable security definer as $$
  select exists (select 1 from app_users u where u.id = auth.uid() and u.is_active and u.role = 'pengelola') $$;
create policy read_all on app_users       for select to authenticated using (is_member());
create policy read_all on chart_accounts  for select to authenticated using (is_member());
create policy read_all on transactions    for select to authenticated using (is_member());
create policy read_all on journals        for select to authenticated using (is_member());
create policy read_all on journal_lines   for select to authenticated using (is_member());
create policy read_all on audit_log       for select to authenticated using (is_member());
create policy read_all on app_settings    for select to authenticated using (is_member());
create policy read_all on tx_types        for select to authenticated using (is_member());
create policy manage_accounts on chart_accounts for all to authenticated using (is_manager()) with check (is_manager());
-- Dio (pengelola) boleh menulis semua; Novi hanya transaksi yang ia catat sendiri.
create policy write_tx on transactions for insert to authenticated
  with check (is_member() and (is_manager() or recorded_by = auth.uid()));
create policy update_tx on transactions for update to authenticated
  using (is_member() and (is_manager() or recorded_by = auth.uid()));
create policy write_j on journals for insert to authenticated
  with check (exists (select 1 from transactions t where t.id = transaction_id));
create policy write_jl on journal_lines for insert to authenticated
  with check (exists (select 1 from journals j where j.id = journal_id));
create policy write_audit on audit_log for insert to authenticated with check (is_member());
