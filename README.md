> **2026-11-16 标注：本文是历史材料，部分结论已过期。** 当前状态见 [CURRENT_STATE.md](CURRENT_STATE.md) 与 PROJECT_LOG.md 顶部；冲突时以它们为准。

> 已过期的说法包括：「案例库未发布」（已多次正式发布）、「全部数据在 Blob」（现为 CloudBase PostgreSQL + Blob）、「尚无密码管理」（已有本人改密、管理员重置、会话吊销）。

> 2026-09-18：本副本是案例库开发预览，未发布。先读 [docs/ARCHIVE_STATUS.md](docs/ARCHIVE_STATUS.md)。线上版本与功能边界以 PROJECT_LOG.md 为准。

# AUSPEX · Reverse Brief Bench

> 观兆，而后推意。

AUSPEX 是一台会自我怀疑的竞品反推机：把对手所有出街的公开营销触点交叉印证，逆向重建一份推测版营销 Brief。

## 本地运行

需要 Node.js 22.13 或更高版本。

```bash
npm install
npm run dev
```

打开终端显示的本地地址即可开始反推。模型接口由服务端统一提供，浏览器不会接触 API Key。

本地开发时复制 `.env.example` 为 `.env`，填写 `RBB_KEY` 和 `RBB_SEARCH_KEY`。
生产环境通过托管平台配置 `RBB_UPSTREAM`、`RBB_MODEL`、`RBB_KEY`、
`RBB_DAILY_LIMIT` 和 `RBB_SEARCH_KEY`，不要把密钥写进源码。
正式部署默认使用 `deepseek-v4-pro`，并在复杂推导阶段显式使用 `reasoning_effort=high`；不要改成已退役的 `deepseek-chat` / `deepseek-reasoner` 别名。

公开信息预研究使用 Tavily Search API，分别检索综合公开网页、微信公众号公开文章和
小红书公开页面，并把标题、摘要、发布时间和原始链接交给 DeepSeek 做证据归类。
若 Tavily 未配置或暂时不可用，服务端会尝试一次公开搜索降级；降级结果不足时会明确
提示用户手动补齐，不会让模型凭空生成事实。

公开版使用 AUSPEX 自己的邮箱 + 密码账户，不依赖 OpenAI 或 ChatGPT 账号。密码只保存
PBKDF2 哈希，登录态使用 HttpOnly 会话 Cookie；历史、草稿和最近结果均按内部用户 ID 隔离。
当前版本没有邮箱验证和密码找回，若需要这两项须接入事务邮件服务。

## 核心原则

- 行为对意图是欠定的，不伪装确定性。
- 每个判断标注推定、推测或臆测。
- 信号与噪声分开，主动寻找矛盾点。
- 警惕事后归因，生意意图给出多个候选并排序。

完整的产品红线与架构约定见 `AGENTS.md`。
当前生产状态、关键设计决策、最近改动、已知问题与发布检查见 `PROJECT_LOG.md`。

## 常用命令

- `npm run dev`：启动本地版本
- `npm run build`：构建正式版本
- `npm test`：构建并验证服务端页面

GitHub 的源码检查使用合成案例验证周边权限和门店地图行为。公司发布前，在装有完整周边目录和门店数据的工作副本中另运行 `npm run test:datasets`，核对实际图片与条目数量、城市覆盖和逐店来源。

品牌资产位于 `public/brand/`，包括 AUSPEX 标志、锁定组合与品牌规范页。
