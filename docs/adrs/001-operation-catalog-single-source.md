# ADR-001: Operation Catalog 作为唯一操作源，REST 与 MCP 为薄适配
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
v1 要把上游 `Sxin0v0/obsidian-ignis-rest-api` v1.0.0 从文件/笔记级 REST + 18 个 MCP 工具扩到 PRD 的 16 对象 × 7 操作族覆盖矩阵（72 个 v1 格）。上游 `routes.js` 与 `mcp.js` 是两份手写清单，没有统一安全门与审计。候选：A 沿用该形态逐格两边加；B Operation Catalog 单源 + 薄适配（选定）；C 只做 MCP、冻结 REST。完整论证见 RFC-0001。

## Decision
We will register every operation once in an Operation Catalog (op id, matrix `cell`, schema, guard declarations, transport bindings, handler) and serve it through thin REST and MCP adapters.

## Consequences
Good: 新增一格 = 一个 op 登记 + 一组测试；只读门、确认门、审计、MCP 注解与能力自述从声明派生，两个传输层在结构上不会分叉（AC-G4、AC-G6 可守）。
Bad: 多一层约 150 行的注册表与适配代码；catalog 成为新的核心，评审重点从单个 handler 转向登记表与门；形状判断错误时返工的是核心，直到 DEV-151 字段级契约把它钉死。
Neutral: 上游 18 个 MCP 工具名与既有 REST 路径原样保留；`routes.js` / `mcp.js` 各改一处薄接缝（计入 4 接缝规则）；错误对象 `ApiError` 双传输映射（REST `{message, errorCode, details?}`；MCP `isError: true` + JSON 文本）。

## Revisit triggers
- DEV-152 的 S1 薄切片出口未达成，且原因是 catalog 形状阻塞首格交付 → 按 D8 停止规则重新评估形状，而不是绕过 catalog 直接写路由。
- 出现 catalog 无法表达的操作（例如需要绕过统一响应映射的流式响应）→ 以新 ADR 记录例外或扩展。
- 上游同步在 `routes.js` / `mcp.js` 接缝之外产生冲突 → 与 ADR-002 一并重新评估。
