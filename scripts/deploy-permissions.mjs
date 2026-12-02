import { chmod, lstat, readdir, realpath, unlink } from "node:fs/promises";
import { join, relative, resolve, sep, dirname, basename } from "node:path";

// Cloud workers do not necessarily run as the user who created the ZIP.
// Only deployment artifacts are normalized; .env and local credentials stay private.
export async function normalizeDeploymentPermissions(directory) {
  const root = await realpath(directory);
  async function visit(path) {
    const info = await lstat(path);
    if (info.isSymbolicLink()) {
      const target = await realpath(path);
      const rel = relative(root, target);
      if (rel === ".." || rel.startsWith(`..${sep}`)) {
        // Package-manager command shims are build-only and can point back to the host.
        if (basename(dirname(path)) === ".bin" && path.split(sep).includes("node_modules")) {
          await unlink(path);
          return;
        }
        throw new Error("DEPLOY_SYMLINK_OUTSIDE_ARTIFACT");
      }
      return;
    }
    if (info.isDirectory()) {
      await chmod(path, 0o755);
      for (const name of await readdir(path)) await visit(join(path, name));
    } else if (info.isFile()) {
      const executable = (info.mode & 0o111) !== 0 && !/\.(?:[cm]?[jt]sx?|json)$/.test(path);
      await chmod(path, executable ? 0o755 : 0o644);
    }
  }
  await visit(resolve(root));
}

export async function checkDeploymentPermissions(directory) {
  async function visit(path) {
    const info = await lstat(path);
    if (info.isSymbolicLink()) return;
    if (info.isDirectory()) {
      if ((info.mode & 0o005) !== 0o005) throw new Error("DEPLOY_DIRECTORY_NOT_ACCESSIBLE");
      for (const name of await readdir(path)) await visit(join(path, name));
    } else if (info.isFile() && !(info.mode & 0o004)) {
      throw new Error("DEPLOY_FILE_NOT_READABLE");
    }
  }
  await visit(directory);
}
