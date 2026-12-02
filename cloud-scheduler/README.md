# AUSPEX 云端采集调度

正式任务每天北京时间09:40开始；10:10补偿，11:10至23:10每半小时再检查续跑。配置文件的23:40触发被23:30截止窗口直接跳过。函数900秒硬限制，单批最长840秒；模型费用仍受现有20元每日总闸控制。

每次定时执行先访问受限的 /api/collection/schedule。该接口只读两个小型Blob状态对象，不查询业务数据库。当天已完成、预算到顶、暂停或尚未到重试时间会直接退出。缺失或失败状态允许下一次补偿恢复。窗口内的短暂 waiting/cooldown 可等到 until 继续；超过当前批次剩余时间则交给后续定时补偿。

AUSPEX_SCHEDULER_ENABLED=true、AUSPEX_SCHEDULE_WINDOW=true、AUSPEX_RUN_WINDOW_MS=840000。只使用现有服务端采集令牌，不在日志输出令牌、业务正文或环境变量。手动GitHub批次不受定时窗口限制，仍使用相同日预算与任务租约。

执行过处理步骤的当天done/partial/budget_reached可按既有配置发送完成心跳；只有failed/partial/paused/incomplete走已有运行提醒。状态检查后零步骤退出时不重复通知或更新执行心跳。飞书是否实际发送由既有配置决定，本次不新增接收群。

上线后核对函数代码、900秒限制及config.json中的三项触发器，使用当前已完成日任务验证无额外模型调用。云平台BatchCreateTrigger按整组保存，应提交config.json内完整三项配置，读回确认首轮和重试没有丢失。未来定时触发与多日稳定性仍须实际观察。
