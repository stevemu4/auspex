import { checkUrl } from "../../../lib/archive/safe-fetch.ts";
import { fetchPublicAsset } from "../../../lib/image-pipeline/public-asset.ts";
type PageReader = (url: string) => Promise<string>;
const publicPage: PageReader = async (url) => {
  const result = await fetchPublicAsset(url, false, false, { timeoutMs: 8000, maxBytes: 500000 });
  return result.bytes.toString("utf8");
};
import { recordTavilyUsage } from "../../../shared/provider-metering.ts";

export type SearchSourceCategory = "wechat" | "xiaohongshu" | "web";

export type PublicSearchSource = {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  category: SearchSourceCategory;
  query: string;
};

export type SearchProviderName = "tavily" | "duckduckgo";

export type SearchRun = {
  sources: PublicSearchSource[];
  provider: SearchProviderName;
  warnings: string[];
};

type ResearchQuery = {
  query: string;
  category: SearchSourceCategory;
  includeDomains?: string[];
  maxResults: number;
};

type TavilyResult = {
  title?: unknown;
  url?: unknown;
  content?: unknown;
  published_date?: unknown;
};

const TAVILY_ENDPOINT = "https://api.tavily.com/search";
const SEARCH_TIMEOUT_MS = 18_000;

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function configuredSearchKey() {
  return (
    process.env.RBB_SEARCH_KEY?.trim() ||
    process.env.TAVILY_API_KEY?.trim() ||
    process.env.SEARCH_API_KEY?.trim() ||
    ""
  );
}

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
      includeDomains: ["mp.weixin.qq.com"],
      maxResults: 6,
    },
    {
      query: `${identity} 小红书 笔记 种草 评价`,
      category: "xiaohongshu",
      includeDomains: ["xiaohongshu.com"],
      maxResults: 6,
    },
  ];
}

function plainText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

async function searchTavily(search: ResearchQuery, apiKey: string, fetchImpl: typeof fetch) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(TAVILY_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(process.env.TAVILY_PROJECT?.trim()
            ? { "X-Project-ID": process.env.TAVILY_PROJECT.trim() }
            : {}),
        },
        body: JSON.stringify({
          query: search.query,
          topic: "general",
          search_depth: "basic",
          max_results: search.maxResults,
          include_answer: false,
          include_raw_content: false,
          include_usage: true,
          ...(search.includeDomains ? { include_domains: search.includeDomains } : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Tavily HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        results?: unknown;
        usage?: { credits?: unknown };
      };
      const credits = Number(data.usage?.credits);
      const results = Array.isArray(data.results) ? (data.results as TavilyResult[]) : [];
      return {
        credits: Number.isFinite(credits) && credits >= 0 ? credits : 1,
        sources: results
          .map((item): PublicSearchSource | null => {
            const url = normalizePublicUrl(item.url);
            const title = plainText(item.title, 180);
            if (!url || !title) return null;
            const publishedAt = plainText(item.published_date, 80);
            return {
              title,
              url,
              snippet: plainText(item.content, 1000),
              ...(publishedAt ? { publishedAt } : {}),
              category: classifySourceUrl(url),
              query: search.query,
            };
          })
          .filter((item): item is PublicSearchSource => item !== null),
      };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await wait(attempt * 500);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Tavily search failed");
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

function resolveDuckDuckGoUrl(value: string) {
  try {
    const parsed = new URL(decodeEntities(value), "https://html.duckduckgo.com");
    if (parsed.hostname.endsWith("duckduckgo.com") && parsed.pathname.startsWith("/l/")) {
      const destination = parsed.searchParams.get("uddg");
      if (destination) return normalizePublicUrl(destination);
    }
    return normalizePublicUrl(parsed.toString());
  } catch {
    return "";
  }
}

function parseDuckDuckGoResults(html: string, query: string) {
  const results: PublicSearchSource[] = [];
  const blocks = html.split(/class="result(?:\s|")/i).slice(1);
  for (const block of blocks) {
    const link = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const snippet = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/i);
    const url = resolveDuckDuckGoUrl(link[1]);
    const title = stripHtml(link[2]).slice(0, 180);
    if (!url || !title) continue;
    results.push({
      title,
      url,
      snippet: stripHtml(snippet?.[1] || "").slice(0, 600),
      category: classifySourceUrl(url),
      query,
    });
    if (results.length >= 8) break;
  }
  return results;
}

async function searchDuckDuckGo(query: string, fetchImpl: typeof fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const body = new URLSearchParams({ q: query, kl: "cn-zh" });
    const response = await fetchImpl("https://html.duckduckgo.com/html/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "AUSPEX/1.0 (+public marketing research)",
      },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`DuckDuckGo HTTP ${response.status}`);
    return parseDuckDuckGoResults(await response.text(), query);
  } finally {
    clearTimeout(timeout);
  }
}

function dedupeSources(sources: PublicSearchSource[]) {
  return Array.from(new Map(sources.map((source) => [source.url, source])).values()).slice(0, 18);
}

function safeErrorLabel(error: unknown) {
  if (error instanceof Error && error.name === "AbortError") return "请求超时";
  if (error instanceof Error && /^Tavily HTTP \d{3}$/.test(error.message)) {
    return error.message;
  }
  return "请求失败";
}

export async function collectPublicResearch({
  brand,
  project,
  fetchImpl = fetch,
  readPage = publicPage,
}: {
  brand: string;
  project: string;
  fetchImpl?: typeof fetch;
  readPage?: PageReader;
}): Promise<SearchRun> {
  const searches = buildResearchQueries(brand, project);
  const apiKey = configuredSearchKey();
  const warnings: string[] = [];

  if (apiKey) {
    const batches = await Promise.all(
      searches.map(async (search) => {
        try {
          return await searchTavily(search, apiKey, fetchImpl);
        } catch (error) {
          warnings.push(`${search.category}：${safeErrorLabel(error)}`);
          console.error(
            `[research] Tavily ${search.category} search failed: ${safeErrorLabel(error)}`,
          );
          return { sources: [], credits: 0 };
        }
      }),
    );
    const successfulCredits = batches.reduce((total, batch) => total + batch.credits, 0);
    if (successfulCredits > 0) {
      await recordTavilyUsage(successfulCredits).catch(() => undefined);
    }
    const sources = dedupeSources(batches.flatMap((batch) => batch.sources));
    if (sources.length) {
      return {
        sources: await enrichTemporalSources(sources, readPage),
        provider: "tavily",
        warnings,
      };
    }
    warnings.push("Tavily 未返回可用结果，已尝试公开搜索降级");
  } else {
    warnings.push("Tavily 未配置，已使用公开搜索降级");
  }

  try {
    const fallback = await searchDuckDuckGo(searches[0].query, fetchImpl);
    return {
      sources: await enrichTemporalSources(dedupeSources(fallback), readPage),
      provider: "duckduckgo",
      warnings,
    };
  } catch (error) {
    console.error(`[research] DuckDuckGo fallback failed: ${safeErrorLabel(error)}`);
    warnings.push(`公开搜索降级：${safeErrorLabel(error)}`);
    return { sources: [], provider: "duckduckgo", warnings };
  }
}
