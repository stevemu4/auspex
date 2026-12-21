import { existsSync, rmSync, chmodSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { verifyPlanAgent } from "./verify-plan-agent.mjs";
import { checkAgentBuild } from "./agent-build-check.mjs";
import {
  normalizeDeploymentPermissions,
  checkDeploymentPermissions,
} from "./deploy-permissions.mjs";

if (
  process.env.AUSPEX_DATABASE_BACKEND === "company-postgres" ||
  process.env.AUSPEX_ALLOW_ARCHIVED_EDGEONE !== "1"
) {
  throw Error("ARCHIVED_EDGEONE_DEPLOY_DISABLED");
}
const projectRoot = resolve(import.meta.dirname, "..");
const generatedRoutes = resolve(projectRoot, ".edgeone", "routes.json");

// EdgeOne skips route generation when this build artifact already exists.
// Removing only the generated manifest ensures new API and Agent routes are
// included in every deployment while preserving the linked project metadata.
if (existsSync(generatedRoutes)) {
  rmSync(generatedRoutes);
}

const edgeoneCli = resolve(projectRoot, "node_modules/edgeone/edgeone-dist/cli.js");
function runCli(args, mask = 0o022) {
  // Keep secret pulls private, but don't transfer a private umask into ZIP assets.
  const flushReport = `process.umask(${mask});const exit=process.exit;process.exit=(code)=>{if(code)exit(code);else process.exitCode=0};require(process.argv[1]);`;
  const cliEnv = { ...process.env };
  if (args[0] === "build") {
    delete cliEnv.EDGEONE_PAGES_API_TOKEN;
    delete cliEnv.EDGEONE_PAGES_API_REGION;
  }
  const result = spawnSync(process.execPath, ["-e", flushReport, edgeoneCli, "makers", ...args], {
    cwd: projectRoot,
    env: cliEnv,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`EDGEONE_CLI_FAILED: ${args[0]} (${result.status})`);
  return result.stdout;
}
function deploy(env, directory) {
  const output = runCli([
    "deploy",
    directory,
    "--name",
    "auspex-global",
    "--env",
    env,
    "--area",
    "overseas",
    "--json",
  ]);
  const report = output
    .split("\n")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    })
    .findLast((entry) => entry.status === "success" && entry.deploymentId && entry.url);
  if (!report) throw new Error("EDGEONE_DEPLOY_REPORT_MISSING");
  console.log(`[auspex] ${env} deployment ${report.deploymentId} uploaded`);
  return report.url;
}

const envFile = resolve(projectRoot, ".env");
if (!existsSync(envFile)) writeFileSync(envFile, "", { mode: 0o600 });
chmodSync(envFile, 0o600);
runCli(["env", "pull", "--file", envFile], 0o077);
console.log("[auspex] Building deployment artifacts");
runCli(["build", "--mode", "prod"]);
const artifact = resolve(projectRoot, ".edgeone");
rmSync(resolve(artifact, ".cache"), { recursive: true, force: true });
await normalizeDeploymentPermissions(artifact);
await checkDeploymentPermissions(artifact);
await checkAgentBuild(projectRoot);
const previewUrl = deploy("preview", artifact);
// An upload can succeed while the cloud worker cannot read its startup files.
await verifyPlanAgent(previewUrl);
await checkDeploymentPermissions(artifact);
deploy("production", artifact);
await verifyPlanAgent();
