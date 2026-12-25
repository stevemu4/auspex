import { chromium } from "../companions/xhs-watch/node_modules/playwright/index.mjs";
import assert from "node:assert/strict";
const root = "http://127.0.0.1:3315";
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true });
const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
await ctx.route("**/*", (route) =>
  route
    .request()
    .url()
    .startsWith(root + "/")
    ? route.continue()
    : route.abort(),
);
const p = await ctx.newPage(),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(45000);
const go = async (path) =>
  assert.equal((await p.goto(root + path, { timeout: 90000 })).status(), 200);
try {
  await go("/");
  await p
    .getByText(/研究版预览/)
    .first()
    .waitFor();
  await p.getByRole("button", { name: /本周收录/ }).waitFor();
  await p.getByRole("button", { name: /到期回验/ }).click();
  await p.locator('a[href="/c/demo-case-07#review"]').first().click();
  await p.getByRole("heading", { name: "判断回验" }).waitFor();
  console.log("OK weekly review");
  // The server-rendered input exists before handlers attach on cold dev builds.
  // Wait for the search effect to normalize the URL before typing.
  await go("/ask?type=全部");
  await p.waitForURL(root + "/ask");
  await p.locator("#archive-search").fill("哪些品牌用了保温袋");
  await p.waitForURL((url) => url.searchParams.get("q") === "哪些品牌用了保温袋");
  const [reply] = await Promise.all([
    p.waitForResponse(
      (res) => res.url() === root + "/api/intelligence" && res.request().method() === "POST",
    ),
    p.locator("#archive-search").press("Enter"),
  ]);
  assert.equal(reply.status(), 200);
  const article = p.getByLabel("跨模块智能研判结果");
  await article.locator('a[href^="/c/"]').first().click();
  await p.getByText("← 返回检索结果").click();
  await article.waitFor();
  console.log("OK query, source and return");
  await p.setViewportSize({ width: 390, height: 844 });
  await go("/merch/packaging?q=纸袋");
  await p.getByText("已同步至账号", { exact: true }).first().waitFor();
  await p
    .getByText(/检索方式/)
    .first()
    .waitFor();
  const item = p.getByRole("button", { name: /查看包材/ }).first();
  await item.press("Enter");
  await p.getByRole("dialog").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  console.log("OK mobile, text search replay and keyboard");
} finally {
  await ctx.close();
  await browser.close();
}
