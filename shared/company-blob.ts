import { companyDb } from "./company-postgres.ts";
type ReadOptions = { type?: string; consistency?: string };
type WriteOptions = { onlyIfNew?: boolean; contentType?: string; cacheControl?: string };
type ListOptions = { prefix?: string; consistency?: string };
export function getStore(name: string) {
  if (name !== "auspex-data") throw Error("UNKNOWN_COMPANY_STORE");
  async function set(
    key: string,
    value: ArrayBuffer | Uint8Array | string | Blob,
    options: WriteOptions = {},
  ) {
    const bytes =
      typeof value === "string"
        ? Buffer.from(value)
        : value instanceof Blob
          ? Buffer.from(await value.arrayBuffer())
          : Buffer.from(new Uint8Array(value as ArrayBuffer));
    const cols = [key, bytes, options.contentType ?? "application/octet-stream"];
    try {
      await companyDb().unsafe(
        "INSERT INTO company_blob(object_key,body,content_type) VALUES($1,$2::bytea,$3)" +
          (options.onlyIfNew
            ? ""
            : " ON CONFLICT(object_key) DO UPDATE SET body=EXCLUDED.body,content_type=EXCLUDED.content_type"),
        cols,
      );
    } catch (e) {
      if ((e as { code?: string }).code === "23505")
        throw Object.assign(Error("PRECONDITION_FAILED"), { code: "PRECONDITION_FAILED" });
      throw e;
    }
  }
  return {
    set,
    setJSON: (key: string, value: unknown, options?: WriteOptions) =>
      set(key, JSON.stringify(value), { ...options, contentType: "application/json" }),
    async get(key: string, options: ReadOptions = {}) {
      const [row] = await companyDb().unsafe(
        "SELECT body,content_type FROM company_blob WHERE object_key=$1",
        [key],
      );
      if (!row) return null;
      const b = Buffer.from(row.body);
      if (options.type === "arrayBuffer") return Uint8Array.from(b).buffer;
      if (options.type === "json") return JSON.parse(b.toString("utf8"));
      return b.toString("utf8");
    },
    async list(options: ListOptions = {}) {
      const rows = await companyDb().unsafe(
        'SELECT object_key AS key FROM company_blob WHERE starts_with(object_key,$1) ORDER BY object_key COLLATE "C"',
        [options.prefix ?? ""],
      );
      return { blobs: rows.map((r) => ({ key: String(r.key) })) };
    },
    async contentUsage() {
      const [row] = await companyDb().unsafe(
        "SELECT count(*) AS objects, coalesce(sum(octet_length(body)),0) AS bytes FROM company_blob",
      );
      return { objectCount: Number(row.objects), usedBytes: Number(row.bytes) };
    },
    async getMetadata(key: string, _options?: ReadOptions) {
      const [row] = await companyDb().unsafe(
        "SELECT octet_length(body) AS size, content_type FROM company_blob WHERE object_key=$1",
        [key],
      );
      return row
        ? {
            headers: {
              "content-length": String(row.size),
              "content-type": String(row.content_type),
            },
          }
        : null;
    },
    async delete(key: string) {
      await companyDb().unsafe("DELETE FROM company_blob WHERE object_key=$1", [key]);
    },
  };
}
