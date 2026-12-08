"use client";

import { directoryCoverage } from "../../lib/opportunities/national-city-index";
import { useMemo, useState } from "react";
import { ArrowUpRight, Check, ChevronRight, Copy, MapPin, Search } from "lucide-react";
import { publicSource, teamStores, type LinleeStore } from "../../lib/opportunities/events-model";
import {
  cityKeyForMap,
  coordinatePage,
  mapPosition,
  publicAmapLink,
  directAmapPlace,
  storePage,
} from "../../lib/opportunities/store-map-helpers";
import EventEditor from "./events-editor";
import { useSharedEntries } from "./shared-entries";
import StoreStreetMap from "./store-street-map";
import s from "./store-map.module.css";

type Props = {
  publicMapStores: LinleeStore[];
  cityCatalogCounts: [string, number, string][];
  initialStore?: string;
  initialCity?: string;
  canEdit: boolean;
};
type Entry = { store: LinleeStore; position: ReturnType<typeof mapPosition> };
type Located = Entry & { position: NonNullable<Entry["position"]> };
type Group = { x: number; y: number; items: Located[] };
const PAGE_SIZE = 24;
const W = 640;
const H = 354;

function project(items: Located[]) {
  if (!items.length) return null;
  const midLat = items.reduce((sum, item) => sum + item.position.lat, 0) / items.length;
  const eastKm = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const km = items.map(({ position: p }) => ({ x: p.lng * eastKm, y: p.lat * 111.32 }));
  const xs = km.map((p) => p.x),
    ys = km.map((p) => p.y);
  const west = Math.min(...xs),
    east = Math.max(...xs),
    south = Math.min(...ys),
    north = Math.max(...ys);
  const unitsPerKm = Math.min(
    (W - 150) / Math.max(1.2, east - west),
    (H - 122) / Math.max(0.7, north - south),
  );
  const groups: Group[] = [];
  items.forEach((item, index) => {
    const x = W / 2 + (km[index].x - (west + east) / 2) * unitsPerKm;
    const y = H / 2 - (km[index].y - (south + north) / 2) * unitsPerKm;
    const group = groups.find((candidate) => Math.hypot(candidate.x - x, candidate.y - y) < 38);
    if (group) group.items.push(item);
    else groups.push({ x, y, items: [item] });
  });
  const targetKm = 84 / unitsPerKm;
  const magnitude = 10 ** Math.floor(Math.log10(targetKm));
  const scaleKm =
    [1, 2, 5]
      .map((n) => magnitude * n)
      .filter((n) => n <= targetKm)
      .at(-1) ?? magnitude;
  return { groups, barWidth: scaleKm * unitsPerKm, scaleKm };
}

