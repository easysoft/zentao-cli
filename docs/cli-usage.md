# CLI 核心功能详解

本文档详细介绍 zentao-cli 的所有核心功能，包括用户验证、数据访问与操作、数据处理、输出格式、配置管理等。

快速使用请参考 [README](../README.md)，在 AI Agents 中使用请参考 [在 Agents 中使用禅道](./use-zentao-in-agents.md)。

逐项查询所有命令、操作及参数，请参考 [命令、参数与用法参考](./command-reference.md)。

## 用户验证

### 登录验证

执行 `zentao login` 时，桌面环境会打开本机浏览器，在页面填写禅道地址、用户名和密码完成登录。登录成功后会记住用户信息（包括禅道 URL、账号和 Token，不包括密码），方便后续使用。业务命令缺少凭证时只提示登录，不会自行弹出页面。

可以显式选择浏览器或终端交互登录：

```bash
# 浏览器登录（适合由 Agent 发起，再由用户填写）
zentao login --web

# 终端交互登录
zentao login --no-browser
```

浏览器页面仅由本机临时服务提供，登录完成、取消或超时后关闭服务。浏览器未自动打开时，手动访问命令输出的链接，并保持 CLI 进程运行。通过 `--server` 和 `--user` 可预填地址和账号；密码和 Token 不会预填。远程服务器或容器中的本机链接指 CLI 执行端，可在同一执行环境使用终端交互登录。

登录页支持简体中文、繁体中文和英文，首次按浏览器语言选择，也可在页面中手动切换。主题可选择“跟随系统 / 浅色 / 深色”，默认跟随操作系统，切换立即生效。语言和主题偏好仅保存在当前临时登录地址下，下次登录的地址可能变化，不保证沿用。

简体中文界面的登录页副标题默认为“完成登录后，回到 ZenTao CLI 即可继续使用禅道。”，可通过 `--message <text>` 设置纯文本提示；自定义内容在切换语言时保持原文。例如指引用户回到当前 Agent：

```bash
zentao login --web --message "完成登录后，回到 Codex 即可继续使用禅道。"
```

默认 `zentao login` 若打开浏览器失败且当前有交互终端，会关闭临时服务并改用终端登录；显式 `--web` 始终保留链接供手动打开。登录页面最多等待 5 分钟。

完整参数 `--server <url> --user <account> --password <password>`（或 `--token <token>`）可直接登录。同时传入 `--password` 和 `--token` 时默认使用 Token，加上全局参数 `--prefer-password` 会用非空密码换取新 Token。`--web` 不能与 `--no-browser`、`--use-env`、`--password` 或 `--token` 混用。非交互环境未选择浏览器且没有完整凭证时，会报错而不等待终端输入。

### 环境变量

`zentao-cli` 支持从环境变量中读取禅道服务地址、用户账号和密码或 Token。业务命令按 `--profile`、完整环境凭证、当前本地登录记录的顺序选择身份；不完整环境凭据会报错；`zentao login` 则通过 `--use-env` 显式选择环境变量登录。

使用完整环境凭证执行业务命令时，不读取或写入本地 Profile，也不改变本地默认账号。即使配置文件缺失、损坏或不可访问，也可以运行。此时使用 CLI 默认配置，可通过 `--timeout`、`--insecure`、`--format` 等命令行选项覆盖，不继承本地 Profile 的配置。

需要使用环境变量重新验证并保存登录记录时，执行 `zentao login --use-env`。

支持如下环境变量：

* `ZENTAO_URL`：禅道服务地址
* `ZENTAO_ACCOUNT`：用户账号
* `ZENTAO_PASSWORD`：密码
* `ZENTAO_TOKEN`：Token

两项凭据都非空时，默认使用 `ZENTAO_TOKEN`。加上 `--prefer-password` 后，本次运行使用 `ZENTAO_PASSWORD` 换取新 Token，密码登录失败就返回认证错误。密码为空或未设置时仍使用已有 Token。

### 反向代理的 HTTP Basic 认证

如果禅道站点前的反向代理要求 HTTP Basic 认证，首次登录时用 `--basic-user` 和 `--basic-password` 指定代理凭据。禅道账号仍用 `-u` 指定，搭配密码 `-p` 或 Token `-t`。

```sh
zentao login -s https://pm.example.com -u alice -t "<禅道 Token>" --basic-user gateway --basic-password "<代理密码>"
zentao auth status --verify
```

`zentao login` 和 `zentao auth login` 均支持这两个参数。两者须成对使用，代理用户名不能包含冒号。请使用开启证书校验的 HTTPS 站点，不能与 `--web`、`--use-env` 或 `--insecure` 混用。

验证成功后，CLI 按站点和禅道账号保存代理凭据。普通命令和使用本地账号的 MCP stdio 服务会随账号切换凭据。更换代理密码时重新传入两个参数，验证失败会保留原配置。`zentao logout` 和 `zentao profile remove` 会清理对应凭据。

Windows 通过 PowerShell 调用当前用户的 DPAPI，配置文件保存密文。macOS 使用系统钥匙串，Linux 需要 Secret Service 和 `/usr/bin/secret-tool`，这两个平台的配置文件仅保存凭据引用。

命令行参数可能出现在终端历史或进程列表中。CI、无桌面环境或独立的 MCP HTTP 服务可使用以下环境变量。

* `ZENTAO_BASIC_URL` 填写 HTTPS 站点根地址，保留部署子目录，例如 `https://pm.example.com/zentao`。
* `ZENTAO_BASIC_USER` 填写代理用户名。
* `ZENTAO_BASIC_PASSWORD` 填写代理密码。

CLI 优先使用本次登录参数，其次是所选账号保存的凭据，最后使用与站点匹配的环境变量。环境变量中的代理凭据不会写入配置。CLI 只对匹配站点及其子路径添加认证，保留禅道 Token 和已有的 `Authorization` 请求头。

### 账户切换

`zentao login` 登录并选择当前账号；`zentao auth login` 默认只保存凭据，显式添加 `--select` 才选择账号。两种入口均支持 `--web --no-open`，供宿主打开输出的登录链接。

