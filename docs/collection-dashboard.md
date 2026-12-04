# 公司采集仪表盘

管理员登录后打开 `/admin/collection`。日期按北京时间计算。小红书「已读详情」统计实际打开的笔记次数，「新增入库」统计资料库收到的新入库记录。材料队列显示当前审核状态，与所选日期的巡检指标分开计算。

## 正式数据来源

- `GET /api/admin/collection` 按已登录管理员可访问的资料库返回材料、队列计数、采集来源和运行状态。
- `GET /api/admin/xhs-manual?day=YYYY-MM-DD` 读取公司采集器 SQLite 中的实际详情读取次数与执行时间，并按资料库和时间从 PostgreSQL 汇总入库回执。
- 今日手动可用次数等于当天总额度减去实际详情读取次数，最低为零。调整每日上限和发起手动任务使用同一管理接口，修改需要管理员会话。
- 公司模式使用 `AUSPEX_DATABASE_BACKEND=company-postgres`。应用通过 `AUSPEX_PG_SOCKET` 连接数据库，采集器数据库位于 Web 服务工作目录的 `../jobs/xhs/data/xhs.db`。采集账号、密钥和数据库由部署环境提供。
