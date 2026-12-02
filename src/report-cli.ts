import { join } from 'node:path';
import { loadConfig } from './config.ts';
import { writeReport } from './report.ts';
import { Store } from './store.ts';

const cfg = loadConfig();
const store = new Store(join(cfg.dataDir, 'xhs.db'));
console.log(`状态页：${writeReport(cfg, store)}`);
store.close();
