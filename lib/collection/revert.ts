import type { BlobCaseRepository } from "../archive/repository.ts";
import type { CaseRecord, CampaignEvent } from "../archive/domain.ts";
import type { CollectionStore } from "./state.ts";
import type { WriteEntry } from "./import.ts";
type Status = CampaignEvent["status"];
/** A plan is bound to the exact case version it was computed from; applying it to any other version is refused. */
export type RevertAction = {
  requestId: string;
  caseId: string;
  baseVersion: number;
  action: "remove" | "skip";
  reason: string;
  removeEventIds: string[];
  removeEvidenceIds: string[];
  restoreEvents: { id: string; status: Status; evidenceIds: string[]; note: string }[];
  reopenPendingIds: string[];
  dropPendingIds: string[];
  clearStart: boolean;
};
const rank: Record<Status, number> = { unverified: 1, planned: 2, recorded: 3 };
/** Dry run: what reverting one of the collector's own writes would change. Never deletes a case or history.
 * Skipped when the write never landed, when a person changed the case later, or when a later reference to the
 * same phase cannot be explained from the journal. A phase that later sources still support is kept: only this
 * write's own reference is detached, and its status is re-derived from what the remaining sources support. */
export async function planRevert(
  state: CollectionStore,
  repo: BlobCaseRepository,
  filter: (e: WriteEntry) => boolean = () => true,
): Promise<RevertAction[]> {
  const journal = await state.list<WriteEntry>("writes");
  const entries = journal.filter(filter).sort((a, b) => b.at.localeCompare(a.at));
  const plan: RevertAction[] = [];
  const version = (id: string, v: number) =>
    repo.store.get<CaseRecord>(
      repo.root + `cases/${id}/versions/${String(v).padStart(10, "0")}.json`,
    );
  for (const e of entries) {
    const base = {
      requestId: e.requestId,
      caseId: e.caseId,
      baseVersion: 0,
      removeEventIds: [],
      removeEvidenceIds: [],
      restoreEvents: [],
      reopenPendingIds: [],
      dropPendingIds: [],
      clearStart: false,
    };
    const skip = (reason: string) => plan.push({ ...base, action: "skip", reason });
    const landed = await version(e.caseId, e.toVersion);
    if (landed?.requestId !== e.requestId) {
      skip("该写入未落地（意图已记，案卷未变）");
      continue;
    }
    const current = await repo.get(e.caseId);
    if (!current) {
      skip("案卷不存在");
      continue;
    }
    const later: (CaseRecord | null)[] = [];
    for (let v = e.toVersion + 1; v <= current.version; v++) later.push(await version(e.caseId, v));
    const human = later.find((r) => r && r.updatedBy !== "collector");
    if (human) {
      skip(`之后有人工修改（v${human.version}，${human.updatedBy}），需人工处理`);
      continue;
    }
    const own = e.evidenceId || e.addedEvidenceIds[0];
    // What a later journaled write says its attached reference supports for this phase; null if not explainable.
    const support = (eventId: string, ref: string): Status | null => {
      for (const w of journal) {
        if (w.requestId === e.requestId) continue;
        const u = (w.updatedEvents || []).find(
          (x) =>
            x.id === eventId &&
            x.after.evidenceIds.includes(ref) &&
            !x.before.evidenceIds.includes(ref),
        );
        if (u) return u.claim || null;
        if (w.addedEventIds.includes(eventId) && (w.evidenceId || w.addedEvidenceIds[0]) === ref)
          return null;
      }
      return null;
    };
    const restore: RevertAction["restoreEvents"] = [],
      remove: string[] = [];
    let blocked = "";
    for (const ev of current.campaign?.events || []) {
      const added = e.addedEventIds.includes(ev.id),
        upd = (e.updatedEvents || []).find((u) => u.id === ev.id);
      if (!added && !upd) continue;
      // References this write did not have: they came later and must each be explained by the journal.
      const baseline = added ? [] : upd!.before.evidenceIds,
        mine = added
          ? [own]
          : upd!.after.evidenceIds.filter((x) => !upd!.before.evidenceIds.includes(x));
      const laterRefs = ev.evidenceIds.filter((x) => !baseline.includes(x) && !mine.includes(x));
      const claims = laterRefs.map((r) => support(ev.id, r));
      if (claims.some((c) => c === null)) {
        blocked = `阶段 ${ev.kind} ${ev.date || ev.month || ""} 之后还有无法从写入清单解释的来源引用，需人工处理`;
        break;
      }
      if (added && !laterRefs.length) {
        remove.push(ev.id);
        continue;
      }
      if (
        !added &&
        !laterRefs.length &&
        ev.status === upd!.after.status &&
        JSON.stringify(ev.evidenceIds) === JSON.stringify(upd!.after.evidenceIds)
      ) {
        restore.push({ id: ev.id, ...upd!.before });
        continue;
      }
      // Keep the phase, detach only this write's reference, re-derive status from what is left.
      const best = (claims as Status[]).reduce<Status | undefined>(
        (m, c) => (!m || rank[c] > rank[m] ? c : m),
        added ? undefined : upd!.before.status,
      )!;
      restore.push({
        id: ev.id,
        status: best,
        evidenceIds: ev.evidenceIds.filter((x) => !mine.includes(x)),
        note: [ev.note, `撤回来源 ${e.sourceUrl}；阶段由其余来源支持`].filter(Boolean).join("；"),
      });
    }
    if (blocked) {
      skip(blocked);
      continue;
    }
    const kept = (current.campaign?.events || [])
      .filter((x) => !remove.includes(x.id))
      .map((x) =>
        restore.find((r) => r.id === x.id) ? { ...x, ...restore.find((r) => r.id === x.id)! } : x,
      );
    const stillRefs = (id: string) => kept.some((x) => x.evidenceIds.includes(id));
    const pend = current.campaign?.pendingPhases || [];
    plan.push({
      ...base,
      baseVersion: current.version,
      action: "remove",
      reason: e.created
        ? "自动新建的案例：建议整卷移出展示（保留历史版本）"
        : "撤回该次自动写入的内容" +
          (restore.some((r) => e.addedEventIds.includes(r.id))
            ? "（部分阶段由后续来源支持，仅撤回本来源引用）"
            : ""),
      removeEventIds: remove,
      restoreEvents: restore,
      removeEvidenceIds: e.addedEvidenceIds.filter((id) => !stillRefs(id)),
      // A gap closed by this write reopens only if no remaining phase still answers it.
      reopenPendingIds: e.resolvedPendingIds.filter((id) => {
        const g = pend.find((x) => x.id === id);
        return (
          !g ||
          !kept.some(
            (x) =>
              x.kind === g.kind &&
              (g.date ? x.date === g.date : x.month === g.month || x.date?.slice(0, 7) === g.month),
          )
        );
      }),
      dropPendingIds: e.openedPendingIds,
      clearStart:
        !!e.filledStart &&
        current.start === e.filledStart.start &&
        !kept.some(
          (x) => x.kind !== "报道" && x.status === "recorded" && x.date === e.filledStart!.start,
        ),
    });
  }
  return plan;
}
/** Apply one planned action as a NEW case version (history kept). Re-checks the version to avoid racing later edits. */
export async function applyRevert(repo: BlobCaseRepository, a: RevertAction, actor: string) {
  if (a.action !== "remove") throw Error("INVALID_FIELDS");
  const c = await repo.get(a.caseId);
  if (!c) throw Error("NOT_FOUND");
  // Any change after planning (manual or automatic) invalidates the plan: recompute instead of overriding it.
  if (c.version !== a.baseVersion) throw Error("PLAN_STALE");
  const restore = new Map(a.restoreEvents.map((r) => [r.id, r]));
  const drop = new Set(a.removeEventIds),
    gone = new Set(a.removeEvidenceIds),
    reopen = new Set(a.reopenPendingIds),
    forget = new Set(a.dropPendingIds);
  const pending = (c.campaign?.pendingPhases || [])
    .filter((g) => !forget.has(g.id))
    .map((g) =>
      reopen.has(g.id)
        ? { ...g, status: "open" as const, resolvedAt: undefined, resolvedBy: undefined }
        : g,
    );
  const next: CaseRecord = {
    ...c,
    updatedBy: actor,
    evidence: c.evidence.filter((x) => !gone.has(x.id)),
    ...(a.clearStart ? { start: "", dateBasis: "待核实" as const } : {}),
    campaign: c.campaign
      ? {
          ...c.campaign,
          events: c.campaign.events
            .filter((x) => !drop.has(x.id))
            .map((x) =>
              restore.has(x.id)
                ? {
                    ...x,
                    status: restore.get(x.id)!.status,
                    evidenceIds: restore.get(x.id)!.evidenceIds,
                    note: restore.get(x.id)!.note,
                  }
                : x,
            ),
          pendingPhases: pending,
          gaps: [
            ...c.campaign.gaps.filter((g) => !g.startsWith("待核阶段 · ")),
            ...pending
              .filter((g) => g.status === "open")
              .map(
                (g) =>
                  `待核阶段 · ${g.kind}${g.date ? " " + g.date : g.month ? " " + g.month : ""}「${g.label}」：${g.reason}`,
              ),
          ],
          reviewNote: [c.campaign.reviewNote, `已回退自动写入 ${a.requestId}`]
            .filter(Boolean)
            .join("\n"),
        }
      : undefined,
  };
  return repo.save(next, a.baseVersion, "revert-" + a.requestId.slice(-24));
}
