执行一次 Ignis vault 只读健康巡检。

1. 加载并遵循 `ignis-vault-audit` skill。
2. 先做能力预检（`capabilities_list`）。若 Ignis MCP 工具不可用、鉴权失败或任一依赖缺失：在本次 issue 中写明 `errorCode`、`message`、`requestId`，把结果标为 FAILED 后停止——不要报告「巡检通过」，不要静默失败。
3. 在 issue 中给出完整巡检报告（模板见 `ignis-vault-audit`）：vault 概况、断链、回收站、链接图统计（如可用）、错误表、建议。
4. 全程只读：不删除、不恢复、不清空回收站、不修改任何设置或文件。发现的问题只列为建议，由后续人工任务决定是否处理。
5. 报告中的计数、路径、mtime 与 `requestId` 必须来自工具返回；工具失败的小节写「未取得」与错误码，不要写 0。
