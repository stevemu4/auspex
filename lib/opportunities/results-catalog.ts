import { merchVisibility, type MerchAccess } from "../merch/scope";
import type { Entry, Fields } from "./entries";
interface Disclosure {
  caseId: string;
  brand: string;
  title: string;
  period: string;
  sourceTitle: string;
  sourceDate: string;
  sourceUrl: string;
  discloser: string;
}
const shuyi = "书亦烧仙草";
const orange: Disclosure = {
  caseId: "SY-25-18646e7e",
  brand: shuyi,
  title: "橙漫山茶花回归与短剧《百花》",
  period: "2025 年 4 月",
  discloser: "书亦烧仙草 · 品牌自报",
  sourceTitle: "书亦官网 · 橙漫与品牌短剧复盘",
  sourceDate: "2025-04-20",
  sourceUrl: "https://shuyisxc.com/m/view/index/id/289.html",
};
const birthday: Disclosure = {
  caseId: "SY-25-934f3a62",
  brand: shuyi,
  title: "十八周年新品与经典双品优惠",
  period: "2025 年 11 月",
  discloser: "书亦烧仙草 · 品牌自报",
  sourceTitle: "书亦官网 · 十八周年复盘",
  sourceDate: "2026-01-06",
  sourceUrl: "https://shuyisxc.com/m/view/index/id/348.html",
};
const pop: Disclosure = {
  caseId: "BW-25-a6a46a1e",
  brand: "霸王茶姬",
  title: "HACIPUPU 联名青提奶茶",
  period: "2025 年 9 月",
  discloser: "霸王茶姬投资者关系 · 公司披露",
  sourceTitle: "CHAGEE · 亚太市场业务回顾",
  sourceDate: "2025-12-18",
  sourceUrl:
    "https://investor.chagee.com/news-releases/news-release-details/chagee-drives-growth-asia-pacific-innovation-and-health",
};
function measure(
  id: string,
  d: Disclosure,
  subject: string,
  metric: string,
  value: string,
  qualifier: string,
  window: string,
  coverage: string,
  scope: string,
  baseline = "",
) {
  const { caseId, ...fields } = d;
  return {
    id,
    caseId,
    version: 0,
    fields: {
      ...fields,
      subject,
      metric,
      value,
      qualifier,
      window,
      coverage,
      scope,
      baseline,
    } as Fields,
  };
}
const overall = "项目总量，具体地域和门店数未披露";
const store = "一日店长参与门店，门店样本数未披露";
const painting: Disclosure = {
  caseId: "SY-24-cc616877",
  brand: shuyi,
  title: "《千里江山图》中秋抹茶联名",
  period: "2024 年中秋前夕",
  discloser: "书亦烧仙草 · 品牌回顾",
  sourceTitle: "书亦官网 · 抹茶新品业务回顾",
  sourceDate: "2025-10-21",
  sourceUrl: "https://shuyisxc.com/m/view/index/id/346.html",
};
const data = [
  measure(
    "orange-week",
    orange,
    "橙漫山茶花",
    "产品销量",
    "2000000",
    "超过",
    "7 天",
    "项目汇总",
    overall,
  ),
  measure(
    "orange-social",
    orange,
    "品牌短剧《百花》",
    "内容互动",
    "2000000",
    "超过",
    "截至披露日累计",
    "跨平台",
    "短剧发布平台合计，平台明细未披露",
  ),
  measure(
    "orange-h40",
    orange,
    "橙漫山茶花",
    "产品销量",
    "1000000",
    "超过",
    "40 小时",
    "项目汇总",
    overall,
  ),
  measure(
    "orange-allcups",
    orange,
    "参与门店全部饮品",
    "门店总出杯",
    "1000",
    "超过",
    "活动当天",
    "活动门店",
    store,
  ),
  measure(
    "orange-storecups",
    orange,
    "参与门店橙漫单品",
    "产品销量",
    "600",
    "超过",
    "活动当天",
    "活动门店",
    store,
  ),
  measure(
    "orange-dailygmv",
    orange,
    "活动门店 GMV",
    "GMV 日环比",
    "100",
    "等于",
    "活动当天",
    "活动门店",
    store,
    "前一日 GMV",
  ),
  measure(
    "orange-monthgmv",
    orange,
    "活动门店 GMV",
    "GMV 月同比",
    "240",
    "等于",
    "披露未列明",
    "活动门店",
    store,
    "品牌披露为月同比，比较区间的具体日期未披露",
  ),
  measure(
    "pupu-sg",
    pop,
    "青提奶茶",
    "单店日均销量",
    "500",
    "超过",
    "7 天",
    "指定市场门店",
    "仅新加坡门店；联名本身覆盖四个市场",
  ),
  measure(
    "birthday-new",
    birthday,
    "芝士芋泥烧仙草",
    "产品销量",
    "400000",
    "接近",
    "3 天",
    "项目汇总",
    overall,
  ),
  measure(
    "birthday-classic",
    birthday,
    "经典烧仙草",
    "产品销量",
    "750000",
    "等于",
    "3 天",
    "项目汇总",
    overall,
  ),
  measure(
    "shuyi-painting",
    painting,
    "联名抹茶系列",
    "产品销量",
    "1500000",
    "超过",
    "14 天",
    "项目汇总",
    overall,
  ),
];
export function resultEntries(access: MerchAccess): Entry[] {
  const { visible } = merchVisibility(access);
  return data
    .filter((r) => visible({ caseId: r.caseId, brand: r.fields.brand }))
    .map(({ id, version, fields }) => ({ id, version, fields }));
}
