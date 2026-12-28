# 错误代码与排查手册

列举 zentao-cli 可能会抛出的业务异常，以及对应的问题原因解释。

## 错误提示

当执行命令或调用禅道 API 出错时，会输出错误信息，并提示用户检查配置或参数。当前可能存在如下错误：

| 错误代码 | 错误原因 |
| --- | --- |
| **认证与配置 (10xx)** | |
| 1001 | 必须提供有效的禅道服务地址、用户名和密码或 TOKEN |
| 1002 | 所提供的禅道服务地址 xxx 无法访问 |
| 1003 | 当前用户名和密码不正确 |
| 1004 | 所提供的 Token 已失效，请提供密码重新登录，或提供新的 TOKEN |
| 1005 | 配置文件损坏或无法读取，请检查 {path}；JSON 输出的 `error.details.reason` 区分 `invalid_json`、`invalid_structure`、`unreadable` |
| 1006 | 未找到可用的用户配置，请执行 `zentao auth login --web` 在浏览器中登录；终端登录使用 `zentao auth login --no-browser` |
| 1007 | 指定的用户配置不存在，请通过 `zentao profile list` 查看可用配置 |
| 1008 | 浏览器登录已取消 |
| 1009 | 浏览器登录等待超时，请重新执行 `zentao auth login --web` |
| 1010 | 无法启动本地登录服务，请检查本机网络权限，或使用 `zentao auth login --no-browser` |
| 1011 | 配置文件写入失败，请检查目录权限和磁盘空间；`error.details.systemCode` 提供 `EACCES`、`ENOSPC` 等系统错误码 |
| 1012 | 未能确认远端会话已撤销，已保留本地登录记录；请重试断开连接或联系禅道管理员 |
| 1013 | Token 的实际账号与指定账号不一致，请核对所选 Profile 和 Token 所属账号 |
| 1014 | 技能操作失败。检查提示中的目录、文件冲突和写入权限。若 CLI 已升级，可用新版 CLI 运行 `zentao skill update` 重试 |
| 1015 | 无法存取反向代理凭据。检查系统凭据服务，或重新登录并指定 `--basic-user` 和 `--basic-password` |
| 1016 | 登录或读取站点配置时收到 HTTP 401。检查反向代理凭据和禅道登录信息 |
| 1017 | 登录响应为空、格式异常，或登录成功但未返回有效 Token。请填写禅道站点根地址，确认反向代理没有拦截 `POST /api.php/v2/users/login` 或返回 HTML 登录页。原有登录信息会保留。 |
| 1018 | 未找到应用集成备注凭据（`zentao comment`）。设置 `ZENTAO_ENTRY_CODE` 和 `ZENTAO_ENTRY_KEY`，或在提示的凭据文件路径提供 code 和 key |
| 1019 | 备注凭据绑定的站点与当前站点不匹配。请在目标站点后台「应用集成」核对应用的所属禅道，或修改凭据文件中的 `server` |
| **API 调用 (20xx)** | |
| 2001 | 未找到指定的模块（moduleName），请通过 `zentao help` 查看支持的模块 |
| 2002 | 未找到指定的对象（objectType #id），请检查对象 ID 是否正确 |
| 2003 | 缺少必要参数 field1,field2,...，请通过 `zentao help <moduleName>` 查看必要参数 |
| 2004 | field1 参数值 field1Value 无效，请检查参数格式是否正确 |
| 2005 | 不支持的操作，请通过 `zentao help <moduleName>` 查看支持的操作 |
| 2006 | 当前用户没有权限执行此操作 |
| 2007 | `--data` 参数中的 JSON 数据格式无效 |
| 2008 | 禅道服务端返回错误。若更新时提示详情为空、无效或 ID 不符，请用同一账号查询目标详情，核对返回的对象和 ID。此时该项未上传图片或提交更新，MCP 标记为 `not-sent`。 |
| 2009 | 选项 {option} 的值无效，{reason} |
| 2010 | 当前禅道版本不支持该操作；按错误提示升级对应系列的禅道版本，操作帮助可查看最低版本 |
| 2011 | 禅道版本格式无法识别；仅支持点分数字正式版本，如 22.5、biz13.5、max8.5、ipd5.5 |
| 2012 | 站点根地址的 `?mode=getconfig` 未返回包含有效 version 字段的 JSON 对象 |
| 2013 | 无法解析富文本图片引用，请检查错误中的图片路径或文件 ID |
| 2014 | 上传响应缺少有效的附件 ID，请核对上传结果 |
| 2015 | 上传与保存期间登录会话发生变化。请使用上传时的 Token，按 `uid` 和 `fileIDs` 核对已上传的图片 |
| 2016 | 服务端未确认写入结果。`--format=raw` 将已收到的回执放在 `error.details.response` 中，命令以状态码 1 退出。先查询目标对象和附件归属，再决定是否重试 |
| **网络通信 (50xx)** | |
| 5001 | 请求超时，请检查网络连接或禅道服务是否正常 |
| 5002 | SSL/TLS 证书验证失败，请检查禅道服务地址是否正确 |
| 5003 | 请求已取消；取消后不再发送后续请求，已发送的写入应查询结果后再决定是否重试 |
| 5004 | 无法启动 MCP HTTP 服务：{reason}；检查监听地址、端口占用与网络权限 |
| 5005 | 下载的附件无法写入目标路径，请检查目录权限、空间和文件名 |

