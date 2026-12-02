import { lookup } from "node:dns/promises";
import { gunzipSync, inflateSync, brotliDecompressSync } from "node:zlib";
import http from "node:http";
import https from "node:https";
import { checkUrl, isPublicAddress } from "../archive/safe-fetch.ts";
export function normalizeAssetType(value: string) {
  const type = value.split(";")[0].trim().toLowerCase();
  return type === "image/jpg" ? "image/jpeg" : type;
}
export function decodeAssetBody(bytes: Buffer, encoding: string, limit: number) {
  const codec = encoding.trim().toLowerCase();
  const decoded =
    codec === "gzip"
      ? gunzipSync(bytes, { maxOutputLength: limit })
      : codec === "deflate"
        ? inflateSync(bytes, { maxOutputLength: limit })
        : codec === "br"
          ? brotliDecompressSync(bytes, { maxOutputLength: limit })
          : !codec || codec === "identity"
            ? bytes
            : null;
  if (!decoded) throw Error("FETCH_ENCODING");
  if (decoded.length > limit) throw Error("FETCH_TOO_LARGE");
  return decoded;
}
export async function fetchPublicAsset(
  value: string,
  image = false,
  feed = false,
  options: { timeoutMs?: number; maxBytes?: number } = {},
) {
  const deadline = Date.now() + Math.min(25000, Math.max(1, options.timeoutMs ?? 25000));
  const limit = Math.min((image ? 15 : 3) * 1024 * 1024, options.maxBytes ?? Infinity);
  let url = checkUrl(value);
  for (let hop = 0; hop < 4; hop++) {
    if (
      ["xiaohongshu.com", "xhslink.com"].some(
        (h) => url.hostname === h || url.hostname.endsWith("." + h),
      )
    )
      throw new Error("SOURCE_REQUIRES_LOCAL_CAPTURE");
    let ips = await Promise.race([
      lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }),
      new Promise<never>((_, reject) => {
        const t = setTimeout(
          () => reject(new Error("FETCH_TIMEOUT")),
          Math.max(1, deadline - Date.now()),
        );
        t.unref();
      }),
    ]);
    // Some local proxies synthesize 198.18/15 answers. Resolve ONLY that
    // synthetic range via a fixed public resolver; still pin a public address.
    // RFC1918, loopback and mixed private answers never use this fallback.
    if (ips.length && ips.every((a) => /^198\.(18|19)\./.test(a.address))) {
      const response = await fetch(
        "https://dns.google/resolve?type=A&name=" + encodeURIComponent(url.hostname),
        { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())), redirect: "error" },
      );
      if (!response.ok) throw Error("DNS_FAILED");
      const data = (await response.json()) as { Answer?: { type: number; data: string }[] };
      ips = (data.Answer || [])
        .filter((a) => a.type === 1)
        .map((a) => ({ address: a.data, family: 4 }));
    }
    if (!ips.length || ips.some((a) => !isPublicAddress(a.address))) throw new Error("INVALID_URL");
    const address = ips[0];
    const result = await new Promise<{
      status: number;
      location?: string;
      bytes: Buffer;
      contentType?: string;
    }>((resolve, reject) => {
      const request = (url.protocol === "https:" ? https : http).get(
        url,
        {
          headers: {
            "User-Agent": "AUSPEX-Evidence/1.0",
            Accept: image ? "image/jpeg,image/png,image/webp" : "text/html,text/plain",
            "Accept-Encoding": "identity",
          },
          lookup: ((_host: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) => {
            if (opts.all) cb(null, [address]);
            else cb(null, address.address, address.family);
          }) as never,
          timeout: Math.max(1, deadline - Date.now()),
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
            res.resume();
            resolve({
              status: res.statusCode,
              location: res.headers.location,
              bytes: Buffer.alloc(0),
            });
            return;
          }
          const contentType = normalizeAssetType(String(res.headers["content-type"] || ""));
          if (
            !(
              image
                ? /^image\/(jpeg|png|webp)$/i
                : feed
                  ? /^(text\/(html|plain|xml)|application\/(?:xhtml\+xml|atom\+xml|rss\+xml|xml))$/i
                  : /^(text\/(html|plain)|application\/xhtml\+xml)$/i
            ).test(contentType)
          ) {
            res.destroy();
            reject(new Error("FETCH_FORMAT"));
            return;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > limit) {
              res.destroy(new Error("FETCH_TOO_LARGE"));
              return;
            }
            chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () => {
            try {
              resolve({
                status: res.statusCode || 500,
                bytes: decodeAssetBody(
                  Buffer.concat(chunks),
                  String(res.headers["content-encoding"] || ""),
                  limit,
                ),
                contentType,
              });
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      const timer = setTimeout(
        () => request.destroy(new Error("FETCH_TIMEOUT")),
        Math.max(1, deadline - Date.now()),
      );
      request.on("close", () => clearTimeout(timer));
      request.on("error", reject);
      request.on("timeout", () => request.destroy(new Error("FETCH_TIMEOUT")));
    });
    if (result.location) {
      url = checkUrl(new URL(result.location, url).toString());
      continue;
    }
    if (result.status < 200 || result.status >= 300) throw new Error("FETCH_FAILED");
    return { ...result, url: url.href };
  }
  throw new Error("FETCH_REDIRECTS");
}
