-- Event suggestion store for runsheet.favor.church (prefix: runsheet_preview_).
-- Idempotent: safe to run more than once. The preview and production files
-- differ only in the table prefix.
-- Accessed only by the server with the service role key, which bypasses RLS.
-- RLS is on with no policies, and anon/authenticated hold no grants, so the
-- public API keys cannot read or write it.

create table if not exists public.runsheet_preview_event_suggestions (
  id uuid primary key default gen_random_uuid(),
  campus text not null check (campus in ('MNL', 'BNE', 'SEL')),
  title text not null check (length(title) between 1 and 200),
  event_date date not null,
  sessions jsonb not null default '[]'::jsonb check (jsonb_typeof(sessions) = 'array'),
  venue text,
  source text not null default 'runsheet' check (source in ('runsheet', 'rock')),
  source_ref text,
  dedupe_key text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  suggested_by_person_id integer not null,
  resolved_by_person_id integer,
  created_runsheet_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(created_runsheet_ids) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- At most one pending suggestion per event (campus | date | normalized title).
create unique index if not exists runsheet_preview_event_suggestions_pending_dedupe_key
  on public.runsheet_preview_event_suggestions (dedupe_key)
  where status = 'pending';

create index if not exists runsheet_preview_event_suggestions_campus_status_date
  on public.runsheet_preview_event_suggestions (campus, status, event_date);

alter table public.runsheet_preview_event_suggestions enable row level security;

revoke all on table public.runsheet_preview_event_suggestions from anon, authenticated;
