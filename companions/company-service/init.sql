CREATE TABLE IF NOT EXISTS public.company_blob (
  object_key text PRIMARY KEY, body bytea NOT NULL, content_type text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.company_checkpoints (
  sequence_id bigserial PRIMARY KEY, conversation_id text NOT NULL, content text NOT NULL
);
CREATE INDEX IF NOT EXISTS company_checkpoint_lookup ON public.company_checkpoints(conversation_id,sequence_id);
REVOKE ALL ON public.company_blob, public.company_checkpoints FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.company_blob TO auspex_app;
GRANT SELECT,INSERT ON public.company_checkpoints TO auspex_app;
GRANT USAGE ON SEQUENCE public.company_checkpoints_sequence_id_seq TO auspex_app;
