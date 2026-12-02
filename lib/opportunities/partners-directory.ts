import { merchVisibility, type MerchAccess } from "../merch/scope.ts";
import {
  blankPartner,
  type PartnerExample,
  type PartnerFields,
  type PartnerResource,
} from "./partners-model.ts";

const moominSource = "https://www.moomin.cn/cooperation/";
const alifishSource = "https://ip.alibaba.com/about";
const moomin: PartnerExample = {
  caseId: "NX-25-b1dd63d7",
  brand: "奈雪的茶",
  date: "2025-05-28",
  action: "第三届快乐宝宝节推出姆明主题杯、竹纤维餐盘和冰箱贴，并在深圳、武汉、青岛设置互动门店。",
  url: "https://socialbeta.com/campaign/25029",
};
const kitty: PartnerExample = {
  caseId: "ML-25-93aa0ade",
  brand: "茉莉奶白",
  date: "2025-05-30",
  action: "六一「天生玩童」使用 Hello Kitty 制作联名包装、变声小喇叭和主题门店。",
  url: "https://cn.mollytea.com/molly-tea-x-hello-kitty/",
};
const sanrio: PartnerExample = {
  caseId: "NX-24-77246f61",
  brand: "奈雪的茶",
  date: "2024-11-29",
  action: "冬日派对选择布丁狗、大耳狗和帕恰狗，推出米布蕾茶、茶具、杯塞及主题店。",
  url: "https://socialbeta.com/campaign/23273",
};
const chiikawa: PartnerExample = {
  caseId: "HC-25-157bf590",
  brand: "喜茶",
  date: "2025-08-06",
  action: "「吃茶冰，小甜一下」把三位角色画成喜茶店员，并推出联名饮品、工牌形徽章与迷你陶瓷杯。",
  url: "https://www.ctdsb.net/c1734_202508/2502524.html",
};

type Published = Pick<
  PartnerFields,
  | "name"
  | "type"
  | "organization"
  | "scope"
  | "contactLabel"
  | "contactUrl"
  | "sourceTitle"
  | "sourceUrl"
  | "rightsToConfirm"
  | "scheduleToConfirm"
> &
  Partial<PartnerFields>;
function resource(id: string, fields: Published, examples: PartnerExample[] = []): PartnerResource {
  return {
    id: "partner-" + id,
    fields: { ...blankPartner(), verifiedOn: "2026-12-01", ...fields },
    examples,
  };
}

