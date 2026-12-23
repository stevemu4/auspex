import { existsSync } from "node:fs";
import { Store } from "./store.ts";
const [file, id] = process.argv.slice(2);
if (!file || !existsSync(file) || !id) throw Error("Usage: requeue.ts path/to/xhs.db NOTE_ID");
const store = new Store(file);
try {
  if (!store.requeuePush(id)) throw Error("NOT_QUARANTINED");
  console.log("已重新排队，下一轮按原授权校验后投递");
} finally {
  store.close();
}
