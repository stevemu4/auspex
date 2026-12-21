# 公司版独立分支开发记录
- fix(uplift): QA-03 按门店日补报，替换前核对移除明细　同日两店补一家、并发、跨日、整批、写入失败和历史重读，uplift-engine 9/9，tsc 通过。
- fix(ingest): QA-01 校验已完成请求，保留未提交文字和原请求号　修改正文、附件、身份均先核验，防双击。ingest-recovery 5/5，tsc 通过。附件刷新需重选。
- fix(archive): QA-02 BE-01 BE-02 保存追加 IP 与来源，重放修复目录　两位编辑追加、过期版本、目录中断、同号重试和新仓储实例读回，ingest-recovery 6/6，tsc 通过。
- fix(uplift): QA-04 FE-06 核对预判依赖与区间，保存中锁定编辑对象　缺失预览、预览变动、并发冻结拒绝，成功冻结与展示一致。uplift-engine 9/9，tsc 通过。
- fix(reverse): BE-04 BE-12 独立保存生成结果，过期请求明确终止并核对模型　注入结果回执丢失，模拟生成和计量各一次，恢复案卷与回执，陈旧请求不重调。review-20261106 和 tsc 通过。
- fix(review): QA-05 按引用标记复核，保留原回验、备注及引文类型　有引用、无引用和无关编辑分别回归，需复核不计入命中率。archive、room-adapter 和 tsc 通过。
- fix(archive): D02 对比、月报、索引统一事实与跨月检索　PRD-01 UX-02，历史门槛保持 29 元，当前门槛 39 元。archive 和 month 共 42 项及 tsc 通过。旧索引需受控重建。
