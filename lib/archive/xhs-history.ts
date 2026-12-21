import { createHash } from "node:crypto";
import { statSync, constants, closeSync, fstatSync, openSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const publishedRoot = () => resolve(process.cwd(), "../jobs/xhs/data/recovered-media/published");
const noteId = /^[a-f0-9]{24}$/;
const mediaKey = /^[a-f0-9]{64}\.(webp|jpe?g|png)$/;
const startDay = "2024-01-01";
const pageSize = 20;

type Photo = { position: number; key: string; kind: string; width: number; height: number };
type NoteRow = {
  id: string;
  brand: string;
  title: string;
  body: string;
  day: string;
  published: string | null;
  totalPhotos: number | null;
};

function isPhoto(value: unknown): value is Photo {
  if (!value || typeof value !== "object") return false;
  const photo = value as Partial<Photo>;
  return (
    typeof photo.key === "string" &&
    mediaKey.test(photo.key) &&
    typeof photo.kind === "string" &&
    photo.kind.trim().length > 0 &&
    [photo.position, photo.width, photo.height].every(
      (n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0,
    )
  );
}

let cachedIndex:
  | { signature: string; byNote: Map<string, Photo[]>; keys: Set<string>; available: boolean }
  | undefined;
function mediaIndex(root: string) {
  const byNote = new Map<string, Photo[]>();
  const keys = new Set<string>();
  try {
    const path = join(root, "index.json");
    const stat = statSync(path, { bigint: true });
    const signature = [path, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
    if (cachedIndex?.signature === signature) return cachedIndex;
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (!data.byNote || typeof data.byNote !== "object" || Array.isArray(data.byNote))
      throw Error();
    for (const [id, items] of Object.entries(data.byNote)) {
      if (!noteId.test(id) || !Array.isArray(items)) continue;
      const positions = new Set<number>();
      const photos: Photo[] = [];
      for (const photo of items) {
        if (!isPhoto(photo) || positions.has(photo.position)) continue;
        positions.add(photo.position);
        photos.push(photo);
        keys.add(photo.key);
      }
      byNote.set(
        id,
        photos.sort((left, right) => left.position - right.position),
      );
    }
    cachedIndex = { signature, available: true, byNote, keys };
    return cachedIndex;
  } catch {
    return { available: false, byNote: new Map<string, Photo[]>(), keys: new Set<string>() };
  }
}

export function readApprovedHistoryPhoto(key: string, root = publishedRoot()) {
  if (!mediaKey.test(key) || !mediaIndex(root).keys.has(key)) return null;
  let fd: number | undefined;
  try {
    fd = openSync(
      join(root, "files", key),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    if (!fstatSync(fd).isFile()) return null;
    const bytes = readFileSync(fd);
    if (createHash("sha256").update(bytes).digest("hex") !== key.slice(0, 64)) return null;
    const type = key.endsWith(".webp")
      ? "image/webp"
      : key.endsWith(".png")
        ? "image/png"
        : "image/jpeg";
    return { bytes, type };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readXhsHistory(
  today: string,
  filter: { year?: string; brand?: string; page?: string } = {},
  file = resolve(process.cwd(), "../jobs/xhs/data/xhs.db"),
  root = publishedRoot(),
) {
  const year =
    /^\d{4}$/.test(filter.year || "") && filter.year! >= "2024" && filter.year! <= today.slice(0, 4)
      ? filter.year!
      : "";
  const brand = filter.brand || "";
  const start = year ? year + "-01-01" : startDay;
  const end = year && year < today.slice(0, 4) ? year + "-12-31" : today;
  const index = mediaIndex(root);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=2500; BEGIN");
    const source = `WITH dated AS (
      SELECT note_id AS id, brand, title, coalesce(body, '') AS body, images,
        date(published_at, '+8 hours') AS published,
        coalesce(date(published_at, '+8 hours'), date(first_seen_at, '+8 hours')) AS day
      FROM notes)`;
    const scope = " FROM dated WHERE day BETWEEN ? AND ? AND (? = '' OR brand = ?)";
    const args = [start, end, brand, brand];
    const brands = db
      .prepare(
        source +
          " SELECT DISTINCT brand FROM dated WHERE day BETWEEN ? AND ? AND brand <> '' ORDER BY brand",
      )
      .all(startDay, today)
      .map((row) => String(row.brand));
    const total = Number(db.prepare(source + " SELECT count(*) AS n" + scope).get(...args)?.n);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const requested = Number(filter.page);
    const page = Number.isSafeInteger(requested) && requested >= 1 ? Math.min(pages, requested) : 1;
    const rows = db
      .prepare(
        source +
          ` SELECT id, brand, title, body, day, published,
      CASE WHEN json_valid(images) THEN CASE WHEN json_type(images) = 'array' THEN json_array_length(images) END END AS totalPhotos` +
          scope +
          " ORDER BY day DESC, id DESC LIMIT ? OFFSET ?",
      )
      .all(...args, pageSize, (page - 1) * pageSize) as NoteRow[];
    const notes = rows.map((row) => ({
      ...row,
      url: noteId.test(row.id) ? "https://www.xiaohongshu.com/explore/" + row.id : null,
      photos: structuredClone(index.byNote.get(row.id) || []),
    }));
    return { notes, brands, year, brand, page, pages, total, mediaAvailable: index.available };
  } finally {
    db.close();
  }
}
