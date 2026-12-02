import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { build } from "esbuild";
const built = await build({
  entryPoints: ["lib/image-pipeline/public-asset.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  packages: "external",
  plugins: [
    {
      name: "controlled-network",
      setup(b) {
        b.onResolve({ filter: /^node:(dns\/promises|https?|)$/ }, (a) => ({
          path: a.path,
          namespace: "network",
        }));
        b.onLoad({ filter: /.*/, namespace: "network" }, (a) => ({
          contents:
            a.path === "node:dns/promises"
              ? "export const lookup=(...a)=>globalThis.__lookup(...a);"
              : "export default {get:(...a)=>globalThis.__get(...a)};",
        }));
      },
    },
  ],
});
const { fetchPublicAsset } = await import(
  "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64")
);
const install = (response) => {
  globalThis.__get = (url, options, callback) => {
    const request = new EventEmitter();
    request.destroy = (error) => {
      if (error) request.emit("error", error);
      request.emit("close");
    };
    queueMicrotask(() => {
      const res = new EventEmitter();
      Object.assign(res, response);
      res.resume = () => {};
      let destroyed = false;
      res.destroy = (error) => {
        destroyed = true;
        if (error) queueMicrotask(() => res.emit("error", error));
      };
      callback(res);
      options.lookup(url.hostname, { all: true }, (error, addresses) => {
        assert.ifError(error);
        assert.deepEqual(addresses, [{ address: "93.184.216.34", family: 4 }]);
      });
      if (response.body) {
        res.emit("data", Buffer.from(response.body));
        if (!destroyed) res.emit("end");
      }
      request.emit("close");
    });
    return request;
  };
};
test("private and mixed DNS answers are refused before any socket is opened", async () => {
  for (const addresses of [
    [{ address: "127.0.0.1", family: 4 }],
    [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ],
  ]) {
    globalThis.__lookup = async () => addresses;
    globalThis.__get = () => assert.fail("private socket");
    await assert.rejects(fetchPublicAsset("https://public.example/page"), /INVALID_URL/);
  }
});
test("validated DNS is pinned and an internal redirect is rejected before a second lookup", async () => {
  let lookups = 0;
  globalThis.__lookup = async () => {
    lookups++;
    return [{ address: "93.184.216.34", family: 4 }];
  };
  install({ statusCode: 302, headers: { location: "https://[::ffff:127.0.0.1]/private" } });
  await assert.rejects(fetchPublicAsset("https://public.example/page"), /INVALID_URL/);
  assert.equal(lookups, 1);
});
test("response size is bounded during streaming, preserving a small valid HTML response", async () => {
  globalThis.__lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  install({ statusCode: 200, headers: { "content-type": "text/html" }, body: "x".repeat(65) });
  await assert.rejects(
    fetchPublicAsset("https://public.example/page", false, false, { maxBytes: 64 }),
    /FETCH_TOO_LARGE/,
  );
  install({ statusCode: 200, headers: { "content-type": "text/html" }, body: "<html>2026</html>" });
  assert.equal(
    (
      await fetchPublicAsset("https://public.example/page", false, false, { maxBytes: 64 })
    ).bytes.toString(),
    "<html>2026</html>",
  );
  delete globalThis.__lookup;
  delete globalThis.__get;
});
