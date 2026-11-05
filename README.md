# AUSPEX 私有运维仓库

只上传本目录源代码。不要上传网站业务数据、数据库备份、账号资料、CLI 登录缓存或 `.env`。备份在 GitHub runner 内存中加密后上传独立私有 Blob store `auspex-backups`；工作流没有 artifact 上传步骤。

## 计划与开关

| 工作流 | 北京时间 | 默认行为 |
| --- | --- | --- |
| independent watchdog | 每天 11:30 | 只读状态、每日深度检查、余额检查；缺配置明确失败 |
| encrypted backup | 每天 03:20；13:20补跑 | `AUSPEX_BACKUP_ENABLED=true` 才运行 |
| quota snapshot | 每天 11:25 | `AUSPEX_QUOTA_ENABLED=true` 才运行 |
| manual collection batch | 手动 Run workflow | `AUSPEX_COLLECTION_ENABLED=true` 才运行；最长14分钟，保留任务进度 |
| 轻量 ping | 每10分钟 | `AUSPEX_PING_ENABLED=true` 才运行；两次检查失败告警 |

GitHub cron 使用 UTC。定时工作流可能延迟，不能承诺整点 SLA。高频工作流会使用 Actions 运行额度；开通前查看账号额度和预算，不自动启用额外付费。应用采集主计划仍使用 CloudBase，每日09:40、10:10，11:10至23:10每半小时补偿（先读Blob状态跳过已完成/未到期任务），不能同时启用另一套主计划。

## Repository variables

`EDGEONE_PROJECT_ID`、`AUSPEX_CLOUDBASE_ENV_ID`、`AUSPEX_CLOUDBASE_NAMESPACE` 取已核实正式配置。`AUSPEX_CLOUDBASE_MONTHLY_POINTS` 使用实际购买套餐额度，不能把免费版额度或假定40000写死。资源包/跨周期折抵需要账单对账后再扩展；当前按本套餐额度警戒，宁可提前提示。

`AUSPEX_BACKUP_PRUNE=true` 只在首次真实恢复演练通过后开启；每次新备份读回验证成功后，按北京时间保留7个日期的日备份和4周的周备份，其余仅删除本工具生成的完整快照。未完成上传保留，人工确认后再清理。

## Repository Secrets

- `AUSPEX_MONITOR_TOKEN`：独立只读监控令牌，同时设在 EdgeOne 服务端。不等同采集令牌。
- `AUSPEX_COLLECTION_TOKEN`：仅手动批次需要，沿用正式受限触发钥。
- `EDGEONE_API_TOKEN`：备份读原 `auspex-data`、写独立 `auspex-backups` 所需权限。不可放在公开仓库、日志或报告。
- `AUSPEX_CLOUDBASE_API_KEY`：备份逻辑对象所需服务端权限。后续宜限制为只读导出身份；当前既有 RPC key 权限较大，配置前确认 GitHub Secrets 为所选私有仓库。
- `AUSPEX_BACKUP_KEY`：随机32字节 base64，加密用。另存用户密码管理器；丢失后无法解密。轮换前保留旧钥以读取旧快照。
- `TENCENT_SECRET_ID / TENCENT_SECRET_KEY`：独立只读 CAM 账号，最少 `tcb:DescribeEnvAccountCircle` 与 `tcb:DescribeCreditsUsageDetail`，不使用临时CLI钥。2026-11-02已用专用只读账号验证两项真实API；账期2026-11-02至2026-12-02，用量存在统计延迟。
- `FEISHU_WEBHOOK / FEISHU_SIGN_SECRET`：用户指定接收群后再配；未配置会显示 unconfigured，不冒充已通知。云函数也有即时失败/批次未完成通知入口；接群时须在 CloudBase 函数环境变量同样配置，并验证送达。

网站已接入（2026-11-02，令牌有效期至2027-11-02） `AUSPEX_OPS_REPOSITORY=owner/repo` 和单仓库 Actions write 的 `AUSPEX_GITHUB_ACTIONS_TOKEN`。不要将个人CLI全权限令牌长期放到网站。未配置时网站按钮会立即执行一步，并明确提示批次未接通；GitHub 的 Run workflow 可独立运行整批。

## 备份、恢复与限制

`npm ci --ignore-scripts && npm test`；`node backup.mjs`。

