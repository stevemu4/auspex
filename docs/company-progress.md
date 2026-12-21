# 公司版独立分支开发记录

- fix(uplift): QA-03 按门店日补报，替换前核对移除明细　同日两店补一家、并发、跨日、整批、写入失败和历史重读，uplift-engine 9/9，tsc 通过。
- fix(ingest): QA-01 校验已完成请求，保留未提交文字和原请求号　修改正文、附件、身份均先核验，防双击。ingest-recovery 5/5，tsc 通过。附件刷新需重选。
- fix(archive): QA-02 BE-01 BE-02 保存追加 IP 与来源，重放修复目录　两位编辑追加、过期版本、目录中断、同号重试和新仓储实例读回，ingest-recovery 6/6，tsc 通过。
- fix(uplift): QA-04 FE-06 核对预判依赖与区间，保存中锁定编辑对象　缺失预览、预览变动、并发冻结拒绝，成功冻结与展示一致。uplift-engine 9/9，tsc 通过。
- fix(reverse): BE-04 BE-12 独立保存生成结果，过期请求明确终止并核对模型　注入结果回执丢失，模拟生成和计量各一次，恢复案卷与回执，陈旧请求不重调。review-20261106 和 tsc 通过。
- fix(review): QA-05 按引用标记复核，保留原回验、备注及引文类型　有引用、无引用和无关编辑分别回归，需复核不计入命中率。archive、room-adapter 和 tsc 通过。
- fix(archive): D02 对比、月报、索引统一事实与跨月检索　PRD-01 UX-02，历史门槛保持 29 元，当前门槛 39 元。archive 和 month 共 42 项及 tsc 通过。旧索引需受控重建。
- ci: D01 对齐 Node 最低版本，加入巡检子项目类型与回归　基线 Node 26 构建及 532 项通过，首批交接验收 7/7。新增 CI 步骤仅本地验证，未触发托管 CI。
- fix(workbench): D05 隔离历史与当前草稿，按回执清理待传项　FE-01/03/07/08/10 UX-05，加入本机只读副本、身份切换核对与同步失败提示。双标签队列及生成相关测试 3/3，tsc 通过。
- fix(plans): D06 复用创建请求，恢复失败不自动占用新额度　BE-10 FE-02，模拟计量后任务写失败和回执丢失，重试计量一次。旧接口仍兼容，重启另行确认。plan-execution、generation-resilience 和 tsc 通过。
- fix(collection): D07 恢复人工登录确认，分开单轮、全天和入卷状态　CO02–06 BE-05–08，夜间最长退避 15 分钟，旧回执不覆盖新失败。Web 巡检 26/26，子项目 42/42，两套 tsc 通过。未实连。
- fix(editorial): D08 按周确认资源，排除待核佐证并比对采集主体　FE-04 PRD-06 CO07，周一、待核第二品牌与正常对照测试及两套 tsc 通过。缺作者材料不自动接收，历史归属未追溯。
- feat(evidence): D09 显示原始引用、回看版本依据与有效样本量　PRD-04/05/07 BE-11，新增五问单一事实或单一匹配来源最高为推测。archive 与 workbench 23 项及 tsc 通过。不同链接仍需人工核对转载。
- perf(company): D10 管理页按权限范围分页，复用未变更图片索引与看板　AR-01/02/04 BE-03 FE-09。PGlite 7 分区与 3 页位置对照，合计 110 项回归及 tsc 通过。引擎调度仍读全量。
- fix(archive): D02 resolve registered cabinet aliases across entry points　按登记名称和配置别名解析，歧义拒绝，不迁旧库。修正缺失机制与门槛的重放差异。归档、采集及类型检查通过。
- fix(research): D09 propose source-backed facts and cap grades at persistence　新采集案仅按原文生成待核候选，工作台保留确认门槛和摘录。历史案不批量写入。
- fix(admin): AR-08 measure company file contents in one query　停止展示推定百分比，仅统计 company_blob 正文长度。真实磁盘和备份容量需另取。
- feat(archive): D11 restore search context and surface mobile comparison　条件随详情往返，可从命中行选卷。保留后台登录前路径及查询，保留权限检查。
- fix(trends): AR-09 UI-08 show actual scheduling limits and consistent units　不调总额及新帖预留，说明回采边界。趋势读数随指数与原值切换。
- fix(ui): D12 D13 guard stale imports and repair mobile feedback　修复异步竞态、普通预览工具、登录提示和重试入口，优化小屏信息、按钮对比度与待核标识。Mac 客户端另验。
- fix(collection): keep geographic scope separate from distribution channels　全量回归发现地区字段被渠道去重，已按适用地区归类。复验详情与 Excel 往返。
- feat(research): UX-07 compare evidence in place while editing or reviewing　并列核对原文、观察时间和摘录。避免切换编辑丢草稿，检索入口清晰命名，生成任务按用户与案卷隔离。
- fix(history): isolate damaged local history records during acknowledgement　损坏 JSON 原样保留，只确认本轮成功项。两标签、两账号、局部损坏均已覆盖。
- fix(ops): AR-11 probe the configured company database and time local reads　41 键两批均计时。深检显示缓存年龄，管理员仅获独立签名配置布尔值，未轮换凭据。
- fix(collection): AR-10 reuse validated comment classifications after lost replies　按主体、账号、模型和有序输入摘要复用，仅持久化标签。跨进程同时首发及写入前崩溃尚不能保证单次计费。
- feat(brief): PRD-03 locate chapter keywords in the signed input snapshot　新生成章节以输入唯一匹配为线索，页面和导出共用定位。丢弃模型自报引用，未匹配显示待核。尚未核对案卷原件与独立权限。
- fix(export): 02-T5 retain legacy campaign end dates and link authorized case titles　浏览器读回发现无阶段记录的跨月活动显示日期待核。补齐日期区间，标题链接仅指向当前站点的案卷。
- fix(quota): BE-03 atomically reserve company slots with legacy replay　公司库按命名空间和门店外的归档用户日限额进行原子占位，保留历史与退款语义。36 项通过，PGlite 85 次申请验证上限，维护期开关覆盖。
- fix(ingest): AR-10 claim comment batches durably before classification　双模块竞争、丢回执、持久化重试和不确定计费均通过。无结果的意图需人工对账，禁止自动重扣。
- fix(plans): BE-12 BE-13 share model selection and require separate company signing　模拟签发、验票、模型管道通过。上线前双方须配置独立签名并待旧票过期，未操作线上密钥。
- perf(collection): AR-04 AR-11 reuse verified projections and bound payload reads　62 项测试覆盖全部分区、增删与缺页。每次核对不可变版本清单，开放复核或有来稿保留全文上下文。记录各查询返回行数。
- fix(workbench): FE-01 FE-02 FE-08 FE-10 UX-05 reject stale history and replay stable creation intents　延迟回执和任务执行测试通过。创建请求跨时间点复用原始证据，恢复证据不符需主动放弃。异常历史响应不再写成空数组。
- feat(research): PRD-02 PRD-04 PRD-07 suggest sourced facts and count case verdicts　历史案编辑者按需提取，保留原事实并要求确认。区分填写和依据，按本案历次有效判断去重，满五条出数。
- feat(workbench): PRD-03 link exact confirmed excerpts within the readable case　章节及导出按当前可读版本核对事实、来源和原文。改写、跨案、缺证、未确认时只展示生成输入。
- fix(xhs): CO07 AR-09 recheck queued sources and report missed windows　巡检子项目类型检查及 43 项回归通过，后台 29 项通过。新增来源凭据表和过期保护触发器，旧记录保留待核。未改每日限额。
- feat(admin): AR-08 measure configured data volume separately from object bytes　真实本地文件系统、未配置、拒读和异常读数测试。AUSPEX_DATA_MOUNT 需管理员指定数据卷路径，未推定生产上限。
- feat(nav): UX-08 offer quick archive search from the main navigation　主导航前移检索，按 / 直接输入，保留编辑区和弹窗内快捷键。
- fix(board): AR-09 serialize SQLite window counts for React server rendering　Chrome 完整页面发现原型为空的 SQLite 行无法跨服务端组件边界。返回普通对象，增加原型断言并复测。
- perf(collection): AR-04 load the initial projection in a single snapshot　冷读不再往返传送全部键，新增读失败、热读行数与脱敏断言。2 万条下重复读取提速，首次构建索引仍较慢。
- fix(admin): AR-11 keep legacy storage probes on the company database　诊断与旧 probe=cloudbase 在公司模式共用本地只读检查。故障不回退旧网关，返回脱敏状态。
- fix(release): AR-07 bind ping to BUILD_ID and isolate archived deployment　构建时使用产品提交前十二位和十二位随机后缀。无标识时明确显示 unversioned。旧 EdgeOne 入口归档，未运行任何发布命令。

