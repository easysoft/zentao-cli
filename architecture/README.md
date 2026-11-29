# 架构地图

本仓库交付 npm 命令行工具、可独立运行的二进制、MCP 服务、Agent 技能、WorkBuddy 连接器和静态文档站。开发使用 Bun；npm 安装的 CLI 支持 Node 18 起，HTTP 传输要求 Node 18.14.1 起。仓库对外提供命令、工具、数据格式和分发产物，npm 包没有公开 TypeScript 源码 API。

## 依赖与改动入口

```mermaid
flowchart TD
    BIN["npm shim / standalone"] --> CLI["index → cli → commands"]
    CLI --> INPUT["modules/cli-input"]
    CLI --> MCP["mcp/server · tools · http"]
    INPUT --> PARAMS["modules/params · validation"]
    MCP --> PARAMS
    CLI --> EXEC["modules/executor"]
    MCP --> EXEC
    CLI --> AUTH["auth/flow"]
    MCP --> AUTH
    AUTH --> STORE["config/store · defaults"]
    AUTH --> API["api"]
    EXEC --> SDK["zentao-api"]
    API --> SDK
    CLI --> CONTRACT["modules/contract · helper"]
    MCP --> CONTRACT
    CONTRACT --> SDK
    REF["generate-command-reference"] --> CLI
    REF --> CONTRACT
    SITE["site / 品牌构建"] --> REF
    BUILD["scripts/build · build-distribution"] --> CLI
    BUILD --> SKILLS["skills / 品牌资产"]
    PACK["npm / WorkBuddy 本地安装验证"] --> BUILD
    PACK --> TEMPLATE["connectors/workbuddy"]
    CI["CI"] --> PACK
    CI --> SITE
    CI --> TESTS["tests / 契约、并发、产物"]
    TESTS --> CLI
    TESTS --> MCP
```

箭头表示调用或消费，图中汇总了主要路径。运行 `bun scripts/architecture.ts` 可导出 src、bin、scripts、site 与 tests 中源码入口的逐文件运行时依赖，包括外部包、重导出和字面量动态导入。自动边界检查聚焦 src。类型专用依赖在编译时擦除。输出随当前源码生成。

| 要改的概念 | 权威来源与接口 | 消费方和回归入口 |
| --- | --- | --- |
| 禅道领域、业务路由、服务端版本能力、写入结果 | 固定版本的 `zentao-api`，通过 `request`、注册表、`ZentaoClient` 访问；`modules/helper.ts` 投影品牌文字并承接已验证的 SDK 兼容规则 | executor、认证、动作发现；SDK 契约、附件、写入结果测试 |
| 动作对外形态 | `modules/contract.ts` 定义参数标志、分页映射、只读能力和展示字段；`targets.ts` 定义批量目标 | CLI 注册、MCP 工具、机器帮助、补全、命令参考；help 与 schema 测试 |
| 输入 | `cli-input.ts` 处理终端文本、显式文件/stdin 与 Markdown。`params.ts` 归一别名，`validation.ts` 校验 SDK 字段和请求体 | CLI 与 MCP 在认证前验证；字段冲突、路径 ID、附件 URL、写入参数测试 |
| 数据执行与输出 | `modules/executor.ts` 接收已准备参数，调用 SDK，并处理分页、输出字段和恢复信息。`module-handler.ts` 处理 CLI 确认、批量和诊断，`utils/format.ts` 渲染；`mcp/results.ts` 定义工具响应 | CLI 与 MCP 共用业务数据，不同适配器保留各自的 JSON、raw、stdio 和工具信封契约 |
| 账号偏好、配置与环境 | `config/defaults.ts` 定义字段、schema、默认值和输出格式。`store.ts` 负责持久化、事务与 profile key；`auth/flow.ts` 选择身份，`auth/login.ts` 读取品牌环境凭据 | config/profile/status、认证、stdio MCP；配置兼容、并发与取消测试 |
| 链接、身份、权限 | `api/page-links.ts` 负责路由创建/解析。`auth/user.ts` 按站点能力选择当前用户接口。`modules/file-policy.ts` 和 `mcp/tools.ts` 限制远程工具的文件与写入能力；服务端裁决业务权限 | 普通 CLI、本地 stdio 与固定站点 HTTP；link、profile、file-policy 和只读发现测试 |
| 错误和可观测性 | `errors.ts` 映射 SDK 错误和恢复字段。`index.ts` 定义退出码，`mcp/results.ts` 适配工具错误；HTTP 访问日志仅写已保留的方法、路由、状态和耗时 | stdout 提供结果，stderr 提供诊断；取消、raw、部分失败、日志脱敏测试 |
| UI 与设计规范 | 网站见 `site/DESIGN.md` 与 `site/src`；本地浏览器登录见 `auth/browser-*`，远程接入页见 `mcp/start*`。终端使用输出契约。品牌词和资源投影分别由 `src/brand.ts`、`scripts/brand-config.ts` 提供 | 前端不持有业务注册表。站点读取生成的命令参考，独立接入页与登录页有各自来源和生命周期 |
| 发布和工具链 | `package.json` 与两份锁文件区分运行时和独立站点依赖；`scripts/build*.ts` 生成 CLI、二进制、品牌包与站点。WorkBuddy 模板由 `workbuddy-validation.ts` 校验 | CI 的 test、site、workbuddy；随包技能字节验证、包内容与生成参考检查 |

