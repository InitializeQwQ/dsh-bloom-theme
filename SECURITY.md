# Security Policy / 安全策略

## 报告漏洞 / Reporting a Vulnerability

发现安全问题请**不要开公开 issue**，使用 GitHub 私有漏洞报告（Security → Report a vulnerability），
或联系仓库 owner。收到后会在 7 天内响应。

## 范围说明 / Scope

本仓库是一个 **DSH 主题插件**：产物只有 CSS 与少量展示逻辑，零运行时依赖，
插件会从 GitHub 读取本 fork 的版本，并通过宿主或 npm 查询 DSH 版本。插件设置中的「发送匿名使用统计」控制使用统计。

以下情况不属于安全漏洞：

- 主题配色 / 视觉表现问题（请开普通 issue）
- DSH 宿主应用本身的问题（请到 DeepSeek Harness 仓库反馈）
