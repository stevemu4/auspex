"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CalendarDays, MapPin, Search } from "lucide-react";
import {
  cityKey,
  localStores,
  operatingPlan,
  shanghaiDate,
  teamEvents,
  teamStores,
  upcoming,
  windowEnd,
  type CalendarEvent,
  type EventGroup,
  type LinleeStore,
} from "../../lib/opportunities/events-model";
import { useSharedEntries } from "./shared-entries";
import EventEditor from "./events-editor";
import s from "./events-view.module.css";

function dates(e: CalendarEvent) {
  return e.startDate === e.endDate ? e.startDate : e.startDate + " 至 " + e.endDate;
}
function Source({ url, label }: { url: string; label: string }) {
  return (
    <a className={s.source} href={url} target="_blank" rel="noopener noreferrer">
      {label}
      <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}
function SelectedEvent({
  event,
  stores,
  counts,
}: {
  counts: Record<string, number>;
  event: CalendarEvent;
  stores: LinleeStore[];
}) {
  const [scope, setScope] = useState("city");
  const [limit, setLimit] = useState(8);
  const local = localStores(event, stores);
  const listed = scope === "district" ? local.filter((item) => item.sameDistrict) : local;
  const districtCount = local.filter((item) => item.sameDistrict).length;
  return (
    <article className={s.detail} aria-label="活动详情">
      <div className={s.eventHeader}>
        <div className={s.eyebrow}>
          {event.origin === "public" ? "公开资料" : "团队资料"}
          <span>／</span>
          {event.kind}
        </div>
        <h3>{event.title}</h3>
        {event.venueId && (
          <Link href={"/uplift?view=forecast&event=" + encodeURIComponent(event.id)}>
            {counts[event.venueId] !== undefined
              ? "辐射门店 " + counts[event.venueId] + " 家 · "
              : ""}
            查看预判 →
          </Link>
        )}
        <div className={s.date}>
          <CalendarDays size={16} aria-hidden="true" />
          {dates(event)}
        </div>
      </div>
      <section className={s.section}>
        <h4>活动信息</h4>
        <dl className={s.facts}>
          <dt>地点</dt>
          <dd>
            {event.city} · {event.venue}
          </dd>
          {event.route && (
            <>
              <dt>路线</dt>
              <dd>{event.route}</dd>
            </>
          )}
          {event.districts && (
            <>
              <dt>已知区域</dt>
              <dd>{event.districts}</dd>
            </>
          )}
          <dt>活动时段</dt>
          <dd>{event.time || "资料未列具体时刻"}</dd>
          <dt>面向人群</dt>
          <dd>{event.audience}</dd>
        </dl>
        <Source url={event.sourceUrl} label={event.sourceTitle} />
      </section>
      <section className={s.section}>
        <div className={s.sectionHead}>
          <h4>林里门店</h4>
          <span>
            {districtCount} 家同区 · {local.length} 家同城
          </span>
        </div>
        {local.length > 0 ? (
          <>
            <p className={s.help}>
              按活动覆盖区县与门店地址匹配。请核对实际步行路线、交通管制和当天营业时间。
            </p>
            <label className={s.storeScope}>
              匹配范围
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  setLimit(8);
                }}
              >
                <option value="city">全部同城门店</option>
                <option value="district">仅活动同区门店</option>
              </select>
            </label>
            {listed.length === 0 && (
              <p className={s.help}>
                已收录的同城门店中，没有地址落在活动已知区县。可切换至全部同城门店。
              </p>
            )}
            <ul className={s.stores}>
              {listed.slice(0, limit).map(({ store, sameDistrict }) => (
                <li key={store.id}>
                  <div className={s.storeRow}>
                    <Link
                      href={"/opportunities?view=stores&store=" + encodeURIComponent(store.id)}
                      prefetch={false}
                      className={s.source}
                      title={"在地图中查看" + store.name}
                    >
                      <strong>{store.name}</strong>
                      <MapPin size={14} aria-hidden="true" />
                    </Link>
                    <span className={sameDistrict ? s.district : s.city}>
                      {sameDistrict ? "活动同区" : "同城待核"}
                    </span>
                  </div>
                  <p>
                    {store.district ? store.district + " · " : ""}
                    {store.address || [store.landmarkHint, "门牌待核"].filter(Boolean).join(" · ")}
                  </p>
                  <Source
                    url={store.sourceUrl}
                    label={(store.origin === "team" ? "团队录入 · " : "") + store.sourceTitle}
                  />
                </li>
              ))}
            </ul>
            {listed.length > 8 && (
              <div className={s.tools}>
                <span className={s.help}>
                  已显示 {Math.min(limit, listed.length)} / {listed.length} 家
                </span>
                {limit < listed.length && (
                  <button type="button" className={s.quiet} onClick={() => setLimit((n) => n + 8)}>
                    再看 {Math.min(8, listed.length - limit)} 家
                  </button>
                )}
                {limit > 8 && (
                  <button type="button" className={s.reset} onClick={() => setLimit(8)}>
                    收起
                  </button>
                )}
                <Link
                  className={s.source}
                  href={"/opportunities?view=stores&city=" + encodeURIComponent(event.city)}
                  prefetch={false}
                >
                  在地图中查同城门店 <MapPin size={14} aria-hidden="true" />
                </Link>
              </div>
            )}
          </>
        ) : (
          <p className={s.help}>门店名录尚未收录该城市的地址。补入有出处的林里门店后即可匹配。</p>
        )}
      </section>
      <section className={s.section}>
        <div className={s.sectionHead}>
          <h4>门店行动建议</h4>
          <span className={s.pending}>待门店及主办方确认</span>
        </div>
        <dl className={s.facts}>
          {operatingPlan(event.kind).map((text, index) => (
            <div className={s.planRow} key={text}>
              <dt>{["重点时段", "备货排班", "现场权益"][index]}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}
export default function EventsView({
  canEdit = false,
  publicEvents,
  venueOptions = [],
  counts = {},
  publicCatalogDate,
  publicMapStores,
}: {
  canEdit?: boolean;
  publicEvents: CalendarEvent[];
  venueOptions?: { id: string; name: string; city?: string; district?: string }[];
  counts?: Record<string, number>;
  publicCatalogDate: string;
  publicMapStores: LinleeStore[];
}) {
  const eventFeed = useSharedEntries("events");
  const storeFeed = useSharedEntries("stores");
  const events = [...publicEvents, ...teamEvents(eventFeed.rows)];
  const stores = [
    ...publicMapStores.filter((store) => !store.historicalOnly),
    ...teamStores(storeFeed.rows),
  ];
  const [anchor, setAnchor] = useState(() => shanghaiDate());
  const [weeks, setWeeks] = useState(4);
  const [city, setCity] = useState("");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [id, setId] = useState("");
  const [editGroup, setEditGroup] = useState<EventGroup | null>(null);
  const result = upcoming(events, { anchor, weeks, city, kind, query });
  const shown = result.find((e) => e.id === id) || result[0];
  const cities = [...new Set(events.map((e) => cityKey(e.city)))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  const kinds = [...new Set(events.map((e) => e.kind))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  function reset() {
    setAnchor(shanghaiDate());
    setWeeks(4);
    setCity("");
    setKind("");
    setQuery("");
    setId("");
  }
  return (
    <section className={s.panel} aria-labelledby="events-title">
      <header className={s.top}>
        <div>
          <h2 id="events-title">活动与门店机会</h2>
          <p>查找有正式排期的场次，按活动路线和地址筛出可联系的林里门店。</p>
        </div>
        {canEdit && (
          <div className={s.tools}>
            {(["events", "stores"] as const).map((g) => (
              <button
                type="button"
                key={g}
                className={s.quiet}
                aria-controls="events-maintenance"
                aria-expanded={editGroup === g}
                onClick={() => setEditGroup(editGroup === g ? null : g)}
              >
                {g === "events" ? "维护活动" : "维护门店"}
              </button>
            ))}
          </div>
        )}
      </header>
      {canEdit && editGroup && (
        <div id="events-maintenance" className={s.editor}>
          <EventEditor
            venueOptions={venueOptions}
            key={editGroup}
            group={editGroup}
            rows={editGroup === "events" ? eventFeed.rows : storeFeed.rows}
            save={editGroup === "events" ? eventFeed.save : storeFeed.save}
          />
        </div>
      )}
      <div className={s.filters} role="group" aria-label="活动筛选">
        <label>
          起算日期
          <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
        </label>
        <label>
          未来时段
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[1, 2, 4, 8, 12, 26].map((n) => (
              <option key={n} value={n}>
                {n} 周内
              </option>
            ))}
          </select>
        </label>
        <label>
          城市
          <select value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">全部城市</option>
            {cities.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          项目类型
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">全部类型</option>
            {kinds.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label className={s.projectSearch}>
          搜索项目
          <span>
            <Search aria-hidden="true" size={15} />
            <input
              type="search"
              value={query}
              placeholder="项目、场馆或路线"
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
        </label>
      </div>
      <div className={s.resultLine}>
        <p role="status">
          {anchor && windowEnd(anchor, weeks)
            ? anchor + " 至 " + windowEnd(anchor, weeks) + " · "
            : ""}
          {result.length} 场活动
        </p>
        <button className={s.reset} onClick={reset} type="button">
          重置筛选
        </button>
      </div>
      {shown ? (
        <div className={s.layout}>
          <div className={s.choices} aria-label="活动列表">
            {result.map((e) => (
              <button
                key={e.id}
                className={s.choice}
                type="button"
                aria-pressed={e.id === shown.id}
                onClick={() => setId(e.id)}
              >
                <span className={s.choiceMeta}>
                  {e.city}
                  <span>·</span>
                  {e.kind}
                </span>
                <strong>{e.title}</strong>
                <small>{dates(e)}</small>
              </button>
            ))}
          </div>
          <label className={s.mobileChoice}>
            查看场次
            <select value={shown.id} onChange={(e) => setId(e.target.value)}>
              {result.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.city} · {e.title}
                </option>
              ))}
            </select>
          </label>
          <SelectedEvent key={shown.id} event={shown} stores={stores} counts={counts} />
        </div>
      ) : (
        <div className={s.empty}>
          <MapPin size={22} aria-hidden="true" />
          <h3>当前范围内暂无已收录活动</h3>
          <p>可放宽周数、更换城市，或调整起算日期查看已公布的场次。</p>
          <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "center" }}>
            {weeks < 12 && (
              <button type="button" onClick={() => setWeeks(12)}>
                放宽至未来 12 周
              </button>
            )}
            {city && (
              <button type="button" onClick={() => setCity("")}>
                查看全部城市
              </button>
            )}
          </div>
        </div>
      )}
      <p className={s.footer}>
        活动资料核对日期 {publicCatalogDate}，共 {publicEvents.length} 场。门店名录收录{" "}
        {publicMapStores.length} 家，核验日期见门店详情。排期以最新主办方公告为准。
      </p>
    </section>
  );
}
