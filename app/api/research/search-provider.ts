import { planModel } from "../../../shared/plan-config.ts";
import { fetchMeteredJson, type ProviderLedgerStore } from "../../../shared/provider-metering.ts";
import { checkUrl } from "../../../lib/archive/safe-fetch.ts";
import { fetchPublicAsset } from "../../../lib/image-pipeline/public-asset.ts";
type PageReader = (url: string) => Promise<string>;
const publicPage: PageReader = async (url) => {
  const result = await fetchPublicAsset(url, false, false, { timeoutMs: 8000, maxBytes: 500000 });
  return result.bytes.toString("utf8");
};

export type SearchSourceCategory = "wechat" | "xiaohongshu" | "web";

export type PublicSearchSource = {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  category: SearchSourceCategory;
  query: string;
};

export type SearchProviderName = "deepseek";

export type SearchRun = {
  sources: PublicSearchSource[];
  provider: SearchProviderName;
  warnings: string[];
};

type ResearchQuery = {
  query: string;
  category: SearchSourceCategory;
  domain?: string;
  maxResults: number;
};

export function normalizePublicUrl(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const parsed = checkUrl(value.trim());
    if (parsed.protocol !== "https:") {
      return "";
    }
    parsed.username = "";
    parsed.password = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function classifySourceUrl(value: string): SearchSourceCategory {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    if (hostname === "mp.weixin.qq.com") return "wechat";
    if (hostname === "xiaohongshu.com" || hostname.endsWith(".xiaohongshu.com")) {
      return "xiaohongshu";
    }
  } catch {
    // Invalid URLs are removed before classification.
  }
  return "web";
}

export function buildResearchQueries(brand: string, project: string): ResearchQuery[] {
  const identity = `"${brand}" "${project}"`;
  return [
    {
      query: `${identity} 官宣 上线 产品 玩法 门店 传播 消费者反馈`,
      category: "web",
      maxResults: 8,
    },
    {
      query: `${identity} 微信公众号 官宣 活动`,
      category: "wechat",
      domain: "mp.weixin.qq.com",
      maxResults: 6,
    },
    {
      query: `${identity} 小红书 笔记 种草 评价`,
      category: "xiaohongshu",
      domain: "xiaohongshu.com",
      maxResults: 6,
    },
  ];
}

function plainText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function decodeEntities(value: string) {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (_, entity: string) => {
    if (entity.startsWith("#x")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return named[entity.toLowerCase()] || "";
  });
}

function stripHtml(value: string) {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function metaAttribute(tag: string, name: string) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match?.[1]?.trim() || "";
}

export function extractPageTemporalMetadata(raw: string) {
  const metaTags = raw.match(/<meta\b[^>]*>/gi) || [];
  let publishedAt = "";
  for (const tag of metaTags) {
    const key = (
      metaAttribute(tag, "property") ||
      metaAttribute(tag, "name") ||
      metaAttribute(tag, "itemprop")
    ).toLowerCase();
    if (
      [
        "article:published_time",
        "og:published_time",
        "publishdate",
        "pubdate",
        "datepublished",
        "date",
      ].includes(key)
    ) {
      publishedAt = metaAttribute(tag, "content");
      if (publishedAt) break;
    }
  }
  if (!publishedAt) {
    const timeTag = raw.match(/<time\b[^>]*datetime\s*=\s*["']([^"']+)["'][^>]*>/i);
    publishedAt =
      timeTag?.[1]?.trim() ||
      raw
        .match(
          /(?:Published Time|发布时间|发布于)\s*[:：]?\s*((?:20\d{2})[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?(?:[T\s][\d:+-]+)?)/i,
        )?.[1]
        ?.trim() ||
      "";
  }

  const cleanText = stripHtml(
    raw.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " "),
  ).slice(0, 120_000);
  const sentences = cleanText.split(/(?<=[。！？.!?])\s*/);
  const excerpt =
    sentences.find(
      (sentence) => /\b20\d{2}\b/.test(sentence) && /世界杯|world\s*cup/i.test(sentence),
    ) ||
    sentences.find(
      (sentence) =>
        /\b20\d{2}\b/.test(sentence) &&
        /活动|项目|官宣|上线|发布|新品|回归|本届|今年/i.test(sentence),
    ) ||
    "";

  return {
    publishedAt: plainText(publishedAt, 80),
    excerpt: plainText(excerpt, 700),
  };
}

function containsExplicitEventYear(value: string) {
  return (
    /\b20\d{2}\b.{0,28}(?:世界杯|world\s*cup|活动|项目|官宣|上线|发布|新品|回归)/i.test(value) ||
    /(?:世界杯|world\s*cup|活动|项目|官宣|上线|发布|新品|回归).{0,28}\b20\d{2}\b/i.test(value)
  );
}

