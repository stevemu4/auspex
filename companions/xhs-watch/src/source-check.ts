import type { DatabaseSync } from "node:sqlite";
import type { Account } from "./config.ts";
import type { NoteRecord } from "./store.ts";
export function profile(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && ["www.xiaohongshu.com", "xiaohongshu.com"].includes(u.hostname))
      return u.pathname.match(/^\/user\/profile\/([a-f0-9]{24})\/?$/)?.[1];
  } catch {
    /* malformed input stays unresolved */
  }
}
export function initSources(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS note_sources(note_id TEXT PRIMARY KEY,account TEXT NOT NULL,profile TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS invalidate_note_source AFTER UPDATE OF account,brand,title,body,url,images,tags ON notes
 BEGIN DELETE FROM note_sources WHERE note_id=old.note_id; END;
 CREATE TRIGGER IF NOT EXISTS forget_note_source AFTER DELETE ON notes
 BEGIN DELETE FROM note_sources WHERE note_id=old.note_id; END;`);
}
export function verifiedBatch(db: DatabaseSync, notes: NoteRecord[], accounts: Account[]) {
  const proof = db.prepare("SELECT profile FROM note_sources WHERE note_id=? AND account=?");
  return notes.filter((n) => {
    const owner = accounts.find((a) => a.entityId === n.account && a.brand === n.brand);
    const id = owner && profile(owner.profileUrl);
    return !!id && proof.get(n.noteId, n.account)?.profile === id;
  });
}