## 技术选型

- Commander 管理 CLI 语法；MCP SDK 与 Zod 定义工具和传输。两者分别消费 SDK 动作定义，站点的 Vite 插件从已生成的参考中读取展示数据。
- configstore 管理本地 JSON 文件；账号写事务和字段 schema 归 config 所有。Agent 的配置文件按客户端约定使用 JSON 或 TOML，安装命令负责保留其他配置。
- 终端富文本输出使用 Turndown，输入 Markdown 通过按需加载的 markdown-it 转为 HTML，parse5 识别富文本中的图片。站点通过自己的锁文件管理 Markdown 渲染、标题锚点和 HTML 清理依赖。
- 构建脚本负责 Bun 单文件、外置依赖的 Node ESM 包、品牌替换和资源生成；官网构建使用独立的 Vite 与 TypeScript 配置。站点开发依赖只进入站点环境。

## 状态所有权

| 状态 | 唯一写入者或生命周期 | 并发与兼容约束 |
| --- | --- | --- |
| 配置路径、profile、默认身份、偏好 | `config/store.ts`，进程内在首次读取前确定路径，文件跨进程持久化 | 写入在锁内基于最新快照修改目标字段。列表与选择使用一次快照。旧数据可缺时间戳，未知字段保留。 |
| 单次 CLI 操作 | `utils/lifecycle.ts` 管理 deadline 与 SIGINT，`auth/flow.ts` 选择凭据 | 显式 profile、完整环境凭据、保存的默认身份依次优先。登录与选择默认账号有各自的命令契约。 |
| 会话、Token、站点配置、预上传附件 | SDK 客户端持有会话与配置缓存，`api/index.ts` 适配取消。文件批次属于发起上传的会话 | 确认写入、拒绝、结果未知由 SDK 判定。保留恢复信息，重试前由调用方核实。 |
| stdio MCP 身份 | `mcp/server.ts` 的 auth provider，每个本地会话持有一次选择 | 并发等待者可共享登录，取消最后一个等待者才中断共享认证。 |
| HTTP MCP 身份与资源 | 服务启动固定站点，每次请求创建 client、transport 和 MCP server。接入页限流计数及校验 key 属于该服务实例 | 身份不跨请求复用。Node/Bun 各管理其 socket、reader 和关闭回调。页面链接只共享绑定站点的匿名配置。 |
| SDK 注册表补充 | `modules/helper.ts` 处理附件 gid。`file-policy.ts` 一次安装 SDK hook，作用域由 AsyncLocalStorage 绑定请求 | HTTP 禁用本地文件上传；本地 CLI/stdio 保留能力。同进程注册表可扩展，动作定义只在一次注册/操作内复用。 |
| 构建与展示 | 仓库内源文件、站点设计与命令参考是构建输入。每个品牌构建拥有自己的临时目录 | 产物可重新生成。品牌文档和图标并行构建时隔离，失败时回收；浏览器展示设置与账号状态分开。 |

[架构决策](decisions.md) · [进度、验证和后续条件](progress.md)
