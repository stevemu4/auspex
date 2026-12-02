import s from "./store-street-map.module.css";
const cities: Record<string, string[]> = {
  北京: ["昌平沙河万达店", "五棵松万达店", "朝阳大悦城店"],
  深圳: ["宝安东方新天地店", "宝安天虹购物中心店", "宝安同泰时代广场店"],
  武汉: ["1 家店名待核"],
  青岛: ["市北悦荟店"],
  郑州: ["中原锦艺城C区店"],
  沈阳: ["金融中心店"],
  上海: ["普陀中海环宇城MAX店", "宝地广场城市集市店", "嘉定南翔印象城店"],
  杭州: ["湖滨工联CC店"],
  成都: ["龙湖滨江天街店"],
  长沙: ["星沙永旺梦乐城店", "长沙万象城店"],
  济南: ["槐荫弘阳广场店"],
  哈尔滨: ["道外中华巴洛克店"],
  广州: ["番禺易发商业步行街店", "海珠万胜围店", "三七琶洲店", "天河宏发大厦店", "天河花城汇2店"],
  重庆: ["沙坪坝金沙天街店", "江北九街店", "渝中得意世界店", "重庆万象城北区店"],
  天津: ["和平恒隆广场店"],
  福州: ["福州苏宁广场店"],
};
export default function CampaignStoreList() {
  return (
    <details className={s.campaign}>
      <summary>历史活动门店 · 林里 × 画江湖之不良人</summary>
      <p>
        2025 年 8 月 25 日官宣的 30 家主题 Pro 店，分布在 16
        座城市。海报列出店名，未提供门牌和坐标；武汉有 1 个店名待核。
      </p>
      <dl>
        {Object.entries(cities).map(([city, names]) => (
          <div key={city}>
            <dt>{city}</dt>
            <dd>{names.join("、")}</dd>
          </div>
        ))}
      </dl>
      <a
        href="https://www.sina.cn/news/detail/5203590014306802.html"
        target="_blank"
        rel="noopener noreferrer"
      >
        查看官宣及第九张门店海报 ↗
      </a>
    </details>
  );
}
