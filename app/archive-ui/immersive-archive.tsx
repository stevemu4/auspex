"use client";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { Brand, CaseSummary } from "../../lib/archive/domain";
import { useCabinetClientCache } from "./cabinet-directory";
import { CabinetCache } from "./cabinet-cache";
import { roomDossiers } from "../../lib/archive/room-adapter";
import { ArchiveRoom } from "./archive-room/ArchiveRoom";
import s from "./archive-room/ArchiveRoom.module.css";

export function ImmersiveArchive({
  brands,
  cases,
  caseCounts,
  preview,
  canEdit,
  onIngest,
}: {
  brands: Brand[];
  cases: CaseSummary[];
  caseCounts?: Record<string, number>;
  preview: boolean;
  canEdit: boolean;
  onIngest: () => void;
}) {
  const router = useRouter();
  const shared = useCabinetClientCache();
  const [local] = useState(() => new CabinetCache(0));
  const cache = shared ?? local;
  const { records, errors, brandRows, failedBrands } = useSyncExternalStore(
    cache.subscribe,
    cache.snapshot,
    cache.snapshot,
  );
  const load = useCallback((id: string) => cache.record(id), [cache]);
  const loadBrand = useCallback((id: string) => cache.brand(id, false), [cache]);
  const prefetch = useCallback((id: string) => cache.brand(id, true), [cache]);
  const dossiers = useMemo(
    () =>
      roomDossiers(
        brands,
        caseCounts ? Object.values(brandRows).flat() : cases,
        records,
        preview,
        caseCounts,
      ).map((d) => ({
        ...d,
        caseCount: brandRows[d.id]?.length ?? d.caseCount,
        caseListState:
          !caseCounts || brandRows[d.id]
            ? ("ready" as const)
            : failedBrands[d.id]
              ? ("error" as const)
              : ("loading" as const),
        cases: d.cases.map((c) =>
          errors[c.id] ? { ...c, loadState: "error" as const, loadError: errors[c.id] } : c,
        ),
      })),
    [brands, cases, records, preview, errors, caseCounts, brandRows, failedBrands],
  );
  return (
    <div className={s.roomHost} data-archive-room>
      {dossiers.length ? (
        <ArchiveRoom
          dossiers={dossiers}
          onCaseRequest={load}
          onBrandPrefetch={caseCounts ? prefetch : undefined}
          onBrandRequest={caseCounts ? loadBrand : undefined}
          onOpenFullCase={({ caseId }) => router.push(`/c/${encodeURIComponent(caseId)}`)}
          onAnalyze={({ caseId }) => router.push(`/c/${encodeURIComponent(caseId)}/workbench`)}
          onIntake={
            canEdit
              ? (ref) =>
                  ref ? router.push(`/c/${encodeURIComponent(ref.caseId)}/research`) : onIngest()
              : undefined
          }
        />
      ) : (
        <div className={s.emptyRoom}>
          <h1>档案柜还是空的</h1>
          <p>
            {canEdit ? "放入第一份材料，开始建立品牌卷宗。" : "管理员尚未共享案例，请稍后再来。"}
          </p>
          {canEdit && <button onClick={onIngest}>＋ 投料</button>}
        </div>
      )}
    </div>
  );
}
