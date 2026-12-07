# 公司服务配置

`news/` 保存公司版新闻采集入口，`init.sql` 为初始化结构。Web 服务使用 `auspex-trial-1203.service`。`40-private-ipc.conf` 对应数据库服务 `auspex-stage-db.service` 的独立 IPC 配置。运行凭据和业务库由公司服务器保管。
