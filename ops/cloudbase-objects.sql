-- Canonical schema. Derived heads/counters are rebuilt from immutable objects.
-- Original case versions, permissions, private plans and billing events are retained.
BEGIN;
CREATE TABLE IF NOT EXISTS public.auspex_objects (
  namespace text NOT NULL, object_key text NOT NULL, payload json NOT NULL,
  PRIMARY KEY(namespace, object_key)
);
LOCK TABLE public.auspex_objects IN SHARE ROW EXCLUSIVE MODE;
CREATE INDEX IF NOT EXISTS auspex_objects_prefix_c_idx
  ON public.auspex_objects(namespace, object_key COLLATE "C");
CREATE TABLE IF NOT EXISTS public.auspex_object_heads (
  namespace text NOT NULL, head_key text NOT NULL, object_key text NOT NULL,
  version bigint NOT NULL, PRIMARY KEY(namespace, head_key)
);
CREATE INDEX IF NOT EXISTS auspex_heads_prefix_c_idx
  ON public.auspex_object_heads(namespace, head_key COLLATE "C");
CREATE TABLE IF NOT EXISTS public.auspex_daily_spend (
  namespace text NOT NULL, usage_date date NOT NULL,
  spent bigint NOT NULL DEFAULT 0 CHECK(spent>=0),
  reserved bigint NOT NULL DEFAULT 0 CHECK(reserved>=0),
  legacy bigint NOT NULL DEFAULT 0 CHECK(legacy>=0),
  legacy_ready boolean NOT NULL DEFAULT false,
  PRIMARY KEY(namespace, usage_date)
);
CREATE TABLE IF NOT EXISTS public.auspex_spend_entries (
  namespace text NOT NULL, usage_date date NOT NULL, call_key text NOT NULL,
  amount bigint NOT NULL CHECK(amount>=0), finalized boolean NOT NULL,
  PRIMARY KEY(namespace, usage_date, call_key)
);
CREATE TABLE IF NOT EXISTS public.auspex_mutex (
  namespace text NOT NULL, lock_key text NOT NULL, token text NOT NULL,
  expires_at timestamptz NOT NULL, PRIMARY KEY(namespace, lock_key)
);
CREATE TABLE IF NOT EXISTS public.auspex_rate_windows (
  namespace text NOT NULL, rate_key text NOT NULL, used integer NOT NULL,
  expires_at timestamptz NOT NULL, PRIMARY KEY(namespace, rate_key)
);
DO $$ DECLARE relation text; BEGIN
  FOREACH relation IN ARRAY ARRAY['auspex_objects','auspex_object_heads','auspex_daily_spend','auspex_spend_entries','auspex_mutex','auspex_rate_windows'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',relation);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role',relation);
    EXECUTE format('DROP POLICY IF EXISTS auspex_service_only ON public.%I',relation);
    EXECUTE format('CREATE POLICY auspex_service_only ON public.%I TO service_role USING (true) WITH CHECK (true)',relation);
  END LOOP;
END $$;

