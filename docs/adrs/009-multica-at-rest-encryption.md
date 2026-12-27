# ADR-009: Multica 静态加密：部署 `MULTICA_DATA_KEY_KMS_KEY_ID`，否则明示明文风险
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
ADR-003 的交付链路把插件 API Key 存入 Multica 的 `agent.custom_env` 与 MCP header。`multica-ai/multica@568ef1a` `docs/agent-secret-encryption.md:5-11`（verified）：加密列含 `agent.custom_env`、`agent.mcp_config`、`workspace_mcp_server.config`、`agent_task_queue.runtime_mcp_overlay`（AES-256-GCM）；未设置 `MULTICA_DATA_KEY_KMS_KEY_ID` 时自托管默认明文存储并打启动告警。候选：A 部署 KMS key（推荐）；B 接受明文并在 README 明示。

## Decision
We will deploy `MULTICA_DATA_KEY_KMS_KEY_ID` in the Multica self-hosted deployment so `custom_env` and MCP configuration are encrypted at rest; if the Operator does not change the deployment, we accept the self-hosted plaintext default and state it explicitly in the README.

## Consequences
Good: 静态存储的密钥与 MCP 配置为密文，补齐 G-C 在数据库/备份层面的缺口。
Bad: 这是仓库外的部署动作（KMS key + env），无法由仓库验证；key 丢失或轮换成为 Operator 的运维 runbook 条目；若 Operator 选择不部署，明文存储是已记录、已明示的残余风险。
Neutral: 加密只影响静态存储，运行时行为不变；README 是否明示取决于实际部署选择。

## Revisit triggers
- Operator 确认部署保持明文 → 执行回退分支：README 明示风险，并以新 ADR 记录（或更新本条的部署状态）。
- Multica 改为默认加密或提供外部密钥管理 → 复核是否需要本决策。
- Multica 升级变更加密列范围 → 复核 `custom_env` 与 MCP 配置仍在加密范围内。
