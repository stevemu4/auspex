import {
  getStoredHistory,
  putStoredHistory,
  type StoredHistoryEntry,
} from "../../app/platform-storage";
import { archiveStore, previewEnabled } from "./store";
import { safeId } from "./repository";
export async function getWorkbenchHistory(ownerId: string): Promise<StoredHistoryEntry[]> {
  if (previewEnabled())
    return (
      (await archiveStore().get<StoredHistoryEntry[]>(
        `workbench-preview/${safeId(ownerId)}.json`,
      )) || []
    );
  return getStoredHistory(ownerId);
}
export async function putWorkbenchHistory(ownerId: string, entries: StoredHistoryEntry[]) {
  if (previewEnabled()) {
    await archiveStore().put(`workbench-preview/${safeId(ownerId)}.json`, entries);
    return;
  }
  await putStoredHistory(ownerId, entries);
}
