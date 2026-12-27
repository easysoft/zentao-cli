# 命令、参数与用法参考

<a id="usage"></a>
## 命令格式与传参

0.4.4 起使用显式资源与动作命令；0.4.3 及更早版本请以本机 `--help` 为准。

```bash
zentao <resource> <action> [target] [options]
zentao bug list --product 12
zentao bug get 123
zentao bug resolve 123 --resolution fixed
zentao db table zt_user
zentao file read 42 --output ./attachment.pdf
zentao file get '/file-read-298.png'
zentao file read '/file-download-298-left.html' --output ./需求说明.pdf
zentao link create bug view --var bugID=42
zentao help bug create --format=json
```

资源名称沿用 SDK，动作和选项使用 kebab-case，例如 `doc create-my-doc --space-id 1 --lib-id 2`。无动作时只显示帮助。根级 CRUD、`do`、隐式 list/get、`--id`、`--params`、位置 JSON 已移除。

- `--title 内容` 与 `--title=内容` 等价。字符串 `007`、`true` 保留原文。
- 数字、布尔和数组按当前动作的 schema 校验；`--count` / `--no-count` 或 `--count=false` 明确设置布尔值。
- 简单数组可重复选项（`--lib-ids 12 --lib-ids 18`），复杂数组使用 JSON。JSON 内保留 SDK 字段名和类型。
- 请求体使用 `--data '{"title":"示例"}'`、`--data @body.json` 或显式 `--data @-`。没有 `@-` 就不读取 stdin；POST 查询也遵守同一规则。
- 写入富文本时，`--markdown` 将本次提供的 HTML 字段从 Markdown 转为 HTML，`--markdown spec,verify` 只转换指定字段。可选字段见动作帮助或 JSON 帮助中的 `markdownFields`。
- 本地图片用 `<img src="file:./截图.png" alt="复现截图">` 或 Markdown 内联图片指定位置。`file:./` 和 `file:../` 相对执行目录，`file:~/` 相对用户主目录。保存时自动上传并按对象关联，缺图位置显示说明，JSON 告警见 `meta.fileWarnings`。
- 与全局或输出选项重名的业务字段加 `data-` 前缀，例如基线的 `--data-version` 和工作流的 `--data-fields`。JSON 字段名保持原样。
- 未知字段、非法值、重复来源冲突和多个范围会在认证之前失败。省略、空字符串与 null 不混同；null 仅在 schema 允许时有效。
- `--ids 123,124` 仅用于支持批量的对象操作，与单个目标互斥，先校验全部 ID 再去重。创建多条记录请显式逐条调用 create，不将对象 ID 当成批量创建输入。
- 删除需要确认；非交互调用必须 `--yes`。批量部分失败会保留逐项结果并返回非零退出码；`--batch-fail-fast` 跳过后续项，不回滚。
- 更新时，`autoFill` 从匹配的详情接口补全动作声明的可写字段。详情缺失、为空、格式无效或返回的 ID 与目标不符时，该项报 `E2008`，不会上传图片或提交更新。

<a id="examples"></a>
## 常用示例

```bash
zentao auth login --web
zentao profile list
zentao profile use 'admin@https://zentao.example.com'
zentao auth status --verify --format=json
zentao --profile 'admin@https://zentao.example.com' product list --page-size 20
zentao bug create --product 12 --title '登录失败' --opened-build trunk
zentao bug create --product 12 --title '登录失败' --opened-build trunk --steps '<img src="file:~/imgs/login.png" alt="登录截图">'
zentao bug update 329 --markdown --steps '![复现截图](file:./screenshot.png)'
cat query.json | zentao db query --data @- --format=json
zentao knowledge search --keywords 登录 --keywords 超时 --lib-ids 12 --page 2
zentao bug resolve --ids 123,124 --resolution fixed --format=json
zentao bug delete --ids 123,124 --yes --no-input --format=json
zentao config set timeout 30000
zentao config unset timeout
zentao completion zsh > ~/.zentao-completion.zsh
zentao skill install codex
zentao skill export ./exported-skills
zentao mcp install codex
zentao mcp serve --read-only --modules product,story,task,bug
zentao mcp serve --transport http --url https://zentao.example.com
```

<a id="skill-updates"></a>
## 更新已安装的技能

```bash
zentao skill update --check             # 只检查版本和本地修改
zentao skill update                     # 确认后更新所有 Agent 已安装的技能
zentao skill update codex               # 只更新 Codex
zentao skill update --yes               # 跳过确认，只更新可校验且未修改的技能
zentao self update --with-skills --yes  # 同时升级包管理器安装的 CLI 和技能
```

`skill update` 按每个技能的 `metadata.version` 与 CLI 内置版本比较，检查和更新都无需联网。版本相同或更高、文件被修改或删除、新文件与本地文件重名时都会跳过。更新保留用户添加的其他文件。`skill export` 导出的目录需自行维护。

旧版安装没有文件摘要，首次更新需在终端单独确认。`--yes` 会跳过这些技能。脚本可用 `zentao skill update --check --format=json` 查看状态，`outdated` 表示可更新，`unverified` 表示需要手动确认，`modified` 表示检测到本地改动。

