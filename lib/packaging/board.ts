import type { ObjectStore } from "../archive/repository.ts";
export type Sheet = {
  name: string;
  ids: string[];
  notes: Record<string, string>;
  photos: Record<string, string>;
};
export function emptyBoard(): Sheet {
  return { name: "新茶饮包材灵感板", ids: [], notes: {}, photos: {} };
}
function clean(x: Sheet) {
  if (
    !x ||
    !Array.isArray(x.ids) ||
    x.ids.length > 500 ||
    typeof x.name !== "string" ||
    x.name.length > 128 ||
    !x.notes ||
    !x.photos
  )
    throw Error("INVALID_FIELDS");
  const ids = [...new Set(x.ids)];
  for (const id of ids)
    if (typeof id !== "string" || !id || id.length > 256 || id in Object.prototype)
      throw Error("INVALID_FIELDS");
  function fields(values: Record<string, string>, max: number) {
    return Object.fromEntries(
      ids
        .filter((id) => Object.hasOwn(values, id))
        .map((id) => {
          if (typeof values[id] !== "string" || values[id].length > max)
            throw Error("INVALID_FIELDS");
          return [id, values[id]];
        }),
    );
  }
  return { name: x.name, ids, notes: fields(x.notes, 3000), photos: fields(x.photos, 256) };
}
export function visibleBoard(x: Sheet, visible: Set<string>) {
  return clean({ ...x, ids: x.ids.filter((id) => visible.has(id)) });
}
function mergeValue<T>(old: T, next: T, current: T) {
  if (old === next) return current;
  if (old !== current && next !== current) throw Error("VERSION_CONFLICT");
  return next;
}
export function mergeBoard(current: Sheet, base: Sheet, desired: Sheet, visible: Set<string>) {
  const a = clean(base),
    b = clean(desired),
    out = clean(current);
  out.name = mergeValue(a.name, b.name, current.name);
  for (const id of new Set([...a.ids, ...b.ids])) {
    if (!visible.has(id)) throw Error("FORBIDDEN");
    const had = a.ids.includes(id),
      has = b.ids.includes(id),
      exists = out.ids.includes(id);
    const changed = a.notes[id] !== b.notes[id] || a.photos[id] !== b.photos[id];
    if (had && has && !exists && changed) throw Error("VERSION_CONFLICT");
    if (had && !has && exists && (out.notes[id] !== a.notes[id] || out.photos[id] !== a.photos[id]))
      throw Error("VERSION_CONFLICT");
    if (has && !had && !exists) out.ids.push(id);
    if (!has) out.ids = out.ids.filter((k) => k !== id);
    else
      for (const field of ["notes", "photos"] as const) {
        const v = mergeValue(a[field][id], b[field][id], out[field][id]);
        if (v !== undefined) out[field][id] = v;
        else delete out[field][id];
      }
  }
  return clean(out);
}
type Version = { version: number; sheet: Sheet };
export async function accountBoard(
  store: ObjectStore,
  prefix: string,
  visible: Set<string>,
  delta?: { base: Sheet; desired: Sheet },
) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const last = store.latest
      ? await store.latest<Version>(prefix)
      : await (async () => {
          const k = (await store.list(prefix)).sort().at(-1);
          return k ? store.get<Version>(k) : null;
        })();
    const version = (last?.version || 0) + 1;
    const sheet = last?.sheet || emptyBoard();
    if (!delta) return { sheet: visibleBoard(sheet, visible), fresh: !last };
    const next = mergeBoard(sheet, delta.base, delta.desired, visible);
    const key = prefix + String(version).padStart(12, "0") + ".json";
    try {
      await store.put(key, { version, sheet: next }, true);
      return { sheet: visibleBoard(next, visible), fresh: false };
    } catch (e) {
      if (!(await store.get(key))) throw e;
    }
  }
  throw Error("VERSION_CONFLICT");
}
