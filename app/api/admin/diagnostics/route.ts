import { archiveContext, json, failure } from "../../../../lib/archive/access";
import { archiveStore } from "../../../../lib/archive/store";
import { cloudbaseConfig } from "../../../../lib/archive/cloudbase-store";
import { request as httpsRequest } from "node:https";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const safeCode = (e: unknown) => {
  const error = e as { name?: string; code?: string; cause?: { code?: string } };
  const code = error?.cause?.code || error?.code || error?.name || "UNKNOWN";
  return /^[A-Z_a-z0-9]+$/.test(code) ? code : "UNKNOWN";
};
export async function GET(request: Request) {
  try {
    const c = await archiveContext();
    if (!c.admin) throw Error("FORBIDDEN");
    const cfg = cloudbaseConfig();
    if (!cfg) throw Error("DATABASE_UNAVAILABLE");
    if (cfg.company) {
      const at = Date.now();
      await archiveStore().get("collection-v1/health/probe.json");
      const signing = process.env.RBB_AGENT_SECRET?.trim();
      return json({
        backend: "company-postgres",
        checkedAt: new Date().toISOString(),
        results: [{ status: 200, ms: Date.now() - at }],
        dedicatedSigningSecret: !!signing && signing !== process.env.RBB_KEY?.trim(),
      });
    }
    const url = `https://${cfg.envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/auspex_objects_v1`,
      body = JSON.stringify({
        p_operation: "list",
        p_namespace: cfg.namespace,
        p_key: "collection-v1/_diagnostic-empty/",
        p_payload: null,
        p_only_if_new: false,
        p_after: "",
      }),
      headers = { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" };
    const native = (family: 4 | 6) =>
      new Promise((resolve) => {
        const at = Date.now();
        const req = httpsRequest(url, { method: "POST", headers, family }, (res) => {
          res.resume();
          res.on("end", () => resolve({ family, status: res.statusCode, ms: Date.now() - at }));
        });
        req.on("error", (e) => resolve({ family, error: safeCode(e), ms: Date.now() - at }));
        req.setTimeout(6000, () => req.destroy(Error("NETWORK_TIMEOUT")));
        const timer = setTimeout(() => req.destroy(Error("NETWORK_TIMEOUT")), 6500);
        req.on("close", () => clearTimeout(timer));
        req.end(body);
      });
    const results = await Promise.all([
      native(4),
      native(6),
      (async () => {
        const at = Date.now();
        try {
          const r = await fetch(url, {
            method: "POST",
            headers,
            body,
            signal: AbortSignal.timeout(6500),
          });
          await r.arrayBuffer();
          return { fetch: true, status: r.status, ms: Date.now() - at };
        } catch (e) {
          return { fetch: true, error: safeCode(e), ms: Date.now() - at };
        }
      })(),
    ]);
    return json({
      results,
      trustedIpPresent: !!request.headers.get("eo-connecting-ip"),
      forwardedIpPresent: !!request.headers.get("x-forwarded-for"),
    });
  } catch (e) {
    return failure(e);
  }
}
