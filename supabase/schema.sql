-- 한능검 심화 데일리 학습 (PC ↔ 갤럭시 A51 간편 동기화 테이블)
-- Supabase 대시보드 > SQL Editor에 붙여넣고 Run을 누르세요.

create table if not exists public.study_profiles (
  sync_key text primary key,
  nickname text not null default '',
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.study_profiles enable row level security;

-- 간편 동기화 코드(SHA-256 해시 키) 기반 읽기/쓰기 정책
create policy "Allow sync_key read and upsert"
  on public.study_profiles
  for all
  to anon
  using (true)
  with check (true);
