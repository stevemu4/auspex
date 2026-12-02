import { archiveStore } from "../lib/archive/store.ts";
import { BlobCaseRepository, safeId } from "../lib/archive/repository.ts";
const ownerId = process.argv[2];
if (!ownerId)
  throw new Error("Usage: node --experimental-strip-types scripts/rebuild-index.mjs OWNER_ID");
console.log(
  "Rebuilt cases:",
  await new BlobCaseRepository(archiveStore(), safeId(ownerId)).rebuild(),
);
