-- いきものログ Supabase スキーマ
-- Supabase ダッシュボードの SQL Editor に貼り付けて、そのまま実行してください。
-- 何度実行してもエラーにならないよう、if exists / if not exists を使っています。

-- ===== 0. 登録ポイント（採集場所）テーブル =====
create table if not exists public.points (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  latitude double precision,
  longitude double precision,
  notes text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz
);

create index if not exists points_user_updated_idx
  on public.points (user_id, updated_at);

alter table public.points enable row level security;

drop policy if exists "points_select_own" on public.points;
create policy "points_select_own" on public.points
  for select using (auth.uid() = user_id);

drop policy if exists "points_insert_own" on public.points;
create policy "points_insert_own" on public.points
  for insert with check (auth.uid() = user_id);

drop policy if exists "points_update_own" on public.points;
create policy "points_update_own" on public.points
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "points_delete_own" on public.points;
create policy "points_delete_own" on public.points
  for delete using (auth.uid() = user_id);

-- ===== 1. 観察記録テーブル =====
create table if not exists public.sightings (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  taxon_group text not null default 'other',
  species text not null,
  scientific_name text,
  "order" text,
  family text,
  captured_at timestamptz,
  place text,
  latitude double precision,
  longitude double precision,
  notes text,
  filename text,
  image_path text,
  taxon_source jsonb,
  exported_path text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz
);

create index if not exists sightings_user_updated_idx
  on public.sightings (user_id, updated_at);

-- 記録と登録ポイントの紐付け（既存テーブルにも後から追加できる）
alter table public.sightings
  add column if not exists point_id uuid references public.points (id) on delete set null;

-- 観察方法（net=網 / fishing=釣り / diving=ダイビング / other=その他）
alter table public.sightings
  add column if not exists method text;

-- ===== 2. RLS（行レベルセキュリティ）：自分の記録だけ読み書きできる =====
alter table public.sightings enable row level security;

drop policy if exists "sightings_select_own" on public.sightings;
create policy "sightings_select_own" on public.sightings
  for select using (auth.uid() = user_id);

drop policy if exists "sightings_insert_own" on public.sightings;
create policy "sightings_insert_own" on public.sightings
  for insert with check (auth.uid() = user_id);

drop policy if exists "sightings_update_own" on public.sightings;
create policy "sightings_update_own" on public.sightings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "sightings_delete_own" on public.sightings;
create policy "sightings_delete_own" on public.sightings
  for delete using (auth.uid() = user_id);

-- ===== 3. 写真用 Storage バケット（非公開） =====
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

-- 写真は <user_id>/<record_id>/<ファイル名> のパスに保存される。
-- パスの先頭フォルダが自分のユーザーIDのときだけ読み書きできる。
drop policy if exists "photos_select_own" on storage.objects;
create policy "photos_select_own" on storage.objects
  for select using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_insert_own" on storage.objects;
create policy "photos_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_update_own" on storage.objects;
create policy "photos_update_own" on storage.objects
  for update using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "photos_delete_own" on storage.objects;
create policy "photos_delete_own" on storage.objects
  for delete using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
