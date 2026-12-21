/** Three scheduled runs share a day. Keep the existing new-post reserve. */
export function revisitSlots(limit: number) {
  return Number.isSafeInteger(limit) ? Math.min(10, Math.max(0, Math.floor(limit / 3) - 30)) : 0;
}
export function revisitStatus(limit: number | null, used: number | null) {
  if (limit === null) return "日限额未知，暂时无法判断可用回采名额。";
  const slots = revisitSlots(limit);
  if (!slots) return "当前日限额未分配重点帖回采名额。";
  if (used === null) return "本轮最多 " + slots + " 篇，今日余额未知。";
  if (used >= limit) return "今日详情额度已用完，暂无回采名额。";
  return "本轮最多可回采 " + Math.min(slots, limit - used) + " 篇。实际执行取决于趋势采集开关、有效时窗和剩余额度。";
}
