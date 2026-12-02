// Tencent billing cycle strings without an offset are Beijing local dates.
export function billingDate(value) {
  if (typeof value !== "string") throw Error("INVALID_BILLING_CYCLE");
  const local = /^(\d{4}-\d{2}-\d{2})(?: \d{2}:\d{2}:\d{2})?$/.exec(value);
  if (local) {
    const d = new Date(local[1] + "T00:00:00Z");
    if (Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === local[1]) return local[1];
    throw Error("INVALID_BILLING_CYCLE");
  }
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(value)) throw Error("INVALID_BILLING_CYCLE");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw Error("INVALID_BILLING_CYCLE");
  return new Date(time + 28800000).toISOString().slice(0, 10);
}
