import { mkdir, readFile, writeFile, rename, readdir, open, unlink } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";
export const root = () => resolve(process.cwd(), ".archive-preview/image-pipeline");
export type Item = {
  caseId: string;
  title: string;
  status: "queued" | "running" | "done" | "review" | "error";
  added: number;
  review: number;
  note?: string;
};
export type Job = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: "queued" | "running" | "done" | "paused" | "cancelled";
  items: Item[];
};
export async function read<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export async function atomic(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, path);
}
export async function jobs(): Promise<Job[]> {
  await mkdir(root(), { recursive: true });
  const names = await readdir(root());
  const list = await Promise.all(
    names.filter((n) => /^job-[\w-]+\.json$/.test(n)).map((n) => read<Job>(resolve(root(), n))),
  );
  return list.filter((j): j is Job => !!j).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function saveJob(job: Job) {
  job.updatedAt = new Date().toISOString();
  await atomic(resolve(root(), `job-${job.id}.json`), job);
}
export async function lock(name: string) {
  await mkdir(root(), { recursive: true });
  const path = resolve(root(), name + ".lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const f = await open(path, "wx", 0o600);
      await f.writeFile(String(process.pid));
      await f.close();
      return async () => {
        await unlink(path).catch(() => {});
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(await readFile(path, "utf8"));
      try {
        process.kill(pid, 0);
        throw Error("BUSY");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
        await unlink(path).catch(() => {});
      }
    }
  }
  throw Error("BUSY");
}
export async function enqueue(items: Pick<Item, "caseId" | "title">[]) {
  const release = await lock("enqueue");
  try {
    const active = (await jobs()).find((j) => ["queued", "running", "paused"].includes(j.status));
    if (active) return active;
    const now = new Date().toISOString();
    const job: Job = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      status: "queued",
      items: items.map((i) => ({ ...i, status: "queued", added: 0, review: 0 })),
    };
    await saveJob(job);
    return job;
  } finally {
    await release();
  }
}
export const groups = ["包材", "周边", "产品", "主视觉", "活动机制"] as const;
export type Finding = {
  index: number;
  match: "yes" | "no" | "uncertain";
  confidence: "high" | "medium" | "low";
  group: (typeof groups)[number];
  caption: string;
  reason: string;
  visibleText: string;
};
export function parseFindings(text: string, count: number): Finding[] {
  const value = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  if (!Array.isArray(value.images) || value.images.length !== count) throw Error("MODEL_SCHEMA");
  const seen = new Set();
  return value.images.map((f: Finding) => {
    if (
      !Number.isInteger(f.index) ||
      f.index < 0 ||
      f.index >= count ||
      seen.has(f.index) ||
      !["yes", "no", "uncertain"].includes(f.match) ||
      !["high", "medium", "low"].includes(f.confidence) ||
      !groups.includes(f.group) ||
      [f.caption, f.reason, f.visibleText].some((v) => typeof v !== "string" || v.length > 1500) ||
      !f.caption.trim()
    )
      throw Error("MODEL_SCHEMA");
    seen.add(f.index);
    return f;
  });
}
export function extractImages(body: string, base: string) {
  let scope = body;
  const host = new URL(base).hostname;
  if (host === "socialbeta.com") {
    const start = body.indexOf('<div class="content">');
    let end = -1,
      depth = 0;
    if (start >= 0) {
      for (const token of body.slice(start).matchAll(/<\/?div\b[^>]*>/gi)) {
        depth += token[0].startsWith("</") ? -1 : 1;
        if (depth === 0) {
          end = start + token.index;
          break;
        }
      }
    }
    if (start >= 0 && end > start) scope = body.slice(start, end);
    else if (/<html/i.test(body)) return [];
  } else if (
    ["www.4anet.com", "www.drinknewspaper.com", "drinknewspaper.com"].includes(host) &&
    /<html/i.test(body)
  ) {
    const start =
      host === "www.4anet.com"
        ? body.indexOf('<div id="post-body"')
        : body.search(/<div\b[^>]*class=["'][^"']*\brichContent\b[^"']*["']/i);
    let end = -1,
      depth = 0;
    if (start >= 0) {
      for (const token of body.slice(start).matchAll(/<\/?div\b[^>]*>/gi)) {
        depth += token[0].startsWith("</") ? -1 : 1;
        if (depth === 0) {
          end = start + token.index;
          break;
        }
      }
    }
    if (end < 0) return [];
    scope = body.slice(start, end);
  } else if (/<html/i.test(body)) {
    const article = body.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
    if (article) scope = article[1];
    else {
      const start = body.search(
        /<(?:div|section)[^>]+(?:id|class)=["'][^"']*(?:article-content|article_content|artibody|news_content|news-content|main_content)[^"']*["']/i,
      );
      if (start < 0) return [];
      scope = body.slice(start).split(/(?:相关推荐|相关阅读|责任编辑|相关阅读)/)[0];
    }
  }
  const urls = [...scope.matchAll(/<img\b[^>]*>/gi)].flatMap((m) =>
    [...m[0].matchAll(/(?:\s)(?:src|data-src|data-original|data-url)=["']([^"']+)["']/gi)].map(
      (a) => a[1],
    ),
  );
  urls.push(
    ...[...scope.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]),
  );
  return [
    ...new Set(
      urls
        .filter(
          (u) =>
            /^(?:https?:\/\/|\/|\.\.?\/)/i.test(u) ||
            /^[^?#]+\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(u),
        )
        .map((u) => {
          try {
            return new URL(u.replace(/&amp;/g, "&"), base).href;
          } catch {
            return "";
          }
        }),
    ),
  ]
    .filter(
      (u) =>
        /^https?:/.test(u) && !/(?:avatar|logo|icon|qrcode|qr_code|loading|\.svg(?:\?|$))/i.test(u),
    )
    .slice(0, 16);
}

// An explicit review decision survives changed source URLs and subsequent jobs.
export function reuseFinding(prior: { status: string; sourceUrl: string } | null, pageUrl: string) {
  return (
    !!prior &&
    (["approved", "rejected"].includes(prior.status) ||
      (prior.status === "review" && prior.sourceUrl === pageUrl))
  );
}
