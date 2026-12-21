# magpie-agent-purge

让 [agent-purge](https://github.com/ZiChuanLan/agent-purge) 人设作用于经过 Magpie 网关的 Agent 请求的网关插件。

> 本插件由 AI Agent 生成改造，项目仅供个人自用。

## 功能

- **网关级人设改写**：对经过 Magpie 网关的 Agent 请求按当前人设与模式（`off` / `strict` / `replace` / `append`）改写 system prompt，切换后即时生效。
- **内置插件管理页**：在 Magpie 界面中直接选择与切换人设及工作模式。

## 安装

```bash
magpie plugin add github:xiyingruyi/magpie-agent-purge
```

安装后默认关闭，在 Magpie 插件页选择人设与模式即可启用。
