import {initSources} from "./source-check.ts";
import {initTrends} from "./trend-store.ts";
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type PushStatus = 'pending' | 'ok' | 'failed' | 'skipped_old' | 'skipped_baseline' | 'skipped_paused';

export interface NoteRecord {
  verifiedProfile?:string;
  noteId: string;
  account: string;
  brand: string;
  url: string;
  title: string;
  body: string;
  tags: string[];
  images: string[];
  publishedRaw: string;
  publishedAt: string | null;
  precision: string | null;
  likes: number | null;
  collects: number | null;
  comments: number | null;
  firstSeenAt: string;
  pushedAt: string | null;
  pushStatus: PushStatus;
}

export interface RunRecord {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  mode: string;
  accountsOk: number;
  accountsFailed: number;
  newNotes: number;
  pushed: number;
  error: string | null;
}

/** 本地 SQLite：记已见过的笔记、推送状态、每天打开详情的次数、运行记录。 */
export class Store {
  db: DatabaseSync;
  constructor(file: string, initialDailyLimit?: number) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notes(
        note_id TEXT PRIMARY KEY, account TEXT NOT NULL, brand TEXT NOT NULL, url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', images TEXT NOT NULL DEFAULT '[]',
        published_raw TEXT NOT NULL DEFAULT '', published_at TEXT, precision TEXT,
        likes INTEGER, collects INTEGER, comments INTEGER,
        first_seen_at TEXT NOT NULL, pushed_at TEXT, push_status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notes_account ON notes(account);
      CREATE INDEX IF NOT EXISTS notes_status ON notes(push_status);
      CREATE TABLE IF NOT EXISTS profile_samples(
        profile_id TEXT NOT NULL, account TEXT NOT NULL, brand TEXT NOT NULL, at TEXT NOT NULL,
        followers_raw TEXT NOT NULL, PRIMARY KEY(profile_id, at)
      );
      CREATE INDEX IF NOT EXISTS profile_samples_at ON profile_samples(at);
      CREATE TABLE IF NOT EXISTS runs(
        id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL, finished_at TEXT, mode TEXT NOT NULL,
        accounts_ok INTEGER NOT NULL DEFAULT 0, accounts_failed INTEGER NOT NULL DEFAULT 0,
        new_notes INTEGER NOT NULL DEFAULT 0, pushed INTEGER NOT NULL DEFAULT 0, error TEXT
      );
      CREATE TABLE IF NOT EXISTS run_unread_brands(run_id INTEGER NOT NULL,brand TEXT NOT NULL,PRIMARY KEY(run_id,brand));
      CREATE TABLE IF NOT EXISTS xhs_quota(id INTEGER PRIMARY KEY CHECK(id=1), daily_limit INTEGER NOT NULL CHECK(daily_limit>=0));
      CREATE TABLE IF NOT EXISTS detail_opens(day TEXT PRIMARY KEY, count INTEGER NOT NULL);
    `);
    initTrends(this.db);initSources(this.db);
    const cols = (this.db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>).map(c => c.name);
    if (!cols.includes('push_attempts')) {
      this.db.exec('ALTER TABLE notes ADD COLUMN push_attempts INTEGER NOT NULL DEFAULT 0');
    }
    if (initialDailyLimit !== undefined) {
      if (!Number.isSafeInteger(initialDailyLimit) || initialDailyLimit < 0) throw Error('INVALID_DAILY_LIMIT');
      this.db.prepare('INSERT OR IGNORE INTO xhs_quota(id, daily_limit) VALUES (1, ?)').run(initialDailyLimit);
    }
  }
  close() { this.db.close(); }

  recordFollowers(profileId: string, account: string, brand: string, at: string, raw: string) {
    if (!/^[a-f0-9]{24}$/.test(profileId) || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:万|亿|[wW])?\+?$/.test(raw) || raw.length > 22) return;
    this.db.prepare('INSERT OR IGNORE INTO profile_samples(profile_id,account,brand,at,followers_raw) VALUES(?,?,?,?,?)')
      .run(profileId, account, brand, at, raw);
  }

  hasNote(noteId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM notes WHERE note_id = ?').get(noteId);
  }
  accountKnown(account: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM notes WHERE account = ? LIMIT 1').get(account);
  }
  saveNote(n: NoteRecord) {
    this.db.exec('SAVEPOINT save_note');
    try{
    this.db.prepare(`INSERT INTO notes(note_id, account, brand, url, title, body, tags, images, published_raw, published_at, precision, likes, collects, comments, first_seen_at, pushed_at, push_status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(note_id) DO UPDATE SET title=excluded.title, body=excluded.body, tags=excluded.tags, images=excluded.images,
        published_raw=excluded.published_raw, published_at=excluded.published_at, precision=excluded.precision,
        likes=excluded.likes, collects=excluded.collects, comments=excluded.comments`)
      .run(n.noteId, n.account, n.brand, n.url, n.title, n.body, JSON.stringify(n.tags), JSON.stringify(n.images), n.publishedRaw,
        n.publishedAt, n.precision, n.likes, n.collects, n.comments, n.firstSeenAt, n.pushedAt, n.pushStatus);
    if(n.verifiedProfile)this.db.prepare("INSERT OR REPLACE INTO note_sources VALUES(?,?,?)").run(n.noteId,n.account,n.verifiedProfile);
    this.db.exec("RELEASE save_note");
    }catch(error){this.db.exec("ROLLBACK TO save_note; RELEASE save_note");throw error}
  }
  /** 只记「见过」，不打开详情（首次巡检的老笔记、超出每日上限前的置顶等）。 */
  markSeen(noteId: string, account: string, brand: string, url: string, title: string, status: PushStatus, now: string) {
    this.db.prepare(`INSERT OR IGNORE INTO notes(note_id, account, brand, url, title, first_seen_at, push_status) VALUES (?,?,?,?,?,?,?)`)
      .run(noteId, account, brand, url, title, now, status);
  }
  toPush(maxAttempts = 5): NoteRecord[] {
    return (this.db.prepare(`SELECT * FROM notes WHERE push_status IN ('pending','failed') AND COALESCE(push_attempts, 0) < ? ORDER BY first_seen_at`).all(maxAttempts) as Row[]).map(rowToNote);
  }
  quarantinedPushes(maxAttempts = 5): NoteRecord[] {
    return (this.db.prepare(`SELECT * FROM notes WHERE push_status = 'failed' AND COALESCE(push_attempts, 0) >= ? ORDER BY first_seen_at`).all(maxAttempts) as Row[]).map(rowToNote);
  }
  requeuePush(noteId: string) {
    return this.db.prepare("UPDATE notes SET push_attempts=0, push_status='pending' WHERE note_id=? AND push_status='failed' AND push_attempts>=5").run(noteId).changes===1;
  }
  setPushResult(noteId: string, status: PushStatus, at: string | null, permanent = false) {
    this.db.prepare(`UPDATE notes SET push_status = ?, pushed_at = COALESCE(?, pushed_at), push_attempts = CASE WHEN ? = 'failed' AND ?=1 THEN push_attempts + 1 WHEN ?='ok' THEN 0 ELSE push_attempts END WHERE note_id = ? AND push_status IN ('pending','failed')`).run(status, at, status, Number(permanent), status, noteId);
  }
  recent(limit = 60): NoteRecord[] {
    return (this.db.prepare(`SELECT * FROM notes WHERE push_status NOT IN ('skipped_baseline') ORDER BY COALESCE(published_at, first_seen_at) DESC LIMIT ?`).all(limit) as Row[]).map(rowToNote);
  }

  detailOpens(day: string): number {
    const r = this.db.prepare('SELECT count FROM detail_opens WHERE day = ?').get(day) as { count: number } | undefined;
    return r?.count ?? 0;
  }
  dailyDetailLimit(fallback: number): number {
    const row = this.db.prepare('SELECT daily_limit FROM xhs_quota WHERE id=1').get();
    return row ? Number(row.daily_limit) : fallback;
  }
  reserveDetailOpen(day: string, fallback: number): boolean {
    const changed = this.db.prepare(`
      INSERT INTO detail_opens(day,count)
      SELECT ?,1 WHERE COALESCE((SELECT count FROM detail_opens WHERE day=?),0)
                     < COALESCE((SELECT daily_limit FROM xhs_quota WHERE id=1),?)
      ON CONFLICT(day) DO UPDATE SET count=count+1
    `).run(day, day, fallback);
    return changed.changes === 1;
  }
  addDetailOpen(day: string) {
    this.db.prepare('INSERT INTO detail_opens(day, count) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET count = count + 1').run(day);
  }

  startRun(mode: string, at: string): number {
    return Number(this.db.prepare('INSERT INTO runs(started_at, mode) VALUES (?, ?)').run(at, mode).lastInsertRowid);
  }
  markRunMode(id:number,mode:string){this.db.prepare('UPDATE runs SET mode=? WHERE id=?').run(mode,id);}
  finishRun(id: number, r: Omit<RunRecord, 'id' | 'startedAt' | 'mode'>) {
    this.db.prepare('UPDATE runs SET finished_at=?, accounts_ok=?, accounts_failed=?, new_notes=?, pushed=?, error=? WHERE id=?')
      .run(r.finishedAt, r.accountsOk, r.accountsFailed, r.newNotes, r.pushed, r.error, id);
  }
  scheduledSince(since: string): {startedAt: string; error: string | null}[] {
    return this.db.prepare("SELECT started_at AS startedAt, error FROM runs WHERE mode='scheduled' AND started_at >= ?").all(since) as {startedAt: string; error: string | null}[];
  }

  runs(limit = 20): RunRecord[] {
    return (this.db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT ?').all(limit) as Record<string, unknown>[]).map(r => ({
      id: Number(r.id), startedAt: String(r.started_at), finishedAt: (r.finished_at as string) ?? null, mode: String(r.mode),
      accountsOk: Number(r.accounts_ok), accountsFailed: Number(r.accounts_failed), newNotes: Number(r.new_notes), pushed: Number(r.pushed),
      error: (r.error as string) ?? null,
    }));
  }
  /** 最近连续失败（有 error）的次数，不含正在进行的这次。 */
  consecutiveFailures(excludeId?: number): number {
    let n = 0;
    for (const r of this.runs(10)) {
      if (r.id === excludeId || r.mode === 'dry') continue;
      if (!r.error) break;
      n++;
    }
    return n;
  }
}

type Row = Record<string, unknown>;
function rowToNote(r: Row): NoteRecord {
  return {
    noteId: String(r.note_id), account: String(r.account), brand: String(r.brand), url: String(r.url),
    title: String(r.title ?? ''), body: String(r.body ?? ''), tags: JSON.parse(String(r.tags ?? '[]')), images: JSON.parse(String(r.images ?? '[]')),
    publishedRaw: String(r.published_raw ?? ''), publishedAt: (r.published_at as string) ?? null, precision: (r.precision as string) ?? null,
    likes: r.likes == null ? null : Number(r.likes), collects: r.collects == null ? null : Number(r.collects), comments: r.comments == null ? null : Number(r.comments),
    firstSeenAt: String(r.first_seen_at), pushedAt: (r.pushed_at as string) ?? null, pushStatus: r.push_status as PushStatus,
  };
}
