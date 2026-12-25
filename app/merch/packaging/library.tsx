"use client";

import { visibleBoard, type Sheet } from "../../../lib/packaging/board";
import { readReply, connectionMessage } from "../../archive-ui/archive-api";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Upload,
  Sparkles,
  Bookmark,
  Columns2,
  LayoutGrid,
  GalleryHorizontalEnd,
  FolderKanban,
  BarChart3,
  X,
  ArrowUpRight,
  Download,
  Copy,
  Check,
  SlidersHorizontal,
  Image as ImageIcon,
} from "lucide-react";
import {
  buildMoodboardBrief,
  pinPhoto,
  extractCraftTaxonomy,
  families,
  family,
  formatPackagingDate,
  imagePath,
  mergeRows,
  packagingProfile,
  ranked,
  type Entry,
  type Hit,
} from "../../../lib/packaging/library";
import { COLOR_SWATCHES, dominantColors, matchesColorSwatch } from "../../../lib/packaging/color";
import s from "./library.module.css";

type ViewMode = "gallery" | "compact" | "projects" | "trends";
const prefix = "auspex-packaging-board-v2:";

function loadMoodboard(key: string): {
  name: string;
  ids: string[];
  notes: Record<string, string>;
  photos: Record<string, string>;
} {
  if (!key || typeof window === "undefined")
    return { name: "新茶饮包材灵感板", ids: [], notes: {}, photos: {} };
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { name: "新茶饮包材灵感板", ids: [], notes: {}, photos: {} };
    const parsed = JSON.parse(raw);
    return {
      name:
        typeof parsed.name === "string" && parsed.name.trim() ? parsed.name : "新茶饮包材灵感板",
      ids: Array.isArray(parsed.ids)
        ? parsed.ids.filter((x: unknown) => typeof x === "string")
        : [],
      photos: parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {},
      notes: parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {},
    };
  } catch {
    return { name: "新茶饮包材灵感板", ids: [], notes: {}, photos: {} };
  }
}

