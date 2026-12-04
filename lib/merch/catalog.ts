import catalog from "./catalog.json";
import photoData from "./photos.json";
import { merchVisibility, projectMerch, type MerchAccess } from "./scope";
import type { MerchPicture } from "../../app/merch/viewer";

const pictures: MerchPicture[] = photoData;
const images = new Map(pictures.map((p) => [p.id, p]));
export const merchFor = (access: MerchAccess) => projectMerch(catalog, pictures, access);
export function visiblePicture(id: string, access: MerchAccess) {
  const picture = images.get(id);
  return picture && merchVisibility(access).visible(picture) ? picture : undefined;
}
