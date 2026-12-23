"use client";
import { useState } from "react";
import Link from "next/link";
import { Monitor, Smartphone, Sparkles, ArrowRight, CheckCircle2 } from "lucide-react";
import s from "./lab.module.css";

type DirectionId = "legacy" | "A" | "B" | "C" | "unified";
type ScreenId = "briefing" | "dossier" | "packaging";

const DIRECTIONS: Record<
  DirectionId,
  {
    name: string;
    subtitle: string;
    swatch: string;
    cls: string;
    layout: "top" | "rail";
    cropPkg: boolean;
    references: string;
    strengths: string;
    tradeoff: string;
    verdict: string;
  }
> = {
  legacy: {
    name: "旧版基线 (1e7fa76)",
    subtitle: "蓝玻璃 + 森林绿叠加 · 10 项平铺导航",
    swatch: "#147bd1",
    cls: s.themeLegacy,
    layout: "top",
    cropPkg: true,
    references: "历史叠加态（蓝玻璃 + 绿顶栏 + 3D 柜 + 暗黑历史页）",
    strengths: "功能齐全、证据纪律扎实",
    tradeoff: "5 套皮肤冲突、包材强裁切 368×240、首页缺决策结论、顶栏 10 项超载",
    verdict: "作为对照基线保留",
  },
  A: {
    name: "方向 A · 观兆画报",
    subtitle: "Templum Atelier · 杂志编辑部 × 精密商研",
    swatch: "#a96814",
    cls: s.themeA,
    layout: "top",
    cropPkg: false,
    references: "原品牌 Templum 基因 + Monocle / Are.na / Linear",
    strengths: "温润石纸 + 炭墨 + 观兆琥珀 + 松石青，克制无噪点，最具品牌辨识度",
    tradeoff: "极简留白在超密表格页需额外控制信息密度",
    verdict: "定为全站品牌视觉骨相",
  },
  B: {
    name: "方向 B · 茶饮终端",
    subtitle: "Auspex Intelligence Desk · 高密度指令流",
    swatch: "#0e6b5e",
    cls: s.themeB,
    layout: "rail",
    cropPkg: false,
    references: "Linear + Bloomberg Terminal + Perplexity",
    strengths: "左侧收起指令栏 + 常驻 ⌘K 搜索 + 极高指标可读性，适合分析师与管理层",
    tradeoff: "偏金融冷峻感，对设计师浏览视觉包材稍缺温暖策展氛围",
    verdict: "吸收其 ⌘K 指令流与结论密度",
  },
  C: {
    name: "方向 C · 器物策展室",
    subtitle: "Botanical Curatorial Studio · 视觉灵感库",
    swatch: "#9c5a3c",
    cls: s.themeC,
    layout: "top",
    cropPkg: false,
    references: "Pinterest + Milanote + Apple Editorial",
    strengths: "原比例不裁切画廊、茶青陶土质感、沉浸式灵感板收集体验",
    tradeoff: "过于松弛的留白不适合高频数据对比与风控后台",
    verdict: "吸收其原比例画廊与灵感板交互",
  },
  unified: {
    name: "选定融合 · AUSPEX Next",
    subtitle: "观兆骨相 × 指令效率 × 策展视觉",
    swatch: "#145348",
    cls: s.themeUnified,
    layout: "top",
    cropPkg: false,
    references: "方向 A（品牌系统）+ 方向 B（⌘K 与决策简报）+ 方向 C（包材策展）",
    strengths: "一套设计系统同时满足管理层看结论、分析师查证据、设计师逛包材",
    tradeoff: "已落地至全站实时应用",
    verdict: "★ 最终实施方向",
  },
};

const DEMO_PKGS = [
  {
    id: "pkg_sw_bag_04",
    brand: "山雾茶社",
    form: "纸袋",
    name: "宋韵天青冰裂纹特种纸袋",
    tier: "S 标杆参考",
    crafts: ["特种艺术纸", "击凸冰裂纹", "哑金烫印"],
    meta: "¥42 双杯礼遇 · 单品实拍 · 关联案卷",
  },
  {
    id: "pkg_ny_cup_02",
    brand: "柠野",
    form: "饮品杯",
    name: "700ml 青柚磨砂PP饮品杯",
    tier: "A 优质参考",
    crafts: ["磨砂PP注塑", "青柚丝印", "防漏扣杯盖"],
    meta: "单杯¥19 标配 · 单品实拍 · 关联案卷",
  },
  {
    id: "pkg_cx_bag_10",
    brand: "茶叙东方",
    form: "纸袋",
    name: "朱砂红篆刻压纹暖手纸袋",
    tier: "S 标杆参考",
    crafts: ["专色朱砂纸", "红金烫印", "宣纸压纹"],
    meta: "¥32 双杯热饮 · 单品实拍 · 关联案卷",
  },
];