下面是一个常见错误输出：

```bash
# 在未登录验证的情况下访问禅道数据
$ zentao product list

Error(E1006): 未找到可用的用户配置，请执行 `zentao auth login --web` 在浏览器中登录；终端登录使用 `zentao auth login --no-browser`

# 以 JSON 格式执行
$ zentao product list --format=json

{
    "ok": false,
    "error": {
        "code": "1006",
        "message": "未找到可用的用户配置，请执行 `zentao auth login --web` 在浏览器中登录；终端登录使用 `zentao auth login --no-browser`"
    }
}
```

MCP 业务工具报错时，SDK 给出的写入状态保存在 `structuredContent.error.writeOutcome`，文本错误也包含同一值。`not-sent` 表示尚未发送目标写请求，`rejected` 表示服务端明确拒绝，`confirmed` 表示写入已确认。`unknown` 表示结果待核实。例如测试单批量关联用例报错时，部分用例可能已经关联，应先核对测试单，再补交缺项。

## 配置与认证来源排查

使用 `zentao auth status --format=json` 查看业务命令实际采用的来源与账号，不显示凭据、不发起登录或网络验证。`source=environment` 时不读取本地配置；`source=profile` 时，`configFile` 是实际使用的文件路径。`verified=false` 不表示 Token 无效，只表示诊断命令没有验证它。

配置文件优先级为 `--config`、`ZENTAO_CONFIG_FILE`、绝对路径 `$XDG_CONFIG_HOME/zentao/zentao.json`、`~/.config/zentao/zentao.json`。更换路径后不会自动迁移或回退读取旧配置。

- `E1005` 的 `invalid_json` 或 `invalid_structure`：保留原文件，修复格式或恢复备份；不要用重新登录覆盖损坏的配置。
- `E1005` 的 `unreadable`：检查 `error.details.path` 及运行用户的目录访问、文件读取权限；有原系统错误码时会放在 `systemCode` 中。
- `E1006`：检查实际选中的路径与凭据来源，沿用同一路径登录或由运行环境注入完整凭据。`profile list` 仅列出保存的账号，与环境凭据分开。
- `E1011`：读取和业务认证可以使用只读配置，但保存登录记录、退出、切换账号或修改配置需要写入权限。修复目录权限或磁盘空间后再重试原操作。