async function fetchTemporalPage(url: string, readPage: PageReader) {
  try {
    return await readPage(url);
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_URL") throw error;
    return "";
  }
}

async function enrichTemporalSource(source: PublicSearchSource, readPage: PageReader) {
  if (
    source.category !== "web" ||
    (source.publishedAt && containsExplicitEventYear(source.snippet))
  ) {
    return source;
  }

  let raw = await fetchTemporalPage(source.url, readPage);
  let metadata = raw ? extractPageTemporalMetadata(raw) : { publishedAt: "", excerpt: "" };
  if (!metadata.publishedAt || !containsExplicitEventYear(metadata.excerpt)) {
    const readerUrl = `https://r.jina.ai/${source.url}`;
    raw = await fetchTemporalPage(readerUrl, readPage);
    if (raw) {
      const readerMetadata = extractPageTemporalMetadata(raw);
      metadata = {
        publishedAt: metadata.publishedAt || readerMetadata.publishedAt,
        excerpt: containsExplicitEventYear(metadata.excerpt)
          ? metadata.excerpt
          : readerMetadata.excerpt,
      };
    }
  }

  return {
    ...source,
    ...(source.publishedAt || !metadata.publishedAt ? {} : { publishedAt: metadata.publishedAt }),
    snippet:
      metadata.excerpt && !source.snippet.includes(metadata.excerpt)
        ? plainText(
            `${source.snippet}${source.snippet ? " " : ""}来源正文摘录：${metadata.excerpt}`,
            1600,
          )
        : source.snippet,
  };
}

async function enrichTemporalSources(sources: PublicSearchSource[], readPage: PageReader) {
  const webIndexes = sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => source.category === "web")
    .slice(0, 5);
  const enriched = await Promise.all(
    webIndexes.map(({ source }) => enrichTemporalSource(source, readPage).catch(() => source)),
  );
  const replacements = new Map(
    webIndexes.map(({ index }, itemIndex) => [index, enriched[itemIndex]]),
  );
  return sources.map((source, index) => replacements.get(index) || source);
}

export async function searchResearchWeb(
  query: string,
  count: number,
  accountId: string,
  store?: ProviderLedgerStore,
  transport?: typeof fetch,
) {
  const key = process.env.RBB_KEY?.trim();
  const origin = new URL(process.env.RBB_UPSTREAM || "https://api.deepseek.com").origin;
  if (!key || origin !== "https://api.deepseek.com") throw Error("MODEL_NOT_CONFIGURED");
  const endpoint = "/v1/tools/search";
  const response = await fetchMeteredJson(
    origin + endpoint,
    {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, count, need_content: true }),
      signal: AbortSignal.timeout(30_000),
    },
    {
      provider: "deepseek",
      endpoint,
      model: planModel(process.env),
      startedAt: Date.now(),
      requestKey: `research:${crypto.randomUUID()}`,
      attribution: { kind: "account", accountId, operation: "research" },
    },
    store,
    transport,
  );
  if (!response.ok) throw Error(`DeepSeek HTTP ${response.status}`);
  if (!Array.isArray(response.data.results)) throw Error("MODEL_RESPONSE_INCOMPATIBLE");
  return response.data.results as unknown[];
}

function dedupeSources(sources: PublicSearchSource[]) {
  return Array.from(new Map(sources.map((source) => [source.url, source])).values()).slice(0, 18);
}

export async function collectPublicResearch({
  brand,
  project,
  searchWeb,
  readPage = publicPage,
}: {
  brand: string;
  project: string;
  searchWeb: (query: string, count: number) => Promise<unknown[]>;
  readPage?: PageReader;
}): Promise<SearchRun> {
  const searches = buildResearchQueries(brand, project);
  const sources: PublicSearchSource[] = [];
  const warnings: string[] = [];
  for (const search of searches) {
    const query = search.domain ? `${search.query} site:${search.domain}` : search.query;
    try {
      const results = await searchWeb(query, search.maxResults);
      for (const item of results.slice(0, search.maxResults)) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const url = normalizePublicUrl(row.url);
        const title = plainText(row.title, 180);
        if (!url || !title) continue;
        const category = classifySourceUrl(url);
        if (search.domain && category !== search.category) continue;
        const publishedAt = plainText(row.date || row.published_at, 80);
        sources.push({
          title,
          url,
          category,
          query,
          snippet: plainText(row.content || row.snippet, 1000),
          ...(publishedAt ? { publishedAt } : {}),
        });
      }
    } catch (error) {
      // A budget or ledger failure stops all further paid calls.
      if (!(error instanceof Error) || !/^DeepSeek HTTP 5\d{2}$/.test(error.message)) throw error;
      warnings.push(`${search.category}：${error.message}`);
    }
  }
  return {
    sources: await enrichTemporalSources(dedupeSources(sources), readPage),
    provider: "deepseek",
    warnings,
  };
}
