-- In-app "Report a problem": users send a bug / issue / idea with an optional screenshot.
-- Users can file and see their own reports; the team reads them in the Supabase dashboard (service role).
create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'bug' check (kind in ('bug', 'issue', 'idea')),
  title text not null check (char_length(title) between 3 and 120),
  description text not null check (char_length(description) between 5 and 4000),
  screenshot_path text,
  app_version text,
  platform text,
  os_version text,
  device text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists bug_reports_user_idx on public.bug_reports (user_id, created_at desc);
create index if not exists bug_reports_status_idx on public.bug_reports (status, created_at desc);

alter table public.bug_reports enable row level security;

drop policy if exists "bug_reports insert own" on public.bug_reports;
create policy "bug_reports insert own" on public.bug_reports
  for insert to authenticated with check (user_id = auth.uid() and status = 'open');

drop policy if exists "bug_reports select own" on public.bug_reports;
create policy "bug_reports select own" on public.bug_reports
  for select to authenticated using (user_id = auth.uid());

-- Private bucket for screenshots, one folder per user.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bug-reports', 'bug-reports', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

drop policy if exists "bug-reports upload own folder" on storage.objects;
create policy "bug-reports upload own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'bug-reports' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "bug-reports read own folder" on storage.objects;
create policy "bug-reports read own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'bug-reports' and (storage.foldername(name))[1] = auth.uid()::text);
