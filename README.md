# AUSPEX

公司站的应用源码在根目录。运维源码在 `ops/`，公司采集服务和 Mac 客户端在 `companions/`。 [历史改动说明](./CHANGELOG.md)

## 公司站发布

AUSPEX 的唯一正式站是 [AUSPEX 公司站](https://auspex.linlee.com.cn/)。产品源码以本仓库的 `main` 分支为准。公司服务器专用的登录、迁移和定时服务配置保存在私有仓库 `stevemu4/auspex-company-ops`。

每次发布或线上热修时，将对应源码推送到 GitHub，核对远端提交，再记录公司站健康接口的版本号与实际构建 ID。运维源码有改动时同步核对私有仓库的提交。数据库、业务图册、账号会话和运行凭据由公司环境保存。

## 本地运行

需要 Node.js 22.13 或更高版本。

```bash
npm install
npm run dev
```

打开终端显示的本地地址即可开始反推。模型接口由服务端统一提供，浏览器不会接触 API Key。

本地开发时复制 `.env.example` 为 `.env`，填写 `RBB_KEY`。
生产环境通过托管平台配置 `RBB_UPSTREAM`、`RBB_MODEL`、`RBB_KEY`、
`RBB_DAILY_LIMIT`，不要把密钥写进源码。
正式部署默认使用 `deepseek-v4-pro`，并在复杂推导阶段显式使用 `reasoning_effort=high`；不要改成已退役的 `deepseek-chat` / `deepseek-reasoner` 别名。

公开信息预研究通过 DeepSeek 搜索工具检索网页、微信公众号公开文章和小红书公开页面。每次检索计入当前账号的研究用量与全站费用预算，沿用服务端模型密钥。服务端将来源交给 DeepSeek 做证据归类，结果不足时提示手动补齐。

公开版使用 AUSPEX 自己的邮箱 + 密码账户，不依赖 OpenAI 或 ChatGPT 账号。密码只保存
PBKDF2 哈希，登录态使用 HttpOnly 会话 Cookie；历史、草稿和最近结果均按内部用户 ID 隔离。
当前版本没有邮箱验证和密码找回，若需要这两项须接入事务邮件服务。

## 核心原则

- 行为对意图是欠定的，不伪装确定性。
- 每个判断标注推定、推测或臆测。
- 信号与噪声分开，主动寻找矛盾点。
- 警惕事后归因，生意意图给出多个候选并排序。

历史改动与发布核对说明见 `CHANGELOG.md`。

## 常用命令

- `npm run dev`：启动本地版本
- `npm run build`：构建正式版本
- `npm test`：构建并验证服务端页面

GitHub 的源码检查使用合成案例验证周边权限和门店地图行为。公司发布前，在装有完整周边目录和门店数据的工作副本中另运行 `npm run test:datasets`，核对实际图片与条目数量、城市覆盖和逐店来源。

品牌资产位于 `public/brand/`，包括 AUSPEX 标志、锁定组合与品牌规范页。
