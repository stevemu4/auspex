import { statfs } from "node:fs/promises";
import { isAbsolute } from "node:path";
// The operator must select the actual data mount. Never guess from the app directory.
export async function diskUsage(path?: string, probe: typeof statfs = statfs) {
  if (!path || !isAbsolute(path)) return { state: "unconfigured" as const };
  try {
    const { blocks, bsize, bavail } = await probe(path);
    const total = blocks * bsize,
      available = bavail * bsize;
    if (
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      !Number.isSafeInteger(available) ||
      available < 0 ||
      available > total
    )
      throw Error("INVALID_VOLUME");
    return { state: "measured" as const, total, available };
  } catch {
    return { state: "unavailable" as const };
  }
}
