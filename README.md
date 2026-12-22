# dsh-subagent-deck · 右侧栏子代理台

给 DeepSeek Harness（DSH）的会话右侧栏加一个「子代理」工作台：不离开当前对话，就能启动、查看、续聊和中断当前会话的子代理，并在右栏直接打开它的完整原生对话。

![右侧栏开始页中的子代理入口](docs/images/deck-start.png)

## 它解决什么

DSH 本身支持子代理，但入口分散在工具栏、会话导航和命令行里。dsh-subagent-deck 把它们收进右侧栏：

- **像 Codex 侧栏一样管理子代理**：当前会话的整棵子代理目录、层级和运行状态都在一处。
- **在当前会话里直接新建**：输入第一条消息，选择 `spawn`（全新上下文）或 `fork`（继承父会话已完成的轮次），发送即启动。
- **不离开父对话**：父会话留在中间，子代理的完整消息流、附件、指令和 `@` 引用都复用原生界面。
- **续聊与中断**：给子代理补发消息（Queue / Steer），或中断它当前回合。
- **独立模型**：子对话顶部可单独切换该子代理的模型与推理强度，不影响主会话和全局默认。

## 使用

1. 打开一个会话，点右上角的右栏按钮，在「开始」页点击 **子代理**。
2. 面板会列出当前会话已有的子代理；点「新建子代理」进入空白输入界面。
3. 在底部输入第一条消息，选择 **全新**（spawn）或 **继承**（fork），点发送。
4. 首发成功后右栏直接打开完整子对话；点子代理名称或 ↗ 也可以打开。
5. 在完整子对话里可以继续发消息、停止、切换模型和推理强度。

> 子代理由宿主持有：收起面板或关闭右栏不会中断它，结果保存在它自己的会话里。

## 安装

插件遵循 DSH 的 bundle 约定（`package.json` 中声明 `dsh.bundle` 与 `dsh.client`），三种方式任选：

### 插件市场

DSH Desktop 打开 **插件 → 发现/市场**，搜索 `dsh-subagent-deck` 安装；也可以直接向 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 索引源添加本仓库条目。

### GitHub Release 包

```bash
dsh plugin --profile desktop add https://github.com/laishiliuli/dsh-subagent-deck/releases/latest/download/dsh-subagent-deck.tgz
```

### 本地源码

```bash
git clone https://github.com/laishiliuli/dsh-subagent-deck.git
dsh plugin --profile desktop add ./dsh-subagent-deck
```

安装后重启 DSH（或按提示重载），在会话右栏的「开始」页即可看到入口。

## 兼容性

| 项目 | 说明 |
|---|---|
| DSH | `>=0.2.2-rc.5 <0.3.0`（在 DSH Desktop 0.14.1 / DSH 0.2.2-rc.5 上验证） |
| 客户端 | Web UI（Desktop 与 Web 共用） |
| 依赖 | 无需额外运行时或原生模块 |

插件使用宿主公开的 `webServer`、`subagents`、`agents`、`sessionQuery` 服务，以及右侧栏 Slot。子对话内的模型控件依赖当前 DSH 的 `sessionController.agents` 内部桥，属于版本绑定能力：DSH 升级后若接口变化，控件会显示错误而不是静默失败。

## 设计与安全

- Host 侧只注册一个本地 HTTP 路由 `/api/dsh-subagent-deck/*`：先经 DSH 宿主的连接准入层（`ctx.connection.requestRejection`，未认证的浏览器请求直接返回 401/403），再校验回环 Host、回环对端与同源 Origin（`127.0.0.1` / `::1`）。
- 所有子代理操作都由宿主的直接父子授权校验；插件不持久化第二份会话历史，只做短时缓存。
- 不收集、不上传任何数据，不读取 API key 或凭据。
- 卸载：在插件管理中移除 `dsh-subagent-deck`，或在 profile 中移除依赖与 bundle 条目后重启。

## 已知限制

- 只能续聊 **continuable** 子代理（本地 spawn/fork 后端）；外部一次性子代理会出现在目录中但不能续聊。
- 子代理必须直接属于当前会话；未在宿主中加载的会话会提示先发一条消息。
- 右栏是 UI 扩展，不改变 DSH 的子代理调度与权限模型。

## 开发

```bash
# 语法检查
node --check index.js
node --check client.js
```

- `index.js`：Host 半边，注册 HTTP 路由，封装 `ctx.subagents` 的目录、启动、续聊、中断。
- `client.js`：Client 半边，注册右栏标签与「开始」页卡片，渲染面板和输入界面。
- `cordis.patch.yml`：bundle patch，把 `subagent-deck` 行插入 profile。

欢迎提 issue / PR。

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) © laishiliuli

> 本仓库采用 MITNC-1.0（source-available，非 OSI 认可的开源许可）；Anthropic, PBC 及其关联方不获任何授权。
