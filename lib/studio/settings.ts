import { randomUUID } from "node:crypto";
import { checkUrl } from "../archive/safe-fetch.ts";
import type { ObjectStore } from "../archive/repository.ts";

export const settingsKey = "collection-v1/_studio/settings.json";
import { emptyRates, readRates, type StudioRates } from "./pricing.ts";
const defaults = {
  enabled: false,
  revision: "initial",
  key: "",
  baseUrl: "https://api.openai.com/v1",
  sol: "gpt-6.2-sol",
  astra: "gpt-6.2-astra",
  imageModel: "gpt-image-2.5-flare",
};
export type Config = typeof defaults & { rates?: StudioRates };
export const readConfig = async (store: ObjectStore) =>
  (await store.get<Config>(settingsKey)) ?? { ...defaults };
export function adminConfig(c: Config) {
  return {
    enabled: c.enabled,
    revision: c.revision,
    baseUrl: c.baseUrl,
    sol: c.sol,
    astra: c.astra,
    imageModel: c.imageModel,
    hasKey: Boolean(c.key),
    rates: c.rates ?? emptyRates,
  };
}
export function publicConfig(c: Config) {
  return { enabled: c.enabled, revision: c.revision, sol: c.sol, astra: c.astra };
}
export function nextConfig(old: Config, input: Record<string, unknown>): Config {
  if (input.revision !== old.revision) throw Error("VERSION_CONFLICT");
  if (typeof input.baseUrl !== "string" || input.baseUrl.length > 500) throw Error("INVALID_URL");
  const u = checkUrl(input.baseUrl);
  if (u.protocol !== "https:" || u.search || u.hash) throw Error("INVALID_URL");
  const baseUrl = u.href.replace(/\/+$/, "").replace(/\/responses$/, "");
  const { sol, astra, imageModel, enabled, key: incoming } = input;
  const model = (v: unknown): v is string =>
    typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,149}$/.test(v);
  if (
    !model(sol) ||
    !model(astra) ||
    !model(imageModel) ||
    typeof enabled !== "boolean" ||
    typeof incoming !== "string" ||
    incoming.length > 2048 ||
    /[^!-~]/.test(incoming)
  )
    throw Error("INVALID_FIELDS");
  if (old.key && old.baseUrl !== baseUrl && !incoming && !input.clearKey)
    throw Error("STUDIO_NEW_KEY");
  const key = input.clearKey ? "" : incoming || old.key;
  if (enabled && !key) throw Error("STUDIO_NEW_KEY");
  const rates = input.rates === undefined ? old.rates : readRates(input.rates);
  return { enabled, revision: randomUUID(), baseUrl, key, sol, astra, imageModel, rates };
}
