"use client";
import { useId, useState } from "react";
import s from "./source-lookup.module.css";

type View = "motives" | "events" | "partners" | "results";
type Directory = { label: string; href: string };
type SearchView = { input: string; choices: [string, string][]; links: Directory[] };
const sources: Record<View, SearchView> = {
  motives: {
    input: "品牌、角色或周边名称",
    choices: [
      ["收藏与换款", "茶饮 周边 收藏 换款"],
      ["再访与跨店", "茶饮 打卡 跨店 再访"],
      ["参与遇阻", "茶饮 周边 缺货 错发 投诉"],
    ],
    links: [{ label: "全国 12315 消费投诉信息公示平台", href: "https://tsgs.12315.cn/" }],
  },
  events: {
    input: "城市、场馆或活动名称",
    choices: [
      ["体育赛事", "体育局 赛事 日历"],
      ["演出", "剧院 演出 排期"],
      ["展会与市集", "展览 活动 排期 主办方"],
    ],
    links: [
      { label: "广州市体育局 · 赛事活动", href: "https://tyj.gz.gov.cn/sshd/index.html" },
      { label: "国家大剧院 · 演出日历", href: "https://www.chncpa.org/ycgp_220/ycap/" },
      { label: "HOTELEX · 展会与同期活动", href: "https://www.hotelex.cn/" },
    ],
  },
  partners: {
    input: "IP、机构、城市或场地",
    choices: [
      ["IP 与授权代理", "IP 授权代理 商务合作"],
      ["场地", "活动场地 场租 场馆 联系"],
      ["主办机构", "主办方 展商 合作入口"],
    ],
    links: [
      { label: "CLE 中国授权展 · 找 IP", href: "https://www.chinalicensingexpo.com/cn/" },
      { label: "阿里鱼 · 签约 IP 与授权咨询", href: "https://ip.alibaba.com/about" },
      { label: "上海新国际博览中心 · 活动部门", href: "https://sniec.net/cn/about_contact.php" },
    ],
  },
  results: {
    input: "品牌、活动名称或上市公司",
    choices: [
      ["活动销量", "品牌 联名 销量 统计周期"],
      ["参与及核销", "活动 核销率 参与人次 品牌 公布"],
      ["经营披露", "业绩公告 营运数据 同店销售"],
    ],
    links: [
      {
        label: "港交所披露易 · 上市公司公告",
        href: "https://www1.hkexnews.hk/search/titlesearch.xhtml?lang=zh",
      },
      {
        label: "上海证券交易所 · 公司公告",
        href: "https://www.sse.com.cn/disclosure/listedinfo/announcement/",
      },
    ],
  },
};

function LookupBody({ view }: { view: View }) {
  const config = sources[view];
  const [keyword, setKeyword] = useState("");
  const [choice, setChoice] = useState(config.choices[0][1]);
  const [month] = useState(() =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "long",
    }).format(new Date()),
  );
  const label = useId();
  const search = [keyword.trim(), choice, month].filter(Boolean).join(" ");
  return (
    <div className={s.body}>
      <nav aria-label="官方公开来源" className={s.directories}>
        {config.links.map((item) => (
          <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer">
            {item.label} ↗
          </a>
        ))}
      </nav>
      <form
        className={s.form}
        action="https://cn.bing.com/search"
        method="get"
        target="_blank"
        rel="noopener noreferrer"
      >
        <label>
          {config.input}
          <input
            type="search"
            autoComplete="off"
            maxLength={150}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </label>
        <label>
          检索方向
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            {config.choices.map(([name, value]) => (
              <option value={value} key={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <input type="hidden" name="q" value={search} />
        <button type="submit" aria-describedby={label}>
          在 Bing 搜索 ↗
        </button>
      </form>
      <small id={label}>点击后在新页面检索「{search}」。</small>
    </div>
  );
}

export default function SourceLookup({ view }: { view: View }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={s.lookup} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>查找公开来源</summary>
      {open && <LookupBody key={view} view={view} />}
    </details>
  );
}
