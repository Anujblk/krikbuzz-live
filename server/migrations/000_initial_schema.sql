CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'fan'
    CHECK (role IN ('fan', 'admin')),
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.matches (
  id text PRIMARY KEY,
  teams jsonb NOT NULL,
  status text NOT NULL DEFAULT 'live',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.balls (
  match_id text NOT NULL REFERENCES public.matches (id),
  seq bigint NOT NULL,
  cycle integer NOT NULL DEFAULT 1,
  innings integer NOT NULL,
  "over" integer NOT NULL,
  ball integer NOT NULL,
  runs integer NOT NULL DEFAULT 0,
  extra text,
  wicket boolean NOT NULL DEFAULT false,
  striker text,
  bowler text,
  created_at timestamptz DEFAULT now(),
  wicket_type text,
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS public.predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id),
  match_id text NOT NULL REFERENCES public.matches (id),
  cycle integer NOT NULL,
  innings integer NOT NULL,
  "over" integer NOT NULL,
  bucket text NOT NULL
    CHECK (bucket IN ('0-5', '6-10', '11+')),
  points integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  scored boolean NOT NULL DEFAULT false,
  UNIQUE (user_id, match_id, cycle, innings, "over")
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL REFERENCES public.matches (id),
  user_id uuid NOT NULL REFERENCES public.users (id),
  text text NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commentary_cache (
  ball_hash text PRIMARY KEY,
  text text NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON public.balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_chat_match_created
  ON public.chat_messages (match_id, created_at);
CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
  ON public.predictions (match_id, points DESC);