export function DesignLabClient() {
  const [dir, setDir] = useState<DirectionId>("unified");
  const [screen, setScreen] = useState<ScreenId>("briefing");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const active = DIRECTIONS[dir];

  return (
    <main className={s.page}>
      <header className={s.hero}>
        <div>
          <div className={s.kicker}>AUSPEX NEXT · VISUAL ARCHITECTURE & PROTOTYPE LAB</div>
          <h1>视觉方向对比实验室（3 套差异化方向 × 旧版基线）</h1>
          <p>
            基于「专业商业研究效率 × 高品质设计杂志审美 × 创意素材库探索感」三大设计目标，
            现场可交互对比旧版与三种迥异方向在桌面端与移动端的实际表现，并验证最终融合方案的落地逻辑。
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className={s.pill} href="/">
            进入正式首页 <ArrowRight size={14} />
          </Link>
          <Link className={s.pill} href="/merch/packaging">
            体验包材图鉴 2.0 <ArrowRight size={14} />
          </Link>
          <Link className={s.pill} href="/ask">
            体验智能研究台 <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      <section className={s.controls} aria-label="原型切换控制">
        <div className={s.dirGroup}>
          {(["legacy", "A", "B", "C", "unified"] as DirectionId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={s.pill}
              data-active={dir === id}
              data-winner={id === "unified"}
              onClick={() => setDir(id)}
            >
              <span className={s.swatch} style={{ background: DIRECTIONS[id].swatch }} />
              {DIRECTIONS[id].name}
            </button>
          ))}
        </div>

        <div className={s.screenGroup}>
          {(
            [
              ["briefing", "01 决策简报首页"],
              ["dossier", "02 案卷深研页"],
              ["packaging", "03 包材图鉴"],
            ] as [ScreenId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={s.pill}
              data-active={screen === id}
              onClick={() => setScreen(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={s.viewGroup}>
          <button
            type="button"
            className={s.pill}
            data-active={viewport === "desktop"}
            onClick={() => setViewport("desktop")}
          >
            <Monitor size={14} /> 桌面端
          </button>
          <button
            type="button"
            className={s.pill}
            data-active={viewport === "mobile"}
            onClick={() => setViewport("mobile")}
          >
            <Smartphone size={14} /> 移动端 390px
          </button>
        </div>
      </section>

      <section className={s.metaBanner}>
        <div className={s.metaCard}>
          <small>当前方向定位</small>
          <strong>{active.name}</strong>
          <p>{active.subtitle}</p>
        </div>
        <div className={s.metaCard}>
          <small>设计借鉴坐标</small>
          <strong>跨行业语言提炼</strong>
          <p>{active.references}</p>
        </div>
        <div className={s.metaCard}>
          <small>优势与取舍</small>
          <strong>{active.verdict}</strong>
          <p>{active.strengths}</p>
        </div>
        <div className={s.metaCard}>
          <small>主要局限 / 演进决策</small>
          <strong>对比依据</strong>
          <p>{active.tradeoff}</p>
        </div>
      </section>

      <section className={s.stageOuter}>
        <div className={`${s.stageFrame} ${active.cls}`} data-viewport={viewport}>
          <div className={s.protoShell} data-layout={active.layout}>
            {active.layout === "rail" ? (
              <aside className={s.protoRail}>
                <div className={s.protoBrand}>▣ AUSPEX DESK</div>
                <div className={s.protoRailItem} data-cur={screen === "briefing"}>
                  <span>01 决策简报</span>
                  <small>4 异动</small>
                </div>
                <div className={s.protoRailItem} data-cur={screen === "dossier"}>
                  <span>02 案卷与证据</span>
                  <small>8 卷</small>
                </div>
                <div className={s.protoRailItem} data-cur={screen === "packaging"}>
                  <span>03 包材图鉴 2.0</span>
                  <small>16 件</small>
                </div>
                <div className={s.protoRailItem}>
                  <span>04 智能研究台</span>
                  <small>⌘K</small>
                </div>
                <div className={s.protoRailItem}>
                  <span>05 官号与增量</span>
                  <small>实时</small>
                </div>
              </aside>
            ) : (
              <header className={s.protoHeader}>
                <div className={s.protoBrand}>
                  <span>▣</span> AUSPEX
                </div>
                <nav className={s.protoNav}>
                  {dir === "legacy" ? (
                    <>
                      <span data-cur={screen === "briefing"}>档案柜</span>
                      <span>检索案卷</span>
                      <span>竞品日历</span>
                      <span>对比台</span>
                      <span>品牌官号看板</span>
                      <span data-cur={screen === "packaging"}>周边策划室</span>
                      <span>机会情报台</span>
                      <span>门店增量台</span>
                      <span>分析方案</span>
                      <span>方案历史</span>
                    </>
                  ) : (
                    <>
                      <span data-cur={screen === "briefing"}>决策与档案</span>
                      <span>智能研究</span>
                      <span>竞品日历</span>
                      <span data-cur={screen === "dossier"}>案卷对比</span>
                      <span data-cur={screen === "packaging"}>包材图鉴</span>
                      <span>官号与经营</span>
                    </>
                  )}
                </nav>
              </header>
            )}

            <div className={s.protoBody}>
              {dir !== "legacy" && (
                <div className={s.cmdBar}>
                  <span>
                    <Sparkles size={13} style={{ display: "inline", marginRight: 6 }} />
                    搜索全库案卷原话、语义搜包材工艺、或跨品牌提问…
                  </span>
                  <kbd>⌘K</kbd>
                </div>
              )}

              {screen === "briefing" && (
                <>
                  <div className={s.kpiGrid}>
                    <div className={s.kpiBox}>
                      <small>本月活跃竞品动作</small>
                      <strong>8 场</strong>
                      <em>3 场含 ¥36–45 双杯联名</em>
                    </div>
                    <div className={s.kpiBox}>
                      <small>小红书爆发笔记 (≥1.5×)</small>
                      <strong>4 篇</strong>
                      <em>「晒周边」占比 42%</em>
                    </div>
                    <div className={s.kpiBox}>
                      <small>高价值包材参考</small>
                      <strong>16 件</strong>
                      <em>特种纸烫金 + 宽底保温袋走强</em>
                    </div>
                    <div className={s.kpiBox}>
                      <small>高频消费者痛点</small>
                      <strong>求返场 / 排队</strong>
                      <em>30 条评论指向经典款返场</em>
                    </div>
                  </div>
                  <div className={s.splitGrid}>
                    <div className={s.panel}>
                      <div className={s.panelHead}>
                        <h3>今日商业异动雷达</h3>
                        <span>客观事实 · 可追溯出处</span>
                      </div>
                      <div className={s.signalRow}>
                        <div className={s.tagLine}>
                          <span className={s.badgeSignal}>异动信号 · 3.1× 爆发</span>
                          <span className={s.badgeFact}>出处：官号 xhs001 + 案卷 demo-case-01</span>
                        </div>
                        <strong>柠野「冬日青柚」宽底双杯保温袋二次补货引发晒图</strong>
                        <p>
                          事实：¥39 双杯套餐附赠覆铝膜宽底保温袋；推断
                          [推定]：宽底可复用结构显著提升单客携带传播率。
                        </p>
                      </div>
                      <div className={s.signalRow}>
                        <div className={s.tagLine}>
                          <span className={s.badgeSignal}>工艺趋势 · 2.8× 爆发</span>
                          <span className={s.badgeFact}>
                            出处：包材 pkg_sw_bag_04 + 案卷 demo-case-02
                          </span>
                        </div>
                        <strong>山雾茶社「宋韵青瓷」特种纸击凸 + 哑金成为冬季礼遇标杆</strong>
                        <p>
                          事实：¥42 双杯礼遇配 250g 天青特种纸袋；建议
                          [可验证假设]：节气/年货档可测试小批量触感特种纸提升溢价。
                        </p>
                      </div>
                    </div>
                    <div className={s.panel}>
                      <div className={s.panelHead}>
                        <h3>12 月门槛与形态分布</h3>
                        <span>跨品牌统计</span>
                      </div>
                      <div className={s.signalRow}>
                        <strong>主流双杯周边门槛集中于 ¥36 – ¥45</strong>
                        <p>较去年 ¥29 档明显上移，保温袋与毛绒/植绒挂件成为高门槛核心支撑。</p>
                      </div>
                      <div className={s.signalRow}>
                        <strong>消费者原声 Top 2：晒周边（64） / 求返场（36）</strong>
                        <p>
                          青果集与昼间咖啡高峰期出现「吐槽排队（30）」负面集中，需关注提前点单分流。
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {screen === "dossier" && (
                <div className={s.splitGrid}>
                  <div className={s.panel}>
                    <div className={s.panelHead}>
                      <h3>山雾茶社 · × 博物馆「宋韵青瓷」非遗冬茶季</h3>
                      <span>2026-12-08 至 2027-01-05</span>
                    </div>
                    <div className={s.signalRow}>
                      <div className={s.tagLine}>
                        <span className={s.badgeFact}>客观事实 · 已核实</span>
                        <span>来源：官方公众号 + 门店实拍</span>
                      </div>
                      <strong>
                        机制与门槛：单杯 ¥22 享青瓷纸杯；¥42 双杯礼遇赠烫金冰裂纹纸袋与金属书签
                      </strong>
                      <p>
                        包材工艺：250g 天青色肌理特种艺术纸、击凸冰裂纹、哑金烫印、双层中空隔热杯。
                      </p>
                    </div>
                    <div className={s.signalRow}>
                      <div className={s.tagLine}>
                        <span className={s.badgeSignal}>模型推断 · 推定（双源交叉印证）</span>
                      </div>
                      <strong>以高触感特种纸袋承接 ¥42 礼遇门槛，拉升冬茶节礼客单价</strong>
                      <p>
                        引用证据：官方机制文案 + 小红书 6,250 赞开箱笔记（「喝完都舍不得扔」）。
                      </p>
                    </div>
                    <div className={s.signalRow}>
                      <div className={s.tagLine}>
                        <span className={s.badgeSignal}>创意建议 · 可验证假设</span>
                      </div>
                      <strong>
                        可参考「单杯轻体验 + 双杯高质感纸袋」双梯队结构，先在 10 家核心商圈店试点
                      </strong>
                      <p>待验证指标：双杯套餐占比提升幅度与单店包材核销天数。</p>
                    </div>
                  </div>
                  <div className={s.panel}>
                    <div className={s.panelHead}>
                      <h3>同案关联资产</h3>
                      <span>打破三壳割裂</span>
                    </div>
                    <div className={s.signalRow}>
                      <strong>关联包材（2 件已入库）</strong>
                      <p>宋韵天青冰裂纹特种纸袋（S 档） · 天青双层中空隔热纸杯（S 档）</p>
                    </div>
                    <div className={s.signalRow}>
                      <strong>官号同期舆情（xhs002）</strong>
                      <p>6,250 赞 / 3,120 藏 · 评论正向占比 100%（晒周边 24 / 夸口味 15）</p>
                    </div>
                  </div>
                </div>
              )}

              {screen === "packaging" && (
                <div className={s.pkgGrid}>
                  {DEMO_PKGS.map((p) => (
                    <article key={p.id} className={s.pkgCard}>
                      <div className={s.pkgImgWrap} data-crop={active.cropPkg}>
                        <img src={`/api/merch/photo/${p.id}?size=thumb`} alt={p.name} />
                      </div>
                      <div className={s.pkgMeta}>
                        <div className={s.tagLine}>
                          <span className={s.badgeFact}>
                            {p.brand} · {p.form}
                          </span>
                          {dir !== "legacy" && <span className={s.badgeSignal}>{p.tier}</span>}
                        </div>
                        <strong>{p.name}</strong>
                        <small>{p.meta}</small>
                        {dir !== "legacy" && (
                          <div className={s.craftTags}>
                            {p.crafts.map((c) => (
                              <span key={c}>{c}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className={s.matrix}>
        <table>
          <thead>
            <tr>
              <th>评估维度</th>
              <th>方向 A · 观兆画报</th>
              <th>方向 B · 茶饮终端</th>
              <th>方向 C · 器物策展室</th>
              <th>★ 最终定型（AUSPEX Next）</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>品牌辨识度</strong>
              </td>
              <td>回归 Templum 墨纸琥珀，独一无二</td>
              <td>偏通用金融/研发终端</td>
              <td>偏生活方式图库</td>
              <td>
                <CheckCircle2 size={13} style={{ display: "inline", marginRight: 4 }} />
                采用方向 A 品牌体系与色标
              </td>
            </tr>
            <tr>
              <td>
                <strong>商研决策效率</strong>
              </td>
              <td>阅读舒适但缺快捷指令</td>
              <td>⌘K + 分屏 + 密度最高</td>
              <td>探索感强但密度偏低</td>
              <td>
                <CheckCircle2 size={13} style={{ display: "inline", marginRight: 4 }} />
                融合方向 B ⌘K 全局指令与首页异动简报
              </td>
            </tr>
            <tr>
              <td>
                <strong>包材与视觉体验</strong>
              </td>
              <td>排版克制高级</td>
              <td>略显冰冷</td>
              <td>原比例不裁切 + 灵感板最佳</td>
              <td>
                <CheckCircle2 size={13} style={{ display: "inline", marginRight: 4 }} />
                在包材图鉴 2.0 完整引入方向 C 原比例画廊与灵感板
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </main>
  );
}