这是应用逻辑备份：CloudBase 当前 namespace 的完整 archive/collection 对象（包括所有历史版本）、原 Blob 全部业务对象（包括图片、账号、权限、私人方案）及 SQL/RPC 定义。不是完整 PostgreSQL 集群物理备份，不含云账号系统表。`operations-v1` 运维快照排除以避免监控刷新干扰。

备份并发上限8，恢复并发上限4。格式2完整清单引用已有的相同内容加密对象，只上传新增或变化内容；每次仍读取并解密校验复用对象。恢复兼容格式1；保留策略先计算所有保留清单的引用，再清理不再引用的对象，绝不删除仍被其他快照引用的图片。未完成上传不自动删除。按两次完整列表、Blob ETag 和数据库对象摘要核对变化；源发生变动会等待1分钟/2分钟后重试，最多3次；持续变化时失败，不发布完整清单。重试等待在途读写全部结束，复用本次已校验上传的加密对象。该检查不提供数据库事务级一致性；首次恢复/重要升级时须暂停业务写入。每个对象独立 AES-256-GCM 加密，清单也加密，上传后读回验证。

恢复演练设置 `AUSPEX_RESTORE_MANIFEST`（完整快照的 manifest.enc key）、`AUSPEX_RESTORE_DIR`（尚不存在的本地目录），执行 `node backup.mjs restore`。拒绝已有目标、路径穿越、摘要错误和错误密钥；不自动覆盖生产。恢复到云端必须先在隔离 namespace 验证仓储读取、历史版本、原图、账号和私有方案的对应关系，再选择正式维护窗口。

目标 Blob store 应保持私有；虽然已加密，仍需实测匿名不能列举/读取。备份与原图片同供应商，不等同跨供应商容灾。

## 验收

1. 正式库恢复后立即手动完整备份并恢复到新目录，逐项校验。
2. 确认定时函数900秒允许配置后将 runner 窗口设840000ms；120秒环境最多用110000ms，不能假定三次短窗口能完成全部工作。
3. 真实09:40首轮、10:10/11:10补偿、11:30独立检查；记录当天任务日期、结束时间与失败数。跨天旧任务不能当作今日完成。
4. 接收群确定后只用模拟通知测试，不破坏生产密钥。小红书未投递仅表示未收到，不等同Mac离线。
5. 连续3日备份和7日无人值守、至少2日延迟账单对比；未实际经历的天数不得补填“通过”。

2026-11-02验收：网站按钮触发41424376031，返回partial且未重置预算。用户批准后清理9836失败分片，原完整备份保留；外部写入随后恢复。格式2备份41426807614成功（5148对象，复用4711/新上传437数据对象），全部5148对象已本地解密恢复、摘要及业务抽查通过。AUSPEX_BACKUP_PRUNE=true，后续完整快照验证通过后执行引用感知清理。每日备份开关已开，写入预检不通过时不读取业务库。
腾讯云工单202611028974：官方回复免费版约30分钟刷新，2026-11-03容量显示520MB/1GB，已按用户指示结单。

2026-11-03修复：GitHub凌晨备份延迟至09:40，与采集相撞，运行41561264257因SOURCE_CHANGED停止。新版本在北京时间08:45–11:35避让采集（含前置安全余量），其他时间若Blob状态为queued/running也延期，只写延期记录、不读业务库。新增13:20补跑，定时任务当天已有成功快照则跳过；手动运行仍允许重新验证。延期在日志标明deferred，不当作新备份完成；GitHub排程仍可能延迟，补跑不保证准点。

保留策略的日期/周分组同样按北京时间计算：某天下午补跑与次日凌晨备份即使属于同一个UTC日期，也必须分别保留。

2026-11-03线上验证：避让运行41571050821在11:15记录deferred/COLLECTION_WINDOW，未进入业务清单读取。11:35补跑41573076321成功，15分41秒，一次完成5523对象，复用5234、新上传289个加密对象1154194字节；清理2119个不再引用的旧备份对象。后续真实清单核对全部引用存在，昨日完整快照保留，404个新增/变化对象解密与摘要/JSON校验通过。该运行使用961f484并通过25项云端测试；随后c1de01e修正北京时间日/周保留边界，本地26项测试及真实清单只读保留检查通过，无新增删除候选。