function Plot({
  items,
  selected,
  onSelect,
}: {
  items: Located[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const chart = useMemo(() => project(items), [items]);
  const [pickedGroup, setPickedGroup] = useState("");
  if (!chart)
    return <p className={s.emptyPlot}>当前筛选下没有已核坐标，可在名录中查看门店地址。</p>;
  const { groups, barWidth, scaleKm } = chart;
  const expanded = groups.find((g) => g.items.length > 1 && g.items[0].store.id === pickedGroup);
  function pick(group: Group) {
    if (group.items.length === 1) {
      setPickedGroup("");
      onSelect(group.items[0].store.id);
    } else setPickedGroup(group.items[0].store.id);
  }
  return (
    <>
      <div className={s.canvas}>
        <svg
          className={s.plot}
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label="门店相对位置，北向朝上"
        >
          <g aria-hidden="true" className={s.grid}>
            {[80, 160, 240, 320, 400, 480, 560].map((x) => (
              <line key={`x${x}`} x1={x} y1={0} x2={x} y2={H} />
            ))}
            {[58, 116, 174, 232, 290].map((y) => (
              <line key={`y${y}`} x1={0} y1={y} x2={W} y2={y} />
            ))}
          </g>
          <g transform={`translate(${W - 31} 23)`} className={s.compass} aria-hidden="true">
            <path d="M0 0 L-5 15 L0 12 L5 15 Z" />
            <text y="31" textAnchor="middle">
              北
            </text>
          </g>
          {groups.map((g, index) => {
            const first = g.items[0],
              multi = g.items.length > 1;
            const active = g.items.some((i) => i.store.id === selected);
            const label = multi ? `查看邻近的 ${g.items.length} 家门店` : `查看${first.store.name}`;
            const text = multi ? `${g.items.length} 家` : first.store.name;
            const showName =
              active ||
              (groups.length <= 6 &&
                !groups.some(
                  (other) =>
                    other !== g && Math.abs(other.x - g.x) < 125 && Math.abs(other.y - g.y) < 43,
                ));
            return (
              <g
                key={first.store.id}
                className={s.pin}
                data-active={active}
                data-building={!multi && first.position.precision === "building"}
                transform={`translate(${g.x} ${g.y})`}
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={active}
                onClick={() => pick(g)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    pick(g);
                  }
                }}
              >
                <title>{label}</title>
                <circle className={s.hit} r="24" />
                <circle className={s.focusRing} r="20" />
                <circle className={s.disc} r="14" />
                <text className={s.pinNum} y="4.7" textAnchor="middle">
                  {multi ? `×${g.items.length}` : index + 1}
                </text>
                {showName && (
                  <text className={s.pinLabel} y="32" textAnchor="middle">
                    {text.length > 10 ? text.slice(0, 9) + "…" : text}
                  </text>
                )}
              </g>
            );
          })}
          <g transform={`translate(22 ${H - 20})`} aria-hidden="true" className={s.scale}>
            <path d={`M0 -5 V0 H${barWidth} V-5`} />
            <text x={barWidth / 2} y="-9" textAnchor="middle">
              {Number(scaleKm.toPrecision(3))} 公里
            </text>
          </g>
        </svg>
      </div>
      {expanded && (
        <div className={s.cluster} aria-label="邻近门店">
          <span>邻近点位</span>
          {expanded.items.map(({ store }) => (
            <button
              key={store.id}
              type="button"
              aria-pressed={store.id === selected}
              onClick={() => onSelect(store.id)}
            >
              {store.name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function StoreDetail({ entry }: { entry: Entry }) {
  const [copy, setCopy] = useState<"done" | "manual" | null>(null);
  const { store, position } = entry;
  const city = cityKeyForMap(store.city);
  const address = store.address.trim();
  const prefix = address.includes(city)
    ? ""
    : city + (address.includes(store.district) ? "" : store.district);
  const coordinateText = position ? `${position.lat}, ${position.lng}` : "";
  const copyText = address ? prefix + address : coordinateText;
  const copyLabel = address ? "地址" : "坐标";
  const source = storePage(store);
  const coordinateSource = position ? coordinatePage(store) : null;
  const sources = new Map<string, string>();
  for (const entry of [{ title: store.sourceTitle, url: source }, ...(store.sources ?? [])]) {
    if (entry.url && publicSource(entry.url) && !sources.has(entry.url))
      sources.set(entry.url, entry.title || new URL(entry.url).hostname);
  }
  return (
    <section className={s.detail} aria-label="选中门店详情">
      <div className={s.detailTitle}>
        <MapPin size={19} aria-hidden="true" />
        <h4>{store.name}</h4>
      </div>
      <div className={s.fine}>
        {[
          city,
          store.district,
          position ? (position.precision === "building" ? "所在建筑坐标" : "门店坐标") : "坐标待核",
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>
      {address ? (
        <address>{address}</address>
      ) : (
        <div>
          <p>{["门牌待核", store.landmarkHint].filter(Boolean).join(" · ")}</p>
          {coordinateText && <p className={s.fine}>WGS84 纬度、经度　{coordinateText}</p>}
        </div>
      )}
      <div className={s.actions}>
        {copyText && (
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(copyText);
                setCopy("done");
                window.setTimeout(() => setCopy(null), 2000);
              } catch {
                setCopy("manual");
              }
            }}
          >
            {copy === "done" ? <Check size={14} /> : <Copy size={14} />}
            {(copy === "done" ? "已复制" : "复制") + copyLabel}
          </button>
        )}
      </div>
      {store.historicalOnly && (
        <p className={s.fine}>这家店仅在历史活动资料中查到，近期营业情况待核。</p>
      )}
      <div className={s.sourceLine}>
        <span>{store.origin === "team" ? "团队登记来源" : "门店资料来源"}</span>
        {[...sources].map(([url, title]) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
            {title}
            {url === coordinateSource ? "（含定位依据）" : ""}
            <ArrowUpRight size={13} />
          </a>
        ))}
        {coordinateSource && !sources.has(coordinateSource) && (
          <a href={coordinateSource} target="_blank" rel="noopener noreferrer">
            {store.coordinateSourceTitle ??
              (store.origin === "team" ? "团队登记的定位来源" : "公开定位来源")}
            <ArrowUpRight size={13} />
          </a>
        )}
        {coordinateSource?.startsWith("https://explore.overturemaps.org/") && (
          <a href="https://cdla.dev/permissive-2-0/" target="_blank" rel="noopener noreferrer">
            Overture Maps / Meta · CDLA-Permissive 2.0
          </a>
        )}
      </div>
      <p className={s.fine}>
        {store.lastChecked ? (
          <>
            资料核验日期 <time dateTime={store.lastChecked}>{store.lastChecked}</time>
          </>
        ) : (
          "资料核验日期未记录"
        )}
      </p>
      {copy === "manual" && (
        <p role="status" className={s.fine}>
          请长按或选中上方{copyLabel}复制。
        </p>
      )}
    </section>
  );
}

function StoreMapPanel({
  initialStore,
  initialCity,
  canEdit,
  publicMapStores,
  cityCatalogCounts,
}: Props) {
  const feed = useSharedEntries("stores");
  const entries = useMemo(
    () =>
      [...publicMapStores, ...teamStores(feed.rows)].map((store) => ({
        store,
        position: mapPosition(store),
      })),
    [feed.rows, publicMapStores],
  );
  const cities = useMemo(
    () =>
      Array.from(new Set(entries.map(({ store }) => cityKeyForMap(store.city))))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "zh-CN")),
    [entries],
  );
  const directoryGaps = useMemo(() => {
    const counts = new Map<string, number>();
    for (const store of publicMapStores)
      if (!store.historicalOnly) counts.set(store.city, 1 + (counts.get(store.city) ?? 0));
    return cityCatalogCounts
      .flatMap(([name, reported, url]) => {
        const known = counts.get(name) ?? 0;
        return reported > known ? [{ name, reported, known, url }] : [];
      })
      .sort((a, b) => b.reported - b.known - (a.reported - a.known));
  }, [publicMapStores, cityCatalogCounts]);
  const entryAtStart = entries.find(({ store }) => store.id === initialStore);
  const givenCity = initialCity?.trim() ? cityKeyForMap(initialCity) : "";
  const [city, setCity] = useState(() =>
    entryAtStart
      ? cityKeyForMap(entryAtStart.store.city)
      : cities.includes(givenCity)
        ? givenCity
        : "",
  );
  const [district, setDistrict] = useState("");
  const districts = useMemo(
    () =>
      [
        ...new Set(
          entries
            .filter(({ store }) => city && cityKeyForMap(store.city) === city)
            .map(({ store }) => store.district)
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, "zh-CN")),
    [city, entries],
  );
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(entryAtStart?.store.id || "");
  const [mode, setMode] = useState<"distribution" | "street">("street");
  const [edit, setEdit] = useState(false);
  const [requestedPage, setPage] = useState<number | null>(null);
  const [showAllCities, setShowAllCities] = useState(false);
  const normalized = query.trim().toLocaleLowerCase("zh-CN");
  const filtered = useMemo(() => {
    const words = normalized.split(/\s+/).filter(Boolean);
    return entries.filter(({ store: st }) => {
      if (city && cityKeyForMap(st.city) !== city) return false;
      if (district && st.district !== district) return false;
      if (sourceFilter === "historical" && !st.historicalOnly) return false;
      if (sourceFilter === "current" && st.historicalOnly) return false;
      if (
        sourceFilter === "amap" &&
        ![st.sourceUrl, ...(st.sources ?? []).map((src) => src.url)].some((u) =>
          /^https?:\/\/(?:[\w-]+\.)?(?:amap|gaode)\.com\//i.test(u),
        )
      )
        return false;
      if (!words.length) return true;
      const text = [st.name, st.city, st.district, st.address, st.landmarkHint]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("zh-CN");
      return words.every((word) => text.includes(word));
    });
  }, [entries, city, district, normalized, sourceFilter]);
  const filteredStores = useMemo(() => filtered.map((entry) => entry.store), [filtered]);
  const coverage = useMemo(() => {
    const counts = new Map<string, { name: string; total: number; located: number }>();
    for (const { store, position } of filtered) {
      const name = cityKeyForMap(store.city);
      const count = counts.get(name) ?? { name, total: 0, located: 0 };
      count.total++;
      if (position) count.located++;
      counts.set(name, count);
    }
    return [...counts.values()].sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name, "zh-CN"),
    );
  }, [filtered]);
  const located = useMemo(
    () => filtered.filter((entry): entry is Located => entry.position !== null),
    [filtered],
  );
  const pending = useMemo(() => filtered.filter((entry) => !entry.position), [filtered]);
  const ordered = useMemo(() => [...located, ...pending], [located, pending]);
  const selectedIndex = ordered.findIndex(({ store }) => store.id === selectedId);
  const selected = ordered[selectedIndex];
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const page = Math.min(
    pages,
    requestedPage ?? (selectedIndex < 0 ? 1 : Math.floor(selectedIndex / PAGE_SIZE) + 1),
  );
  const visible = ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  function chooseCity(next: string) {
    setCity(next);
    setDistrict("");
    setSelectedId("");
    setPage(null);
  }
  function chooseDistrict(next: string) {
    setDistrict(next);
    setSelectedId("");
    setPage(null);
  }
  function chooseStore(id: string) {
    const record = filtered.find(({ store }) => store.id === id);
    if (record) {
      setSelectedId(id);
      setPage(null);
      setCity(cityKeyForMap(record.store.city));
    }
  }
  function reset() {
    chooseCity("");
    setQuery("");
    setSourceFilter("all");
  }
  function list(title: string, rows: Entry[], total: number) {
    if (!rows.length) return null;
    return (
      <section className={s.listGroup}>
        <h4>
          {title}
          <span>{total}</span>
        </h4>
        <ul>
          {rows.map(({ store }) => (
            <li key={store.id}>
              <button
                type="button"
                aria-pressed={store.id === selectedId}
                onClick={() => chooseStore(store.id)}
              >
                <span>
                  <strong>{store.name}</strong>
                  <small>
                    {[
                      store.historicalOnly ? "仅历史活动名单" : "",
                      !city ? store.city : "",
                      store.district,
                      store.address,
                      store.landmarkHint,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <section className={s.panel} aria-label="林里门店地图">
      <header className={s.header}>
        <div>
          <h2>林里门店地图</h2>
          <p>
            已收录 {entries.length} 条门店记录，覆盖 {cities.length}{" "}
            座城市。资料来自高德、公开门店名录和活动名单，营业状态以门店当日为准。
          </p>
        </div>
        {canEdit && (
          <button
            className={s.manage}
            aria-expanded={edit}
            type="button"
            onClick={() => setEdit(!edit)}
          >
            维护门店
          </button>
        )}
      </header>
      {edit && canEdit && (
        <div className={s.editor}>
          <EventEditor group="stores" rows={feed.rows} save={feed.save} />
        </div>
      )}
      <div className={s.filters}>
        <label>
          城市
          <select value={city} onChange={(e) => chooseCity(e.target.value)}>
            <option value="">全部城市</option>
            {cities.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        {city && districts.length > 0 && (
          <label>
            区县
            <select value={district} onChange={(e) => chooseDistrict(e.target.value)}>
              <option value="">全部区县</option>
              {districts.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          收录依据
          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setSelectedId("");
              setPage(null);
            }}
          >
            <option value="all">全部记录</option>
            <option value="current">门店名录与地图</option>
            <option value="amap">有高德出处</option>
            <option value="historical">仅历史活动名单</option>
          </select>
        </label>
        <label className={s.search}>
          搜索门店
          <span>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedId("");
                setPage(null);
              }}
              placeholder="门店名、地标、区县或地址"
            />
          </span>
        </label>
        <button
          type="button"
          className={s.reset}
          disabled={!city && !query && sourceFilter === "all"}
          onClick={reset}
        >
          返回全部
        </button>
      </div>
      {!city && !query && sourceFilter === "all" && directoryGaps.length > 0 && (
        <details className={s.gaps}>
          <summary>查看 {directoryGaps.length} 座城市的待补门店线索</summary>
          <p>
            公开目录按城市汇总共 {directoryCoverage.cities} 座城市、
            {directoryCoverage.reported.toLocaleString("zh-CN")} 家。
            <a href={directoryCoverage.url} target="_blank" rel="noopener noreferrer">
              查看名录来源
            </a>
          </p>
          <p>
            这些城市的公开品牌索引报数高于已查到的门店记录。索引可能滞后，仅有数量的线索不计入地图。
          </p>
          <ul>
            {directoryGaps.map((d) => (
              <li key={d.name}>
                <a href={d.url} target="_blank" rel="noopener noreferrer">
                  {d.name} · 索引 {d.reported} 家 <ArrowUpRight size={12} />
                </a>
                <span>名录与地图已收录 {d.known} 家</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className={s.layout}>
        <div className={s.board}>
          <div className={s.boardHead}>
            <div className={s.modes} role="group" aria-label="地图视图">
              <button
                type="button"
                aria-pressed={mode === "distribution"}
                onClick={() => setMode("distribution")}
              >
                门店分布
              </button>
              <button
                type="button"
                aria-pressed={mode === "street"}
                onClick={() => setMode("street")}
              >
                街道地图
              </button>
            </div>
            <a
              className={s.amap}
              href={publicAmapLink(city, selected?.store)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {selected
                ? directAmapPlace(selected.store)
                  ? "打开高德门店页"
                  : "在高德搜索这家店"
                : "在高德查林里"}{" "}
              <ArrowUpRight size={13} />
            </a>
          </div>
          {mode === "street" && (
            <StoreStreetMap
              city={city}
              store={selected?.store || null}
              stores={filteredStores}
              onSelect={chooseStore}
              district={district}
              onDistrict={chooseDistrict}
              onCity={chooseCity}
            />
          )}
          {!city ? (
            <div className={s.overview}>
              <h3>选择城市查看门店</h3>
              <div>
                {(showAllCities ? coverage : coverage.slice(0, 12)).map(
                  ({ name, total, located }) => (
                    <button type="button" key={name} onClick={() => chooseCity(name)}>
                      <strong>{name}</strong>
                      <span>
                        收录 {total} 家 · 已定位 {located} 家
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ),
                )}
              </div>
              {coverage.length > 12 && (
                <button
                  className={s.citiesToggle}
                  type="button"
                  aria-expanded={showAllCities}
                  onClick={() => setShowAllCities((v) => !v)}
                >
                  {showAllCities ? "收起城市名录" : `展开全部 ${coverage.length} 座城市`}
                </button>
              )}
              {!filtered.length && <p>没有匹配门店。</p>}
            </div>
          ) : mode === "distribution" ? (
            <>
              <div className={s.plotHeading}>
                <h3>{city}</h3>
                <span>位置示意 · 无街道底图</span>
              </div>
              <Plot
                key={city}
                items={located}
                selected={selected?.store.id || ""}
                onSelect={chooseStore}
              />
              <div className={s.caption}>
                <div className={s.legend}>
                  <span>
                    <i />
                    门店坐标
                  </span>
                  <span>
                    <i />
                    所在建筑
                  </span>
                </div>
                {located.some(({ store }) =>
                  /\.gov\.hk(?:[/?#]|$)/i.test(coordinatePage(store) || ""),
                ) && (
                  <a
                    href="https://portal.csdi.gov.hk/csdi-webpage/doc/TNC"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    定位数据来自香港特别行政区政府及 CSDI
                  </a>
                )}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  © OpenStreetMap 贡献者
                </a>
              </div>
            </>
          ) : null}
          {selected && <StoreDetail key={selected.store.id} entry={selected} />}
        </div>
        <aside className={s.directory} aria-label="门店名录">
          <div className={s.listHead}>
            <h3>门店名录</h3>
            <span aria-live="polite">{filtered.length} 家</span>
          </div>
          {pages > 1 && (
            <nav aria-label="门店名录翻页" className={s.pager}>
              <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
                上一页
              </button>
              <select
                value={page}
                aria-label="门店名录页码"
                onChange={(e) => setPage(Number(e.target.value))}
              >
                {Array.from({ length: pages }, (_, i) => (
                  <option value={i + 1} key={i + 1}>
                    第 {i + 1} / {pages} 页
                  </option>
                ))}
              </select>
              <button type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>
                下一页
              </button>
            </nav>
          )}
          {list(
            "已定位",
            visible.filter((entry) => entry.position),
            located.length,
          )}
          {list(
            "坐标待核",
            visible.filter((entry) => !entry.position),
            pending.length,
          )}
          {!filtered.length && <p className={s.noMatches}>没有匹配门店，请调整搜索或城市。</p>}
        </aside>
      </div>
    </section>
  );
}

export default function StoreMap(props: Props) {
  return (
    <StoreMapPanel key={`${props.initialCity || ""}/${props.initialStore || ""}`} {...props} />
  );
}
