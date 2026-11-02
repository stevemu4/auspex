-- Run only in the chosen environment. No production data is imported here.
BEGIN;
CREATE TABLE IF NOT EXISTS public.auspex_objects (
  namespace text NOT NULL,
  object_key text NOT NULL,
  payload json NOT NULL,
  PRIMARY KEY(namespace, object_key)
);
ALTER TABLE public.auspex_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auspex_objects FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auspex_objects TO service_role;
DROP POLICY IF EXISTS auspex_service_only ON public.auspex_objects;
CREATE POLICY auspex_service_only ON public.auspex_objects TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.auspex_objects_v1(
  p_operation text, p_namespace text, p_key text,
  p_payload text DEFAULT NULL, p_only_if_new boolean DEFAULT false, p_after text DEFAULT ''
) RETURNS json LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE stored text; page json;
BEGIN
  IF p_namespace IS NULL OR p_namespace !~ '^[a-zA-Z0-9_-]{1,100}$'
    OR p_key IS NULL OR p_key !~ '^(archive-v1|collection-v1)/'
    OR p_key ~ '^archive-v1/[^/]+/plans(/|$)' THEN
    RAISE EXCEPTION 'INVALID_STORE_SCOPE' USING ERRCODE = '22023';
  END IF;
  IF p_operation = 'get' THEN
    SELECT payload::text INTO stored FROM public.auspex_objects WHERE namespace=p_namespace AND object_key=p_key;
    RETURN json_build_object('payload',stored);
  ELSIF p_operation = 'put' THEN
    IF p_only_if_new THEN
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key,p_payload::json);
    ELSE
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key,p_payload::json)
        ON CONFLICT(namespace,object_key) DO UPDATE SET payload=EXCLUDED.payload;
    END IF;
    RETURN json_build_object('ok',true);
  ELSIF p_operation = 'list' THEN
    SELECT COALESCE(json_agg(object_key ORDER BY object_key),'[]'::json) INTO page
      FROM (SELECT object_key FROM public.auspex_objects
        WHERE namespace=p_namespace AND left(object_key,length(p_key))=p_key AND object_key>p_after
        ORDER BY object_key LIMIT 200) AS batch;
    RETURN json_build_object('keys',page);
  END IF;
  RAISE EXCEPTION 'INVALID_STORE_OPERATION' USING ERRCODE = '22023';
END $$;
REVOKE ALL ON FUNCTION public.auspex_objects_v1(text,text,text,text,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auspex_objects_v1(text,text,text,text,boolean,text) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
