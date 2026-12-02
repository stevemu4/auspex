import type { ObjectStore } from "../archive/repository.ts";
export type Profile = { nickname: string; avatar: string; version: number };
const prefix = (id: string) => `collection-v1/_account-profiles/${id}/`;
export async function loadProfile(store: ObjectStore, id: string): Promise<Profile> {
  const path = prefix(id);
  const key = store.latest ? null : (await store.list(path)).sort().at(-1);
  const data = store.latest
    ? await store.latest<Profile>(path)
    : key
      ? await store.get<Profile>(key)
      : null;
  return data ?? { nickname: "", avatar: "", version: 0 };
}
export async function saveProfile(store: ObjectStore, id: string, data: Record<string, unknown>) {
  const { nickname, avatar, version } = data;
  if (
    typeof nickname !== "string" ||
    nickname.trim().length > 32 ||
    typeof avatar !== "string" ||
    avatar.length > 29000 ||
    (avatar !== "" && !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(avatar))
  )
    throw Error("INVALID_FIELDS");
  const current = await loadProfile(store, id);
  if (version !== current.version) throw Error("VERSION_CONFLICT");
  const next = { nickname: nickname.trim(), avatar, version: current.version + 1 };
  const path = prefix(id) + String(next.version).padStart(10, "0") + ".json";
  try {
    await store.put(path, next, true);
  } catch (e) {
    if (await store.get(path)) throw Error("VERSION_CONFLICT");
    throw e;
  }
  return next;
}
