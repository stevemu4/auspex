"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  extractCraftTaxonomy,
  families,
  family,
  formatPackagingDate,
  imagePath,
  mergeRows,
  packagingProfile,
  ranked,
  score,
  type Entry,
  type Hit,
} from "../../../lib/packaging/library";
import { COLOR_SWATCHES, dominantColors, matchesColorSwatch } from "../../../lib/packaging/color";
import s from "./library.module.css";

type ViewMode = "gallery" | "compact" | "projects" | "trends";
const MOODBOARD_KEY = "auspex-packaging-moodboard-v1";

function loadMoodboard(): { name: string; ids: string[]; notes: Record<string, string> } {
  if (typeof window === "undefined") return { name: "新茶饮包材灵感板", ids: [], notes: {} };
  try {
    const raw = window.localStorage.getItem(MOODBOARD_KEY);
    if (!raw) return { name: "新茶饮包材灵感板", ids: [], notes: {} };
    const parsed = JSON.parse(raw);
    return {
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name : "新茶饮包材灵感板",
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((x: unknown) => typeof x === "string") : [],
      notes: parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {},
    };
  } catch {
    return { name: "新茶饮包材灵感板", ids: [], notes: {} };
  }
}

export default function PackagingLibrary({
  initial,
  through,
}: {
  initial: Entry[];
  through?: string;
}) {
  const router = useRouter();
  const params = useSearchParams();

  const [extra, setExtra] = useState<Entry[]>([]);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [syncWarning, setSyncWarning] = useState("");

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
    (["gallery", "compact", "projects", "trends"].includes(params.get("view") || "")
      ? (params.get("view") as ViewMode)
      : "gallery"),
  );

  // Visual search state
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searchModeLabel, setSearchModeLabel] = useState("");
  const [similarSource, setSimilarSource] = useState<{ label: string; thumbUrl: string; photoId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Compare wall (up to 6 items!) & Detail modal & Moodboard drawer
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);
  const [moodboard, setMoodboard] = useState(() => loadMoodboard());
  const [moodOpen, setMoodOpen] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);

  // Hydrate live archive packaging entries on mount
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/merch/packaging", { cache: "no-store", signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || controller.signal.aborted) return;
        if (Array.isArray(data.rows)) setExtra(data.rows);
        if (Array.isArray(data.visible)) setVisibleIds(data.visible);
        if (data.missing > 0) setSyncWarning(`另有 ${data.missing} 份案卷未能同步，请稍后刷新核对。`);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Persist moodboard to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(MOODBOARD_KEY, JSON.stringify(moodboard));
    } catch {
      /* ignore quota */
    }
  }, [moodboard]);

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
    const qs = next.toString();
    router.replace(qs ? `/merch/packaging?${qs}` : "/merch/packaging", { scroll: false });
  }, [activeQuery, formFilter, brandFilter, styleFilter, craftFilter, colorFilter, viewMode, router]);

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

  async function runTextSearch(rawQuery: string) {
    const q = rawQuery.trim();
    abortRef.current?.abort();
    setSimilarSource(null);
    setActiveQuery(q);
    setNotice("");
    if (!q) {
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
      if (!res.ok) {
        setHits(null);
        setSearchModeLabel("关键词精准匹配");
        setNotice("视觉语义索引暂不可用，已切换为关键词与工艺标签检索。");
        return;
      }
      const data = await res.json();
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
      if (!res.ok) {
        setHits(null);
        setNotice("当前环境未启用相似向量检索。");
        return;
      }
      const data = await res.json();
      setHits(Array.isArray(data.hits) ? data.hits : null);
      setSearchModeLabel("以图找相似（向量余弦相似度）");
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
    setSimilarSource({ label: `上传参考图：${file.name}`, thumbUrl: previewUrl });
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/merch/packaging/search", {
        method: "POST",
        body: fd,
        signal: ctrl.signal,
      });
      if (!res.ok) {
        setHits(null);
        setNotice("图片解析失败或索引未就绪，请尝试 4MB 以内的 PNG/JPG/WebP 图片。");
        return;
      }
      const data = await res.json();
      setHits(Array.isArray(data.hits) ? data.hits : null);
      const cols = dominantColors(data.palette).map((c) => c.label).join(" / ");
      setSearchModeLabel(`上传图片以图搜图 · 提取主色：${cols || "中性色"}`);
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  function clearSearch() {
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
    if (similarSource && hits) {
      const hitMap = new Map(hits.map((h) => [h.id, h.value]));
      base = merged
        .filter((r) => !similarSource.photoId || !r.photos.some((p) => p.id === similarSource.photoId))
        .map((r) => {
          const bestVal = Math.max(...r.photos.map((p) => hitMap.get(p.id) ?? -1), -1);
          return { r, bestVal };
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
      if (formFilter !== "全部" && family(r.form) !== formFilter) return false;
      if (brandFilter && r.brand !== brandFilter) return false;
      const prof = packagingProfile(r);
      if (styleFilter && !prof.styles.includes(styleFilter)) return false;
      if (
        craftFilter &&
        ![...prof.taxonomy.materials, ...prof.taxonomy.crafts, ...prof.taxonomy.structures].includes(
          craftFilter,
        )
      )
        return false;
      if (colorFilter && !matchesColorSwatch(r.photos[0]?.rating?.palette, colorFilter)) return false;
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
  ]);

  // Project grouping
  const projectGroups = useMemo(() => {
    const map = new Map<string, { key: string; brand: string; title: string; date: string; linked: boolean; project: string; items: Entry[] }>();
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
    for (const r of merged) {
      const row = byBrand.get(r.brand) || {};
      const f = family(r.form);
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
  }, [merged]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 6 ? prev : [...prev, id],
    );
  };

  const toggleMood = (id: string) => {
    setMoodboard((prev) => ({
      ...prev,
      ids: prev.ids.includes(id) ? prev.ids.filter((x) => x !== id) : [...prev.ids, id],
    }));
  };

  const detailEntry = detailId ? merged.find((r) => r.id === detailId) || null : null;
  const compareEntries = compareIds
    .map((id) => merged.find((r) => r.id === id))
    .filter((x): x is Entry => Boolean(x));
  const moodEntries = moodboard.ids
    .map((id) => merged.find((r) => r.id === id))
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
          <p>
            面向包装设计师、品牌策划与产品研发的新茶饮包材研究库——原比例无裁切呈现饮品杯、纸袋、杯套、保温袋与礼盒，
            支持视觉与色彩检索、上传图片以图搜图、材质工艺解构、最多 6 款视觉对比墙与灵感板 Brief 导出。
          </p>
        </div>
        <div className={s.headActions}>
          <Link className={s.btn} href="/merch">
            周边策划室 <ArrowUpRight size={14} />
          </Link>
          <button
            type="button"
            className={s.btnAmber}
            onClick={() => setMoodOpen(true)}
          >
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

      <div className={s.disclaimer}>
        <span>
          <strong>评价口径说明：</strong>视觉分档（S/A/B/C）仅基于参考图主体清晰度、视觉记忆点与版式色彩秩序，
          与「资料完备度」完全分离；分档用于高效挑选设计参考，<strong>不直接等同于设计水平、消费者喜好或商业销量</strong>。
        </span>
        {through && <small>清单核对至 {through}</small>}
      </div>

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
            title="上传本地竞品图或小红书截图查找相似色彩与风格包材"
          >
            <Upload size={14} /> 以图搜图
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void runUploadSearch(file);
              e.target.value = "";
            }}
          />
        </form>

        {similarSource && (
          <div className={s.uploadBanner}>
            <img src={similarSource.thumbUrl} alt={similarSource.label} />
            <div style={{ flex: 1 }}>
              <strong>以图找相似：{similarSource.label}</strong>
              <div>{searchModeLabel}</div>
            </div>
            <button type="button" className={s.btn} onClick={clearSearch}>
              退出以图搜图
            </button>
          </div>
        )}

        <div className={s.tabsRow}>
          <div className={s.formTabs} role="tablist" aria-label="包材品类">
            {["全部", ...families.slice(0, -1)].map((f) => {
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

        <div className={s.facetsRow}>
          <SlidersHorizontal size={14} style={{ color: "var(--ui-muted)" }} />
          <select aria-label="按品牌筛选" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
            <option value="">全部品牌</option>
            {facetOptions.brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select aria-label="按视觉风格筛选" value={styleFilter} onChange={(e) => setStyleFilter(e.target.value)}>
            <option value="">全部风格</option>
            {facetOptions.styles.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select aria-label="按材质工艺筛选" value={craftFilter} onChange={(e) => setCraftFilter(e.target.value)}>
            <option value="">全部材质与工艺</option>
            {facetOptions.crafts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label="按配图类型筛选" value={photoFilter} onChange={(e) => setPhotoFilter(e.target.value)}>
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
      {syncWarning && <div className={s.notice}>{syncWarning}</div>}

      <div className={s.statusBar}>
        <span>
          当前展示 <strong>{filtered.length}</strong> 件包材（库内共 {merged.length} 件）
          {searchModeLabel ? ` · 检索方式：${searchModeLabel}` : ""}
        </span>
        {(formFilter !== "全部" || brandFilter || styleFilter || craftFilter || colorFilter || photoFilter !== "all") && (
          <button
            type="button"
            className={s.btn}
            onClick={() => {
              setFormFilter("全部");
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
            <h2>品牌 × 包材形态分布矩阵</h2>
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
                  <th>合计</th>
                </tr>
              </thead>
              <tbody>
                {trends.brandRows.map(([brand, counts]) => (
                  <tr key={brand}>
                    <td><strong>{brand}</strong></td>
                    <td>{counts["纸袋"] || "—"}</td>
                    <td>{counts["饮品杯"] || "—"}</td>
                    <td>{counts["杯套"] || "—"}</td>
                    <td>{counts["保温袋"] || "—"}</td>
                    <td>{counts["手提袋"] || "—"}</td>
                    <td>{counts["包装盒"] || "—"}</td>
                    <td><strong>{counts._total || 0}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: "grid", gap: 16 }}>
            <div className={s.trendCard}>
              <h2>高频材质与工艺采用排行</h2>
              <p>从已收录包材描述中结构化提取的工艺热词（可点击筛选）。</p>
              {trends.topCrafts.map(([label, count]) => {
                const max = trends.topCrafts[0]?.[1] || 1;
                return (
                  <div key={label} className={s.barRow}>
                    <button
                      type="button"
                      style={{ textAlign: "left", background: "none", border: 0, cursor: "pointer", padding: 0, color: "var(--ui-ink)", fontWeight: 500 }}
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
                      style={{ textAlign: "left", background: "none", border: 0, cursor: "pointer", padding: 0, color: "var(--ui-ink)", fontWeight: 500 }}
                      onClick={() => {
                        setStyleFilter(label);
                        setViewMode("gallery");
                      }}
                    >
                      {label}
                    </button>
                    <div className={s.barTrack}>
                      <div className={s.barFill} style={{ width: `${(count / max) * 100}%`, background: "#a96814" }} />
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
          {projectGroups.map((g) => (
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
                          <img src={imagePath(photo, true)} alt={item.name} loading="lazy" decoding="async" />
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
                        <small style={{ color: "var(--ui-muted)" }}>{item.form} · {item.access || "门槛见案卷"}</small>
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
            <div style={{ gridColumn: "1/-1", padding: 48, textAlign: "center", background: "#fff", border: "1px solid var(--ui-line)", borderRadius: 8 }}>
              <ImageIcon size={28} style={{ color: "var(--ui-muted)", marginBottom: 8 }} />
              <p style={{ margin: 0, color: "var(--ui-muted)" }}>当前筛选条件下暂无匹配的包材记录，试试放宽色系或工艺条件。</p>
            </div>
          ) : (
            filtered.map((item) => {
              const photo = item.photos[0];
              const prof = packagingProfile(item);
              const inCompare = compareIds.includes(item.id);
              const inMood = moodboard.ids.includes(item.id);
              const craftTags = [...prof.taxonomy.materials, ...prof.taxonomy.crafts, ...prof.taxonomy.structures].slice(0, 3);
              return (
                <article key={item.id} className={s.card} data-selected={inCompare}>
                  <div
                    className={s.mediaFrame}
                    onClick={() => {
                      setDetailId(item.id);
                      setDetailPhotoIdx(0);
                    }}
                  >
                    {photo ? (
                      <img src={imagePath(photo, true)} alt={item.name} loading="lazy" decoding="async" />
                    ) : (
                      <div className={s.noPhoto}>暂无单品配图 · 仅文本记录</div>
                    )}
                    {photo?.group && <span className={s.groupPill}>项目合照</span>}
                    {prof.tier && (
                      <span className={s.tierBadge} data-tier={prof.tier} title="参考图视觉分档（不含资料分）">
                        {prof.tier} 档 · {prof.visualScore}
                      </span>
                    )}
                  </div>
                  <div className={s.cardBody}>
                    <div className={s.cardTopMeta}>
                      <span className={s.brandTag}>{item.brand} · {item.form}</span>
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
                        <span key={st} className={s.styleChip}>{st}</span>
                      ))}
                      {craftTags.map((c) => (
                        <span key={c} className={s.craftChip}>{c}</span>
                      ))}
                      {prof.colors.length > 0 && (
                        <span className={s.colorDots} title={`主色：${prof.colors.map((c) => c.label).join("、")}`}>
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

      {/* Floating Bottom Action Dock */}
      {(compareEntries.length > 0 || moodEntries.length > 0) && (
        <div className={s.dock} role="region" aria-label="对比与灵感板快捷托盘">
          {compareEntries.length > 0 && (
            <>
              <span>已选对比 <strong>{compareEntries.length}/6</strong></span>
              <button type="button" data-primary="true" disabled={compareEntries.length < 2} onClick={() => setCompareOpen(true)}>
                <Columns2 size={13} /> 打开对比墙
              </button>
              <button type="button" onClick={() => setCompareIds([])}>清空对比</button>
            </>
          )}
          {moodEntries.length > 0 && (
            <button type="button" onClick={() => setMoodOpen(true)}>
              <Bookmark size={13} /> 灵感板 ({moodEntries.length}) · 导出 Brief
            </button>
          )}
        </div>
      )}

      {/* Detail Modal */}
      {detailEntry && (() => {
        const prof = packagingProfile(detailEntry, detailEntry.photos[detailPhotoIdx]);
        const activePhoto = detailEntry.photos[detailPhotoIdx];
        const legacyScore = score(detailEntry, activePhoto);
        return (
          <div className={s.backdrop} onClick={() => setDetailId(null)}>
            <div className={s.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={detailEntry.name}>
              <div className={s.modalHead}>
                <div>
                  <span className={s.brandTag}>{detailEntry.brand} · {detailEntry.form}</span>{" "}
                  <small style={{ color: "var(--ui-muted)" }}>{formatPackagingDate(detailEntry.date)}</small>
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
                          图 {idx + 1}{p.group ? " (合照)" : ""}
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
                    <p style={{ margin: "4px 0 0", fontSize: 13 }}>{detailEntry.access || "未记录"}</p>
                  </div>

                  {/* Decoupled Layer 1: Visual Reference Assessment */}
                  <div style={{ padding: 12, background: "#faf9f5", border: "1px solid var(--ui-line)", borderRadius: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                      <strong>A. 参考图视觉评价（不含资料分）</strong>
                      <span style={{ fontWeight: 700, color: "var(--ui-accent)" }}>{prof.tierLabel}</span>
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
                      <small style={{ color: "var(--ui-muted)" }}>当前为案卷实拍或无单品索引图，暂不计视觉分。</small>
                    )}
                    {legacyScore !== null && (
                      <small style={{ display: "block", marginTop: 6, color: "var(--ui-muted)" }}>
                        旧版兼容综合分参考：{legacyScore}/100（仅供历史对照）
                      </small>
                    )}
                  </div>

                  {/* Decoupled Layer 2: Evidence & Taxonomy */}
                  <div style={{ display: "grid", gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>B. 资料完备度与工艺标签</strong>
                    <div className={s.tagsLine}>
                      {prof.evidenceBadges.map((b) => (
                        <span key={b} className={s.brandTag}>{b}</span>
                      ))}
                      {prof.styles.map((st) => (
                        <span key={st} className={s.styleChip}>{st}</span>
                      ))}
                      {[...prof.taxonomy.materials, ...prof.taxonomy.crafts, ...prof.taxonomy.structures].map((c) => (
                        <span key={c} className={s.craftChip}>{c}</span>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 8 }}>
                    <button type="button" className={s.btnAmber} onClick={() => toggleMood(detailEntry.id)}>
                      <Bookmark size={14} /> {moodboard.ids.includes(detailEntry.id) ? "移出灵感板" : "加入灵感板"}
                    </button>
                    <button type="button" className={s.btn} onClick={() => toggleCompare(detailEntry.id)}>
                      <Columns2 size={14} /> {compareIds.includes(detailEntry.id) ? "移出对比墙" : "加入对比墙"}
                    </button>
                    {detailEntry.linked && (
                      <Link className={s.btnPrimary} href={`/c/${encodeURIComponent(detailEntry.project)}`}>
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
          <div className={s.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="多款包材视觉对比墙">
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
                      <span className={s.brandTag}>{item.brand} · {item.form}</span>
                      <h3 style={{ margin: "6px 0 4px", fontSize: 14 }}>{item.name}</h3>
                      <small style={{ color: "var(--ui-muted)" }}>{item.title} · {formatPackagingDate(item.date)}</small>
                    </div>
                    <div style={{ fontSize: 12 }}>
                      <strong>获取门槛：</strong>{item.access || "未记录"}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ui-muted)", lineHeight: 1.5 }}>
                      {item.details || "暂无工艺描述"}
                    </div>
                    <div className={s.tagsLine}>
                      {prof.styles.map((st) => (
                        <span key={st} className={s.styleChip}>{st}</span>
                      ))}
                      {[...prof.taxonomy.materials, ...prof.taxonomy.crafts].map((c) => (
                        <span key={c} className={s.craftChip}>{c}</span>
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
          <div className={s.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="包材灵感板与企划 Brief 导出">
            <div className={s.modalHead}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                <Bookmark size={18} />
                <input
                  value={moodboard.name}
                  onChange={(e) => setMoodboard((prev) => ({ ...prev, name: e.target.value }))}
                  aria-label="灵感板名称"
                  style={{ fontSize: 17, fontWeight: 700, border: "1px solid var(--ui-line)", borderRadius: 5, padding: "4px 8px", width: "min(360px, 60vw)" }}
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
                灵感板还是空的。点击任意包材卡片上的「灵感板」即可收藏参考图、添加设计师批注并一键导出打样 Brief。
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
                      <strong>{item.brand} · {item.name}</strong>{" "}
                      <small style={{ color: "var(--ui-muted)" }}>({item.form} · {formatPackagingDate(item.date)})</small>
                      <textarea
                        rows={2}
                        placeholder="添加设计师批注（例如：可借鉴宽底结构与哑金烫印，打样时测试 230g 白卡替代成本）…"
                        value={moodboard.notes[item.id] || ""}
                        onChange={(e) =>
                          setMoodboard((prev) => ({
                            ...prev,
                            notes: { ...prev.notes, [item.id]: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <button type="button" className={s.btn} onClick={() => toggleMood(item.id)}>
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
