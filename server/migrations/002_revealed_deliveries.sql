CREATE TABLE IF NOT EXISTS public.revealed_deliveries (
  match_id text NOT NULL,
  seq bigint NOT NULL,
  revealed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq)
    REFERENCES public.balls (match_id, seq)
    ON DELETE CASCADE
);
