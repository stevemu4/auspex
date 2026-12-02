"use client";

import { useEffect, useMemo, useRef } from "react";
import archive from "../archive-ui/archive.module.css";
import { merchTemplate } from "./reader-markup";
import { mountMerchViewer } from "./viewer";
import type { MerchCatalog, MerchPicture } from "./viewer";
import "./merch.css";

type ReaderProps = {
  catalog: MerchCatalog;
  photos: readonly MerchPicture[];
  fullDownload: boolean;
};

export default function MerchReader({ catalog, photos, fullDownload }: ReaderProps) {
  const container = useRef<HTMLDivElement>(null);
  const markup = useMemo(() => ({ __html: merchTemplate(fullDownload, archive) }), [fullDownload]);

  useEffect(() => {
    if (!container.current) return;
    return mountMerchViewer(container.current, catalog, photos, archive);
  }, [catalog, photos, markup]);

  return (
    <div
      className={`merch-reader ${archive.root}`}
      ref={container}
      dangerouslySetInnerHTML={markup}
    />
  );
}
