import test from "node:test";
import assert from "node:assert/strict";
import { assertSameOrigin } from "../lib/archive/origin.ts";
test("same-site requests work when Next uses localhost internally", () => {
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request("http://localhost:3200/api/ingest", {
        headers: { host: "127.0.0.1:3200", origin: "http://127.0.0.1:3200" },
      }),
    ),
  );
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request("http://localhost/api/ingest", {
        headers: {
          host: "auspex-ai.cn",
          origin: "https://auspex-ai.cn",
          "x-forwarded-proto": "https",
        },
      }),
    ),
  );
});
test("an unrelated browser origin remains forbidden even with forged forwarded-host", () => {
  assert.throws(
    () =>
      assertSameOrigin(
        new Request("http://localhost/api/ingest", {
          headers: {
            host: "auspex-ai.cn",
            origin: "https://unrelated.example",
            "x-forwarded-host": "unrelated.example",
            "eo-pages-host": "unrelated.example",
          },
        }),
      ),
    /CROSS_ORIGIN/,
  );
});
test("production fallback accepts only the bound HTTPS origin", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.doesNotThrow(() =>
      assertSameOrigin(
        new Request("http://internal/api/ingest", { headers: { origin: "https://auspex-ai.cn" } }),
      ),
    );
    assert.throws(
      () =>
        assertSameOrigin(
          new Request("http://internal/api/ingest", { headers: { origin: "http://auspex-ai.cn" } }),
        ),
      /CROSS_ORIGIN/,
    );
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
