import test from "node:test";
import assert from "node:assert/strict";
import { previewEnabled } from "../lib/archive/store.ts";

test("demo admin identity cannot be enabled in a production runtime", () => {
  const oldEnv = process.env.NODE_ENV;
  const oldPreview = process.env.AUSPEX_LOCAL_PREVIEW;
  try {
    process.env.AUSPEX_LOCAL_PREVIEW = "1";
    process.env.NODE_ENV = "production";
    assert.equal(previewEnabled(), false);
    process.env.NODE_ENV = "test";
    assert.equal(previewEnabled(), false);
    process.env.NODE_ENV = "development";
    assert.equal(previewEnabled(), true);
    delete process.env.AUSPEX_LOCAL_PREVIEW;
    assert.equal(previewEnabled(), false);
  } finally {
    if (oldEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldEnv;
    if (oldPreview === undefined) delete process.env.AUSPEX_LOCAL_PREVIEW;
    else process.env.AUSPEX_LOCAL_PREVIEW = oldPreview;
  }
});
