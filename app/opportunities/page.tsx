import { registeredEvents, venueSeeds, campaignSeeds } from "../../lib/uplift/catalog";
import { mergeEntries } from "../../lib/uplift/register";
import { schedule, venueModel, coveredThrough } from "../../lib/uplift/operations";
import { head, readScores } from "../../lib/uplift/sales-store";
import { shanghaiDate } from "../../lib/opportunities/events-model";
import { notFound } from "next/navigation";
import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
import { publicMapStores } from "../../lib/opportunities/store-map-data";
import { publicEvents, publicCatalogDate } from "../../lib/opportunities/events-data";
import { cityCatalogCounts } from "../../lib/opportunities/national-city-index";
import Link from "next/link";
import { Repeat2, MapPin, MapPinned, Handshake, ChartColumn } from "lucide-react";
import { archivePageContext } from "../archive-ui/server";
import { ArchiveLogin } from "../archive-ui/archive-app";
import { SiteHeader } from "../archive-ui/site-chrome";
import { previewEnabled } from "../../lib/archive/store";
import { listEntries, teamReadable, type Group } from "../../lib/opportunities/entries";
import { resultEntries } from "../../lib/opportunities/results-catalog";
import { motiveRecords } from "../../lib/opportunities/motives-seeds";
import { opportunityPartners } from "../../lib/opportunities/partners-directory";
import MotivesPanel from "./motives-panel";
import CampaignStoreList from "./store-campaign";
import StoreMap from "./store-map";
import EventsView from "./events-view";
import PartnersPanel from "./partners-panel";
import SourceLookup from "./source-lookup";
import { ResultsPanel } from "./results-panel";
import { SharedEntries, type EntryGroups } from "./shared-entries";
import s from "./opportunities.module.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "机会情报台 · AUSPEX" };
const sections = [
  { id: "motives", name: "复访动机", icon: Repeat2 },
  { id: "events", name: "活动与门店", icon: MapPin },
  { id: "stores", name: "门店地图", icon: MapPinned },
  { id: "partners", name: "合作资源", icon: Handshake },
  { id: "results", name: "玩法成效", icon: ChartColumn },
] as const;
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string | string[];
    store?: string | string[];
    city?: string | string[];
  }>;
}) {
  const ctx = await archivePageContext();
  if (!ctx) return <ArchiveLogin />;
  if (!ownsPrivateRooms(ctx.user)) notFound();
  const query = await searchParams;
  const view = sections.find((v) => v.id === query.view)?.id ?? "motives";
  const loadedGroups: Group[] = view === "events" ? ["events", "stores"] : [view];
  const [loaded, directory] = await Promise.all([
    Promise.all(
      loadedGroups.map(async (group) => ({
        group,
        rows: await listEntries(ctx.store, ctx, group).catch(() => null),
      })),
    ),
    view === "motives"
      ? ctx.repo
          .list()
          .then((rows) =>
            rows.map((r) => ({
              id: r.id,
              title: r.title,
              referenceId:
                r.imported?.datasetId === "auspex-tea-history-2024-2025"
                  ? r.imported.externalId
                  : undefined,
            })),
          )
          .catch(() => null)
      : Promise.resolve([]),
  ]);
  const venueOptions =
    view === "events" ? mergeEntries(venueSeeds, await listEntries(ctx.store, ctx, "venues")) : [];
  let counts: Record<string, number> = {};
  if (view === "events") {
    const receipt = await head(ctx.store, ctx.user.id);
    if (receipt) {
      const scheduleData = await schedule(ctx);
      counts = Object.fromEntries(
        venueModel(
          scheduleData.venues,
          scheduleData.shows,
          await readScores(ctx.store, ctx.user.id, receipt),
          shanghaiDate(),
          coveredThrough(receipt),
        ).map((v) => [v.id, v.basin.stores.length]),
      );
    }
  }
  const campaigns =
    view === "motives"
      ? mergeEntries(campaignSeeds, await listEntries(ctx.store, ctx, "campaigns")).map((c) => ({
          id: c.id,
          name: c.fields.name,
        }))
      : [];
  const initial: EntryGroups = Object.fromEntries(
    loaded.filter((item) => item.rows !== null).map((item) => [item.group, item.rows]),
  );
  const visibleCases = directory ?? [];
  const unavailable = directory === null || loaded.some((item) => item.rows === null);
  const canEdit = ctx.canEdit && !unavailable;
  return (
    <>
      <SiteHeader
        viewer={{
          privateRooms: true,
          displayName: ctx.user.displayName,
          email: ctx.user.email,
          isAdmin: ctx.admin,
          canEditArchive: ctx.canEdit,
        }}
        preview={previewEnabled()}
      />
      <main className={s.room}>
        <header className={s.hero}>
          <h1>机会情报台</h1>
        </header>
        <nav className={s.tabs} aria-label="机会情报栏目">
          {sections.map(({ id, name, icon: Icon }) => (
            <Link
              key={id}
              href={"/opportunities?view=" + id}
              prefetch={false}
              aria-current={id === view ? "page" : undefined}
            >
              <Icon aria-hidden size={16} />
              {name}
            </Link>
          ))}
        </nav>
        {unavailable && (
          <p role="status" className={s.warning}>
            团队资料暂时未能载入。可先查看已有公开资料，刷新后再试。
          </p>
        )}
        {view !== "stores" && (
          <p>
            <Link
              href={
                "/uplift?view=" +
                (
                  {
                    motives: "play",
                    events: "forecast",
                    partners: "slots",
                    results: "benchmarks",
                  } as const
                )[view]
              }
            >
              {
                (
                  {
                    motives: "查看玩法后劲",
                    events: "打开场馆预判与复盘",
                    partners: "查看 IP 档期雷达",
                    results: "查看林里目标基准",
                  } as const
                )[view]
              }{" "}
              →
            </Link>
          </p>
        )}
        <SharedEntries key={ctx.user.id + ":" + view} initial={initial}>
          {view === "motives" && (
            <MotivesPanel
              campaigns={campaigns}
              visibleCases={visibleCases}
              records={motiveRecords(visibleCases, teamReadable(ctx))}
              canEdit={canEdit}
            />
          )}
          {view === "events" && (
            <EventsView
              publicMapStores={publicMapStores}
              publicEvents={[...publicEvents, ...registeredEvents]}
              venueOptions={venueOptions.map((v) => ({
                id: v.id,
                name: v.fields.name,
                city: v.fields.city,
                district: v.fields.district,
              }))}
              counts={counts}
              publicCatalogDate={publicCatalogDate}
              canEdit={canEdit}
            />
          )}
          {view === "stores" && (
            <StoreMap
              publicMapStores={publicMapStores}
              cityCatalogCounts={cityCatalogCounts}
              key={JSON.stringify([query.store, query.city])}
              initialStore={typeof query.store === "string" ? query.store : undefined}
              initialCity={typeof query.city === "string" ? query.city : undefined}
              canEdit={canEdit}
            />
          )}
          {view === "partners" && (
            <PartnersPanel resources={opportunityPartners(ctx)} canEdit={canEdit} />
          )}
          {view === "results" && <ResultsPanel seed={resultEntries(ctx)} canEdit={canEdit} />}
        </SharedEntries>
        {view === "stores" ? <CampaignStoreList /> : <SourceLookup view={view} />}
      </main>
    </>
  );
}
