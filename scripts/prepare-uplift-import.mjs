// Run offline with Node 22+: node --experimental-strip-types scripts/prepare-uplift-import.mjs OUTPUT.json.gz DETAIL.xlsx CHANNEL.xlsx [TOTAL.xlsx]
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { readSales } from "../lib/uplift/import.ts";
import { aggregateSchema, verifyAggregate } from "../lib/uplift/aggregate-file.ts";
const [output, ...inputs] = process.argv.slice(2);
if (
  !output?.endsWith(".json.gz") ||
  inputs.length < 2 ||
  inputs.length > 3 ||
  inputs.some((p) => !p.toLowerCase().endsWith(".xlsx"))
)
  throw Error("指定新的 .json.gz 输出文件，再指定两份 BI 明细和可选的营业额总表。");
const sheets = await Promise.all(inputs.map(async (path) => new Blob([await readFile(path)])));
const result = verifyAggregate({ schema: aggregateSchema, ...(await readSales(sheets)) });
await writeFile(output, gzipSync(JSON.stringify(result)), { flag: "wx", mode: 0o600 });
console.log("已输出 " + result.months.length + " 个月的门店日汇总，字段、营业额和行数核对通过。");
