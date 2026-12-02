import { cityReference } from "./national-city-views.ts";
import { cityKey, type LinleeStore, type StorePosition } from "./events-model.ts";
export const cityKeyForMap = cityKey;
export const mapPosition = (store: LinleeStore): StorePosition | null => store.position ?? null;
export const storePage = (store: LinleeStore) => store.sourceUrl;
export const coordinatePage = (store: LinleeStore) => store.coordinateSourceUrl ?? null;

// A city reference places address-only records in their city without inventing store coordinates.
export const cityView: Record<string, [number, number]> = Object.fromEntries(
  Object.entries(cityReference).map(([name, [lat, lng]]) => [name, [lat, lng]]),
);
export function cityViewSource(city: string) {
  const point = Object.hasOwn(cityReference, city) ? cityReference[city] : undefined;
  return point
    ? { title: "GeoNames · " + city, url: "https://www.geonames.org/" + point[2] + "/" }
    : null;
}

// A normal external link to Amap's public search page, just like its city directories.
const amapCityCodes = new Map([
  ["深圳", "440300"],
  ["广州", "440100"],
  ["上海", "310000"],
  ["北京", "110000"],
  ["南京", "320100"],
  ["兰州", "620100"],
  ["香港", "810000"],
]);
export function directAmapPlace(store?: LinleeStore) {
  return (
    store &&
    [store.sourceUrl, ...(store.sources ?? []).map((source) => source.url)].find((url) =>
      /^https:\/\/(?:[a-z0-9-]+\.)?(?:amap|gaode)\.com\/(?:ssr\/)?place\/[A-Z0-9]+$/i.test(url),
    )
  );
}
export function publicAmapLink(city: string, store?: LinleeStore) {
  const exact = directAmapPlace(store);
  if (exact) return exact;
  const code = amapCityCodes.get(city);
  const words = [code ? "" : city, "林里手打柠檬茶", store?.name, store?.landmarkHint].filter(
    Boolean,
  );
  const url = new URL("https://www.amap.com/ssr/search");
  url.searchParams.set("query", words.join(" "));
  url.searchParams.set("query_type", "TQUERY");
  if (code) url.searchParams.set("city", code);
  return url.href;
}
