import type { LinleeStore } from "./events-model.ts";

// Reviewed public records. Sources and coordinate precision are preserved per branch.
const cityDirectory: Record<string, LinleeStore[]> = {};

export const nationalDirectory: LinleeStore[] = Object.values(cityDirectory).flat();
