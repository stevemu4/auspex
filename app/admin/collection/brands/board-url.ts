"use client";
import { useSyncExternalStore } from "react";
const changed = "auspex-board-location";
function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(changed, notify);
  };
}
const current = () => window.location.search;
const initial = () => "";
export function updateBoardLocation(values: Record<string, string>, push = false) {
  const u = new URL(window.location.href);
  for (const [k, v] of Object.entries(values)) {
    if (v) u.searchParams.set(k, v);
    else u.searchParams.delete(k);
  }
  if (push) window.history.pushState({ boardDrawer: true }, "", u);
  else
    window.history.replaceState(
      window.history.state?.boardDrawer ? { boardDrawer: true } : null,
      "",
      u,
    );
  window.dispatchEvent(new Event(changed));
}
export function useBoardLocation() {
  const search = useSyncExternalStore(subscribe, current, initial);
  function closeNote() {
    if (window.history.state?.boardDrawer) window.history.back();
    else updateBoardLocation({ note: "" });
  }
  return { params: new URLSearchParams(search), update: updateBoardLocation, closeNote };
}
