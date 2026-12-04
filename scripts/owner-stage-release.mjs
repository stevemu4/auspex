import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile, rename, copyFile, mkdir, lstat, readdir, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:net";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { verifyPlanAgent } from "./verify-plan-agent.mjs";
import { checkAgentBuild } from "./agent-build-check.mjs";
import {
  normalizeDeploymentPermissions,
  checkDeploymentPermissions,
} from "./deploy-permissions.mjs";

const root = resolve(import.meta.dirname, "..");
const artifact = join(root, ".edgeone");
const serverRoot = join(artifact, "cloud-functions", "ssr-node");
const destination = join(serverRoot, "merch-assets");
const source = join(root, "merch-assets");
const receipt = resolve(root, "..", "personal-lock/preview-receipt.json");
const baseline = "opportunity-lock-20261202-1",
  revision = "owner-rooms-20261202-1";
const prod = "https://auspex-ai.cn";
const probePhoto = "2a6f3c9ec1f95c";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (p) => JSON.parse(await readFile(p, "utf8"));
async function exists(p) {
  try {
    await lstat(p);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}
async function expectDir(p) {
  assert.ok((await lstat(p)).isDirectory(), "Expected regular directory " + p);
}
async function directoryFiles(dir) {
  await expectDir(dir);
  const values = await readdir(dir, { withFileTypes: true });
  for (const v of values)
    assert.ok(v.isFile(), "Unexpected directory or symbolic link: " + join(dir, v.name));
  return values.map((v) => v.name).sort();
}
async function inventory(dir) {
  await expectDir(dir);
  assert.deepEqual((await readdir(dir)).sort(), ["catalog.xlsx", "full", "thumb"]);
  const full = await directoryFiles(join(dir, "full")),
    thumb = await directoryFiles(join(dir, "thumb"));
  assert.equal(full.length, 175, "Expected 175 full WebP images");
  assert.equal(thumb.length, 175, "Expected 175 JPEG thumbnails");
  assert.ok(full.every((f) => /^[a-f0-9]+\.webp$/.test(f)));
  assert.deepEqual(
    thumb,
    full.map((f) => f.replace(/\.webp$/, ".jpg")),
  );
  assert.ok(full.includes(probePhoto + ".webp"));
  const files = [
    "catalog.xlsx",
    ...full.map((f) => "full/" + f),
    ...thumb.map((f) => "thumb/" + f),
  ];
  const result = [];
  for (const name of files) {
    const path = join(dir, name);
    assert.ok((await lstat(path)).isFile(), "Expected regular file " + path);
    const bytes = await readFile(path);
    assert.ok(bytes.length > 100, "Truncated file " + name);
    if (name.endsWith(".webp"))
      assert.ok(
        bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
        "Invalid WebP " + name,
      );
    else if (name.endsWith(".jpg"))
      assert.equal(bytes.readUInt16BE(0), 0xffd8, "Invalid JPEG " + name);
    else assert.equal(bytes.readUInt32BE(0), 0x504b0304, "Invalid XLSX container");
    result.push({ name, bytes: bytes.length, sha: sha(bytes) });
  }
  return result;
}
async function checkPublic(dir, entries) {
  const protectedNames = new Set(entries.map((f) => basename(f.name))),
    sizes = new Set(entries.map((f) => f.bytes)),
    digests = new Set(entries.map((f) => f.sha));
  async function visit(path) {
    for (const de of await readdir(path, { withFileTypes: true })) {
      const file = join(path, de.name);
      assert.ok(
        de.name !== "merch-assets" && !protectedNames.has(de.name),
        "Private item exposed in assets: " + file,
      );
      if (de.isDirectory()) await visit(file);
      else if (de.isFile() || de.isSymbolicLink()) {
        const st = await lstat(file);
        assert.ok(!st.isSymbolicLink(), "Unexpected symlink in public assets: " + file);
        if (sizes.has(st.size))
          assert.ok(
            !digests.has(sha(await readFile(file))),
            "Private binary exposed in public assets: " + file,
          );
      }
    }
  }
  await expectDir(dir);
  await visit(dir);
}
async function checkedArtifact(repair) {
  await expectDir(serverRoot);
  const entries = await inventory(source);
  await checkPublic(join(artifact, "assets"), entries);
  if (repair) {
    // Outside public assets, a missing traced folder can safely be reconstructed
    // from the exact list of 351 known files. Never overwrite mismatching bytes.
    if (!(await exists(destination))) await mkdir(destination);
    await expectDir(destination);
    for (const dir of ["full", "thumb"]) {
      const sub = join(destination, dir);
      if (!(await exists(sub))) await mkdir(sub);
      await expectDir(sub);
    }
    for (const entry of entries) {
      const out = join(destination, entry.name);
      if (!(await exists(out)))
        await copyFile(join(source, entry.name), out, constants.COPYFILE_EXCL);
    }
  }
  assert.deepEqual(
    await inventory(destination),
    entries,
    "Packaged private items differ from source",
  );
  const buildId = (await readFile(join(serverRoot, ".next", "BUILD_ID"), "utf8")).trim();
  assert.ok(buildId);
  console.log(
    "[auspex] Function bundle verified: 175 WebP, 175 JPEG, one workbook; public assets checked.",
  );
  return { buildId, assetSha: sha(JSON.stringify(entries)) };
}
function cli(args, mask = 0o022) {
  const executable = join(root, "node_modules/edgeone/edgeone-dist/cli.js");
  const run = `process.umask(${mask});const exit=process.exit;process.exit=(code)=>{if(code)exit(code);else process.exitCode=0};require(process.argv[1]);`;
  const env = { ...process.env };
  if (args[0] === "build") {
    delete env.EDGEONE_PAGES_API_TOKEN;
    delete env.EDGEONE_PAGES_API_REGION;
  }
  const proc = spawnSync(process.execPath, ["-e", run, executable, "makers", ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 24 * 1024 * 1024,
  });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) {
    const lines = (proc.stdout + "\n" + proc.stderr)
      .split("\n")
      .filter(
        (l) =>
          /error|failed|timeout|exception|cannot find/i.test(l) &&
          !/secret|token|key|auth|cookie|https?:|certificate|\.env/i.test(l),
      );
    if (args[0] === "build") console.error(lines.slice(-10).join("\n").slice(-1500));
    throw Error("EDGEONE_CLI_FAILED " + args[0] + " " + proc.status);
  }
  return proc.stdout;
}
function deploy(type) {
  const output = cli([
    "deploy",
    artifact,
    "--name",
    "auspex-global",
    "--env",
    type,
    "--area",
    "overseas",
    "--json",
  ]);
  const reports = output.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
  const info = reports.findLast((r) => r.status === "success" && r.deploymentId && r.url);
  assert.ok(info, "Missing successful deployment receipt");
  const parsed = new URL(info.url);
  assert.equal(parsed.protocol, "https:");
  const result = { deploymentId: info.deploymentId, origin: parsed.origin };
  console.log("[auspex] " + type + " deployed " + info.deploymentId);
  return result;
}
const opts = () => ({
  cache: "no-store",
  credentials: "omit",
  redirect: "error",
  signal: AbortSignal.timeout(45000),
});
async function checkRevision(origin, expected) {
  const resp = await fetch(new URL("/api/health/ping", origin), opts());
  assert.equal(resp.status, 200);
  assert.equal(
    (await resp.json()).revision,
    expected,
    "Unexpected revision on " + new URL(origin).hostname,
  );
}
async function checkMerch(origin) {
  const retired = await fetch(new URL("/api/opportunity-access", origin), opts());
  assert.equal(retired.status, 404, "Old approval endpoint must be retired");
  await retired.body?.cancel();
  for (const path of [
    "/merch",
    "/opportunities?view=motives",
    "/opportunities?view=events",
    "/opportunities?view=stores",
    "/opportunities?view=partners",
    "/opportunities?view=results",
  ]) {
    const page = await fetch(new URL(path, origin), opts());
    assert.equal(page.status, 200, "Merch page must render its account login");
    assert.match(page.headers.get("content-type") || "", /text\/html/);
    const html = await page.text();
    for (const marker of ['id="account-auth-title"', "欢迎回来", 'type="email"', 'type="password"'])
      assert.ok(html.includes(marker), "Missing account login marker " + marker);
    assert.ok(
      !html.includes('class="merch-reader') &&
        !html.includes(probePhoto) &&
        !html.includes("橙漫山茶花回归与短剧") &&
        !html.includes("想换到大鸭的人先到群里问货"),
      "Anonymous page unexpectedly contains catalog data",
    );
  }
  for (const route of [
    "/api/merch/photo/" + probePhoto,
    "/api/merch/photo/" + probePhoto + "?size=thumb",
    "/api/merch/workbook",
    "/api/opportunities/motives",
    "/api/opportunities/stores",
    "/api/opportunities/partners",
    "/api/opportunities/events",
    "/api/opportunities/results",
  ]) {
    const r = await fetch(new URL(route, origin), opts());
    assert.equal(r.status, 401, "Expected anonymous HTTP 401 on " + route);
    assert.ok(
      !/image\/|spreadsheet|octet-stream/.test(r.headers.get("content-type") || ""),
      "Anonymous resource must not return binary content",
    );
    await r.body?.cancel();
  }
}
async function retry(label, fn, attempts = 8, wait = 4000) {
  let err;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      err = e;
      if (i < attempts) await delay(wait);
    }
  }
  throw new Error(label + ": " + err.message);
}
async function verifyCloud(origin) {
  await retry("cloud merchandise and revision", async () => {
    await checkRevision(origin, revision);
    await checkMerch(origin);
  });
  await verifyPlanAgent(origin);
}
async function localHttp() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(
    process.execPath,
    [
      join(root, "node_modules/next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { cwd: root, env: { ...process.env, NODE_ENV: "production" }, stdio: "ignore" },
  );
  const ended = once(child, "exit");
  try {
    const address = "http://127.0.0.1:" + port;
    await retry(
      "local login and private endpoints",
      async () => {
        if (child.exitCode !== null) throw Error("Next exited " + child.exitCode);
        await checkRevision(address, revision);
        await checkMerch(address);
      },
      24,
      750,
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await ended;
    }
  }
  console.log(
    "[auspex] Local production build rendered the real login and rejected all anonymous private downloads.",
  );
}
async function preview() {
  await checkRevision(prod, baseline);
  await inventory(source);
  await rm(join(artifact, "routes.json"), { force: true });
  // The linked project supplies the deployed runtime configuration. This build
  // uses server-side reads and does not need a local copy of cloud secrets.
  const envFile = join(root, ".env");
  if (await exists(envFile))
    assert.equal((await lstat(envFile)).size, 0, "Staged environment must be empty");
  console.log("[auspex] Building private function assets");
  cli(["build", "--mode", "prod"]);
  await rm(join(artifact, ".cache"), { recursive: true, force: true });
  const verified = await checkedArtifact(true);
  const routeFolder = join(artifact, "assets/_next/static/chunks/app/opportunities");
  const routeAssets = (await readdir(routeFolder)).filter((name) =>
    /^page-[a-z0-9]+\.js$/.test(name),
  );
  assert.equal(routeAssets.length, 1, "Expected one opportunities route bundle");
  const routeJs = await readFile(join(routeFolder, routeAssets[0]), "utf8");
  for (const marker of [
    "linlee-ref-c688c10760c8e5",
    "859614",
    "1223153545",
    "linlee-macau-samdang",
    "linlee-b0h1s7i551",
  ])
    assert.ok(
      !routeJs.includes(marker),
      "Unexpected branch data in public route bundle: " + marker,
    );
  console.log("[auspex] Confirmed protected branch data is absent from the public route bundle.");
  await normalizeDeploymentPermissions(artifact);
  await checkDeploymentPermissions(artifact);
  await checkAgentBuild(root);
  await localHttp();
  const remote = deploy("preview");
  await verifyCloud(remote.origin);
  await checkRevision(prod, baseline);
  const p = receipt + "." + process.pid;
  await writeFile(
    p,
    JSON.stringify({ ...verified, ...remote, revision, baseline }, null, 2) + "\n",
    { mode: 0o600 },
  );
  await rename(p, receipt);
  console.log("[auspex] Cloud preview validated. Production remains on " + baseline + ".");
}
async function production() {
  const saved = await readJson(receipt);
  assert.equal(saved.revision, revision);
  assert.equal(saved.baseline, baseline);
  const now = await checkedArtifact(false);
  assert.equal(saved.buildId, now.buildId);
  assert.equal(saved.assetSha, now.assetSha);
  assert.equal(new URL(saved.origin).protocol, "https:");
  assert.notEqual(saved.origin, prod);
  assert.ok(saved.deploymentId);
  await checkDeploymentPermissions(artifact);
  await verifyCloud(saved.origin);
  await checkRevision(prod, baseline);
  const promotion = deploy("production");
  await verifyCloud(prod);
  console.log(
    "[auspex] Production " +
      promotion.deploymentId +
      " confirmed on " +
      prod +
      " at " +
      revision +
      ".",
  );
}
const action = process.argv[2];
assert.ok(
  ["check-assets", "preview", "production", "publish"].includes(action),
  "Expected check-assets, preview, production or publish",
);
if (action === "check-assets") {
  console.log("[auspex] Checked " + (await inventory(source)).length + " local private files.");
  if (await exists(serverRoot)) await checkedArtifact(false);
} else {
  assert.equal((await readJson(join(artifact, "project.json"))).Name, "auspex-global");
  assert.ok(
    (await readFile(join(root, "app/api/health/ping/route.ts"), "utf8")).includes(revision),
    "Wrong staged revision",
  );
  for (const name of [".env.local", ".archive-preview", ".local-runtime"])
    assert.ok(!(await exists(join(root, name))), "Unexpected local state in stage: " + name);
  if (action === "preview" || action === "publish") await preview();
  if (action === "production" || action === "publish") await production();
}