export default function PackagingLibrary({
  initial,
  through,
  scope,
}: {
  scope: string;
  initial: Entry[];
  through?: string;
}) {
  const storageKey = prefix + scope;
  const params = useSearchParams();

  const [extra, setExtra] = useState<Entry[]>([]);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [syncWarning, setSyncWarning] = useState("");
  const [syncState, setSyncState] = useState<"loading" | "ready" | "failed">("loading");
  const [retry, setRetry] = useState(0);
  const [facets, showFacets] = useState(false);
  const [year, setYear] = useState(params.get("year") || "");
  const [project, setProject] = useState(params.get("project") || "");
  const [itemFilter, setItemFilter] = useState(params.get("item") || "");
  const [pageSize, showMore] = useState(24);

  // URL-synced filters
  const [queryInput, setQueryInput] = useState(params.get("q") || "");
  const [activeQuery, setActiveQuery] = useState(params.get("q") || "");
  const [formFilter, setFormFilter] = useState(params.get("form") || "全部");
  const [brandFilter, setBrandFilter] = useState(params.get("brand") || "");
  const [styleFilter, setStyleFilter] = useState(params.get("style") || "");
  const [craftFilter, setCraftFilter] = useState(params.get("craft") || "");
  const [colorFilter, setColorFilter] = useState(params.get("color") || "");
  const [photoFilter, setPhotoFilter] = useState(params.get("photo") || "all");
  const [sortBy, setSortBy] = useState(params.get("sort") || "");
  const [viewMode, setViewMode] = useState<ViewMode>(
    ["gallery", "compact", "projects", "trends"].includes(params.get("view") || "")
      ? (params.get("view") as ViewMode)
      : "gallery",
  );

  // Visual search state
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searchModeLabel, setSearchModeLabel] = useState("");
  const [similarSource, setSimilarSource] = useState<{
    label: string;
    thumbUrl: string;
    photoId?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Compare wall (up to 6 items!) & Detail modal & Moodboard drawer
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparedPhotos, setComparedPhotos] = useState<Record<string, string>>({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);
  const [moodboard, setMoodboard] = useState(() => loadMoodboard(""));
  const [moodOpen, setMoodOpen] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMoodOpen(false);
        setCompareOpen(false);
        setDetailId(null);
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/merch/packaging", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) {
          if ([401, 403].includes(r.status)) {
            try {
              localStorage.removeItem(storageKey);
            } catch {}
            window.location.replace("/");
          }
          throw Error();
        }
        const data = await r.json();
        if (controller.signal.aborted) return;
        if (
          !Array.isArray(data.rows) ||
          !Array.isArray(data.ids) ||
          !Number.isInteger(data.missing)
        )
          throw Error();
        setExtra(data.rows);
        setVisibleIds(data.ids);
        setSyncState(data.missing ? "failed" : "ready");
        setSyncWarning(data.missing ? `另有 ${data.missing} 份案卷未核对，结果不完整。` : "");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSyncState("failed");
          setSyncWarning("同步失败，仅显示已加载记录，结果可能不完整。");
        }
      });
    return () => controller.abort();
  }, [retry, storageKey]);
  const [saved, mark] = useState<Sheet>();
  const [saving, sending] = useState(false);
  const [storageError, storageFailed] = useState("");
  const [refresh, checkAgain] = useState(0);
  const dirty = !!saved && saved !== moodboard;
  const boardUrl = "/api/merch/packaging/board";
  useEffect(() => {
    if (syncState !== "ready" || dirty || saving) return;
    const ctrl = new AbortController();
    const refreshOnFocus = () => checkAgain((n) => n + 1);
    window.addEventListener("focus", refreshOnFocus);
    void fetch(boardUrl, { cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        if ([401, 403].includes(res.status)) {
          window.location.replace("/");
          return;
        }
        const { sheet, fresh } = await readReply(res);
        if (ctrl.signal.aborted) return;
        let value = sheet;
        if (fresh) {
          const local = loadMoodboard(storageKey);
          if (local.ids.length)
            value = visibleBoard(local, new Set([...initial, ...extra].map((x) => x.id)));
        }
        mark(sheet);
        setMoodboard(value);
        storageFailed("");
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) storageFailed(connectionMessage(e));
      });
    return () => {
      ctrl.abort();
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [syncState, dirty, saving, storageKey, initial, extra, refresh]);
  useEffect(() => {
    if (!dirty || saving || storageError || syncState !== "ready") return;
    const before = moodboard;
    const timer = setTimeout(() => {
      sending(true);
      void fetch(boardUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base: saved, desired: before }),
      })
        .then(async (r) => {
          if ([401, 403].includes(r.status)) {
            window.location.replace("/");
            return;
          }
          const data = await readReply(r);
          mark(before);
          try {
            localStorage.removeItem(storageKey);
          } catch {}
          if (!data.sheet) throw Error("请刷新核对保存结果");
        })
        .catch((e) => storageFailed(connectionMessage(e)))
        .finally(() => sending(false));
    }, 220);
    return () => clearTimeout(timer);
  }, [dirty, saving, storageError, moodboard, saved, storageKey, syncState]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const storageReady = !!saved && syncState === "ready";
  const boardStatus = (
    <small role="status" style={{ color: storageError ? "#a13014" : "#375672" }}>
      {storageError ? (
        <>
          未保存 · {storageError} 请先导出。
          <button
            type="button"
            onClick={() => {
              storageFailed("");
              checkAgain((n) => n + 1);
            }}
          >
            重试
          </button>
        </>
      ) : syncState === "failed" ? (
        "资料不完整 · 已暂停保存"
      ) : !storageReady ? (
        "正在读取灵感板"
      ) : dirty || saving ? (
        "正在保存…"
      ) : (
        "已同步至账号"
      )}
    </small>
  );
  useEffect(() => {
    const url = similarSource?.thumbUrl;
    return () => {
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, [similarSource]);
  useEffect(() => () => abortRef.current?.abort(), []);
  // Sync key filters to URL without page reload
  useEffect(() => {
    const next = new URLSearchParams();
    if (activeQuery) next.set("q", activeQuery);
    if (formFilter !== "全部") next.set("form", formFilter);
    if (brandFilter) next.set("brand", brandFilter);
    if (styleFilter) next.set("style", styleFilter);
    if (craftFilter) next.set("craft", craftFilter);
    if (colorFilter) next.set("color", colorFilter);
    if (viewMode !== "gallery") next.set("view", viewMode);
    if (year) next.set("year", year);
    if (photoFilter !== "all") next.set("photo", photoFilter);
    if (sortBy) next.set("sort", sortBy);
    if (project) next.set("project", project);
    if (itemFilter) next.set("item", itemFilter);
    const qs = next.toString();
    const path = qs ? "/merch/packaging?" + qs : "/merch/packaging";
    if (location.pathname + location.search !== path) history.replaceState(null, "", path);
  }, [
    activeQuery,
    formFilter,
    brandFilter,
    styleFilter,
    craftFilter,
    colorFilter,
    viewMode,
    year,
    photoFilter,
    sortBy,
    project,
    itemFilter,
  ]);

  const merged = useMemo(
    () => mergeRows(initial, extra, new Set(visibleIds)),
    [initial, extra, visibleIds],
  );

  // Facet option lists
  const facetOptions = useMemo(() => {
    const brands = new Set<string>();
    const styles = new Set<string>();
    const crafts = new Set<string>();
    const formCounts = new Map<string, number>();
    for (const r of merged) {
      brands.add(r.brand);
      const f = family(r.form);
      formCounts.set(f, (formCounts.get(f) || 0) + 1);
      const p = packagingProfile(r);
      for (const st of p.styles) styles.add(st);
      for (const c of [...p.taxonomy.materials, ...p.taxonomy.crafts, ...p.taxonomy.structures])
        crafts.add(c);
    }
    return {
      brands: [...brands].sort(),
      styles: [...styles].sort(),
      crafts: [...crafts].sort(),
      formCounts,
    };
  }, [merged]);

  const initialSearch = useRef(params.get("q"));
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active && initialSearch.current) void runTextSearch(initialSearch.current);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!detailId && !compareOpen && !moodOpen) return;
    const prior = document.activeElement;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    dialog?.querySelector<HTMLElement>("button,input")?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !dialog) return;
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:enabled,input:enabled,a[href],textarea:enabled,[tabindex='0']",
        ),
      ).filter((el) => el.offsetWidth);
      if (e.shiftKey && document.activeElement === controls[0]) {
        e.preventDefault();
        controls.at(-1)?.focus();
      } else if (!e.shiftKey && document.activeElement === controls.at(-1)) {
        e.preventDefault();
        controls[0]?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      if (prior instanceof HTMLElement) prior.focus();
    };
  }, [detailId, compareOpen, moodOpen]);
  async function runTextSearch(rawQuery: string) {
    const q = rawQuery.trim();
    abortRef.current?.abort();
    setSimilarSource(null);
    setActiveQuery(q);
    setNotice("");
    if (!q) {
      setBusy(false);
      setHits(null);
      setSearchModeLabel("");
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    try {
      const res = await fetch("/api/merch/packaging/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setHits(null);
        setSearchModeLabel("关键词精准匹配");
        setNotice("视觉语义索引暂不可用，已切换为关键词与工艺标签检索。");
        return;
      }
      const data = await res.json();
      if (ctrl.signal.aborted) return;
      setHits(Array.isArray(data.hits) ? data.hits : null);
      setSearchModeLabel(
        data.mode === "clip-text"
          ? "中文 CLIP 语义 + 色彩重排"
          : data.mode === "palette-style-fallback"
            ? "色彩与风格特征匹配"
            : "关键词匹配",
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setHits(null);
        setSearchModeLabel("关键词精准匹配");
      }
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  async function runSimilarPhoto(entry: Entry, photoId: string) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setNotice("");
    setActiveQuery("");
    setQueryInput("");
    setHits(null);
    setSearchModeLabel("");
    setSimilarSource({
      label: `${entry.brand} · ${entry.name}`,
      thumbUrl: `/api/merch/photo/${encodeURIComponent(photoId)}?size=thumb`,
      photoId,
    });
    try {
      const res = await fetch("/api/merch/packaging/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photo: photoId }),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setHits(null);
        setNotice("当前环境未启用相似向量检索。");
        return;
      }
      const data = await res.json();
      if (ctrl.signal.aborted) return;
      setHits(Array.isArray(data.hits) ? data.hits : null);
      setSearchModeLabel("以图找相似（向量余弦相似度）");
    } catch {
      if (!ctrl.signal.aborted) setNotice("相似检索失败，请重试。");
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  async function runUploadSearch(file: File) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setNotice("");
    setActiveQuery("");
    setQueryInput("");
    const previewUrl = URL.createObjectURL(file);
    setHits(null);
    setSearchModeLabel("");
    setSimilarSource({ label: `上传参考图：${file.name}`, thumbUrl: previewUrl });
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/merch/packaging/search", {
        method: "POST",
        body: fd,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setHits(null);
        setNotice("图片解析失败或索引未就绪，请尝试 4MB 以内的 PNG/JPG/WebP 图片。");
        return;
      }
      const data = await res.json();
      if (ctrl.signal.aborted) return;
      setHits(Array.isArray(data.hits) ? data.hits : null);
      const cols = dominantColors(data.palette)
        .map((c) => c.label)
        .join(" / ");
      setSearchModeLabel(`仅按配色匹配 · 主色：${cols || "中性色"}`);
    } catch {
      if (!ctrl.signal.aborted) setNotice("配色检索失败，请重试。");
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  function clearSearch() {
    setBusy(false);
    abortRef.current?.abort();
    setQueryInput("");
    setActiveQuery("");
    setHits(null);
    setSimilarSource(null);
    setSearchModeLabel("");
    setNotice("");
  }

  // Filtered & ranked rows
  const filtered = useMemo(() => {
    let base: Entry[];
    if (similarSource && !hits) return [];
    if (similarSource && hits) {
      const hitMap = new Map(hits.map((h) => [h.id, h.value]));
      base = merged
        .filter(
          (r) => !similarSource.photoId || !r.photos.some((p) => p.id === similarSource.photoId),
        )
        .map((r) => {
          const photos = [...r.photos].sort(
            (a, b) => (hitMap.get(b.id) ?? -1) - (hitMap.get(a.id) ?? -1),
          );
          return { r: { ...r, photos }, bestVal: hitMap.get(photos[0]?.id) ?? -1 };
        })
        .filter((x) => x.bestVal > 0.15)
        .sort((a, b) => b.bestVal - a.bestVal)
        .map((x) => x.r);
    } else if (activeQuery) {
      base = ranked(merged, activeQuery, hits, sortBy).map((x) => x.row);
    } else {
      base = [...merged].sort((a, b) => {
        if (sortBy === "date") return b.date.localeCompare(a.date);
        if (sortBy === "score")
          return (packagingProfile(b).visualScore ?? -1) - (packagingProfile(a).visualScore ?? -1);
        return (
          Number(!!b.photos.length) - Number(!!a.photos.length) ||
          (packagingProfile(b).visualScore ?? -1) - (packagingProfile(a).visualScore ?? -1) ||
          b.date.localeCompare(a.date)
        );
      });
    }

    return base.filter((r) => {
      if (year && !r.date.startsWith(year)) return false;
      if (project && r.project !== project) return false;
      if (itemFilter && r.id !== itemFilter) return false;
      if (formFilter !== "全部" && family(r.form) !== formFilter) return false;
      if (brandFilter && r.brand !== brandFilter) return false;
      const prof = packagingProfile(r);
      if (styleFilter && !prof.styles.includes(styleFilter)) return false;
      if (
        craftFilter &&
        ![
          ...prof.taxonomy.materials,
          ...prof.taxonomy.crafts,
          ...prof.taxonomy.structures,
        ].includes(craftFilter)
      )
        return false;
      if (colorFilter && !matchesColorSwatch(r.photos[0]?.rating?.palette, colorFilter))
        return false;
      if (photoFilter === "solo" && (!r.photos.length || r.photos[0].group)) return false;
      if (photoFilter === "group" && (!r.photos.length || !r.photos[0].group)) return false;
      if (photoFilter === "with" && !r.photos.length) return false;
      if (photoFilter === "without" && r.photos.length > 0) return false;
      return true;
    });
  }, [
    merged,
    activeQuery,
    hits,
    similarSource,
    sortBy,
    formFilter,
    brandFilter,
    styleFilter,
    craftFilter,
    colorFilter,
    photoFilter,
    year,
    project,
    itemFilter,
  ]);

  // Project grouping
  const projectGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        brand: string;
        title: string;
        date: string;
        linked: boolean;
        project: string;
        items: Entry[];
      }
    >();
    for (const r of filtered) {
      const k = `${r.brand}::${r.project}`;
      const g = map.get(k) || {
        key: k,
        brand: r.brand,
        title: r.title,
        date: r.date,
        linked: r.linked,
        project: r.project,
        items: [],
      };
      g.items.push(r);
      map.set(k, g);
    }
    return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [filtered]);

  // Cross-brand Trend Analytics
  const trends = useMemo(() => {
    const byBrand = new Map<string, Record<string, number>>();
    const craftCounts = new Map<string, number>();
    const styleCounts = new Map<string, number>();
    for (const r of filtered) {
      const row = byBrand.get(r.brand) || {};
      const type = family(r.form);
      const f = ["纸袋", "饮品杯", "杯套", "保温袋", "手提袋", "包装盒"].includes(type)
        ? type
        : "其他";
      row[f] = (row[f] || 0) + 1;
      row._total = (row._total || 0) + 1;
      byBrand.set(r.brand, row);
      const t = extractCraftTaxonomy(r);
      for (const c of [...t.materials, ...t.crafts, ...t.structures])
        craftCounts.set(c, (craftCounts.get(c) || 0) + 1);
      const st = r.photos[0]?.rating?.style;
      if (st) styleCounts.set(st, (styleCounts.get(st) || 0) + 1);
    }
    return {
      brandRows: [...byBrand.entries()].sort((a, b) => (b[1]._total || 0) - (a[1]._total || 0)),
      topCrafts: [...craftCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
      topStyles: [...styleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [filtered]);

  const lookup = useMemo(
    () => new Map([...merged, ...filtered].map((r) => [r.id, r])),
    [merged, filtered],
  );
  function chosenPhoto(id: string) {
    return lookup.get(id)?.photos[id === detailId ? detailPhotoIdx : 0]?.id ?? "";
  }
  const toggleCompare = (id: string) => {
    if (!compareIds.includes(id) && compareIds.length < 6)
      setComparedPhotos({ ...comparedPhotos, [id]: chosenPhoto(id) });
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 6 ? prev : [...prev, id],
    );
  };

  const toggleMood = (id: string) => {
    setMoodboard((prev) => ({
      ...prev,
      photos: { ...prev.photos, [id]: chosenPhoto(id) },
      ids: prev.ids.includes(id) ? prev.ids.filter((x) => x !== id) : [...prev.ids, id],
    }));
  };

  const detailEntry = detailId ? lookup.get(detailId) : null;
  const compareEntries = compareIds
    .map((id) => pinPhoto(lookup.get(id), comparedPhotos[id]))
    .filter((x): x is Entry => Boolean(x));
  const moodEntries = moodboard.ids
    .map((id) => pinPhoto(lookup.get(id), moodboard.photos[id]))
    .filter((x): x is Entry => Boolean(x));

  function exportMoodBrief(download: boolean) {
    const md = buildMoodboardBrief(moodboard.name, moodEntries, moodboard.notes);
    if (download) {
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${moodboard.name.replace(/\s+/g, "-")}-brief.md`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      navigator.clipboard?.writeText(md).then(() => {
        setCopiedBrief(true);
        setTimeout(() => setCopiedBrief(false), 1800);
      });
    }
  }

  return (
    <main className={s.page}>
      <header className={s.head}>
        <div>
          <div className={s.kicker}>PACKAGING CURATION & VISUAL INTELLIGENCE · 2.0</div>
          <h1>包材图鉴</h1>
          <p>按品牌和项目找包装灵感，挑选最多六款对比，导出带来源的设计简报。</p>
        </div>
        <div className={s.headActions}>
          <Link className={s.btn} href="/merch">
            周边策划室 <ArrowUpRight size={14} />
          </Link>
          <button type="button" className={s.btnSoft} onClick={() => setMoodOpen(true)}>
            <Bookmark size={14} /> 灵感板 ({moodEntries.length})
          </button>
          <button
            type="button"
            className={s.btnPrimary}
            disabled={compareEntries.length < 2}
            onClick={() => setCompareOpen(true)}
          >
            <Columns2 size={14} /> 对比墙 ({compareEntries.length}/6)
          </button>
        </div>
      </header>

      <details className={s.help}>
        <summary>评分与数据说明 {through && " · 清单至 " + through}</summary>
        视觉分只反映当前图库内参考图的相对清晰度、辨识度和版式配色。资料完整度不影响分数。项目配图不作单品评分，文字提取的工艺线索须核样。
      </details>

      <section className={s.searchPanel} aria-label="视觉与工艺检索">
        <form
          className={s.searchRow}
          onSubmit={(e) => {
            e.preventDefault();
            void runTextSearch(queryInput);
          }}
        >
          <div className={s.searchInputWrap}>
            <Search size={16} />
            <input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="搜品牌、工艺或视觉描述，例如：宋韵青瓷 烫金纸袋 / 草莓粉 PET 透明杯 / 宽底保温袋…"
              aria-label="搜索包材"
            />
            {(queryInput || similarSource) && (
              <button
                type="button"
                aria-label="清空检索"
                onClick={clearSearch}
                style={{ border: 0, background: "none", cursor: "pointer", padding: 4 }}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button type="submit" className={s.btnPrimary} disabled={busy}>
            <Sparkles size={14} /> {busy ? "检索中…" : "智能检索"}
          </button>
          <button
            type="button"
            className={s.btn}
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            title="选择 PNG、JPEG 或 WebP，按主色匹配，不判断形状和材质"
          >
            <Upload size={14} /> 按图找配色
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file && file.size > 4194304) setNotice("请使用不超过 4 MB 的参考图。");
              else if (file) void runUploadSearch(file);
              e.target.value = "";
            }}
          />
        </form>

        {similarSource && (
          <div className={s.uploadBanner}>
            <img src={similarSource.thumbUrl} alt={similarSource.label} />
            <div style={{ flex: 1 }}>
              <strong>参考图 · {similarSource.label}</strong>
              <div>{searchModeLabel}</div>
            </div>
            <button type="button" className={s.btn} onClick={clearSearch}>
              退出图片检索
            </button>
          </div>
        )}

        <div className={s.tabsRow}>
          <div className={s.formTabs} role="tablist" aria-label="包材品类">
            {["全部", ...families].map((f) => {
              const cnt = f === "全部" ? merged.length : facetOptions.formCounts.get(f) || 0;
              return (
                <button
                  key={f}
                  type="button"
                  className={s.tabBtn}
                  data-active={formFilter === f}
                  onClick={() => setFormFilter(f)}
                >
                  {f} <small>({cnt})</small>
                </button>
              );
            })}
          </div>
          <div className={s.modeTabs} aria-label="视图模式">
            <button
              type="button"
              className={s.tabBtn}
              data-active={viewMode === "gallery"}
              onClick={() => setViewMode("gallery")}
            >
              <GalleryHorizontalEnd size={13} /> 策展画廊
            </button>
            <button
              type="button"
              className={s.tabBtn}
              data-active={viewMode === "compact"}
              onClick={() => setViewMode("compact")}
            >
              <LayoutGrid size={13} /> 紧凑网格
            </button>
            <button
              type="button"
              className={s.tabBtn}
              data-active={viewMode === "projects"}
              onClick={() => setViewMode("projects")}
            >
              <FolderKanban size={13} /> 项目套系
            </button>
            <button
              type="button"
              className={s.tabBtn}
              data-active={viewMode === "trends"}
              onClick={() => setViewMode("trends")}
            >
              <BarChart3 size={13} /> 趋势矩阵
            </button>
          </div>
        </div>

        <button
          type="button"
          className={s.mobileFilters}
          aria-label={facets ? "收起筛选" : "更多筛选与排序"}
          aria-expanded={facets}
          onClick={() => showFacets((v) => !v)}
        >
          {facets ? "收起筛选" : "更多筛选与排序"}
        </button>
        <div className={s.facetsRow} data-open={facets}>
          <select aria-label="按年份筛选" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">全部年份</option>
            {[...new Set(merged.map((r) => r.date.slice(0, 4)).filter((v) => /^\d{4}$/.test(v)))]
              .sort()
              .reverse()
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
          <SlidersHorizontal size={14} style={{ color: "var(--ui-muted)" }} />
          <select
            aria-label="按品牌筛选"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
          >
            <option value="">全部品牌</option>
            {facetOptions.brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            aria-label="按视觉风格筛选"
            value={styleFilter}
            onChange={(e) => setStyleFilter(e.target.value)}
          >
            <option value="">全部风格</option>
            {facetOptions.styles.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            aria-label="按材质工艺筛选"
            value={craftFilter}
            onChange={(e) => setCraftFilter(e.target.value)}
          >
            <option value="">全部材质与工艺</option>
            {facetOptions.crafts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="按配图类型筛选"
            value={photoFilter}
            onChange={(e) => setPhotoFilter(e.target.value)}
          >
            <option value="all">全部配图状态</option>
            <option value="solo">仅单品实拍</option>
            <option value="group">仅项目合照</option>
            <option value="with">仅含配图</option>
            <option value="without">暂无配图</option>
          </select>
          <select aria-label="排序方式" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="">默认策展排序</option>
            <option value="score">视觉参考分优先</option>
            <option value="date">最新上线时间</option>
          </select>

          <div className={s.swatchRow} aria-label="按主色系筛选">
            <small style={{ fontSize: 11, color: "var(--ui-muted)" }}>色系：</small>
            {COLOR_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                className={s.swatchBtn}
                style={{ background: sw.hex }}
                title={`${sw.label}${colorFilter === sw.id ? "（点击取消）" : ""}`}
                aria-label={`筛选${sw.label}`}
                data-active={colorFilter === sw.id}
                onClick={() => setColorFilter((prev) => (prev === sw.id ? "" : sw.id))}
              />
            ))}
          </div>
        </div>
      </section>

      {notice && <div className={s.notice}>{notice}</div>}
      {boardStatus}
      {syncWarning && (
        <div role="alert" className={s.notice}>
          {syncWarning}{" "}
          <button
            className={s.btn}
            onClick={() => {
              setSyncState("loading");
              setSyncWarning("");
              setRetry((n) => n + 1);
            }}
          >
            重试
          </button>
        </div>
      )}

      <div className={s.statusBar}>
        <span>
          当前展示 <strong>{filtered.length}</strong> 件包材（库内共 {merged.length} 件）
          {syncState === "loading" ? " · 核对中" : " · 已核对 " + visibleIds.length + " 份案卷"}
          {project ? " · 限当前项目" : itemFilter ? " · 指定包材" : ""}
          {searchModeLabel ? ` · 检索方式 · ${searchModeLabel}` : ""}
        </span>
        {(year ||
          project ||
          itemFilter ||
          sortBy ||
          formFilter !== "全部" ||
          brandFilter ||
          styleFilter ||
          craftFilter ||
          colorFilter ||
          photoFilter !== "all") && (
          <button
            type="button"
            className={s.btn}
            onClick={() => {
              setFormFilter("全部");
              setYear("");
              setProject("");
              setItemFilter("");
              setSortBy("");
              setBrandFilter("");
              setStyleFilter("");
              setCraftFilter("");
              setColorFilter("");
              setPhotoFilter("all");
            }}
          >
            重置全部筛选
          </button>
        )}
      </div>

      {/* VIEW 4: Cross-Brand Packaging Trend Matrix */}
      {viewMode === "trends" ? (
        <section className={s.trendGrid}>
          <div className={s.trendCard}>
            <h2>品牌 × 包材形态 · 当前筛选</h2>
            <p>跨品牌观察饮品杯、纸袋、保温袋、杯套与礼盒的投入重心，识别品类空白。</p>
            <table className={s.matrixTable}>
              <thead>
                <tr>
                  <th>品牌</th>
                  <th>纸袋</th>
                  <th>饮品杯</th>
                  <th>杯套</th>
                  <th>保温袋</th>
                  <th>手提袋</th>
                  <th>包装盒</th>
                  <th>其他</th>
                  <th>合计</th>
                </tr>
              </thead>
              <tbody>
                {trends.brandRows.map(([brand, counts]) => (
                  <tr key={brand}>
                    <td>
                      <strong>{brand}</strong>
                    </td>
                    <td>{counts["纸袋"] || "—"}</td>
                    <td>{counts["饮品杯"] || "—"}</td>
                    <td>{counts["杯套"] || "—"}</td>
                    <td>{counts["保温袋"] || "—"}</td>
                    <td>{counts["手提袋"] || "—"}</td>
                    <td>{counts["包装盒"] || "—"}</td>
                    <td>{counts["其他"] || "—"}</td>
                    <td>
                      <strong>{counts._total || 0}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: "grid", gap: 16 }}>
            <div className={s.trendCard}>
              <h2>材质与工艺线索</h2>
              <p>从已收录包材描述中结构化提取的工艺热词（可点击筛选）。</p>
              {trends.topCrafts.map(([label, count]) => {
                const max = trends.topCrafts[0]?.[1] || 1;
                return (
                  <div key={label} className={s.barRow}>
                    <button
                      type="button"
                      style={{
                        textAlign: "left",
                        background: "none",
                        border: 0,
                        cursor: "pointer",
                        padding: 0,
                        color: "var(--ui-ink)",
                        fontWeight: 500,
                      }}
                      onClick={() => {
                        setCraftFilter(label);
                        setViewMode("gallery");
                      }}
                    >
                      {label}
                    </button>
                    <div className={s.barTrack}>
                      <div className={s.barFill} style={{ width: `${(count / max) * 100}%` }} />
                    </div>
                    <strong>{count}</strong>
                  </div>
                );
              })}
            </div>
            <div className={s.trendCard}>
              <h2>视觉风格聚类分布</h2>
              <p>点击任意风格即可切回画廊查看同风格参考图。</p>
              {trends.topStyles.map(([label, count]) => {
                const max = trends.topStyles[0]?.[1] || 1;
                return (
                  <div key={label} className={s.barRow}>
                    <button
                      type="button"
                      style={{
                        textAlign: "left",
                        background: "none",
                        border: 0,
                        cursor: "pointer",
                        padding: 0,
                        color: "var(--ui-ink)",
                        fontWeight: 500,
                      }}
                      onClick={() => {
                        setStyleFilter(label);
                        setViewMode("gallery");
                      }}
                    >
                      {label}
                    </button>
                    <div className={s.barTrack}>
                      <div
                        className={s.barFill}
                        style={{ width: `${(count / max) * 100}%`, background: "var(--ui-accent)" }}
                      />
                    </div>
                    <strong>{count}</strong>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : viewMode === "projects" ? (
        /* VIEW 3: Project Sets */
        <section className={s.projectList}>
          {projectGroups.slice(0, pageSize).map((g) => (
            <article key={g.key} className={s.projectCard}>
              <div className={s.projectHead}>
                <div>
                  <span className={s.brandTag}>{g.brand}</span>{" "}
                  <small style={{ color: "var(--ui-muted)" }}>{formatPackagingDate(g.date)}</small>
                  <h2 style={{ marginTop: 6 }}>{g.title}</h2>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {g.linked && (
                    <Link className={s.btn} href={`/c/${encodeURIComponent(g.project)}`}>
                      查看完整案卷 <ArrowUpRight size={13} />
                    </Link>
                  )}
                </div>
              </div>
              <div className={s.compactGrid}>
                {g.items.map((item) => {
                  const prof = packagingProfile(item);
                  const photo = item.photos[0];
                  return (
                    <div key={item.id} className={s.card}>
                      <div
                        className={s.mediaFrame}
                        onClick={() => {
                          setDetailId(item.id);
                          setDetailPhotoIdx(0);
                        }}
                      >
                        {photo ? (
                          <img
                            src={imagePath(photo, true)}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className={s.noPhoto}>暂无单品图</div>
                        )}
                        {prof.tier && (
                          <span className={s.tierBadge} data-tier={prof.tier}>
                            {prof.tier} · {prof.visualScore}
                          </span>
                        )}
                      </div>
                      <div className={s.cardBody}>
                        <strong className={s.cardTitle}>{item.name}</strong>
                        <small style={{ color: "var(--ui-muted)" }}>
                          {item.form} · {item.access || "门槛见案卷"}
                        </small>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </section>
      ) : (
        /* VIEW 1 & 2: Uncropped Curatorial Gallery or Compact Grid */
        <section className={viewMode === "gallery" ? s.gallery : s.compactGrid}>
          {filtered.length === 0 ? (
            <div
              style={{
                gridColumn: "1/-1",
                padding: 48,
                textAlign: "center",
                background: "#fff",
                border: "1px solid var(--ui-line)",
                borderRadius: 8,
              }}
            >
              <ImageIcon size={28} style={{ color: "var(--ui-muted)", marginBottom: 8 }} />
              <p style={{ margin: 0, color: "var(--ui-muted)" }}>
                当前筛选条件下暂无匹配的包材记录，试试放宽色系或工艺条件。
              </p>
            </div>
          ) : (
            filtered.slice(0, pageSize).map((item) => {
              const photo = item.photos[0];
              const prof = packagingProfile(item);
              const inCompare = compareIds.includes(item.id);
              const inMood = moodboard.ids.includes(item.id);
              const craftTags = [
                ...prof.taxonomy.materials,
                ...prof.taxonomy.crafts,
                ...prof.taxonomy.structures,
              ].slice(0, 3);
              return (
                <article key={item.id} className={s.card} data-selected={inCompare}>
                  <div
                    className={s.mediaFrame}
                    role="button"
                    tabIndex={0}
                    aria-label={"查看包材 " + item.name}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                    }}
                    onClick={() => {
                      setDetailId(item.id);
                      setDetailPhotoIdx(0);
                    }}
                  >
                    {photo ? (
                      <img
                        src={imagePath(photo, true)}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className={s.noPhoto}>暂无单品配图 · 仅文本记录</div>
                    )}
                    {photo?.group && <span className={s.groupPill}>项目合照</span>}
                    {prof.tier && (
                      <span
                        className={s.tierBadge}
                        data-tier={prof.tier}
                        title="参考图视觉分档（不含资料分）"
                      >
                        {prof.tier} 档 · {prof.visualScore}
                      </span>
                    )}
                  </div>
                  <div className={s.cardBody}>
                    <div className={s.cardTopMeta}>
                      <span className={s.brandTag}>
                        {item.brand} · {item.form}
                      </span>
                      <span>{formatPackagingDate(item.date)}</span>
                    </div>
                    <h3
                      className={s.cardTitle}
                      onClick={() => {
                        setDetailId(item.id);
                        setDetailPhotoIdx(0);
                      }}
                    >
                      {item.name}
                    </h3>
                    <p className={s.cardSub}>{item.details || item.title}</p>

                    <div className={s.tagsLine}>
                      {prof.styles.slice(0, 1).map((st) => (
                        <span key={st} className={s.styleChip}>
                          {st}
                        </span>
                      ))}
                      {craftTags.map((c) => (
                        <span key={c} className={s.craftChip}>
                          {c}
                        </span>
                      ))}
                      {prof.colors.length > 0 && (
                        <span
                          className={s.colorDots}
                          title={`主色：${prof.colors.map((c) => c.label).join("、")}`}
                        >
                          {prof.colors.map((c) => (
                            <span key={c.id} className={s.colorDot} style={{ background: c.hex }} />
                          ))}
                        </span>
                      )}
                    </div>

                    <div className={s.evidenceLine}>
                      {prof.evidenceBadges.map((b) => (
                        <span key={b}>· {b}</span>
                      ))}
                    </div>

                    <div className={s.cardFoot}>
                      <button
                        type="button"
                        className={s.cardAction}
                        data-active={inMood}
                        disabled={!storageReady}
                        onClick={() => toggleMood(item.id)}
                      >
                        <Bookmark size={12} /> {inMood ? "已收藏" : "灵感板"}
                      </button>
                      <button
                        type="button"
                        className={s.cardAction}
                        data-active={inCompare}
                        disabled={!inCompare && compareIds.length >= 6}
                        onClick={() => toggleCompare(item.id)}
                      >
                        <Columns2 size={12} /> {inCompare ? "已对比" : "对比"}
                      </button>
                      {photo && !photo.archive && (
                        <button
                          type="button"
                          className={s.cardAction}
                          onClick={() => void runSimilarPhoto(item, photo.id)}
                        >
                          <Sparkles size={12} /> 找相似
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {viewMode !== "trends" &&
        (viewMode === "projects" ? projectGroups.length : filtered.length) > pageSize && (
          <button className={s.load} onClick={() => showMore((n) => n + 24)}>
            加载更多
          </button>
        )}
      {compareEntries.length > 0 && (
        <div className={s.dock} role="region" aria-label="对比与灵感板快捷托盘">
          {compareEntries.length > 0 && (
            <>
              <span>
                已选对比 <strong>{compareEntries.length}/6</strong>
              </span>
              <button
                type="button"
                data-primary="true"
                disabled={compareEntries.length < 2}
                onClick={() => setCompareOpen(true)}
              >
                <Columns2 size={13} /> 打开对比墙
              </button>
              <button type="button" onClick={() => setCompareIds([])}>
                清空对比
              </button>
            </>
          )}
        </div>
      )}

      {/* Detail Modal */}
      {detailEntry &&
        (() => {
          const prof = packagingProfile(detailEntry, detailEntry.photos[detailPhotoIdx]);
          const activePhoto = detailEntry.photos[detailPhotoIdx];

          return (
            <div className={s.backdrop} onClick={() => setDetailId(null)}>
              <div
                className={s.modal}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={detailEntry.name}
              >
                <div className={s.modalHead}>
                  <div>
                    <span className={s.brandTag}>
                      {detailEntry.brand} · {detailEntry.form}
                    </span>{" "}
                    <small style={{ color: "var(--ui-muted)" }}>
                      {formatPackagingDate(detailEntry.date)}
                    </small>
                    <h2 style={{ marginTop: 6 }}>{detailEntry.name}</h2>
                  </div>
                  <button type="button" className={s.btn} onClick={() => setDetailId(null)}>
                    <X size={15} /> 关闭
                  </button>
                </div>
                <div className={s.detailLayout}>
                  <div>
                    <div className={s.detailImgBox}>
                      {activePhoto ? (
                        <img src={imagePath(activePhoto, false)} alt={detailEntry.name} />
                      ) : (
                        <div className={s.noPhoto}>暂无高清配图</div>
                      )}
                    </div>
                    {detailEntry.photos.length > 1 && (
                      <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                        {detailEntry.photos.map((p, idx) => (
                          <button
                            key={p.id}
                            type="button"
                            className={s.tabBtn}
                            data-active={idx === detailPhotoIdx}
                            onClick={() => setDetailPhotoIdx(idx)}
                          >
                            图 {idx + 1}
                            {p.group ? " (合照)" : ""}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
                    <div>
                      <small style={{ color: "var(--ui-muted)" }}>所属活动 / IP</small>
                      <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
                        {detailEntry.title}
                        {detailEntry.entity ? ` · ${detailEntry.entity}` : ""}
                      </p>
                    </div>
                    <div>
                      <small style={{ color: "var(--ui-muted)" }}>包材与工艺说明</small>
                      <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.6 }}>
                        {detailEntry.details || "暂无详细工艺描述"}
                      </p>
                    </div>
                    <div>
                      <small style={{ color: "var(--ui-muted)" }}>获取门槛与渠道</small>
                      <p style={{ margin: "4px 0 0", fontSize: 13 }}>
                        {detailEntry.access || "未记录"}
                      </p>
                    </div>

                    {/* Decoupled Layer 1: Visual Reference Assessment */}
                    <div
                      style={{
                        padding: 12,
                        background: "var(--ui-surface)",
                        border: "1px solid var(--ui-line)",
                        borderRadius: 6,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          marginBottom: 8,
                        }}
                      >
                        <strong>A. 参考图视觉评价（不含资料分）</strong>
                        <span style={{ fontWeight: 700, color: "var(--ui-accent)" }}>
                          {prof.tierLabel}
                        </span>
                      </div>
                      {prof.dimensions.length > 0 ? (
                        prof.dimensions.map((d) => (
                          <div key={d.label} className={s.barRow}>
                            <span>{d.label}</span>
                            <div className={s.barTrack}>
                              <div className={s.barFill} style={{ width: `${d.score}%` }} />
                            </div>
                            <span>{d.score}</span>
                          </div>
                        ))
                      ) : (
                        <small style={{ color: "var(--ui-muted)" }}>
                          当前为案卷实拍或无单品索引图，暂不计视觉分。
                        </small>
                      )}
                      {detailEntry.urls.map((url, i) => (
                        <a
                          key={url}
                          style={{ display: "inline-block", marginRight: 12 }}
                          target="_blank"
                          rel="noopener noreferrer"
                          href={url}
                        >
                          原始来源 {i + 1} ↗
                        </a>
                      ))}
                    </div>

                    {/* Decoupled Layer 2: Evidence & Taxonomy */}
                    <div style={{ display: "grid", gap: 6 }}>
                      <strong style={{ fontSize: 13 }}>B. 资料完备度与工艺标签</strong>
                      <div className={s.tagsLine}>
                        {prof.evidenceBadges.map((b) => (
                          <span key={b} className={s.brandTag}>
                            {b}
                          </span>
                        ))}
                        {prof.styles.map((st) => (
                          <span key={st} className={s.styleChip}>
                            {st}
                          </span>
                        ))}
                        {[
                          ...prof.taxonomy.materials,
                          ...prof.taxonomy.crafts,
                          ...prof.taxonomy.structures,
                        ].map((c) => (
                          <span key={c} className={s.craftChip}>
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 8 }}>
                      <button
                        type="button"
                        className={s.btnSoft}
                        disabled={!storageReady}
                        onClick={() => toggleMood(detailEntry.id)}
                      >
                        <Bookmark size={14} />{" "}
                        {moodboard.ids.includes(detailEntry.id) ? "移出灵感板" : "加入灵感板"}
                      </button>
                      <button
                        type="button"
                        className={s.btn}
                        onClick={() => toggleCompare(detailEntry.id)}
                      >
                        <Columns2 size={14} />{" "}
                        {compareIds.includes(detailEntry.id) ? "移出对比墙" : "加入对比墙"}
                      </button>
                      {detailEntry.linked && (
                        <Link
                          className={s.btnPrimary}
                          href={`/c/${encodeURIComponent(detailEntry.project)}`}
                        >
                          查看原始案卷 <ArrowUpRight size={14} />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* 2-6 Item Visual Comparison Wall Modal */}
      {compareOpen && (
        <div className={s.backdrop} onClick={() => setCompareOpen(false)}>
          <div
            className={s.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="多款包材视觉对比墙"
          >
            <div className={s.modalHead}>
              <h2>多款包材视觉对比墙（{compareEntries.length} 款）</h2>
              <button type="button" className={s.btn} onClick={() => setCompareOpen(false)}>
                <X size={15} /> 关闭
              </button>
            </div>
            <div className={s.compareWall}>
              {compareEntries.map((item) => {
                const prof = packagingProfile(item);
                const photo = item.photos[0];
                return (
                  <div key={item.id} className={s.compareCol}>
                    <div className={s.mediaFrame} style={{ minHeight: 190 }}>
                      {photo ? (
                        <img src={imagePath(photo, true)} alt={item.name} />
                      ) : (
                        <div className={s.noPhoto}>暂无图</div>
                      )}
                      {prof.tier && (
                        <span className={s.tierBadge} data-tier={prof.tier}>
                          {prof.tier} · {prof.visualScore}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className={s.brandTag}>
                        {item.brand} · {item.form}
                      </span>
                      <h3 style={{ margin: "6px 0 4px", fontSize: 14 }}>{item.name}</h3>
                      <small style={{ color: "var(--ui-muted)" }}>
                        {item.title} · {formatPackagingDate(item.date)}
                      </small>
                    </div>
                    <div style={{ fontSize: 12 }}>
                      <strong>获取门槛：</strong>
                      {item.access || "未记录"}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ui-muted)", lineHeight: 1.5 }}>
                      {item.details || "暂无工艺描述"}
                    </div>
                    <div className={s.tagsLine}>
                      {prof.styles.map((st) => (
                        <span key={st} className={s.styleChip}>
                          {st}
                        </span>
                      ))}
                      {[...prof.taxonomy.materials, ...prof.taxonomy.crafts].map((c) => (
                        <span key={c} className={s.craftChip}>
                          {c}
                        </span>
                      ))}
                    </div>
                    <button type="button" className={s.btn} onClick={() => toggleCompare(item.id)}>
                      移出对比
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Persistent Moodboard / Brief Export Drawer */}
      {moodOpen && (
        <div className={s.backdrop} onClick={() => setMoodOpen(false)}>
          <div
            className={s.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="包材灵感板与企划 Brief 导出"
          >
            <div className={s.modalHead}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                <Bookmark size={18} />
                {boardStatus}
                <input
                  disabled={!storageReady}
                  maxLength={128}
                  value={moodboard.name}
                  onChange={(e) => setMoodboard((prev) => ({ ...prev, name: e.target.value }))}
                  aria-label="灵感板名称"
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    border: "1px solid var(--ui-line)",
                    borderRadius: 5,
                    padding: "4px 8px",
                    width: "min(360px, 60vw)",
                  }}
                />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={s.btn}
                  disabled={!moodEntries.length}
                  onClick={() => exportMoodBrief(false)}
                >
                  {copiedBrief ? <Check size={14} /> : <Copy size={14} />}
                  {copiedBrief ? "已复制 Brief" : "复制 Markdown"}
                </button>
                <button
                  type="button"
                  className={s.btnPrimary}
                  disabled={!moodEntries.length}
                  onClick={() => exportMoodBrief(true)}
                >
                  <Download size={14} /> 导出设计 Brief
                </button>
                <button type="button" className={s.btn} onClick={() => setMoodOpen(false)}>
                  <X size={15} /> 关闭
                </button>
              </div>
            </div>
            {moodEntries.length === 0 ? (
              <p style={{ color: "var(--ui-muted)", padding: "32px 0", textAlign: "center" }}>
                灵感板还是空的。点击任意包材卡片上的「灵感板」即可收藏参考图、添加设计师批注并一键导出打样
                Brief。
              </p>
            ) : (
              <div>
                {moodEntries.map((item) => (
                  <div key={item.id} className={s.moodItem}>
                    {item.photos[0] ? (
                      <img src={imagePath(item.photos[0], true)} alt={item.name} />
                    ) : (
                      <div className={s.noPhoto}>无图</div>
                    )}
                    <div>
                      <strong>
                        {item.brand} · {item.name}
                      </strong>{" "}
                      <small style={{ color: "var(--ui-muted)" }}>
                        ({item.form} · {formatPackagingDate(item.date)})
                      </small>
                      <textarea
                        rows={2}
                        placeholder="添加设计师批注（例如：可借鉴宽底结构与哑金烫印，打样时测试 230g 白卡替代成本）…"
                        disabled={!storageReady}
                        maxLength={3000}
                        value={moodboard.notes[item.id] || ""}
                        onChange={(e) =>
                          setMoodboard((prev) => ({
                            ...prev,
                            notes: { ...prev.notes, [item.id]: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      className={s.btn}
                      disabled={!storageReady}
                      onClick={() => toggleMood(item.id)}
                    >
                      移除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
