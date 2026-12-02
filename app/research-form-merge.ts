export type ResearchDraft = Record<string, string> & {
  brand: string;
  project: string;
};

export function hasSameResearchIdentity(
  left: Pick<ResearchDraft, "brand" | "project">,
  right: Pick<ResearchDraft, "brand" | "project">,
) {
  return left.brand.trim() === right.brand.trim() && left.project.trim() === right.project.trim();
}

export function prepareResearchMerge(
  current: ResearchDraft,
  previousProject: ResearchDraft | null,
  evidenceKeys: readonly string[],
  forceReset = false,
) {
  const replacedProject = Boolean(
    previousProject && (forceReset || !hasSameResearchIdentity(current, previousProject)),
  );
  const next = { ...current };

  if (replacedProject && previousProject) {
    for (const key of evidenceKeys) {
      const currentValue = current[key] || "";
      const previousValue = previousProject[key] || "";
      // Unchanged evidence belongs to the previous project and must not leak
      // into the new one. Values edited after the identity switch are treated
      // as intentional evidence for the new project and are preserved.
      next[key] = currentValue.trim() && currentValue !== previousValue ? currentValue : "";
    }
  }

  return { next, replacedProject };
}
