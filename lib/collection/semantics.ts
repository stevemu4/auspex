/** Conservative wording checks for phase status. They only ever block or downgrade an automatic decision;
 * they never prove execution on their own and are not a complete natural-language verifier. */
const BREAK = /[，。；！？,;!?\n]/;
// Launch/sale actions only. 开启/开放/开抢 are excluded: 现已开启预约 is not a launch.
const VERB = "上线|开售|上市|上新|发售|开卖|登陆|售卖|开业";
const VERB_RE = new RegExp(VERB);
// Affirmative completion bound to a concrete action in the same clause, e.g. 现已全国上线 / 已于5月13日开售 / 正式开售.
// 正式 alone is not completion (将于…正式开售 is future); 已正式开售 still matches through 已.
const AFFIRM = new RegExp(
  `(?:现已|已经|已|今日|今天|即日起|今起)[^，。；！？,;!?\\n]{0,10}(?:${VERB})`,
);
const NEGATION = /尚未|还未|仍未|并未|未能|暂未|未|没有|没|不再|无法|不会/;
const FUTURE = /将于|将在|即将|敬请期待|预告|预计|下周|明天|明日|拟于|计划于/;
// Reverse evidence for the phase as a whole: cancelled, postponed, superseded schedule.
const REVERSAL = /取消|延期|推迟|延后|暂停|叫停|中止|终止|改期|撤回|下架|停售|原定|原计划|另行通知/;
export const clauses = (text: string) =>
  text
    .split(BREAK)
    .map((s) => s.trim())
    .filter(Boolean);
/** The full sentence(s) in the source that contain a quote, so a trimmed quote cannot hide 取消/尚未 next to it. */
export function sentenceOf(body: string, quote: string) {
  const at = quote ? body.indexOf(quote) : -1;
  if (at < 0) return quote;
  const before = body.slice(0, at),
    start = Math.max(...["。", "！", "？", "\n"].map((c) => before.lastIndexOf(c))) + 1;
  const end = at + quote.length;
  /* A complete quote already includes its ending boundary; do not consume the next sentence. */ if (
    /[。！？\n]\s*$/.test(quote)
  )
    return body.slice(start, end);
  const rest = body.slice(end),
    m = rest.search(/[。！？\n]/);
  return body.slice(start, m < 0 ? body.length : end + m + 1);
}
/** Clear reverse evidence: cancellation/postponement anywhere, or a negated action verb in a clause. */
export function contradicts(text: string) {
  // A participant losing eligibility is not a cancelled campaign. Mask only the
  // explicit object 资格, never a whole clause, so an adjacent 活动取消 still blocks.
  const phase = text.replace(
    /取消(?:其|该用户的|该参与者的|该中奖者的)?(?:参与|抽奖|中奖|获奖|领取|兑换)?资格/g,
    "资格限制",
  );
  return REVERSAL.test(phase) || clauses(phase).some((c) => NEGATION.test(c) && VERB_RE.test(c));
}
/** Explicit, non-negated, non-future completion of a concrete action. */
// Future wording anywhere in the sentence (敬请期待，5月13日正式开售) disqualifies it as proof of completion.
export function executionProof(text: string) {
  if (contradicts(text) || FUTURE.test(text)) return false;
  return clauses(text).some((c) => AFFIRM.test(c) && !NEGATION.test(c));
}