-- Exact prefix successor, including prefixes ending in the maximum code point.
CREATE OR REPLACE FUNCTION public.auspex_prefix_end(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
BEGIN
  WHILE length(value)>0 LOOP
    IF ascii(right(value,1))<1114111 THEN
      RETURN left(value,length(value)-1)||chr(ascii(right(value,1))+1);
    END IF;
    value:=left(value,length(value)-1);
  END LOOP;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.auspex_event_amount(value json) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
  SELECT GREATEST(0,COALESCE((value#>>'{deepseek,cost,maxNanoCny}')::bigint,0))
    + GREATEST(0,COALESCE((value#>>'{deepseek,unpricedNanoCny}')::bigint,
       CASE WHEN json_typeof(value#>'{deepseek,cost}')='object' THEN 0
         ELSE COALESCE((value#>>'{deepseek,requests}')::bigint,0)*100000000 END));
$$;

-- Each final event replaces its reservation exactly once, in the same transaction.
CREATE OR REPLACE FUNCTION public.auspex_derive_object() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE m text[]; old public.auspex_spend_entries%ROWTYPE; amount bigint; final boolean; day date; totals public.auspex_daily_spend%ROWTYPE; cap bigint;
BEGIN
  m:=regexp_match(NEW.object_key,'^(.*)/([0-9]{10})\.json$');
  IF m IS NOT NULL THEN
    INSERT INTO public.auspex_object_heads VALUES(NEW.namespace,m[1]||'/',NEW.object_key,m[2]::bigint)
    ON CONFLICT(namespace,head_key) DO UPDATE SET object_key=EXCLUDED.object_key,version=EXCLUDED.version
      WHERE public.auspex_object_heads.version<EXCLUDED.version;
  END IF;
  m:=regexp_match(NEW.object_key,'^collection-v1/_control/provider-(call-intents|usage-events)/([0-9]{4}-[0-9]{2}-[0-9]{2})/([^/]+)\.json$');
  IF m IS NOT NULL THEN
    amount:=public.auspex_event_amount(NEW.payload); final:=m[1]='usage-events'; day:=m[2]::date;
    INSERT INTO public.auspex_daily_spend(namespace,usage_date) VALUES(NEW.namespace,day) ON CONFLICT DO NOTHING;
    SELECT * INTO totals FROM public.auspex_daily_spend WHERE namespace=NEW.namespace AND usage_date=day FOR UPDATE;
    SELECT * INTO old FROM public.auspex_spend_entries WHERE namespace=NEW.namespace AND usage_date=day AND call_key=m[3];
    -- Older deployed workers still reserve through put. Enforce the same cap
    -- here so they cannot race a new worker's atomic preflight during rollout.
    IF old.call_key IS NULL AND NOT final AND totals.legacy_ready AND NEW.payload->>'schema'='2'
      AND COALESCE((NEW.payload->>'budgetGuarded')::boolean,true) THEN
      SELECT (o.payload->>'dailySpendCapCny')::numeric*1000000000 INTO cap FROM public.auspex_object_heads h JOIN public.auspex_objects o
        ON o.namespace=h.namespace AND o.object_key=h.object_key WHERE h.namespace=NEW.namespace AND h.head_key='collection-v1/_control/spend-settings-v1/';
      IF totals.spent+totals.reserved+totals.legacy+amount>COALESCE(cap,20000000000) THEN RAISE EXCEPTION 'GLOBAL_SPEND_CAP'; END IF;
    END IF;
    IF old.call_key IS NULL OR final OR NOT old.finalized THEN
      UPDATE public.auspex_daily_spend SET
        spent=spent-CASE WHEN old.finalized THEN old.amount ELSE 0 END+CASE WHEN final THEN amount ELSE 0 END,
        reserved=reserved-CASE WHEN NOT old.finalized THEN old.amount ELSE 0 END+CASE WHEN NOT final THEN amount ELSE 0 END
        WHERE namespace=NEW.namespace AND usage_date=day;
      INSERT INTO public.auspex_spend_entries VALUES(NEW.namespace,day,m[3],amount,final)
        ON CONFLICT(namespace,usage_date,call_key) DO UPDATE SET amount=EXCLUDED.amount,finalized=EXCLUDED.finalized;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS auspex_derive_object ON public.auspex_objects;
CREATE TRIGGER auspex_derive_object AFTER INSERT OR UPDATE ON public.auspex_objects
  FOR EACH ROW EXECUTE FUNCTION public.auspex_derive_object();

-- Backfill under the write lock; repeatable and does not change source payloads.
INSERT INTO public.auspex_object_heads(namespace,head_key,object_key,version)
SELECT DISTINCT ON(namespace,m[1]) namespace,m[1]||'/',object_key,m[2]::bigint
FROM (SELECT namespace,object_key,regexp_match(object_key,'^(.*)/([0-9]{10})\.json$') m FROM public.auspex_objects) s
WHERE m IS NOT NULL ORDER BY namespace,m[1],m[2]::bigint DESC
ON CONFLICT(namespace,head_key) DO UPDATE SET object_key=EXCLUDED.object_key,version=EXCLUDED.version
  WHERE public.auspex_object_heads.version<EXCLUDED.version;
INSERT INTO public.auspex_spend_entries(namespace,usage_date,call_key,amount,finalized)
SELECT DISTINCT ON(namespace,m[2],m[3]) namespace,m[2]::date,m[3],public.auspex_event_amount(payload),m[1]='usage-events'
FROM (SELECT namespace,payload,regexp_match(object_key,'^collection-v1/_control/provider-(call-intents|usage-events)/([0-9]{4}-[0-9]{2}-[0-9]{2})/([^/]+)\.json$') m FROM public.auspex_objects) s
WHERE m IS NOT NULL ORDER BY namespace,m[2],m[3],(m[1]='usage-events') DESC
ON CONFLICT(namespace,usage_date,call_key) DO UPDATE SET amount=EXCLUDED.amount,finalized=EXCLUDED.finalized;
INSERT INTO public.auspex_daily_spend(namespace,usage_date,spent,reserved)
SELECT namespace,usage_date,COALESCE(sum(amount) FILTER(WHERE finalized),0),COALESCE(sum(amount) FILTER(WHERE NOT finalized),0)
FROM public.auspex_spend_entries GROUP BY namespace,usage_date
ON CONFLICT(namespace,usage_date) DO UPDATE SET spent=EXCLUDED.spent,reserved=EXCLUDED.reserved;

CREATE OR REPLACE FUNCTION public.auspex_objects_v1(
  p_operation text,p_namespace text,p_key text,
  p_payload text DEFAULT NULL,p_only_if_new boolean DEFAULT false,p_after text DEFAULT ''
) RETURNS json LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE stored text; page json; upper_key text; data json; day date; totals public.auspex_daily_spend%ROWTYPE;
  key text; claim json; latest_version bigint; lease_ms bigint; current_token text; used_count integer;
  old_count integer; cap bigint; amount bigint; removed integer; session_day bigint;
BEGIN
  IF p_namespace IS NULL OR p_namespace !~ '^[a-zA-Z0-9_-]{1,100}$'
    OR p_key IS NULL OR p_key !~ '^(archive-v1|collection-v1)/'
    OR p_key ~ '^archive-v1/[^/]+/plans(/|$)' THEN
    RAISE EXCEPTION 'INVALID_STORE_SCOPE' USING ERRCODE='22023';
  END IF;
  upper_key:=public.auspex_prefix_end(p_key);
  IF p_operation='get' THEN
    SELECT payload::text INTO stored FROM public.auspex_objects WHERE namespace=p_namespace AND object_key=p_key;
    RETURN json_build_object('payload',stored);
  ELSIF p_operation='put' THEN
    IF p_only_if_new THEN
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key,p_payload::json);
    ELSE
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key,p_payload::json)
      ON CONFLICT(namespace,object_key) DO UPDATE SET payload=EXCLUDED.payload;
    END IF;
    RETURN json_build_object('ok',true);
  ELSIF p_operation='list' THEN
    SELECT COALESCE(json_agg(object_key ORDER BY object_key COLLATE "C"),'[]'::json) INTO page
    FROM (SELECT object_key FROM public.auspex_objects WHERE namespace=p_namespace
      AND object_key COLLATE "C">=p_key COLLATE "C"
      AND (upper_key IS NULL OR object_key COLLATE "C"<upper_key COLLATE "C")
      AND object_key COLLATE "C">p_after COLLATE "C" ORDER BY object_key COLLATE "C" LIMIT 200) batch;
    RETURN json_build_object('keys',page);
  ELSIF p_operation='latest' THEN
    SELECT o.payload::text INTO stored FROM public.auspex_object_heads h JOIN public.auspex_objects o
      ON o.namespace=h.namespace AND o.object_key=h.object_key WHERE h.namespace=p_namespace AND h.head_key=p_key;
    RETURN json_build_object('payload',stored);
  ELSIF p_operation='heads' THEN
    SELECT COALESCE(json_agg(json_build_object('key',head_key,'value',payload) ORDER BY head_key COLLATE "C"),'[]'::json) INTO page
    FROM (SELECT h.head_key,o.payload FROM public.auspex_object_heads h JOIN public.auspex_objects o
      ON o.namespace=h.namespace AND o.object_key=h.object_key WHERE h.namespace=p_namespace
      AND h.head_key COLLATE "C">=p_key COLLATE "C" AND h.head_key COLLATE "C"<upper_key COLLATE "C"
      AND h.head_key COLLATE "C">p_after COLLATE "C" ORDER BY h.head_key COLLATE "C" LIMIT 200) batch;
    RETURN json_build_object('rows',page);
  ELSIF p_operation='directory' THEN
    IF p_key !~ '^archive-v1/[a-zA-Z0-9_-]+/index/$' THEN RAISE EXCEPTION 'INVALID_STORE_SCOPE' USING ERRCODE='22023'; END IF;
    SELECT COALESCE(json_agg(json_build_object('head',b.head_key,'key',b.object_key,'brandId',b.brand_id,'brandName',b.brand_name)
      ORDER BY b.head_key COLLATE "C"),'[]'::json) INTO page
    FROM (SELECT h.head_key,h.object_key,o.payload->>'brandId' AS brand_id,o.payload->>'brandName' AS brand_name
      FROM public.auspex_object_heads h JOIN public.auspex_objects o ON o.namespace=h.namespace AND o.object_key=h.object_key
      WHERE h.namespace=p_namespace AND h.head_key COLLATE "C">=p_key COLLATE "C" AND h.head_key COLLATE "C"<upper_key COLLATE "C"
      AND h.head_key COLLATE "C">p_after COLLATE "C" ORDER BY h.head_key COLLATE "C" LIMIT 500) b;
    RETURN json_build_object('rows',page);
  ELSIF p_operation='evidence' THEN
    data:=p_payload::json;
    SELECT json_build_object('version',o.payload->'version','evidence',e.value)::text INTO stored
    FROM public.auspex_object_heads h JOIN public.auspex_objects o ON o.namespace=h.namespace AND o.object_key=h.object_key
      CROSS JOIN LATERAL json_array_elements(o.payload->'evidence') e
    WHERE h.namespace=p_namespace AND h.head_key=p_key AND e.value->>'id'=data->>'evidenceId' LIMIT 1;
    RETURN json_build_object('payload',stored);
  ELSIF p_operation IN ('spend_snapshot','spend_seed','spend_reserve') THEN
    IF p_key !~ '^collection-v1/_control/provider-call-intents/[0-9]{4}-[0-9]{2}-[0-9]{2}/' THEN RAISE EXCEPTION 'INVALID_STORE_SCOPE'; END IF;
    day:=split_part(p_key,'/',4)::date; data:=p_payload::json;
    INSERT INTO public.auspex_daily_spend(namespace,usage_date) VALUES(p_namespace,day) ON CONFLICT DO NOTHING;
    SELECT * INTO totals FROM public.auspex_daily_spend WHERE namespace=p_namespace AND usage_date=day FOR UPDATE;
    IF p_operation='spend_seed' AND NOT totals.legacy_ready THEN
      amount:=(data->>'legacyNanoCny')::bigint;
      IF amount IS NULL OR amount<0 THEN RAISE EXCEPTION 'INVALID_SPEND_AMOUNT'; END IF;
      UPDATE public.auspex_daily_spend SET legacy=amount,legacy_ready=true WHERE namespace=p_namespace AND usage_date=day;
    ELSIF p_operation='spend_reserve' THEN
      cap:=(data->>'capNanoCny')::bigint; amount:=(data->>'reserveNanoCny')::bigint;
      IF NOT totals.legacy_ready THEN RETURN json_build_object('error','SPEND_LEDGER_UNAVAILABLE'); END IF;
      IF cap IS NULL OR cap<1000000000 OR cap>50000000000 OR amount IS NULL OR amount<=0
        OR public.auspex_event_amount(data->'event')<>amount THEN RAISE EXCEPTION 'INVALID_SPEND_AMOUNT'; END IF;
      IF EXISTS(SELECT 1 FROM public.auspex_objects WHERE namespace=p_namespace AND object_key=p_key)
        OR EXISTS(SELECT 1 FROM public.auspex_spend_entries WHERE namespace=p_namespace AND usage_date=day AND call_key=replace(split_part(p_key,'/',5),'.json',''))
        THEN RETURN json_build_object('error','PROVIDER_CALL_NOT_RESERVED'); END IF;
      IF totals.spent+totals.reserved+totals.legacy+amount>cap THEN RETURN json_build_object('error','GLOBAL_SPEND_CAP'); END IF;
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key,data->'event');
    END IF;
    SELECT * INTO totals FROM public.auspex_daily_spend WHERE namespace=p_namespace AND usage_date=day;
    RETURN json_build_object('spentNanoCny',totals.spent+totals.reserved+totals.legacy,'legacyReady',totals.legacy_ready);
  ELSIF p_operation IN ('lock_acquire','lock_release') THEN
    IF p_key !~ '^collection-v1/_control/plan-locks/.+/$' THEN RAISE EXCEPTION 'INVALID_STORE_SCOPE'; END IF;
    data:=p_payload::json;current_token:=data->>'token';
    IF current_token IS NULL OR current_token !~ '^[a-zA-Z0-9-]{16,100}$' THEN RAISE EXCEPTION 'INVALID_LOCK_TOKEN'; END IF;
    IF p_operation='lock_release' THEN
      UPDATE public.auspex_mutex SET expires_at=clock_timestamp() WHERE namespace=p_namespace AND lock_key=p_key AND token=current_token;
      IF FOUND AND data->>'claimKey' IS NOT NULL THEN
        INSERT INTO public.auspex_objects VALUES(p_namespace,data->>'claimKey'||'.released',json_build_object('at',floor(extract(epoch from clock_timestamp())*1000))) ON CONFLICT DO NOTHING;
      END IF;
      RETURN json_build_object('ok',true);
    END IF;
    lease_ms:=(data->>'ttlMs')::bigint;
    IF lease_ms IS NULL OR lease_ms<1000 OR lease_ms>1200000 THEN RAISE EXCEPTION 'INVALID_LOCK_TTL'; END IF;
    INSERT INTO public.auspex_mutex VALUES(p_namespace,p_key,current_token,clock_timestamp()+lease_ms*interval '1 millisecond')
      ON CONFLICT(namespace,lock_key) DO UPDATE SET token=EXCLUDED.token,expires_at=EXCLUDED.expires_at
      WHERE public.auspex_mutex.expires_at<=clock_timestamp();
    IF NOT FOUND THEN RETURN json_build_object('error','PLAN_BUSY'); END IF;
    SELECT h.object_key,h.version,o.payload INTO key,latest_version,claim FROM public.auspex_object_heads h JOIN public.auspex_objects o
      ON o.namespace=h.namespace AND o.object_key=h.object_key WHERE h.namespace=p_namespace AND h.head_key=p_key;
    IF key IS NOT NULL AND (claim->>'until')::numeric>extract(epoch from clock_timestamp())*1000
      AND NOT EXISTS(SELECT 1 FROM public.auspex_objects WHERE namespace=p_namespace AND object_key=key||'.released') THEN
      UPDATE public.auspex_mutex SET expires_at=clock_timestamp() WHERE namespace=p_namespace AND lock_key=p_key AND token=current_token;
      RETURN json_build_object('error','PLAN_BUSY');
    END IF;
    key:=p_key||lpad((COALESCE(latest_version,0)+1)::text,10,'0')||'.json';
    INSERT INTO public.auspex_objects VALUES(p_namespace,key,json_build_object('until',floor(extract(epoch from clock_timestamp())*1000)+lease_ms,'token',current_token));
    RETURN json_build_object('claimKey',key);
  ELSIF p_operation='rate_limit' THEN
    IF p_key !~ '^collection-v1/_control/auth-control/rate/(login|register)/[0-9]+/[a-f0-9]{64}/$' THEN RAISE EXCEPTION 'INVALID_STORE_SCOPE'; END IF;
    data:=p_payload::json;cap:=(data->>'limit')::integer;
    IF cap IS NULL OR cap NOT IN(5,30) THEN RAISE EXCEPTION 'INVALID_RATE_LIMIT'; END IF;
    INSERT INTO public.auspex_rate_windows VALUES(p_namespace,p_key,0,to_timestamp((data->>'expiresAt')::numeric/1000)) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM public.auspex_rate_windows WHERE namespace=p_namespace AND rate_key=p_key FOR UPDATE;
    -- Numbered claims retain compatibility with old workers during deployment.
    FOR used_count IN 0..cap-1 LOOP
      INSERT INTO public.auspex_objects VALUES(p_namespace,p_key||used_count||'.json',json_build_object('at',floor(extract(epoch from clock_timestamp())*1000))) ON CONFLICT DO NOTHING;
      IF FOUND THEN
        UPDATE public.auspex_rate_windows SET used=used_count+1 WHERE namespace=p_namespace AND rate_key=p_key;
        RETURN json_build_object('ok',true);
      END IF;
    END LOOP;
    RETURN json_build_object('error','AUTH_RATE_LIMIT');
  ELSIF p_operation='prune' THEN
    IF p_key<>'collection-v1/_control/' THEN RAISE EXCEPTION 'INVALID_STORE_SCOPE'; END IF;
    -- Only expired, disposable coordination rows. Billing and business records
    -- deliberately stay immutable and available for reconciliation/backup.
    WITH doomed AS (SELECT object_key FROM public.auspex_objects WHERE namespace=p_namespace AND (
      (object_key ~ '^collection-v1/_control/auth-control/rate/(login|register)/[0-9]+/' AND (payload->>'at')::numeric<extract(epoch from now()-interval '1 day')*1000)
      OR (object_key ~ '^collection-v1/_control/auth-control/login-failures/[0-9]+/' AND (payload->>'at')::numeric<extract(epoch from now()-interval '1 day')*1000)
      OR (object_key ~ '^collection-v1/_control/plan-locks/' AND COALESCE((payload->>'until')::numeric,(payload->>'at')::numeric)>0
        AND COALESCE((payload->>'until')::numeric,(payload->>'at')::numeric)<extract(epoch from now()-interval '3 days')*1000)
      ) ORDER BY object_key COLLATE "C" LIMIT 1000)
    DELETE FROM public.auspex_objects o USING doomed WHERE o.namespace=p_namespace AND o.object_key=doomed.object_key;
    GET DIAGNOSTICS removed=ROW_COUNT;
    DELETE FROM public.auspex_mutex WHERE namespace=p_namespace AND expires_at<now()-interval '3 days';
    DELETE FROM public.auspex_rate_windows WHERE namespace=p_namespace AND expires_at<now()-interval '1 day';
    DELETE FROM public.auspex_object_heads h WHERE h.namespace=p_namespace AND h.head_key LIKE 'collection-v1/_control/plan-locks/%'
      AND NOT EXISTS(SELECT 1 FROM public.auspex_objects o WHERE o.namespace=h.namespace AND o.object_key=h.object_key);
    RETURN json_build_object('removed',removed,'more',removed=1000);
  END IF;
  RAISE EXCEPTION 'INVALID_STORE_OPERATION' USING ERRCODE='22023';
END $$;
REVOKE ALL ON FUNCTION public.auspex_objects_v1(text,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.auspex_derive_object() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.auspex_prefix_end(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.auspex_event_amount(json) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.auspex_objects_v1(text,text,text,text,boolean,text),public.auspex_derive_object(),public.auspex_prefix_end(text),public.auspex_event_amount(json) TO service_role;
COMMIT;
NOTIFY pgrst,'reload schema';
