import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Activity,
  CalendarClock,
  ChartNoAxesCombined,
  ClipboardCheck,
  Database,
  Goal,
  MapPin,
  PackageOpen,
  Radio,
  ScanLine,
  LockKeyhole,
} from "lucide-react";
import { archivePageContext } from "../archive-ui/server";
import { ArchiveLogin } from "../archive-ui/archive-app";
import { SiteHeader } from "../archive-ui/site-chrome";
import { requirePrivateRoomOwner } from "../../lib/archive/private-rooms";
import { previewEnabled } from "../../lib/archive/store";
import { shanghaiDate } from "../../lib/opportunities/events-model";
import { BusinessViews } from "./business-views";
import { FieldViews } from "./field-views";
import { url } from "./display";
import s from "./uplift.module.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "门店增量台 · AUSPEX", robots: { index: false, follow: false } };
const tabs = [
  { id: "forecast", name: "场次预判", icon: CalendarClock, group: "门店运营" },
  { id: "radar", name: "异常雷达", icon: Radio, group: "门店运营" },
  { id: "venues", name: "场馆辐射", icon: MapPin, group: "门店运营" },
  { id: "review", name: "冻结与复盘", icon: ClipboardCheck, group: "门店运营" },
  { id: "play", name: "玩法后劲", icon: Activity, group: "项目经营" },
  { id: "merch", name: "周边需求与 ROI", icon: PackageOpen, group: "项目经营" },
  { id: "benchmarks", name: "目标基准", icon: Goal, group: "项目经营" },
  { id: "slots", name: "IP 档期雷达", icon: ScanLine, group: "项目经营" },
  { id: "rhythm", name: "竞品节奏与冲击", icon: ChartNoAxesCombined, group: "项目经营" },
  { id: "data", name: "数据导入", icon: Database, group: "数据" },
];
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await archivePageContext();
  if (!ctx) return <ArchiveLogin />;
  try {
    requirePrivateRoomOwner(ctx.user);
  } catch {
    notFound();
  }
  const q = Object.fromEntries(
    Object.entries(await searchParams).filter(
      (kv): kv is [string, string] => typeof kv[1] === "string",
    ),
  );
  const active = tabs.find((t) => t.id === q.view) || tabs[0];
  return (
    <>
      <SiteHeader
        viewer={{
          ...ctx.user,
          isAdmin: ctx.admin,
          canEditArchive: ctx.canEdit,
          privateRooms: true,
        }}
        preview={previewEnabled()}
      />
      <main className={s.shell}>
        <header className={s.heading}>
          <div>
            <span className={s.lock}>
              <LockKeyhole size={13} /> 私人经营空间
            </span>
            <h1>门店增量台</h1>
          </div>
          <time>{shanghaiDate().replaceAll("-", " / ")}</time>
        </header>
        <div className={s.layout}>
          <nav aria-label="增量台功能" className={s.sidebar}>
            {["门店运营", "项目经营", "数据"].map((group) => (
              <div key={group}>
                <small>{group}</small>
                {tabs
                  .filter((t) => t.group === group)
                  .map((t) => (
                    <Link
                      aria-current={t.id === active.id ? "page" : undefined}
                      prefetch={false}
                      key={t.id}
                      href={url(t.id)}
                    >
                      <t.icon size={16} />
                      {t.name}
                    </Link>
                  ))}
              </div>
            ))}
          </nav>
          <div className={s.body}>
            <header className={s.sectionHead}>
              <h2>{active.name}</h2>
            </header>
            {active.group === "项目经营" ? (
              <BusinessViews ctx={ctx} view={active.id} q={q} />
            ) : (
              <FieldViews ctx={ctx} view={active.id} q={q} />
            )}
          </div>
        </div>
      </main>
    </>
  );
}
