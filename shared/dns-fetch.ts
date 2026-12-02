import { request as httpsRequest } from "node:https";
/** Retry only DNS failures: the first attempt cannot have reached the database.
 * Keep the original TLS hostname/certificate checks; constrain fallback to IPv4. */
export function dnsFallbackFetch(
  primary: typeof fetch = fetch,
  requestImpl = httpsRequest,
  extraHosts: readonly string[] = [],
): typeof fetch {
  return async (input, init) => {
    try {
      return await primary(input, init);
    } catch (error) {
      const cause = error as { code?: string; cause?: { code?: string } };
      if (!["ENOTFOUND", "EAI_AGAIN"].includes(cause.cause?.code || cause.code || "")) throw error;
      const url = new URL(String(input));
      if (
        url.protocol !== "https:" ||
        (!url.hostname.endsWith(".api.tcloudbasegateway.com") && !extraHosts.includes(url.hostname))
      )
        throw error;
      if (init?.body != null && typeof init.body !== "string") throw error;
      return new Promise<Response>((resolve, reject) => {
        const requestHeaders = new Headers(init?.headers);
        if (!requestHeaders.has("user-agent")) requestHeaders.set("user-agent", "AUSPEX/1.0");
        const headers = Object.fromEntries(requestHeaders.entries());
        const req = requestImpl(
          url,
          { method: init?.method || "GET", headers, family: 4, signal: init?.signal || undefined },
          (res) => {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on("data", (chunk: Buffer) => {
              size += chunk.length;
              if (size > 16 * 1024 * 1024) {
                res.destroy(Error("DATABASE_RESPONSE_TOO_LARGE"));
                return;
              }
              chunks.push(chunk);
            });
            res.on("error", reject);
            res.on("end", () => {
              const h = new Headers();
              for (const [key, value] of Object.entries(res.headers)) {
                if (value !== undefined)
                  h.set(key, Array.isArray(value) ? value.join(", ") : value);
              }
              const status = res.statusCode || 502;
              try {
                resolve(
                  new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), {
                    status,
                    headers: h,
                  }),
                );
              } catch (responseError) {
                reject(responseError);
              }
            });
          },
        );
        req.on("error", reject);
        req.end(init?.body || undefined);
      });
    }
  };
}
