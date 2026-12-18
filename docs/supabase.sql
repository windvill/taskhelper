-- Supabase 설정 (한 번만). Supabase 대시보드 → SQL Editor → 새 쿼리에 전부 붙여넣고 Run.
-- 키·고객 데이터는 여기 없음. 본인(로그인한 계정)만 자기 데이터를 읽고 쓸 수 있게 RLS로 막는다.

-- 1) 기록 한 줄 = 앱의 배송 예정 1건 / 배송 기록 1건 / 사진 1장 정보 / 설정 묶음
create table if not exists public.recs (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text        not null check (kind in ('plan', 'item', 'photo', 'meta')),
  id         text        not null,
  data       jsonb,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists recs_user_updated on public.recs (user_id, updated_at);

-- 고친 시각은 항상 서버 시계로 (두 휴대폰 시계가 달라도 순서가 맞게)
create or replace function public.recs_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists recs_touch on public.recs;
create trigger recs_touch before insert or update on public.recs
  for each row execute function public.recs_touch();

alter table public.recs enable row level security;
drop policy if exists "본인 것만" on public.recs;
create policy "본인 것만" on public.recs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 2) 사진 파일: 비공개 버킷 photos, 경로 = <내 user id>/<사진 id>.jpg
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "사진 본인 것만 읽기" on storage.objects;
drop policy if exists "사진 본인 것만 올리기" on storage.objects;
drop policy if exists "사진 본인 것만 고치기" on storage.objects;
drop policy if exists "사진 본인 것만 지우기" on storage.objects;
create policy "사진 본인 것만 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "사진 본인 것만 올리기" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "사진 본인 것만 고치기" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "사진 본인 것만 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