```bash
zentao profile list
zentao profile use 'dev1@https://zentao.example.com'
zentao auth status --format=json
zentao auth status --verify --format=json
```

`auth status` 只读显示实际认证来源、站点、账号、凭据类型和配置路径，不显示 Token 或密码；`--verify` 才联网验证。完整环境凭据不读取本地 Profile，部分环境凭据会报错。`--profile <key>` 仅选择本次命令的身份，不改变默认账号。

### 获取 Token

使用 `zentao token [profileKey]` 读取已登录账号保存的 Token。省略 `profileKey` 时使用当前账号；指定账号时沿用 `profile` 的查找规则，支持完整的 `account@server`、账号名或 `account@主机名`。读取过程不联网验证或刷新，返回的 Token 可能已经过期。

```bash
# 读取当前账号的 Token
zentao token

# 读取指定账号的 Token，不切换当前账号
zentao token 'admin@https://zentao.example.com'

# 通过账号密码临时获取新 Token
zentao token --server https://zentao.example.com --user admin --password '<password>'

# 简写参数，并输出结构化结果
zentao token -s https://zentao.example.com -u admin -p '<password>' --format json
```

临时获取必须同时提供 `--server`、`--user`、`--password`（简写 `-s`、`-u`、`-p`），不能与 `profileKey` 混用。命令只调用登录接口，不查询用户资料或服务端配置，不读取或写入本地 Profile；配置文件缺失、损坏或只读时也可使用。网络请求支持全局 `--timeout` 和 `--insecure`。

两种方式都不修改 CLI 配置、更新时间戳或切换当前账号。读取保存的 Token 时遵循 `--config`、`ZENTAO_CONFIG_FILE` 和默认配置路径；认证环境变量 `ZENTAO_URL`、`ZENTAO_ACCOUNT`、`ZENTAO_PASSWORD`、`ZENTAO_TOKEN` 不参与本命令的凭证选择。参数不完整时直接报错，不打开浏览器或交互询问密码。

默认及 `--format markdown` 只输出 Token 和一个换行，不带标签或颜色；`--format json` 和 `--format raw` 输出包含 `status`（`success`）、`server`、`account`、`token` 的 JSON 对象。`--silent` 抑制成功输出，错误仍写入标准错误流并返回非零退出码。无可用当前 Token 返回 `E1006`，指定 Profile 不存在返回 `E1007`，临时凭证不完整返回 `E1001`，两种模式混用返回 `E2009`。

### 退出登录

使用 `zentao logout` 可退出当前用户，同时移除当前配置文件中的对应用户信息。

```bash
# 退出当前用户
$ zentao logout

# 退出指定用户
$ zentao logout dev1@https://zentao.example.com
```

### 自定义配置文件

配置文件按以下优先级选择，所有读写均作用于选中的文件：

1. 全局选项 `--config <config_file>`。
2. 环境变量 `ZENTAO_CONFIG_FILE`。
3. `XDG_CONFIG_HOME` 为绝对路径时，使用 `$XDG_CONFIG_HOME/zentao/zentao.json`。
4. `XDG_CONFIG_HOME` 未设置、为空或为相对路径时，使用 `~/.config/zentao/zentao.json`。

未设置 XDG 时，原有配置路径保持不变。显式设置 XDG 后不会迁移、覆盖或回退读取旧路径；如需继续使用旧配置，可指定 `--config "$HOME/.config/zentao/zentao.json"`。这能避免新目录尚未登录时意外使用另一个目录中的账号。XDG 路径中的 `~` 不会展开，应使用如 `XDG_CONFIG_HOME="$HOME/work/config"` 的绝对路径。

`completion` 将补全脚本写入 stdout，由调用方选择保存路径；`--config` 和 `ZENTAO_CONFIG_FILE` 仅改变账号配置文件的位置。

使用已保存的 Profile 执行业务命令时，不会更新最近使用时间、重写配置文件或修改文件权限，因此配置文件及其所在目录可以只读。登录、退出、切换账号和修改配置仍需写入权限；在支持 POSIX 权限的平台上，写入后的配置文件权限为 `0600`（仅当前用户可读写），新建配置目录权限为 `0700`。

保存或删除 Profile 时，账号列表与当前账号会在一次原子写入中更新，避免出现只更新其中一项的中间状态。

配置读取失败返回 `E1005`；使用 `--format=json` 时，`error.details.reason` 区分 `invalid_json`（JSON 格式错误）、`invalid_structure`（配置结构错误）和 `unreadable`（文件无法读取）。配置写入失败返回 `E1011`，原系统错误码（如 `EACCES`）放在 `error.details.systemCode`，错误信息不包含凭据内容。缺失的配置文件仍视为尚未配置；损坏的文件不会自动清空或覆盖。

```bash
# 通过 --config 选项使用自定义配置文件
$ zentao --config /path/to/zt.json profile list

# 通过环境变量指定（便于在 shell 中持久设置）
$ ZENTAO_CONFIG_FILE=~/work/zt.json zentao product list
```

路径支持 `~` 展开与相对路径（相对当前工作目录）。当 `--config` 与 `ZENTAO_CONFIG_FILE` 同时存在时，`--config` 优先。

## MCP 服务

`zentao mcp` 提供 stdio 和 HTTP 两种传输方式，共用业务工具、参数校验和返回格式。

- **本地 stdio 模式**：由 Agent 在本机启动 CLI 进程，使用本机登录的账号，见下文。
- **远程 HTTP 模式**：由公司管理员统一部署 `zentao mcp-server`，用户在 Agent 中配置服务地址和个人 Token。部署见[禅道 MCP 服务部署指南](mcp-server.md)，用户接入见[在 Agent 中接入禅道 MCP 服务](mcp-user-guide.md)。

### 本地 stdio 模式

```bash
zentao mcp
zentao mcp --transport stdio
zentao --prefer-password --no-input mcp --transport stdio
zentao --config ./zentao.json mcp --read-only --modules product,story,task,bug
```

stdio 是默认模式，由 MCP 客户端启动并管理进程。通过 `zentao login` 保存本地账号，或在客户端启动配置中提供 `ZENTAO_URL`、`ZENTAO_ACCOUNT` 与 `ZENTAO_TOKEN`/`ZENTAO_PASSWORD`。`zentao add-mcp` 只生成这种本地配置；HTTP 客户端需要手动配置。

