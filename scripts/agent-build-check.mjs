import { cp, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

// Run the real packaged entry point outside the repository, so undeclared
// dependencies cannot accidentally resolve from the developer's node_modules.
export async function checkAgentBuild(cwd) {
  const isolated = await mkdtemp(join(tmpdir(), "auspex-agent-check-"));
  try {
    await cp(join(cwd, ".edgeone/agent-node"), join(isolated, "agent"), { recursive: true });
    await cp(new URL("./agent-build-worker.mjs", import.meta.url), join(isolated, "check.mjs"));
    const result = spawnSync(process.execPath, [join(isolated, "check.mjs")], {
      cwd: isolated,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "test",
        EDGEONE_AGENT_LOCAL_IN_MEMORY_STORE: "1",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:9",
      },
      encoding: "utf8",
      timeout: 20_000,
    });
    if (result.status !== 0 || !result.stdout.includes('"agentStartup":"ok"')) {
      const dependency = result.stderr.match(/Cannot find package '([^']+)'/)?.[1];
      throw new Error(
        dependency
          ? `AGENT_BUILD_MISSING_DEPENDENCY: ${dependency}`
          : `AGENT_BUILD_STARTUP_FAILED: ${result.error?.code || result.status}`,
      );
    }
    console.log("[auspex] Isolated Agent startup and unauthenticated HTTP 401 check passed");
  } finally {
    await rm(isolated, { recursive: true, force: true });
  }
}
