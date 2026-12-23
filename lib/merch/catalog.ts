import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import catalog from "./catalog.json";
import photoData from "./photos.json";
import { merchVisibility, projectMerch, type MerchAccess } from "./scope";
import { previewEnabled } from "../archive/store";
import type { MerchCatalog, MerchPicture } from "../../app/merch/viewer";

const staticCatalog = catalog as MerchCatalog;
const staticPictures: MerchPicture[] = photoData as MerchPicture[];

const production = {
  catalog: staticCatalog,
  pictures: staticPictures,
  images: new Map(staticPictures.map((p) => [p.id, p])),
};
let previewCache:
  | {
      mtime: number;
      catalog: MerchCatalog;
      pictures: MerchPicture[];
      images: Map<string, MerchPicture>;
    }
  | undefined;

function activeData(): {
  catalog: MerchCatalog;
  pictures: MerchPicture[];
  images: Map<string, MerchPicture>;
} {
  if (staticCatalog.rows.length > 0 || !previewEnabled()) {
    return production;
  }
  const dir = join(process.cwd(), ".archive-preview", "merch-demo");
  const catPath = join(dir, "catalog.json");
  const picPath = join(dir, "photos.json");
  if (!existsSync(catPath) || !existsSync(picPath)) {
    return { catalog: staticCatalog, pictures: staticPictures, images: new Map() };
  }
  const mtime = Math.max(statSync(catPath).mtimeMs, statSync(picPath).mtimeMs);
  if (previewCache && previewCache.mtime === mtime) return previewCache;
  const loadedCatalog = JSON.parse(readFileSync(catPath, "utf8")) as MerchCatalog;
  const loadedPictures = JSON.parse(readFileSync(picPath, "utf8")) as MerchPicture[];
  previewCache = {
    mtime,
    catalog: loadedCatalog,
    pictures: loadedPictures,
    images: new Map(loadedPictures.map((p) => [p.id, p])),
  };
  return previewCache;
}

export const activeMerchData = activeData;
export const activeMerchPhotos = () => activeData().pictures;

export const merchFor = (access: MerchAccess) => {
  const { catalog: cat, pictures } = activeData();
  return projectMerch(cat, pictures, access);
};

export function visiblePicture(id: string, access: MerchAccess) {
  const picture = activeData().images.get(id);
  return picture && merchVisibility(access).visible(picture) ? picture : undefined;
}

export function merchAssetPath(id: string, thumb: boolean) {
  const rel = join(thumb ? "thumb" : "full", id + (thumb ? ".jpg" : ".webp"));
  const prod = join(process.cwd(), "merch-assets", rel);
  if (existsSync(prod) || !previewEnabled()) return prod;
  const demo = join(process.cwd(), ".archive-preview", "merch-assets", rel);
  return existsSync(demo) ? demo : prod;
}
