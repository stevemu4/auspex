"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CabinetCache } from "./cabinet-cache";
import type { Brand } from "../../lib/archive/domain";
import { ArchiveApp } from "./archive-app";
import { SiteHeader, type SiteViewer } from "./site-chrome";

type CabinetData = {
  viewer: SiteViewer;
  preview: boolean;
  model: boolean;
  vision: boolean;
  directory: {
    brands: Brand[];
    counts: Record<string, number>;
    preferences: { compare: string[] };
  } | null;
  updatedAt: number;
};

type CabinetContextValue = CabinetData & { cache: CabinetCache; receivedAt: number };

const Cabinet = createContext<CabinetContextValue | null>(null);

export function useCabinetClientCache() {
  return useContext(Cabinet)?.cache;
}

const STALE_MS = (() => {
  const raw = Number(process.env.NEXT_PUBLIC_CABINET_STALE_MS);
  return Number.isFinite(raw) && raw >= 30_000 ? raw : 300_000;
})();

export function CabinetProvider({
  children,
  ...data
}: CabinetData & { children: React.ReactNode }) {
  const cache = useMemo(() => new CabinetCache(data.updatedAt), [data.updatedAt]);
  const [selection, setSelection] = useState<{ compare: string[]; cache: CabinetCache } | null>(
    null,
  );
  useEffect(() => {
    const saved = (event: Event) =>
      setSelection({ compare: (event as CustomEvent<string[]>).detail, cache });
    window.addEventListener("auspex-compare-saved", saved);
    return () => window.removeEventListener("auspex-compare-saved", saved);
  }, [cache]);
  const directory = useMemo(
    () =>
      data.directory && selection && selection.cache === cache
        ? { ...data.directory, preferences: { compare: selection.compare } }
        : data.directory,
    [data.directory, cache, selection],
  );

  return (
    <Cabinet.Provider value={{ ...data, directory, cache, receivedAt: cache.receivedAt }}>
      {children}
    </Cabinet.Provider>
  );
}

export function CabinetHome() {
  const { directory, viewer, preview, model, vision, receivedAt, cache } = useContext(Cabinet)!;
  const router = useRouter();
  const attempted = useRef<number | null>(null);
  useEffect(() => {
    const update = () => {
      if (
        document.visibilityState === "visible" &&
        cache.shouldRefresh(performance.now(), STALE_MS) &&
        attempted.current !== receivedAt
      ) {
        attempted.current = receivedAt;
        router.refresh();
      }
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [receivedAt, router, cache]);

  const index = useMemo(
    () =>
      directory
        ? { cases: [], brands: directory.brands, preferences: directory.preferences, model, vision }
        : undefined,
    [directory, model, vision],
  );

  if (!directory)
    return (
      <>
        <SiteHeader viewer={viewer} preview={preview} />
        <main role="alert">
          品牌目录暂时无法读取。 <button onClick={() => router.refresh()}>重新加载</button>
        </main>
      </>
    );

  return (
    <ArchiveApp
      viewer={viewer}
      preview={preview}
      initialIndex={index}
      caseCounts={directory.counts}
    />
  );
}
