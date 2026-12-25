import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import http from "node:http";
import https from "node:https";
export function isPublicAddress(ip: string) {
  if (isIP(ip) === 6)
    return (
      /^[23][0-9a-f]{3}:/i.test(ip) &&
      !/^2002:/i.test(ip) &&
      !/^2001:db8:/i.test(ip) &&
      !(/^2001:/i.test(ip) && parseInt(ip.split(":")[1] || "0", 16) < 0x200)
    );
  if (isIP(ip) !== 4) return false;
  const [a, b] = ip.split(".").map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || b === 2)) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0)
  );
}
export function checkUrl(value: string) {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    throw new Error("INVALID_URL");
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    (u.port && !["80", "443"].includes(u.port)) ||
    u.hostname === "localhost" ||
    u.hostname.endsWith(".localhost") ||
    u.hostname.endsWith(".local")
  )
    throw new Error("INVALID_URL");
  const ip = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(ip) && !isPublicAddress(ip)) throw new Error("INVALID_URL");
  return u;
}
// Resolve once per hop and pin the validated address to the actual socket. Never
// delegate a second DNS lookup to fetch (DNS rebinding), nor auto-follow redirects.
export async function fetchPublicText(value: string): Promise<string> {
  const deadline = Date.now() + 8000;
  let url = checkUrl(value);
  for (let hop = 0; hop < 4; hop++) {
    if (
      ["xiaohongshu.com", "xhslink.com"].some(
        (h) => url.hostname === h || url.hostname.endsWith("." + h),
      )
    )
      throw new Error("SOURCE_REQUIRES_LOCAL_CAPTURE");
    const ips = await Promise.race([
      lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }),
      new Promise<never>((_, reject) => {
        const t = setTimeout(
          () => reject(new Error("FETCH_TIMEOUT")),
          Math.max(1, deadline - Date.now()),
        );
        t.unref();
      }),
    ]);
    if (!ips.length || ips.some((a) => !isPublicAddress(a.address))) throw new Error("INVALID_URL");
    const address = ips[0];
    const result = await new Promise<{
      status: number;
      location?: string;
      text: string;
    }>((resolve, reject) => {
      const request = (url.protocol === "https:" ? https : http).get(
        url,
        {
          headers: {
            "User-Agent": "AUSPEX-Evidence/1.0",
            Accept: "text/html,text/plain",
            "Accept-Encoding": "identity",
          },
          lookup: (_host, opts, cb) =>
            opts.all ? cb(null, [address]) : cb(null, address.address, address.family),
          timeout: Math.max(1, deadline - Date.now()),
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
            res.resume();
            resolve({
              status: res.statusCode,
              location: res.headers.location,
              text: "",
            });
            return;
          }
          if (!/text\/(html|plain)/i.test(String(res.headers["content-type"] || ""))) {
            res.destroy();
            reject(new Error("FETCH_FORMAT"));
            return;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 2 * 1024 * 1024) {
              res.destroy(new Error("FETCH_TOO_LARGE"));
              return;
            }
            chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () =>
            resolve({
              status: res.statusCode || 500,
              text: Buffer.concat(chunks).toString("utf8"),
            }),
          );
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
    return result.text
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .slice(0, 20000);
  }
  throw new Error("FETCH_REDIRECTS");
}