## 第二轮联验记录

以下均为本地 Chrome、合成数据与隔离接口。组件测试在编译时注入工作台状态观察点、日历计数器与路由替身。完整页面用独立的 Next 开发副本复核。

| 任务                              | 已核验的行为                                                                                             | 验证边界                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------ |
| FE-06、FE-13                      | 两标签同时保存不同记录，延迟保存期间禁止切换。采集操作未返回时转到材料，后续两次请求均读取当前分区。     | 延迟由测试端注入               |
| FE-01、FE-07、FE-08、FE-10、UX-05 | 历史和草稿独立，切换对象取消后不生成，自动归档一次上传，旧响应不覆盖新结果，离线可打开，异常响应可重试。 | 登录账号与云端回应为合成数据   |
| FE-02、BE-12                      | 恢复 404 后没有新建请求，创建回执丢失后复用编号与消息。模型配置和模拟请求核对通过。                      | 未调用付费模型                 |
| FE-09、FE-11                      | 400 条日历样本，8 次悬停，9 次渲染仅计算 1 次。普通端口隐藏图片入口，3294 显示。                         | 无外部图片处理                 |
| UI-08、UI-07                      | 趋势切换同时更新两种单位，点击重读触发路由刷新。整页联验发现 SQLite 行跨组件问题，修复后复测通过。       | 重读路由由组件测试接收         |
| CO08、UX-06、FE-14、UI-06、UX-08  | 登录帮助及保留研究地址，咖啡分类，缺材料时显示活动档案，快捷检索并保留输入中的斜线。                     | 未发真实重置请求，未改首页结构 |

运维仓记录 AR-05、AR-07、CO09。未操作生产环境。引入的环境项如下。

- 构建时使用 AUSPEX_BUILD_REVISION，取产品完整提交的前 12 位、短横线和 12 位随机十六进制值。记录与 .next/BUILD_ID 相同。未配置时公开状态为 unversioned。
- 公司模式下任务签发与代理使用同一份独立 RBB_AGENT_SECRET，不能与 RBB_KEY 共用。非公司代理可用 AUSPEX_REQUIRE_DEDICATED_SIGNING=1 强制验证。真实切换前停止新签，等待旧票有效期结束，双方同时换配置并验票。
- AUSPEX_DATA_MOUNT 只供服务端读取数据卷总量和可用量，未配置则显示未知。
- SQLite 自动建立 note_sources 表及更新、删除失效触发器。上线前应在一致性副本核验权限、作者字段、待推数量。缺少作者凭据的历史记录保留，禁止直接补写猜测的作者。
- 评论意图已写入但分类结果缺失时须先核对账单和调用记录。生产凭据、会话和账单均未读取。