const resources = [
  resource(
    "moomin",
    {
      name: "姆明",
      type: "IP",
      organization: "Moomin Characters Oy Ltd",
      aliases: "Moomin 姆明一族",
      scope: "姆明官网列明形象版权方，并说明申请资料需要列出产品设计与销售渠道。",
      contactLabel: "姆明官方商务合作",
      contactUrl: moominSource,
      sourceTitle: "姆明官网 · 官方授权介绍与代理名录",
      sourceUrl: moominSource,
      rightsToConfirm:
        "询问饮品杯、随杯赠品、零售周边和门店形象是否分别授权，以及茶饮品类排他范围。",
      scheduleToConfirm: "请授权方核对目标上市月、送审轮次和打样截止日。",
    },
    [moomin],
  ),
  resource(
    "sanrio",
    {
      name: "三丽鸥家族",
      type: "IP",
      organization: "三丽鸥 / 阿里鱼授权咨询",
      aliases: "Sanrio Hello Kitty 凯蒂猫 布丁狗 大耳狗 帕恰狗",
      scope: "阿里鱼的签约名录列有三丽鸥家族，可按角色向授权窗口提交需求。",
      contactLabel: "阿里鱼官网 · 授权合作咨询",
      contactUrl: alifishSource,
      sourceTitle: "阿里鱼官网 · 签约 IP 名录",
      sourceUrl: alifishSource,
      rightsToConfirm: "逐个角色确认中国大陆现制茶饮、周边与广告投放的权利及排他条款。",
      scheduleToConfirm: "确认选中角色的上市窗口和多角色组合的监修排期。",
    },
    [kitty, sanrio],
  ),
  resource(
    "chiikawa",
    {
      name: "吉伊卡哇",
      type: "IP",
      organization: "阿里鱼授权咨询",
      aliases: "CHIIKAWA 吉伊 哈奇喵 乌萨奇 吉伊卡哇",
      scope: "吉伊卡哇列在阿里鱼官网签约 IP 名录。饮品、杯材和角色新绘的具体许可须就项目询问。",
      contactLabel: "阿里鱼官网 · 授权合作咨询",
      contactUrl: alifishSource,
      sourceTitle: "阿里鱼官网 · 签约 IP 名录",
      sourceUrl: alifishSource,
      rightsToConfirm: "确认鲜制饮品与瓶装饮料分别如何划类、定制角色动作能否用于线下与外卖渠道。",
      scheduleToConfirm: "询问区域排期及角色新绘、杯样和包装的审核时间。",
    },
    [chiikawa],
  ),
  resource(
    "rights-brands",
    {
      name: "权尚品牌发展（上海）有限公司",
      type: "授权代理",
      organization: "Rights & Brands Asia Ltd.",
      aliases: "权尚 Rights and Brands 姆明 Moomin",
      scope:
        "姆明官网在中国大陆地区代理名录中列出 Rights & Brands Asia 及其上海公司，同时公布机构联络方式。",
      contactLabel: "姆明官网 · 地区授权代理",
      contactUrl: moominSource,
      sourceTitle: "姆明官网 · 中国大陆地区授权代理名录",
      sourceUrl: moominSource,
      rightsToConfirm: "请代理确认拟用角色、制造与销售地域、饮品与周边的授权边界。",
      scheduleToConfirm: "询问提交企划书后初审、角色监修与最终交付所需时间。",
    },
    [moomin],
  ),
  resource(
    "alifish",
    {
      name: "阿里鱼",
      type: "授权代理",
      organization: "阿里巴巴集团旗下 IP 运营平台",
      aliases: "Alifish 三丽鸥 吉伊卡哇",
      scope:
        "阿里鱼提供授权咨询、素材开发与设计监修。下列饮品案例用于了解旗下名录 IP 的用法，实际签约主体需另行核对。",
      contactLabel: "阿里鱼官网 · 授权合作咨询",
      contactUrl: alifishSource,
      sourceTitle: "阿里鱼官网 · 业务及签约名录",
      sourceUrl: alifishSource,
      rightsToConfirm: "询问拟选 IP 的权利链、当前代理地区及茶饮品牌冲突，并索取适用的授权范围。",
      scheduleToConfirm: "分别确认各 IP 可申报月份与监修周期。",
    },
    [chiikawa, kitty, sanrio],
  ),
  resource(
    "hopson-beijing",
    {
      name: "北京朝阳合生汇",
      type: "场地",
      organization: "合生商业",
      aliases: "北京 朝阳区 快闪 21区 BLOCK 合生匯",
      scope: "合生商业项目页列出商场招商及客服热线，可由招商窗口询问品牌快闪与临时场地。",
      contactLabel: "合生商业 · 北京项目招商",
      contactUrl: "https://www.crehopson.cn/mobile/business.aspx?id=57&type=11",
      sourceTitle: "合生商业官网 · 北京朝阳合生汇",
      sourceUrl: "https://www.crehopson.cn/mobile/business.aspx?id=57&type=11",
      rightsToConfirm: "确认中庭试饮和售卖许可、排队边界、舞台扩声及同类饮品活动限制。",
      scheduleToConfirm: "询问中庭或街区的连续周末档、搭建撤场时段和商场宣传资源。",
    },
    [
      {
        caseId: "LL-24-d7667827",
        brand: "林里",
        date: "2024-11-30",
        action: "在朝阳合生汇开设「鸭鸭宇宙」快闪，设置换鸭、DIY 等区域，周柯宇担任一日店长。",
        url: "https://socialbeta.com/campaign/23332",
      },
    ],
  ),
  resource(
    "qizhong",
    {
      name: "上海旗忠网球中心",
      type: "场地",
      organization: "上海久事体育产业发展（集团）有限公司",
      aliases: "上海 闵行 旗忠网球 上海劳力士大师赛",
      scope:
        "久事体育场馆名录列明旗忠网球中心的运营关系。集团网站有机构联系表单，可询问场馆活动对接窗口。",
      contactLabel: "久事体育 · 机构咨询",
      contactUrl: "https://www.jusssports.com/contact",
      sourceTitle: "久事体育官网 · 体育场馆",
      sourceUrl: "https://www.jusssports.com/industrial/stadiums",
      rightsToConfirm: "区分场馆场租与赛事赞助权，询问现制饮品的售卖、试饮及品牌露出边界。",
      scheduleToConfirm: "先确认赛事日或非赛事日，再核对观众区点位、进场时间及布撤展限制。",
    },
    [
      {
        caseId: "BW-25-763f5e91",
        brand: "霸王茶姬",
        date: "2025-09-29",
        action: "网球季在上海劳力士大师赛的旗忠网球中心落地品牌快闪。",
        url: "https://www.onsiteclub.com/case/ROLEX-SHANGHAI-MASTERS-CHAGEE-2025-10-5",
      },
    ],
  ),
  resource("sniec", {
    name: "上海新国际博览中心",
    type: "场地",
    organization: "上海新国际博览中心有限公司",
    aliases: "SNIEC 上海 浦东 龙阳路",
    scope: "场馆在官网分别公布展览和活动业务对接渠道；短期企业活动可从活动部门询问。",
    contactLabel: "场馆官网 · 活动部门",
    contactUrl: "https://sniec.net/cn/about_contact.php",
    sourceTitle: "上海新国际博览中心 · 联系我们",
    sourceUrl: "https://sniec.net/cn/about_contact.php",
    rightsToConfirm: "确认现调、试饮、外带销售和观众动线，及同场展会的饮品品类约定。",
    scheduleToConfirm: "提供拟用场地、面积和目标日，询问进场、彩排、撤展时段。",
  }),
  resource("cle", {
    name: "CLE 中国授权展",
    type: "主办方",
    organization: "中国玩协授权行业分会",
    aliases: "中国国际品牌授权展 IP365X 上海",
    scope: "主办方官网提供参展申请、找 IP 和跨界对接会入口，适合寻找参展版权方及授权服务商。",
    contactLabel: "中国授权展 · 参展与对接",
    contactUrl: "https://www.chinalicensingexpo.com/cn/about",
    sourceTitle: "CLE 中国授权展 · 关于展会及主办机构",
    sourceUrl: "https://www.chinalicensingexpo.com/cn/about",
    rightsToConfirm: "展位、专场对接和展示样品所需权益向主办方查询；具体角色授权向版权方另询。",
    scheduleToConfirm: "询问目标届次的报名、对接会预约和布撤展时间。",
  }),
  resource("hotelex", {
    name: "HOTELEX 上海国际酒店及餐饮业博览会",
    type: "主办方",
    organization: "上海博华国际展览有限公司",
    aliases: "上海咖啡节 茶饮展 餐饮展 博华",
    scope: "展会提供线上展位预订。咖啡赛事及咖啡节是该展会体系中面向饮品行业的活动。",
    contactLabel: "HOTELEX 官网 · 展位预订",
    contactUrl: "https://www.hotelex.cn/",
    sourceTitle: "HOTELEX 官网 · 上海展及参展入口",
    sourceUrl: "https://www.hotelex.cn/",
    latestCooperation:
      "2025 年 3 月，HOTELEX 上海展同期在国家会展中心（上海）举办上海国际咖啡美酒美食节。这是行业活动记录。",
    cooperationSource:
      "https://www.shanghai.gov.cn/nw4411/20250401/1b8c859dea3448cc8ebc28709e172939.html",
    rightsToConfirm: "确认参展、试饮和赞助分别包含哪些权益，现场饮品销售是否另需审批。",
    scheduleToConfirm: "向主办方确认目标城市、届次与所需展位类别的剩余排期。",
  }),
];

export function opportunityPartners(access: MerchAccess): PartnerResource[] {
  const { visible, unrestricted } = merchVisibility(access);
  return resources.flatMap((resource) => {
    const examples = resource.examples.filter(visible);
    return unrestricted || examples.length ? [{ ...resource, examples }] : [];
  });
}
