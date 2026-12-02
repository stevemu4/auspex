type Entry = { url: string | null; sameDocument: boolean };
type NavigationHistory = { currentEntry: { index: number } | null; entries(): Entry[] };
/** Reuse the immediately preceding cabinet entry only within the current document and origin. */
export function canRestoreCabinet(history: NavigationHistory | undefined, origin: string) {
  const index = history?.currentEntry?.index;
  if (!history || index === undefined || index < 1) return false;
  const previous = history.entries()[index - 1];
  return previous?.sameDocument === true && previous.url === origin + "/";
}
export function cabinetHistoryAvailable() {
  return canRestoreCabinet(
    (window as Window & { navigation?: NavigationHistory }).navigation,
    location.origin,
  );
}