配置错误不包含 Token、密码或文件内容。接入示例见 [Agent 凭据配置](use-zentao-in-agents.md#agentci-与容器中的凭据)。

## HTTP MCP 排查

启动参数无效使用 `E2009`，例如未指定禅道站点、端口不在 1–65535 范围，或在 stdio 模式下使用 HTTP 专用选项。监听失败使用 `E5004`。

| HTTP 状态或现象 | 排查方式 |
| --- | --- |
| 无法连接，或 502 | 确认使用了完整的 `/mcp` 地址；检查 Agent 实际运行环境的内网或 VPN、代理和证书，再检查服务进程与反向代理 |
| 401 | 每个请求只提供一个非空 `token` 头，或一个 `Authorization: Bearer <token>` 头；不能同时提供。Basic 和密码认证不受支持；MCP 地址带查询参数时也返回 401。客户端配置正确时，检查代理是否转发了认证头 |
| 403，且请求带 `Origin` | HTTP MCP 面向原生客户端，不提供浏览器跨域接入 |
| 404，连接地址为 `/sse` | 不提供旧版 SSE 端点；客户端应改用 Streamable HTTP 的 `/mcp` |
| 405 | MCP 使用 `POST /mcp`；不支持 `GET /mcp`、`DELETE /mcp`。浏览器直接打开 `/mcp` 返回 405 属于正常现象 |
| 413 | JSON 请求体超过 1 MiB；缩小本次提交内容 |
| 504，或连接在接收、执行期间关闭 | 检查 30 秒接收时限、接收完成后的执行时限、客户端断开及代理超时；已发送的写入应先查询结果 |
| 工具返回 `E1004` | 禅道拒绝了该 Token；在客户端更换 Token，HTTP MCP 不接受密码登录或自动刷新 |
| 工具返回 `E2006` | 账号在禅道中没有该数据的访问权限 |
| 工具返回 `E2010` | 当前禅道版本不支持该操作 |
| 工具返回 `E5001` | 服务访问禅道超时；检查服务器到禅道的网络，或调大全局 `--timeout`，并同步调大代理的 `proxy_read_timeout` |
| 工具返回 `E5002` | 服务无法验证禅道证书；用 `NODE_EXTRA_CA_CERTS` 指定内部 CA，或临时使用全局 `--insecure` |
| 看不到工具，或不能执行某个操作 | 检查服务是否已在当前 Agent 中启用，通过 `zentao_action_help` 核对站点版本要求，并检查 `--read-only` 和 `--modules` 设置 |
| 无法上传本地附件 | HTTP 模式禁用读取本地路径的上传操作，请使用本地 CLI 或 stdio MCP |
| `/healthz` 正常，业务调用失败 | 健康检查只检查服务进程；继续检查禅道地址、Token、账号权限和版本要求 |
| `zentao_profile` 返回 `account=null` | HTTP 模式通过 `my/profile` 查询当前 Token 所属账号。请检查站点是否达到对应系列的最低版本（23.0、biz14.0、max9.0、ipd6.0）。较早版本返回空账号，可调用有权限的只读业务工具验证连接 |

用户接入页面（`/start`）的常见提示：

| 页面提示 | 原因与处理 |
| --- | --- |
| 请求来源不正确或服务已重启，请刷新页面后重试 | 服务已重启，或代理没有保留 `Host`、`Origin`、`X-Zentao-Start` 头。刷新后仍出现时，检查代理配置和负载均衡的会话保持 |
| 请通过管理员提供的 HTTPS 地址获取 Token | 通过非本机的 HTTP 地址访问了页面；只有 `localhost`、`127.0.0.1` 或 `[::1]` 允许使用 HTTP |
| 获取 Token 的用户较多，请稍后重试 | 同时获取 Token 的请求超过 8 个，或触发了代理限流 |
| 禅道的 HTTPS 证书验证失败 | 同 `E5002` |
| 连接禅道超时 | 同 `E5001` |
| 连接失败，请检查网络后重试 | 浏览器没有收到服务的正常响应，例如网络中断、代理返回 502 或非 JSON 错误页；检查代理是否转发了 `/start/token` |

认证头格式通过检查后，权限和 Token 有效性由禅道业务接口决定。HTTP 传输状态与 MCP 工具结果需要分别检查：业务失败通过工具的 `isError` 和 `structuredContent.error` 返回。部署步骤见[禅道 MCP 服务部署指南](mcp-server.md)，用户接入见[在 Agent 中接入禅道 MCP 服务](mcp-user-guide.md)。
