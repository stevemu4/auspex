import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { dnsFallbackFetch } from "../shared/dns-fetch.ts";
const url = "https://test-env.api.tcloudbasegateway.com/v1/rdb/rest/rpc/auspex_objects_v1";
test("DNS-only fallback keeps TLS hostname, IPv4, request body and abort signal", async () => {
  let seen;
  const controller = new AbortController();
  const native = (u, options, done) => {
    const req = new EventEmitter();
    req.end = (body) => {
      seen = { u, options, body };
      const res = new EventEmitter();
      res.headers = { "content-type": "application/json" };
      res.statusCode = 200;
      done(res);
      queueMicrotask(() => {
        res.emit("data", Buffer.from('{"ok":true}'));
        res.emit("end");
      });
    };
    return req;
  };
  const f = dnsFallbackFetch(async () => {
    throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
  }, native);
  const r = await f(url, {
    method: "POST",
    body: "{}",
    headers: { Authorization: "Bearer example" },
    signal: controller.signal,
  });
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(seen.u.hostname, "test-env.api.tcloudbasegateway.com");
  assert.equal(seen.options.family, 4);
  assert.equal(seen.options.signal, controller.signal);
  assert.equal(seen.body, "{}");
  assert.equal(seen.options.rejectUnauthorized, undefined);
});
test("never retries writes after uncertain transport failure or HTTP response", async () => {
  let nativeCalls = 0;
  const native = () => {
    nativeCalls++;
    throw Error("unexpected");
  };
  for (const code of ["ECONNRESET", "ETIMEDOUT", "UND_ERR_SOCKET"]) {
    const f = dnsFallbackFetch(async () => {
      throw new TypeError("fetch failed", { cause: { code } });
    }, native);
    await assert.rejects(f(url, { method: "POST", body: "{}" }));
  }
  const f = dnsFallbackFetch(async () => new Response("{}", { status: 503 }), native);
  assert.equal((await f(url)).status, 503);
  assert.equal(nativeCalls, 0);
});

test("DNS fallback accepts bodyless statuses and preserves explicit request headers", async () => {
  for (const status of [204, 205, 304]) {
    let seen;
    const native = (u, options, done) => {
      seen = options;
      const req = new EventEmitter();
      req.end = () => {
        const res = new EventEmitter();
        res.headers = { "x-github-request-id": "example" };
        res.statusCode = status;
        done(res);
        queueMicrotask(() => res.emit("end"));
      };
      return req;
    };
    const f = dnsFallbackFetch(
      async () => {
        throw Object.assign(new Error("DNS"), { code: "EAI_AGAIN" });
      },
      native,
      ["api.github.com"],
    );
    const r = await f("https://api.github.com/repos/example/repo/dispatches", {
      method: "POST",
      body: "{}",
      headers: {
        authorization: "Bearer example",
        accept: "application/vnd.github+json",
        ...(status === 205 ? { "user-agent": "custom-agent" } : {}),
      },
    });
    assert.equal(r.status, status);
    assert.equal(r.body, null);
    assert.equal(await r.text(), "");
    assert.equal(r.headers.get("x-github-request-id"), "example");
    assert.equal(seen.headers.authorization, "Bearer example");
    assert.equal(seen.headers.accept, "application/vnd.github+json");
    assert.equal(seen.headers["user-agent"], status === 205 ? "custom-agent" : "AUSPEX/1.0");
  }
});