交互执行 `zentao self update` 升级成功后，CLI 会询问是否同时更新技能。单独使用 `self update --yes` 只升级 CLI。通过 npm、Bun 或替换离线版升级后，首次交互运行会检查本地技能，每个 CLI 版本最多提醒一次。JSON、raw、Shell 补全、MCP 和非交互调用不显示提醒。

<a id="data-options"></a>
## 分页与输出

默认只取一页。支持分页的动作才有 `--page`、`--page-size` 和 `--all`；`--all` 与 `--page` 互斥。`--max-items` 限制最终结果数量，服务端原生 `limit` 不再用于本地截断。SQL 查询的 `--page-size` 映射到请求体 limit；向量搜索的 `--limit` 仍是服务器字段。

`--filter`、`--search` 和 `--sort` 只处理已获取的范围：默认当前页，`--all` 时为全部页面。全量抓取后统一处理，再按 `--max-items` 截断。复杂处理也可通过 JSON 管道交给 jq。服务端遗漏分页信息、返回重复页或空页却宣称还有数据时，`--all` 报错，避免虚报完整结果。

`table`、`markdown`、`json` 按相同规则选取字段。列表默认用 `basic`（基础字段），详情和批量详情默认用 `standard`（基础字段和常用字段）。需要接口返回的所有字段时用 `--view full`，例如 `zentao my tasks --all --view full --format json` 同时获取全部页和全部字段。

`--fields` 指定的字段优先于 `--view`。省略两者时，CLI 使用当前账号的 `defaultListView` 或 `defaultDetailView` 配置，例如 `zentao config set defaultListView standard`。视图不影响 `raw` 和 MCP。

- `table`：终端表格，长值以 `…` 标记截断。
- `markdown`：文档表格或详情，保留完整文本。
- `json`：稳定封装 `{ok,data,meta}`，保留原始字段类型及 HTML；需要转换时显式加 `--html-to-markdown`。
- `raw`：原始业务响应，拒绝批量、字段摘取、本地处理和自动翻页；内置命令仅 `token` 保留原有 JSON/raw Token 输出。

列表 meta 包含 returned、fetched、page、pageSize、total、hasMore、truncated、processingScope。total 是服务器处理前的总数；未知值为 null。过滤后空页仍保留 hasMore。批量 data 为逐项 objectID/ok/data/error，meta 为成功、失败与跳过数量。

<a id="errors"></a>
## 身份、交互与错误

认证优先级：`--profile` → 完整环境凭据 → 保存的默认账号。不完整的环境凭据直接报错；同账号或同主机简写存在多个匹配时必须使用完整 key。

`auth login` 默认只保存凭据，不改变默认身份；使用 `profile use` 或登录时显式添加 `--select` 选择身份。宿主负责打开链接时使用 `auth login --web --no-open --select`。普通业务调用和 `auth status` 默认不修改配置；`auth status --verify` 使用已有 Token 时通过一次当前用户会话查询在线验证。

`auth logout --revoke` 先撤销远端会话，并核实 Token 已失效，再删除本地记录；失败时保留记录以便重试。加上 `--all` 会处理当前配置文件中的全部账号，未登录时也成功。配置写入以短事务串行化，只更新目标字段，网络等待不占锁；并发重新登录的 Token 不会被旧登出请求删除。进程被强制终止后如遗留 `.lock` 目录，先确认没有 CLI 写入进程，再删除该锁目录后重试。

stdout 用于结果和批量报告；stderr 用于进度、诊断和无法产生结果的错误。JSON 模式的参数错误也是 `{ok:false,error}`。退出码：0 成功、1 执行失败、2 用法错误、130 取消。

`--no-input` 禁止浏览器和所有提示；`--yes` 只确认明确操作；`--quiet` 压制进度，保留结果和错误。`--output-color auto|always|never` 控制终端颜色。`--timeout` 限制单次 HTTP 请求，`--command-timeout` 限制整条命令，包括登录、预取与执行，单位均为毫秒。

旧脚本请将终端颜色选项 `--color` 改为 `--output-color`，取值不变。`zentao testcase update 7 --color '#336699'` 设置用例标题颜色，JSON 和 MCP 使用 `color` 字段。

`login` / `logout` 保留根级入口，`login` 默认选中账号。`token` 保留纯文本和 JSON/raw 输出，`mcp` 直接启动服务，`mcp-server` 保留 HTTP 快捷入口；`mcp serve` / `mcp install` 同样可用。

MCP 保留 structuredContent/outputSchema 与执行时策略检查。知识 POST 搜索可供只读工具使用；SQL 查询保守地留在写工具组。HTTP MCP 不发现或执行本地文件上传；stdio 可上传。取消涵盖认证和业务调用，取消一个并发调用不会终止其他调用。

<a id="review-summary"></a>
## 优化交付与手动验收

本分支逐项实施引用聊天中的批量、输入、命令树、分页、输出、身份、交互、MCP 和发现机制建议。详见 [实施记录](optimization-progress.md) 与 [HTML 验收报告](optimization-report.html)。报告会区分本地验证、真实测试环境结果和服务器能力限制。
