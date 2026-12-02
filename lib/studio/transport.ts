import https from "node:https";
import { lookup } from "node:dns/promises";
import { checkUrl, isPublicAddress } from "../archive/safe-fetch.ts";
export async function postProvider(base: string, key: string, body: unknown) {
  const url = checkUrl(base + "/responses");
  if (url.protocol !== "https:") throw Error("INVALID_URL");
  // The official endpoint uses the runtime's native TLS path verified on EdgeOne.
  // Pin the validated address for administrator-configured providers.
  let options: https.RequestOptions = {};
  if (url.hostname !== "api.openai.com") {
    const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true });
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address)))
      throw Error("INVALID_URL");
    const address = addresses.find((a) => a.family === 4) ?? addresses[0];
    options = {
      family: address.family,
      lookup: (_host, _opts, cb) => cb(null, address.address, address.family),
    };
  }
  return new Promise<Response>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        ...options,
        agent: false,
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(108000),
      },
      (res) => {
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (b: Buffer) => {
          size += b.length;
          if (size > 32 * 1024 * 1024) res.destroy(Error("STUDIO_TOO_LARGE"));
          else chunks.push(b);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve(new Response(Buffer.concat(chunks), { status: res.statusCode || 502 })),
        );
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}
