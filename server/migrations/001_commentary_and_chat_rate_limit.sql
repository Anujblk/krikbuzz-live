ALTER TABLE public.balls
  ADD COLUMN IF NOT EXISTS commentary text;

CREATE INDEX IF NOT EXISTS idx_chat_user_created
  ON public.chat_messages (user_id, created_at);