`zentao add-mcp` 复用当前 Profile 中的 Token，写入如下配置：

```json
{
  "mcpServers": {
    "zentao-cli": {
      "command": "zentao",
      "args": ["mcp", "serve"],
      "env": {
        "ZENTAO_URL": "https://zentao.example.com",
        "ZENTAO_ACCOUNT": "admin",
        "ZENTAO_TOKEN": "<your-token>"
      }
    }
  }
}
```

在 macOS/Linux 上，写入的 Agent 配置文件权限会收紧为 `0600`。手动配置时也应避免写入账号密码，并限制配置文件的访问权限。包含注释或尾逗号的 JSONC 配置不会被自动重写，命令会保持原文件不变并提示手动配置。

stdio 在首次业务调用时绑定账号和站点，环境凭证不会写入本地 Profile。`zentao_switch_profile` 只切换当前 stdio MCP 实例，不改变 CLI 或其他实例的当前账号；在 CLI 中切换账号也不会改变已运行的实例。显式选择的本地 Profile 会读取同一账号的 Token 和配置更新，删除该 Profile 后后续调用会报错。

`zentao_profile` 返回 `account`、`server`、`user` 和 `userFound`。禅道 23.0、biz14.0、max9.0、ipd6.0 及各系列更新版本通过 `my/profile` 查询当前 Token 对应的用户。连接较早版本时，stdio 按绑定账号查询用户列表，必要时翻页。HTTP 仅持有 Token，在这些旧版本上返回 `account=null`。用户详情仅含 ID、账号、姓名、部门和角色。未找到详情时返回 `user=null`、`userFound=false`，远端权限和凭据错误会报错。

### 远程 HTTP 模式

```bash
zentao mcp-server https://zentao.example.com
zentao mcp --transport http --url https://zentao.example.com
```

`zentao mcp-server [url]` 固定使用 HTTP，与 `zentao mcp --transport http` 等价，不接受 `--transport`。`--url`、`--host`、`--port` 只适用于 HTTP 模式，在 stdio 模式下使用会报 `E2009`；`--read-only`、`--modules`、`--split-tools` 在两种模式下均可使用。HTTP 模式的完整说明见：

