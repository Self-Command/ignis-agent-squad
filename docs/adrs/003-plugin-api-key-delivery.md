# ADR-003: 插件 API Key 经 agent `custom_env` 与 MCP header 引用交付（Q5）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
插件 API Key 不能进入仓库、skill、日志或 issue（PRD G-C、C8）。2026-12-27 实测 `multica 0.14.1` CLI 并核对 `multica-ai/multica@568ef1a` 源码/文档（证据见架构方案 §10.2）：`custom_env` 在执行时注入 runtime 进程环境；MCP HTTP header 中 `Authorization: Bearer ${IGNIS_API_KEY}` 可解析（Claude Code 原生展开 `${NAME}`；Codex 由 daemon 翻译为 `bearer_token_env_var`）；`multica agent env` 默认掩码、每次调用审计、agent 自身被拒 403；workspace MCP 配置只写不回显。候选：A 环境变量引用链路（选定）；B 密钥字面量写进 MCP 配置；C 自建密钥代理。

## Decision
We will deliver the plugin API key as Ignis container env `IGNIS_LOCAL_REST_API_KEY` → each agent's `custom_env` entry `IGNIS_API_KEY` → one workspace MCP library server whose header is `Authorization: Bearer ${IGNIS_API_KEY}`; a literal key in the MCP config is the fallback only for runtimes that do not expand `${VAR}`.

## Consequences
Good: 轮换 = 改 Ignis env 并批量更新各 agent 的 `IGNIS_API_KEY`，共享 MCP 条目不动；密钥不入库、不入 skill；一个 workspace MCP 条目服务全部 agent。
Bad: `custom_env` 逐 agent 存储，Multica 没有工作区级共享 env——入职与轮换是按 agent 的批量操作；仅 Claude Code 与 Codex 的 `${VAR}` 展开经源码核实（inferred：未经真实 MCP 会话实测，由 AC-E5 补证），其他 runtime 行为未知，只能回退为字面量密钥；自托管 Multica 未部署 `MULTICA_DATA_KEY_KMS_KEY_ID` 时明文存储 `custom_env` 与 MCP 配置（见 ADR-009）。
Neutral: 变量名固定为 `IGNIS_API_KEY`（所有 agent 一致，共享 MCP 条目才能复用）；多 vault 时 `X-Ignis-Vault` 写死 literal vault id（非密钥）。

## Revisit triggers
- AC-E5 实测 `${IGNIS_API_KEY}` 在部署使用的 runtime 中不展开 → 对该 runtime 采用回退方案 B 并记录。
- Multica 提供工作区级共享 env 变量或密钥代理能力 → 重新评估选项 C 或共享机制。
- 小队换用其他 runtime（OpenCode、Cursor 等）→ 先核实其 header 展开行为，再决定交付链路。
- 出现密钥泄漏迹象 → 立即轮换并按安全事件流程复盘。
