import type { LinleeStore } from "./events-model.ts";
// Public store directories provide the addresses. Points are independently sourced WGS84 observations.
// OSM-derived locations are available under ODbL 1.0; Wikidata coordinates are CC0.
export const additionalStores: LinleeStore[] = [];
export const openCoordinates: Record<
  string,
  Required<Pick<LinleeStore, "position" | "coordinateSourceUrl">>
> = {};