- [启动参数](mcp-server.md#1-安装并试运行)：站点地址、监听地址和端口、`--timeout`、`--insecure`
- [配置 HTTPS 反向代理](mcp-server.md#3-配置-https-反向代理)：Nginx 示例、路径前缀和多实例部署
- [手动配置 Agent](mcp-user-guide.md#手动配置-agent)：Claude Code、Cursor、Codex 等客户端的配置格式
- [HTTP MCP 的请求隔离](implementation.md#http-mcp-的请求隔离)：接口列表、请求限制，以及与 stdio 模式的区别

### 共用工具与返回格式

`zentao_action_help` 接受 `module` 和 `action`，查询路径、必填参数、参数类型、`minVersion` 和调用示例，例如 `{"module":"doc","action":"createMyDoc"}`。查询帮助不调用禅道，也不需要本地登录；HTTP 请求仍须携带 Token 头。示例中的占位 ID 和文本需替换为实际值；`available` 表示当前启动选项是否开放该操作。

`--read-only` 只开放查询工具，并在执行入口校验允许的动作；stdio 账号切换工具也不注册。`--modules product,story,task` 只注册指定业务模块，未知或空模块名会报错。`--split-tools` 按模块拆为 `_read` / `_write`，例如 `zentao_task_read` 和 `zentao_task_write`，不存在对应动作的分组不注册；默认使用 `zentao_task` 等工具名。三个选项可以组合使用，开放范围在进程启动时固定；禅道仍按账号权限授权。

业务参数使用 `params` 中的正式名称，例如任务列表 `{"action":"list","params":{"executionID":3}}`。`id`、`product`、`project`、`execution` 是按动作定义映射的数字 ID 简写，与正式参数冲突时会报错。数组字段不使用数字简写，例如创建代码库用 `{"action":"create","params":{"space":10,"product":[12,13],"name":"demo_repo"}}`。请求体直接使用 JSON 对象；MCP 不读取 CLI 管道或 `@-` 输入。

MCP 发送请求前按动作定义检查必填字段、JSON 类型、明确枚举和未知参数，以及已声明的整数、数值范围、字符串长度/格式、数组长度和元素类型。路径 ID 使用非负整数，附件元数据查询 `file/get` 的 `params.fileID` 还接受服务端提供的 Base64 gid。`page` 从 1 开始，`recPerPage` 范围为 1–1000；业务字段仍按自身定义处理，例如预计工时允许小数、根模块允许 0。更新时可由详情自动补齐的请求体字段允许省略。权限和字段间业务规则由服务端校验。

所有工具都声明 `outputSchema`，成功时通过 `structuredContent.data` 返回数据。列表还包含 `pager` 和 `meta`。单次操作的业务错误设置 `isError=true` 并返回 `structuredContent.error`，包含 `code`、`message` 及适用的 `module`、`action`。协议和顶层 schema 校验错误由 MCP SDK 返回。

SDK 能确定结果对象类型时，CLI 在 JSON 的 `meta.resultObjectType` 中、MCP 在 `structuredContent.resultObjectType` 中返回类型。CLI 据此选择显示字段，例如 `zentao my bugs` 默认显示 Bug 严重程度。MCP 不读取 CLI 的字段视图配置，省略 `pick` 时保留全部字段。

列表默认只处理当前页。支持分页的操作可传 `all: true`，取回全部页面后统一过滤、搜索、排序和摘取字段。例如向 `zentao_product` 传入 `{"action":"list","all":true,"recPerPage":50,"sort":"id:desc","pick":"id,name"}`。自动翻页时不能指定页码，包括 `params` 或请求体中的页码。

`meta.processingScope` 为 `page` 或 `all`，`meta.returnedCount` 是实际返回条数。`pager` 保留最后一次请求的分页信息，`pager.recTotal` 是本地处理前的服务端总数（`meta.totalScope="serverBeforeLocalProcessing"`）。

### MCP 批量操作

`zentao_action_help` 返回 `batch: true` 时，可以用 `ids` 传入一组正整数。比如向 `zentao_bug` 传入 `{"action":"get","ids":[123,124],"pick":"id,title"}`，或用 `{"action":"resolve","ids":[123,124],"params":{"resolution":"fixed"},"batchFailFast":true}` 批量解决 Bug。

目标按首次出现的顺序去重，逐个执行，共用同一份 `params`。不能同时指定单个目标（如 `id`、`params.bugID` 或附件链接），多个对象不能共用预上传的 `uid`。`batchFailFast` 仅与 `ids` 一起使用，省略时沿用当前配置。设为 `true` 时，首个失败项之后的目标标为跳过，已完成的操作不回滚。

批量调用的文本结果与 `structuredContent` 一致。`status` 为 `success`、`partial` 或 `fail`，`meta` 中的 `success`、`failed`、`skipped` 分别是成功、失败和跳过的数量。`data` 按顺序列出每项的 `objectID`、`ok` 和 `data`、`error` 或 `skipped`。全部执行项失败时设置 `isError=true`，部分失败时仍可读取成功项。重试前先核对 `error.writeOutcome` 为 `unknown` 的写入。

## 禅道数据访问和操作

### 页面链接

`zentao link create` 根据站点配置生成 GET、PATH_INFO 或 PATH_INFO2 页面地址。`--var` 按页面方法的参数顺序重复传入，值使用原文。默认输出完整网址，`--relative` 返回站内路径。`zentao link parse` 可解析完整网址和站内路径。

```bash
zentao link create bug view --var bugID=329
zentao link create task view --var taskID=42 --relative
zentao link parse 'https://zentao.example.com/bug-view-329.html' --format=json
```

使用 `--server`、`--profile`、`ZENTAO_URL` 或当前 Profile 选择站点。已有路由配置时可离线处理，缺少配置时向选定站点匿名获取。MCP 工具 `zentao_link` 使用绑定的站点，支持 `create` 和 `parse` 两个动作。

### 测试用例步骤

`zentao testcase create` 和 `zentao testcase update` 的 `--steps`、`--expects`、`--step-type` 接受字符串数组。传入 `{"1":"步骤","1.1":"子步骤"}` 这类嵌套对象时，CLI 会在发送请求前报错。若步骤正文以大括号开头或含逗号，将它作为一个字符串放在显式 JSON 数组中，例如 `--steps='["输入 {a,b}"]'`。

### API 覆盖与版本兼容

CLI 使用 `zentao-api 0.9.15` 的注册表，提供 45 个模块、392 个操作，覆盖用例库（`caselib`）、任务工时（`effort`）、问题（`issue`）、风险（`risk`）、会议（`meeting`）、工作流（`workflow`）、文档（`doc`）、待办（`todo`）、地盘（`my`）和代码库（`repo`）等模块，并支持项目集/项目/执行下的关联列表、需求层级、附件上传和 Markdown 文档正文。使用 `zentao setting work-hours` 可查询每日可用工时和工时展示单位。

| 场景 | CLI 示例 | 使用条件 |
| --- | --- | --- |
| 提交研发需求评审 | `zentao story submit-review 17 --reviewer lisi` | 重新送审会替换当前版本的评审记录。 |
| 记录评审结论 | `zentao story review 17 --result pass` | 由评审人执行。省略 `assignedTo`、`pri` 或 `estimate` 时，SDK 会读一次需求详情，沿用缺省字段的当前值。 |
| 关联用例到测试单 | `zentao testtask link-case 17 --case 42 --case 53 --data-version 2 --data-version 1` | 用例 ID 与版本按顺序配对。只提交尚未关联的用例，重复关联会重置指派人。 |
| 指派测试单用例 | `zentao testtask batch-assign 17 --case-id-list 42 --case-id-list 53 --assigned-to lisi` | 指派范围是该测试单中已关联的用例。 |
| 移动任务 | `zentao task update 42 --execution 34` | 仅显式指定 `execution` 时才发送该字段。原执行和目标执行须属于同一项目，且当前账号可访问两者。 |

MCP 对应使用 `zentao_story` 的 `submitReview`、`review`，`zentao_testtask` 的 `linkCase`、`batchAssign`，以及 `zentao_task` 的 `update`。关联用例时，CLI 的 `--data` 和 MCP 的 `params` 都使用原字段名，例如 `{"case":[42,53],"version":[2,1]}`。

创建产品需要选择流程时，运行 `zentao workflowgroup product-options` 获取可选流程的 ID 和名称，再把选中的 ID 传给 `zentao product create --workflow-group <id>`。

从 SDK 0.9.0 升级后，脚本中的 `zentao my info` 改为 `zentao my profile`，MCP 工具 `zentao_my` 的 `action` 改为 `profile`。`zentao file get` 查询附件元数据，`zentao file read` 读取附件内容。各操作支持的禅道版本可通过 `--help` 查看。

CLI 和 stdio MCP 保存富文本时可以上传本机图片。图片上传失败但正文保存成功时，CLI 的 JSON 结果在 `meta.fileWarnings` 中返回警告，MCP 单项结果在 `structuredContent.fileWarnings` 中返回警告。批量结果将警告列在对应对象的 `meta.fileWarnings` 下。终端和 raw 模式将警告写入 stderr。如果服务端未确认保存结果，请先按错误中的 `uid` 和 `fileIDs` 核对附件归属，再决定是否重试。

按 GID 查询时，可用 `zentao file get <已编码的GID> --object-type doc --object-id 21` 优先匹配指定文档。禅道可能回退到全局查询，使用返回的附件前应核对 `objectType`、`objectID` 和 `gid`。

`file read` 支持禅道开源版 22.5、企业版 14.0、旗舰版 9.0、IPD 6.0 及各系列更新版本。开源版 22.5～22.7 使用下载接口，23.0 起使用读取接口。读取 Bug 正文中的 `file-read` 截图链接也需要附件下载权限。

`zentao file read 42 --output ./attachment.pdf` 将附件流式写入文件，下载成功后替换目标文件。普通终端和 JSON 输出使用 Base64。`--format=raw` 可将原始字节重定向到管道，显式指定 `--stream=1` 时输出 Base64 文本。MCP 的 `file/read` 在 `data` 中返回 `{encoding:"base64",content:"…"}`。大附件优先使用 CLI 的 `--output`。

可以把图片地址或附件下载链接直接作为位置参数。相对链接使用当前站点，带域名的链接需要匹配所选站点的协议、主机、端口和安装目录。链接与 `--file-id`、`--ids` 互斥。带有 `&` 的链接请用引号包起来。

用 `zentao doc get <文档ID> --fields content --format=json` 读取协同文档时，`data.content` 会保留 Markdown 图片链接。将 `![图片说明](URL)` 中的 URL 原样传给 `zentao file read` 即可读取图片。对于 `file-ajaxQuery` 链接，CLI 会核对图片的 gid 和所属文档。同一个 gid 关联其他文档时，CLI 会再按当前文档和图片原文件名查找附件。

```bash
zentao file get '/file-read-298.png' --fields id,title,extension,size
zentao file read 'https://pm.example.com/zentao/file-download-298.html' --output ./需求说明.pdf
zentao file read '/index.php?module=file&method=read&fileID=298' --output ./截图.png
```

SDK 0.8.2 修正了 `story`、`requirement`、`epic` 的 `create` / `change`：未提供有效评审人时发送 `needNotReview: "1"`，状态默认 `active`；显式传入的非空状态会保留，空字符串仍回落为 `active`。提供有效评审人时状态为 `reviewing`，优先于显式状态。CLI 支持 `--status=draft` 或 `--data '{"status":"draft"}'`；MCP 使用 `params.status` 或 `params.data.status`。`change` 不会自动读取并保留原状态，需要保留草稿时应明确传入 `draft`。

SDK 0.8.0 按禅道 22.7 调整了地盘（`my`）列表的 `browseType` 默认值和可选值，例如任务与 Bug 默认 `assignedTo`（区分大小写），项目默认 `doing`。依赖旧筛选范围的脚本应查看对应操作的 `--help`，显式传入受支持的值。

SDK 0.8.1 的解除关联改为 `zentao relation unlink 8 --yes`，请求 `DELETE /relations/8`。从 `relation list` 的结果中选择 `relationType=custom` 的关系，读取其 `relationID`；这个值是关系记录 ID，不是关联对象 ID 或 `relationKey`。此动作的位置目标表示 `relationID`。旧的 `objectType`、`objectID`、`relatedObjectType`、`relatedObjectID`、`relationName` 参数会被拒绝，脚本需显式迁移。

新增 `zentao deliverable options --project-id=2 --format=json`，返回可提交的交付物定义 ID 到名称的映射对象，不分页；已提交交付物仍通过 `deliverable list` 查询分页数组。列表新增 `wait`（未提交）、`mine`（我提交）、`reviewing`（评审中）筛选；`normal` 默认值表示已提交，`pending` 表示待评审，`submitbyme` 表示由我发起。详情中的 `docInfo` 按字符串处理。地盘十个搜索接口的 `param` 和待办的 `status` 参数继续保留。

每个操作都带有最低禅道版本要求。常见版本基线如下，具体以操作帮助为准：

| 操作 | 开源版 | 企业版 | 旗舰版 | IPD 版 |
| --- | --- | --- | --- | --- |
| 原有操作 | 22.0 | biz13.0 | max8.0 | ipd5.0 |
| 22.5 扩展操作 | 22.5 | biz13.5 | max8.5 | ipd5.5 |
| 22.7 扩展操作（如 `repo list`） | 22.7 | biz13.7 | max8.7 | ipd5.7 |

版本只在同一系列内比较，未列出的系列不受支持。目前支持点分数字正式版本，不接受 alpha、beta、rc 等后缀。

登录和业务请求通过 SDK 获取站点根地址的 `?mode=getconfig`，配置请求不携带 Token。SDK 在同一客户端内缓存配置最多 24 小时；普通 CLI 命令各自启动进程，stdio MCP 和批量操作会复用客户端缓存，切换账户后使用目标服务器的配置。HTTP MCP 为每个请求创建独立客户端。CLI 的登录记录不用于跳过版本检查。

配置获取失败默认中止调用；版本不足时返回 `E2010`，提示操作、当前版本和最低版本，更新操作的自动补全预读也不会执行。版本格式错误返回 `E2011`，配置缺少有效版本字段返回 `E2012`。`raw` 输出同样执行版本检查。

CLI 的文本帮助、JSON 帮助和 shell 补全按站点版本列出可用操作。优先使用所选 Profile 最近 24 小时内登录时保存的版本。没有近期登录记录时，CLI 会匿名查询站点版本，帮助和补全在 24 小时内复用查询结果。断网或查询超时时，CLI 沿用上次已知的版本。没有可用版本或未选择站点时，列出完整命令。

帮助和补全查询版本时默认等待 500 毫秒，可通过 `--timeout` 或 Profile 的 `timeout` 调整。补全遇到网络故障后，5 秒内连续按 Tab 会直接使用离线结果。执行 `zentao help` 或显式指定 `--timeout` 可立即重试。

缓存仅保存版本号和查询时间，位于 `$XDG_CACHE_HOME/zentao/versions/`，默认使用 `~/.cache/zentao/versions/`。查询不会改写登录配置，业务命令仍按实际站点版本校验。

HTTP 和 stdio MCP 在发现工具时匿名读取站点版本，并复用 SDK 最长 24 小时的配置缓存。工具列表和动作枚举只包含当前版本与 MCP 启动选项都允许的操作。显式查询旧版不支持的动作时，`zentao_action_help` 返回 `available: false`、本站版本和最低版本要求。stdio MCP 切换 Profile 后会通知客户端刷新工具列表。

```bash
# 不需要对象 ID 的命名列表
zentao story get-grades
zentao my tasks --fields=id,name,status

# 直接查询项目下的执行
zentao execution project-executions --project-id=5 --browse-type=all

# 创建 Markdown 文档：多个路径 ID 必须分别传入
zentao doc create-my-doc --space-id=1 --lib-id=2 --data '{"title":"开发说明","content":"# 开发说明","contentType":"doc"}'

# 修改文档库，自动从同一路径的详情接口补全已有字段
zentao doc update-lib --lib-id=2 --name=开发文档

# 上传普通 Bug 附件（默认上限 50 MiB）。省略 --extra 时 CLI 发送空字符串
zentao file create --file=/path/to/screenshot.png --object-type=bug --object-id=1

# 查看路径、查询、请求体参数和最低版本
zentao doc create-my-doc --help
```

首个位置参数是首个路径目标的简写，其他路径参数使用各自的 kebab-case 选项。`doc`、`my` 等没有默认 `list` 的模块，在省略操作时会显示帮助。命名的列表、详情、创建、更新和删除操作遵循各自的类型，删除操作仍需确认或显式 `--yes`。

`zentao file create` 和 stdio MCP 的 `file/create` 需要禅道 23.0 / biz14.0 / max9.0 / ipd6.0 或更新版本。旧版禅道上，用同一 Token 保存其他对象可能会改变已上传附件的归属。CLI 和 stdio MCP 会在上传前返回 `E2010`。查看和下载已有附件仍按各自的版本要求执行。

给已有对象上传普通附件时，指定 `--object-type` 和 `--object-id`，省略 `--uid`，SDK 会为每个附件分配独立批次。CLI 默认发送 `extra: ""`，stdio MCP 默认使用 `editor`，上传普通附件时需显式传入 `params.extra: ""`。

### 在协同文档和富文本中插入本地图片

创建或更新协同文档时，直接在 Markdown 正文中写 `![说明](file:./图片.png)`，无需 `--markdown`。CLI 会先上传本地图片，把地址替换为协同编辑器可加载的完整网址，保留正文格式、图片说明和标题。已有网址、普通链接和代码示例保持原样。

```bash
zentao doc create-my-doc --space-id 1 --lib-id 2 --title '登录说明' \
  --content '![登录页面](file:./login.png)'

zentao doc update 123 --content '![新版登录页面](<file:./登录 页面.png> "新版界面")'
```

`doc update` 中的 `--content` 会替换整篇正文。如果详情中的 Markdown 是由协同文档快照生成的预览，更新时必须显式传入完整正文，省略 `--content` 会在发送更新请求前报错。

HTML 字段可直接写 `<img>`，也可用 `--markdown` 转换 Markdown。以下示例在 Bug 重现步骤中插入截图。

```bash
zentao bug create --product 12 --opened-build trunk --title '登录失败' \
  --steps '<img src="file:./screenshot-1.png" alt="复现截图1"><img src="file:~/imgs/screenshot-2.png" alt="复现截图2">'

zentao bug update 329 --markdown --steps '![复现截图1](file:./screenshot-1.png)'
```

- `file:./` 和 `file:../` 从命令执行目录查找，`file:~/` 从当前用户主目录查找，`file:///` 用于绝对路径。`--data @body.json` 和 `--data @-` 同样以命令执行目录解析相对路径。Markdown 路径中有空格时可写 `![截图](<file:./登录 页面.png>)`。
- 图片保留磁盘文件名，`alt` 用作正文说明。同一文件在一次对象保存中只上传一次。CLI 用同一 Token 和 UID 上传图片并保存对象，`--ids` 批量更新时每个对象使用独立 UID。本地 stdio MCP 可使用相同路径。
- 某张图片读取或上传失败时，其位置显示“图片未上传：说明”，省略说明时显示文件名。其他内容继续保存。JSON 输出在 `meta.fileWarnings` 中列出路径和原因，表格和 `raw` 输出将告警写入 stderr。

自动关联与分步预上传使用相同的服务端 UID 机制，适用版本见下节。

### 将预上传的图片绑定到对象

需要分步上传和编辑时，为每个要保存的对象生成一个 UID。上传和保存使用同一个禅道 Token，例如在两个命令中使用同一个已登录的 Profile。服务端会将该 UID 下的全部图片绑定到这次保存的对象。

```bash
uid=$(node -p "require('node:crypto').randomUUID()")
zentao file create --file ./screenshot.png --extra=editor --uid "$uid" --format=json

# 假设上传返回的文件 ID 为 42，把它引用在 Bug 329 的重现步骤里
zentao bug update 329 --uid "$uid" --steps '<img src="file:42" alt="复现截图">'
```

上传时 UID 属于查询参数。保存时，带富文本正文的动作支持 `--uid` 或 `--data` 中的 `uid`。MCP 对应使用 `params.uid`，保存时也可使用 `params.data.uid`。HTTP MCP 可绑定已上传的图片，本地图片上传使用 CLI 或 stdio MCP。

同一 SDK 客户端在一次登录期间会拦截跨对象复用显式 UID 的写入。独立 CLI 命令之间不共享这项检查。每个对象都应使用自己的 UID，批量更新多个对象时省略 `--uid`。

UID 支持字母、数字、下划线和连字符，保留值为 `0`、`1`、`apiv2` 和 `used`。此功能要求禅道 23.0、biz14.0、max9.0、ipd6.0 或更新版本，并包含服务端提交 `0a4de3a66f5` 或等效修复。

### 给任务、需求和缺陷添加备注

`zentao comment` 通过禅道后台「应用集成」创建的应用凭据写入备注，补上 v1 REST 没有备注端点的空缺。备注以应用绑定的账号身份展示；图片附件仍通过当前登录身份上传，再以内嵌 `<img>` 的形式出现在备注里。

```bash
# 给任务 99 添加纯文本备注，默认首行附带 AI 生成免责声明
zentao task comment 99 --comment '验收结论：全部通过'

# 通用形态适用于 task、story、bug、testcase 等对象
zentao comment bug 329 --comment '<p>HTML 或纯文本</p>' --no-disclaimer

# 先把图片上传为附件，再内嵌进备注；--img 可多次指定
zentao task comment 99 --comment '截图如下' --img ./shot-1.png --img ./shot-2.png --width 560

# 无图片时可加 --server 跳过登录，直接指定站点
zentao task comment 99 --comment '备注' --server https://zentao.example.com
```

- 凭据二选一，环境变量优先：`ZENTAO_ENTRY_CODE` 与 `ZENTAO_ENTRY_KEY`（应用的 code 和 key）；否则读取凭据文件，路径由 `ZENTAO_ENTRY_CONFIG` 指定，默认 `~/.config/zentao/entry.json`，内容例如 `{"server": "https://zentao.example.com", "code": "demo", "key": "<32 位密钥>", "account": "uploader"}`。凭据文件中的 `server` 与目标站点不一致时报 `E1019`。
- 纯文本整段转义后写入并保留换行；含常见富文本标签的内容按原样提交。`--no-disclaimer` 可去掉首行免责声明。
- 任一图片上传失败时整个命令报错退出，不会写入半截备注。
- `--format json` 输出备注记录 ID（action ID）和上传的附件 ID 列表。

<a id="usage"></a>
## 命令格式与传参

0.4.4 起使用显式资源与动作命令，包含不兼容调整；0.4.3 及更早版本请以本机 `--help` 为准。

```bash
zentao <resource> <action> [target] [options]
zentao bug list --product 12
zentao bug get 123
zentao bug resolve 123 --resolution fixed
zentao db table zt_user
zentao help bug create --format=json
```

资源名称沿用 SDK，动作和选项使用 kebab-case，例如 `doc create-my-doc --space-id 1 --lib-id 2`。无动作时只显示帮助。根级 CRUD、`do`、隐式 list/get、`--id`、`--params`、位置 JSON 已移除。

- `--title 内容` 与 `--title=内容` 等价。字符串 `007`、`true` 保留原文。
- 数字、布尔和数组按当前动作的 schema 校验；`--count` / `--no-count` 或 `--count=false` 明确设置布尔值。
- 简单数组可重复选项（`--lib-ids 12 --lib-ids 18`），复杂数组使用 JSON。JSON 内保留 SDK 字段名和类型。
- 请求体使用 `--data '{"title":"示例"}'`、`--data @body.json` 或显式 `--data @-`。没有 `@-` 就不读取 stdin；POST 查询也遵守同一规则。
- 与全局或输出选项重名的业务字段加 `data-` 前缀，例如基线的 `--data-version` 和工作流的 `--data-fields`。JSON 字段名保持原样。
- 未知字段、非法值、重复来源冲突和多个范围会在认证之前失败。省略、空字符串与 null 不混同；null 仅在 schema 允许时有效。
- `--ids 123,124` 仅用于支持批量的对象操作，与单个目标互斥，先校验全部 ID 再去重。创建多条记录请显式逐条调用 create，不将对象 ID 当成批量创建输入。
- 删除需要确认；非交互调用必须 `--yes`。批量部分失败会保留逐项结果并返回非零退出码；`--batch-fail-fast` 跳过后续项，不回滚。
- 更新时，`autoFill` 从匹配的详情接口补全动作声明的可写字段。详情缺失、为空、格式无效或返回的 ID 与目标不符时，该项报 `E2008`，不会上传图片或提交更新。

### 用 Markdown 写入 HTML 字段

CLI 默认把 HTML 字段作为 HTML 输入。加上 `--markdown` 后，CLI 会把本次提供的所有 HTML 字段从 Markdown 转为 HTML。下面这条命令提交的 `steps` 是 `这是<strong>重现步骤</strong>`。

```bash
zentao bug update 329 --steps '这是**重现步骤**' --markdown
```

同一次请求可以混用 Markdown 和已有 HTML。下面的 `--markdown spec` 只转换需求描述，`verify` 中的验收标准按原有 HTML 提交。

```bash
zentao story change 11 --data '{"spec":"支持**扫码登录**","verify":"<p>扫码后进入首页</p>"}' --markdown spec
```

- 多个字段用逗号分隔，例如 `--markdown spec,verify`。字段名可查动作的 `--help` 或 JSON 帮助的 `markdownFields`。有位置目标时，将目标 ID 放在 `--markdown` 前。
- 命名参数、`--data` 内联 JSON、`@file` 和 `@-` 均可提供字段值。显式列出的字段须在本次输入中提供且属于该动作的 HTML 字段。更新时，自动补全的字段保留原值。
- 列表、代码块和多段文字保留各自的 HTML 结构。Markdown 中的原始 HTML 标签按文本转义。空字符串仍可清空字段。
- 禅道协同文档原生接受 Markdown 正文，直接传入 `content` 即可。写入旧式 HTML 文档时，显式指定 `--content-type html`（或请求体中的 `"contentType":"html"`）后即可转换 `content`。

<a id="examples"></a>
## 常用示例

```bash
zentao auth login --web
zentao profile list
zentao profile use 'admin@https://zentao.example.com'
zentao auth status --verify --format=json
zentao --profile 'admin@https://zentao.example.com' product list --page-size 20
zentao story create --product 12 --title '支持验证码登录' --plan 10
zentao bug create --product 12 --title '登录失败' --opened-build trunk --deadline 2027-01-02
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

`--filter`、`--search` 和 `--sort` 默认只处理当前页。`--all` 取回全部页面后统一处理，再按 `--max-items` 截断。复杂处理也可通过 JSON 管道交给 jq。

自动翻页时，如果服务端缺少分页信息、页码不连续、相邻页内容重复、总数或页大小变化，或实际条数与分页信息不符，CLI 和 MCP 都会报错（`E2008`），不返回部分结果。

### 字段视图

列表、详情和批量详情（`get --ids`）在 `table`、`markdown` 和 `json` 下使用相同的字段。按优先级依次使用 `--fields`、`--view`、当前账号的对应配置和内置默认值。

| 视图 | 返回字段 | 内置默认用途 |
| --- | --- | --- |
| `basic` | 基础字段 | 列表（`defaultListView`） |
| `standard` | 基础字段和常用字段 | 详情（`defaultDetailView`） |
| `full` | 接口实际返回的全部字段，包括自定义字段 | 按需使用 |

```bash
zentao my tasks --sort deadline:asc              # 按截止日期排序，即使基础视图不显示该字段
zentao task get --ids 108,109 --view basic       # 两条详情都只返回基础字段
zentao my tasks --all --view full --format json  # 全部分页，每条保留全部字段
zentao my tasks --fields id,assignedTo.account   # 只取指定字段，支持嵌套路径
```

视图只筛选顶层字段，保留选中字段的内部结构。未标注可见性的字段可通过 `--view full` 或 `--fields` 获取。无法确定对象类型或整类对象没有属性定义时，沿用原有输出。依赖完整 JSON 或 Markdown 结果的脚本请加 `--view full`。

### 输出格式

- `table`：终端表格，长值以 `…` 标记截断。
- `markdown`：文档表格或详情，保留完整文本。
- `json`：稳定封装 `{ok,data,meta}`，保留原始字段类型及 HTML；需要转换时显式加 `--html-to-markdown`。
- `raw`：原始业务响应，忽略字段视图，不能与 `--fields`、批量、本地处理或自动翻页组合。内置命令仅 `token` 保留原有 JSON/raw Token 输出。

列表 meta 包含 returned、fetched、page、pageSize、total、hasMore、truncated、processingScope。total 是服务器处理前的总数；未知值为 null。过滤后空页仍保留 hasMore。批量 data 为逐项 objectID/ok/data/error，meta 为成功、失败与跳过数量。

<a id="errors"></a>
## 身份、交互与错误

认证优先级：`--profile` → 完整环境凭据 → 保存的默认账号。不完整的环境凭据直接报错；同账号或同主机简写存在多个匹配时必须使用完整 key。

`auth login` 默认只保存凭据，不改变默认身份；使用 `profile use` 或登录时显式添加 `--select` 选择身份。宿主负责打开链接时使用 `auth login --web --no-open --select`。普通业务调用和 `auth status` 默认不修改配置；`auth status --verify` 使用已有 Token 时通过一次当前用户会话查询在线验证。

`auth logout --revoke` 先撤销远端会话，并核实 Token 已失效，再删除本地记录；失败时保留记录以便重试。加上 `--all` 会处理当前配置文件中的全部账号，未登录时也成功。配置写入以短事务串行化，只更新目标字段，网络等待不占锁；并发重新登录的 Token 不会被旧登出请求删除。进程被强制终止后如遗留 `.lock` 目录，先确认没有 CLI 写入进程，再删除该锁目录后重试。

stdout 用于结果和批量报告；stderr 用于进度、诊断和无法产生结果的错误。JSON 模式的参数错误也是 `{ok:false,error}`。退出码：0 成功、1 执行失败、2 用法错误、130 取消。

`--no-input` 禁止浏览器和所有提示；`--yes` 只确认明确操作；`--quiet` 压制进度，保留结果和错误。`--output-color auto|always|never` 控制终端颜色。`--timeout` 限制单次 HTTP 请求，`--command-timeout` 限制整条命令，包括登录、预取与执行，单位均为毫秒。

旧脚本请将终端颜色选项 `--color` 改为 `--output-color`，取值不变。`zentao testcase update 7 --color '#336699'` 设置用例标题颜色，JSON 和 MCP 使用 `color` 字段。

MCP 保留 structuredContent/outputSchema 与执行时策略检查。知识 POST 搜索可供只读工具使用；SQL 查询保守地留在写工具组。HTTP MCP 不发现或执行本地文件上传；stdio 可上传。取消涵盖认证和业务调用，取消一个并发调用不会终止其他调用。


## 操作来源标记

CLI 默认通过 `ZenTao-Action-Assistant` 请求头发送 `CLI <zentao-cli VERSION>`，供支持该功能的禅道服务端记录操作来源；VERSION 为实际 CLI 版本。stdio MCP 和 HTTP MCP 分别使用 `AI <zentao-cli VERSION, mcp: stdio>` 和 `AI <zentao-cli VERSION, mcp: http>`。

```bash
# 自定义一次命令的标记，覆盖默认值
zentao --assistant 'AI <codex 0.164.0, model: gpt-6.1-sol>' product list
# 本次关闭；也支持 --assistant=
zentao --assistant '' product list
# 关闭当前 profile 的自动标记；unset 恢复默认开启
zentao config set autoAssistant false
zentao config unset autoAssistant
```

示例中的 Agent 版本和模型须替换为已确认的信息，未知项省略。自定义标记不追加默认内容，不编码或截断，须符合原生 HTTP 请求头限制；中文等非 Latin-1 字符或非法换行会在认证前报 `E2009`。

优先级为 **MCP 工具单次 `assistant` → 命令行 `--assistant` → profile 的 `autoAssistant` → 入口默认值**。每一层的空字符串都表示关闭；profile 关闭自动标记后，显式非空标记仍可生效。自定义标记仅在运行时有效，不保存到 profile，也不会进入业务请求体。

一次 CLI 命令中的登录、在线验证、撤销、上传、分页、批量和内部预读沿用有效标记，匿名服务配置探测不携带。完整环境凭据、显式登录和临时 Token 使用运行时选项及默认值，不读取本地 profile 的开关。

MCP 业务工具（含 `_read`/`_write`）和 `zentao_profile` 接受顶层 `assistant` 字符串，省略继承服务设置，空字符串关闭。stdio 会随已选 profile 的切换和配置变化刷新默认标记；共享的环境密码登录使用服务默认标记，逐次覆盖用于该次工具的业务请求及内部请求。HTTP 不读取本地 profile，服务默认标记可在启动时覆盖，例如 `zentao --assistant '' mcp-server https://zentao.example.com`；工具参数仍可逐次覆盖。

## 配置、版本与补全

`config list` 列出全部配置，`config get <key>` 读取单项，`config set <key> <value>` 修改，`config unset <key>` 恢复默认值。`version` 离线显示 CLI、SDK 与运行时版本。

```bash
zentao config list
zentao config set defaultOutputFormat json
zentao config set defaultListView standard  # 当前账号的列表默认包含常用字段
zentao config set defaultDetailView full    # 当前账号的详情默认保留全部字段
zentao config unset defaultListView         # 仅恢复列表的内置默认值
zentao completion zsh > ~/.zentao-completion.zsh
source ~/.zentao-completion.zsh
```
