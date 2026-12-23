/** Compare against the browser-facing Host, not Next's internal localhost URL. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const expected = new URL(request.url);
  const host = request.headers.get("host");
  if (host) expected.host = host;
  const protocol = request.headers.get("x-forwarded-proto");
  if (protocol === "https" || protocol === "http") expected.protocol = protocol + ":";
  if (origin === expected.origin) return;
  if (expected.hostname === "auspex-ai.cn" || expected.hostname === "auspex.linlee.com.cn")
    throw Error("CROSS_ORIGIN");
  const bound =
    process.env.AUSPEX_PUBLIC_ORIGIN?.trim() ||
    (process.env.AUSPEX_DATABASE_BACKEND === "company-postgres"
      ? "https://auspex.linlee.com.cn"
      : "https://auspex-ai.cn");
  // The hosting adapter may use an internal Host. Only bound production
  // origins are accepted in that case; arbitrary forwarded hosts are not trusted.
  if (process.env.NODE_ENV === "production" && origin === bound && origin.startsWith("https://"))
    return;
  throw new Error("CROSS_ORIGIN");
}
