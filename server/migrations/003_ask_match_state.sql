CREATE TABLE IF NOT EXISTS public.ask_match_context (
  user_id uuid PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES public.matches (id) ON DELETE CASCADE,
  intent text NOT NULL,
  entities jsonb NOT NULL DEFAULT '{}'::jsonb,
  cycle integer NOT NULL,
  innings integer NOT NULL,
  "over" integer,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ask_match_context_expires
  ON public.ask_match_context (expires_at);

CREATE TABLE IF NOT EXISTS public.ask_request_limits (
  user_id uuid PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count smallint NOT NULL DEFAULT 0
    CHECK (request_count BETWEEN 0 AND 6)
);
