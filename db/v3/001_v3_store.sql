-- Runsheet V3 Store DDL (prefix: runsheet_v3_)
-- Idempotent migration: safe to re-run.
-- Security model: RLS enabled on all tables, no anon/authenticated policies (service_role only).

CREATE TABLE IF NOT EXISTS public.runsheet_v3_channel_revisions (
  channel_id integer PRIMARY KEY,
  current_revision bigint NOT NULL DEFAULT 0 CHECK (current_revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.runsheet_v3_change_log (
  id bigserial PRIMARY KEY,
  channel_id integer NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  entry_index integer NOT NULL DEFAULT 0 CHECK (entry_index >= 0),
  actor_person_id integer NOT NULL CHECK (actor_person_id > 0),
  actor_display_name text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  item_id integer NULL,
  field_key text NOT NULL,
  before_value text NULL,
  after_value text NULL,
  summary text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS runsheet_v3_change_log_channel_rev_entry_uidx
  ON public.runsheet_v3_change_log (channel_id, revision, entry_index);

CREATE INDEX IF NOT EXISTS runsheet_v3_change_log_channel_rev_idx
  ON public.runsheet_v3_change_log (channel_id, revision DESC, entry_index DESC);

CREATE TABLE IF NOT EXISTS public.runsheet_v3_version_snapshots (
  id bigserial PRIMARY KEY,
  channel_id integer NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  actor_person_id integer NOT NULL CHECK (actor_person_id > 0),
  actor_display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  summary text NOT NULL,
  snapshot jsonb NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS runsheet_v3_version_snapshots_channel_rev_uidx
  ON public.runsheet_v3_version_snapshots (channel_id, revision);

CREATE TABLE IF NOT EXISTS public.runsheet_v3_seen_markers (
  channel_id integer NOT NULL,
  person_id integer NOT NULL CHECK (person_id > 0),
  display_name text NOT NULL,
  last_seen_revision bigint NOT NULL DEFAULT 0 CHECK (last_seen_revision >= 0),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, person_id)
);

CREATE INDEX IF NOT EXISTS runsheet_v3_seen_markers_person_idx
  ON public.runsheet_v3_seen_markers (person_id, channel_id);

CREATE TABLE IF NOT EXISTS public.runsheet_v3_presence (
  channel_id integer NOT NULL,
  person_id integer NOT NULL CHECK (person_id > 0),
  display_name text NOT NULL,
  mode text NOT NULL DEFAULT 'viewing' CHECK (mode IN ('viewing', 'editing')),
  editing_item_id integer NULL,
  last_heartbeat_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '45 seconds'),
  PRIMARY KEY (channel_id, person_id)
);

CREATE INDEX IF NOT EXISTS runsheet_v3_presence_channel_expires_idx
  ON public.runsheet_v3_presence (channel_id, expires_at DESC);

-- Enable RLS on every table with no anon or authenticated policies (service_role only).
ALTER TABLE public.runsheet_v3_channel_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runsheet_v3_change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runsheet_v3_version_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runsheet_v3_seen_markers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runsheet_v3_presence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.runsheet_v3_channel_revisions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.runsheet_v3_change_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.runsheet_v3_version_snapshots FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.runsheet_v3_seen_markers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.runsheet_v3_presence FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.runsheet_v3_channel_revisions TO service_role;
GRANT ALL ON TABLE public.runsheet_v3_change_log TO service_role;
GRANT ALL ON TABLE public.runsheet_v3_version_snapshots TO service_role;
GRANT ALL ON TABLE public.runsheet_v3_seen_markers TO service_role;
GRANT ALL ON TABLE public.runsheet_v3_presence TO service_role;

REVOKE ALL ON SEQUENCE public.runsheet_v3_change_log_id_seq FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.runsheet_v3_version_snapshots_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.runsheet_v3_change_log_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.runsheet_v3_version_snapshots_id_seq TO service_role;

-- Atomically allocates the next monotonic revision for a channel and inserts its change log entries
-- (and optional version snapshot) in a single transaction.
CREATE OR REPLACE FUNCTION public.runsheet_v3_append_changes(
  p_channel_id integer,
  p_actor_person_id integer,
  p_actor_display_name text,
  p_entries jsonb,
  p_snapshot jsonb DEFAULT NULL,
  p_snapshot_summary text DEFAULT NULL
)
RETURNS SETOF public.runsheet_v3_change_log
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_revision bigint;
  v_now timestamptz := now();
BEGIN
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.runsheet_v3_channel_revisions (channel_id, current_revision, updated_at)
  VALUES (p_channel_id, 1, v_now)
  ON CONFLICT (channel_id) DO UPDATE
    SET current_revision = public.runsheet_v3_channel_revisions.current_revision + 1,
        updated_at = v_now
  RETURNING current_revision INTO v_revision;

  INSERT INTO public.runsheet_v3_change_log (
    channel_id,
    revision,
    entry_index,
    actor_person_id,
    actor_display_name,
    changed_at,
    item_id,
    field_key,
    before_value,
    after_value,
    summary
  )
  SELECT
    p_channel_id,
    v_revision,
    (e.ord - 1)::integer,
    p_actor_person_id,
    p_actor_display_name,
    v_now,
    NULLIF(e.elem->>'item_id', '')::integer,
    COALESCE(NULLIF(trim(e.elem->>'field_key'), ''), 'unknown'),
    CASE
      WHEN lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) LIKE '%preachernote%'
        OR lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) = 'b69f2184210144b484e3d6b63b6ce151'
        THEN NULL
      ELSE e.elem->>'before_value'
    END,
    CASE
      WHEN lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) LIKE '%preachernote%'
        OR lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) = 'b69f2184210144b484e3d6b63b6ce151'
        THEN NULL
      ELSE e.elem->>'after_value'
    END,
    CASE
      WHEN lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) LIKE '%preachernote%'
        OR lower(regexp_replace(COALESCE(e.elem->>'field_key', ''), '[^a-zA-Z0-9]', '', 'g')) = 'b69f2184210144b484e3d6b63b6ce151'
        THEN 'Preacher notes changed'
      ELSE COALESCE(NULLIF(trim(e.elem->>'summary'), ''), 'Updated field')
    END
  FROM jsonb_array_elements(p_entries) WITH ORDINALITY AS e(elem, ord);

  IF p_snapshot IS NOT NULL THEN
    INSERT INTO public.runsheet_v3_version_snapshots (
      channel_id,
      revision,
      actor_person_id,
      actor_display_name,
      created_at,
      summary,
      snapshot
    )
    VALUES (
      p_channel_id,
      v_revision,
      p_actor_person_id,
      p_actor_display_name,
      v_now,
      COALESCE(NULLIF(trim(p_snapshot_summary), ''), 'Runsheet updated'),
      p_snapshot
    );
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.runsheet_v3_change_log
  WHERE channel_id = p_channel_id AND revision = v_revision
  ORDER BY entry_index ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.runsheet_v3_append_changes(integer, integer, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.runsheet_v3_append_changes(integer, integer, text, jsonb, jsonb, text) TO service_role;
