import { createHash, createHmac } from "node:crypto";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const hmac = (key, s) => createHmac("sha256", key).update(s).digest();
// Tencent TC3 v3 algorithm; this adapter only exposes the two read-only billing calls.
export function signature({
  id,
  key,
  body,
  timestamp,
  host = "tcb.tencentcloudapi.com",
  service = "tcb",
}) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10),
    scope = date + "/" + service + "/tc3_request";
  const canonical =
    "POST\n/\n\ncontent-type:application/json\nhost:" +
    host +
    "\n\ncontent-type;host\n" +
    hash(body);
  const signingKey = hmac(hmac(hmac("TC3" + key, date), service), "tc3_request");
  const sig = hmac(
    signingKey,
    "TC3-HMAC-SHA256\n" + timestamp + "\n" + scope + "\n" + hash(canonical),
  ).toString("hex");
  return (
    "TC3-HMAC-SHA256 Credential=" +
    id +
    "/" +
    scope +
    ", SignedHeaders=content-type;host, Signature=" +
    sig
  );
}
export async function readTencent(action, params, env = process.env, fetchImpl = fetch) {
  if (!["DescribeEnvAccountCircle", "DescribeCreditsUsageDetail"].includes(action))
    throw Error("UNSUPPORTED_READ_ACTION");
  if (!env.TENCENT_SECRET_ID || !env.TENCENT_SECRET_KEY) throw Error("QUOTA_CREDENTIALS_REQUIRED");
  const body = JSON.stringify(params),
    timestamp = Math.floor(Date.now() / 1000);
  const r = await fetchImpl("https://tcb.tencentcloudapi.com/", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: {
      "Content-Type": "application/json",
      "X-TC-Action": action,
      "X-TC-Version": "2018-06-08",
      "X-TC-Timestamp": String(timestamp),
      Authorization: signature({
        id: env.TENCENT_SECRET_ID,
        key: env.TENCENT_SECRET_KEY,
        body,
        timestamp,
      }),
    },
    body,
  });
  if (!r.ok) throw Error("QUOTA_HTTP_FAILED");
  const j = await r.json();
  if (!j.Response || j.Response.Error) throw Error("QUOTA_API_FAILED");
  return j.Response;
}
