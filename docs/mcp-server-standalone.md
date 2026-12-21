# 禅道 MCP 服务部署指南

禅道 MCP 服务由禅道 CLI 实现，安装后可以通过 `zentao mcp-server` 命令将禅道 API v2 以 MCP（Model Context Protocol）服务的形式提供给 Agent。管理员统一部署一次，禅道用户在自己的 Agent 中填写服务地址和个人 Token 即可使用，本机无需安装 zentao-cli。服务不保存账号、密码或 Token，每个请求都按用户本人在禅道中的权限执行。

本文面向管理员，按 5 个步骤完成部署和发布。用户接入由服务自带的接入页面引导完成，管理员只需向用户发送开通通知。

```text
Agent ──HTTPS──▶ 反向代理（Nginx 等）──HTTP──▶ zentao mcp-server（127.0.0.1:9090）──▶ 禅道 API v2
      每个请求携带用户自己的禅道 Token
```

本文使用以下示例地址，请替换为实际值：

| 地址 | 用途 |
| --- | --- |
| `https://zentao.example.com` | 禅道站点地址；部署在子目录时保留子目录，例如 `https://zentao.example.com/zentao` |
| `https://mcp.example.com/mcp` | MCP 服务地址，用户在 Agent 中配置，必须包含 `/mcp` |
| `https://mcp.example.com/start` | 用户接入页面，用于获取 Token 和生成各 Agent 的配置 |

## 部署前确认

- 服务器能访问禅道站点。
- 用户的 Agent 能访问服务对外的 HTTPS 地址。部署在内网时，运行在厂商云端的 Agent 无法访问。
- 禅道使用自签名或内部 CA 证书时，服务连接禅道会报 `E5002`。用环境变量 `NODE_EXTRA_CA_CERTS` 指定 CA 证书文件；临时方案是加全局选项 `--insecure`。

## 1. 安装并试运行

<!-- standalone:start -->

**离线安装**　在联网电脑上[下载离线版](https://zentao-cli.catou.se/?deploy=standalone#deploy)，选择与服务器匹配的系统和架构。Linux 需要 glibc。把压缩包拷贝到服务器解压，将 `zentao`（Windows 为 `zentao.exe`）所在目录加入服务账号的 `PATH`。无需安装 Node.js、Bun 或 npm。

<!-- standalone:end -->

**在线安装**　使用 npm（需要 Node.js 18.14.1 或更高版本）或运行 `bun install -g zentao-cli`。

```bash
npm install -g zentao-cli
```

安装后，在服务器上启动服务。将示例地址换成你的禅道站点地址。

```bash
zentao mcp-server https://zentao.example.com
```

服务默认在前台监听 `127.0.0.1:9090`。服务器上不需要执行 `zentao login`，也不需要管理员账号或共享 Token。另开一个终端检查进程：

```bash
curl http://127.0.0.1:9090/healthz   # {"status":"ok"}
```

这个检查不连接禅道，也不验证 Token。按需要用下列参数限制开放范围：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `[url]` 或 `--url <site>` | `ZENTAO_URL` | 固定连接的禅道站点。位置参数和 `--url` 只能用一个 |
| `--host <host>` | `127.0.0.1` | 监听地址。容器内运行时按需使用 `0.0.0.0` |
| `--port <port>` | `9090` | 监听端口 |
| `--read-only` | 关闭 | 只开放查询操作 |
| `--modules <names>` | 全部模块 | 只开放指定模块，用逗号分隔，例如 `product,story,task,bug` |
| `--split-tools` | 关闭 | 每个模块拆成 `_read` 和 `_write` 两个工具，便于分别授权 |
| 全局 `--timeout <ms>` | `10000` | 访问禅道的单次请求超时 |
| 全局 `--insecure` | 关闭 | 跳过禅道站点的 TLS 证书验证 |
| 全局 `--assistant <value>` | `AI <zentao-cli VERSION, mcp: http>` | 服务默认操作来源标记；空字符串关闭 |

全局选项必须写在 `mcp-server` 之前。参数在启动时确定，修改后需要重启：

```bash
zentao --timeout 20000 mcp-server https://zentao.example.com --read-only --modules product,story,task,bug
```

启动参数无效时报 `E2009`，例如未指定禅道站点或端口不在 1–65535 范围；端口被占用等监听失败报 `E5004`。

**操作来源标记**：服务默认向禅道发送 `--assistant` 的值，VERSION 为服务端 CLI 版本，支持该功能的禅道服务端可在操作日志中记录此标记。用户的 Agent 可以在单次工具调用中用顶层 `assistant` 参数覆盖，`"assistant":""` 只关闭该次调用的标记。接入页面获取 Token 时也使用服务的标记。HTTP 模式不读取服务器上的本地 profile。

## 2. 配置常驻运行

以 Linux systemd 为例。先结束前台进程，创建服务账号，并用 `command -v zentao` 确认可执行文件路径：

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin zentao-mcp
```

保存为 `/etc/systemd/system/zentao-mcp.service`。将 `ExecStart` 中的路径改为服务账号可执行的实际路径，启动参数按第 1 步追加。使用 npm 安装时，确保服务账号的 `PATH` 包含 Node.js 所在目录。

```ini
[Unit]
Description=ZenTao MCP Server
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=zentao-mcp
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/local/bin/zentao mcp-server https://zentao.example.com --host 127.0.0.1 --port 9090
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=read-only

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zentao-mcp
sudo journalctl -u zentao-mcp -n 50 --no-pager
```

日志每个请求一行，例如 `[mcp-http] POST /mcp 200 812ms`。日志不记录 Token 和用户身份，按用户审计请使用禅道的操作记录。

## 3. 配置 HTTPS 反向代理

MCP 进程只监听本机，由反向代理对外提供 HTTPS，并转发 `/mcp`、`/start` 和 `/start/token` 三个路径。Nginx 示例：

```nginx
# Place limit_req_zone in the http block.
limit_req_zone $binary_remote_addr zone=zentao_mcp_token:10m rate=10r/m;

server {
    listen 80;
    server_name mcp.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name mcp.example.com;
    ssl_certificate /etc/nginx/tls/mcp.example.com.crt;
    ssl_certificate_key /etc/nginx/tls/mcp.example.com.key;

    location = /mcp {
        proxy_pass http://127.0.0.1:9090;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 65s;
        client_max_body_size 1m;
    }

    location = /start/token {
        limit_req zone=zentao_mcp_token burst=5 nodelay;
        limit_req_status 429;
        error_page 429 = @zentao_mcp_busy;
        proxy_pass http://127.0.0.1:9090;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Connection "";
        proxy_read_timeout 65s;
        client_max_body_size 16k;
    }

    # Lets the /start page show its "busy" message.
    location @zentao_mcp_busy {
        default_type application/json;
        return 429 '{"errorCode":"busy"}';
    }

    location ~ ^/start/?$ {
        proxy_pass http://127.0.0.1:9090;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Connection "";
    }
}
```

修改示例时注意：

- **请求头**：保留客户端的 `token` 和 `Authorization` 头。接入页面还依赖原始的 `Host`、`Origin` 和 `X-Zentao-Start` 头，不要改写。
- **凭据**：不要在代理层写死 Token，也不要记录认证头、请求体或响应体，`/start/token` 中包含密码和 Token。
- **限流**：`/start/token` 会用提交的账号密码登录禅道，需要按 IP 限流，防止被用于猜测密码。
- **超时**：`/mcp` 以 SSE 流返回，需要关闭缓冲。`proxy_read_timeout` 应大于 60 秒和 `--timeout` 中的较大值。
- **请求体**：`client_max_body_size` 与服务自身的限制一致，见[服务接口与限制](#服务接口与限制)。

**挂在子路径下**：例如 `https://tools.example.com/zentao-mcp/`，应转发整个前缀并去掉前缀（`location /zentao-mcp/ { proxy_pass http://127.0.0.1:9090/; ... }`），不要只转发 `/mcp`。此时 MCP 地址为 `.../zentao-mcp/mcp`，接入页面为 `.../zentao-mcp/start`。

**多个实例**：每个禅道站点运行一个实例，使用不同端口。同一站点多实例负载均衡时，`/mcp` 可以分发到任意实例，但 `/start` 和 `/start/token` 必须到达同一实例，请开启会话保持（例如 `ip_hash`）。

## 4. 验证并发布

用一位普通用户的 Token 从外部网络调用一次只读工具（`read -rs` 避免 Token 留在 Shell 历史中）：

```bash
read -rs ZENTAO_TOKEN
curl -sS https://mcp.example.com/mcp \
  -H "token: $ZENTAO_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"zentao_product","arguments":{"action":"list","pick":"id,name","recPerPage":5}}}'
```

响应的 `data:` 行中有 `structuredContent.data` 表示成功；有 `"isError":true` 时，按 `structuredContent.error.code` 查[常见问题](#常见问题)。没有开放产品模块时换成已开放的模块；使用 `--split-tools` 时工具名为 `zentao_product_read`。

然后在浏览器打开 `https://mcp.example.com/start`，确认页面上的禅道地址正确，并能用禅道账号获取 Token。

最后在一个 Agent 中完成一次查询。以 Cursor（`~/.cursor/mcp.json`）和 Claude Code（`~/.claude.json`）为例，合并到用户级配置文件，不要覆盖其他服务：

```json
{
  "mcpServers": {
    "zentao-mcp": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "token": "<your-zentao-token>" }
    }
  }
}
```

重载 Agent 后发送：

```text
请通过 zentao-mcp MCP 查询我有权访问的产品列表，只显示 ID 和名称。
```

Agent 实际调用禅道工具并返回业务数据，才说明配置成功；显示「已连接」或能列出工具，都不能证明 Token 有效。其他 Agent 的配置格式可在接入页面的「手动配置」中查看。

验证通过后，向用户发送通知。接入页面会引导用户获取 Token，并生成各 Agent 的配置或可直接发给 Agent 的接入说明，用户无需阅读其他文档：

```text
禅道 MCP 服务已开通：

用户接入页面：https://mcp.example.com/start（请打开页面，按提示完成配置）
MCP 地址：https://mcp.example.com/mcp
禅道地址：https://zentao.example.com
连接方式：Streamable HTTP
认证方式：请求头 token，值为你自己的禅道 Token
网络要求：请填写是否需要公司内网或 VPN
开放功能：请填写实际开放的模块，以及是否只读

使用须知：
- Token 相当于你的禅道密码，只填写在本机的 Agent 配置中，不要发给 AI，不要提交到项目仓库。
- 配置后让 Agent 查询一次产品列表，返回实际数据才算接入成功。
- 创建、修改或删除前，先让 Agent 展示拟操作的内容，确认后再执行；写入超时后先查询结果，再决定是否重试。
- 本服务不支持上传本地附件。
- Token 失效后，在接入页面重新获取并更新 Agent 配置。
```

没有开放产品模块时，请在通知中改为可用的验证问题。

## 5. 升级与维护

<!-- standalone:start -->

离线版请先停止服务，用[新版离线包](https://zentao-cli.catou.se/?deploy=standalone#deploy)中的可执行文件替换旧文件，保留执行权限。

<!-- standalone:end -->

使用 npm 安装的服务可用以下命令升级。

```bash
npm install -g zentao-cli@<版本号>
```

升级后重启服务并检查状态。

```bash
sudo systemctl restart zentao-mcp
curl http://127.0.0.1:9090/healthz
```

升级或修改参数后，重复第 4 步的只读调用。重启时，未完成的请求最多等待 5 秒后取消，已发出的写入可能已经生效；用户需要刷新已打开的接入页面。用户的 Token 失效由用户自行更新，管理员无需操作。

## 服务接口与限制

| 请求 | 认证 | 行为 |
| --- | --- | --- |
| `POST /mcp` | Token 请求头 | 处理 MCP 请求，结果通过 SSE 流返回 |
| `GET /mcp`、`DELETE /mcp` | — | 返回 405；服务无状态，不维护会话 |
| `GET /healthz` | 无 | 只检查服务进程，不检查禅道是否可用或 Token 是否有效 |
| `GET /start` | 无 | 用户接入页面 |
| `POST /start/token` | 页面密钥 | 只接受接入页面发出的同源请求，向固定的禅道站点换取 Token |

- 每个请求只能带一个非空的 `token` 头或一个 `Authorization: Bearer <token>` 头，不支持 Basic 认证和密码认证，不提供 OAuth。
- `/mcp` 请求体最大 1 MiB，接收时限 30 秒；接收完成后的执行时限为 60 秒与 `--timeout` 中的较大值。
- `/start/token` 请求体最大 16 KiB，最多同时处理 8 个，超出返回 429。
- 服务不读取服务器上的登录记录、配置文件或 `ZENTAO_ACCOUNT`、`ZENTAO_PASSWORD`、`ZENTAO_TOKEN` 环境变量。密码和 Token 不写入磁盘，不重放失败或已取消的写操作。
- HTTP 模式禁用读取服务器本地路径的附件上传，避免读取服务器文件。

## 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 启动时报 `E2009` / `E5004` | 启动参数无效 / 监听失败，检查站点地址、端口及端口占用 |
| 无法连接，或返回 HTTP 502 | 确认使用了完整的 `/mcp` 地址，检查 Agent 所在环境的内网、VPN 和代理；仍失败时检查服务进程和反向代理 |
| 返回 HTTP 401 | 认证头缺失、带多余空白，或同时配置了 `token` 和 `Authorization`；地址带 `?` 查询参数也会返回 401。客户端配置正确时，检查代理是否转发了认证头 |
| 返回 HTTP 403，且请求带 `Origin` | 服务面向原生 MCP 客户端，不提供浏览器跨域接入 |
| 返回 HTTP 405，或 `/sse` 返回 404 | 在客户端中选择 Streamable HTTP 并使用 `/mcp` 地址。浏览器直接打开 `/mcp` 返回 405 属于正常现象 |
| 返回 HTTP 413 | 请求体超过 1 MiB，缩小单次提交的内容 |
| 返回 HTTP 504，或执行中断开 | 调用超过执行时限。写入操作先查询是否已生效；经常出现时调大 `--timeout` 和代理的 `proxy_read_timeout` |
| `/healthz` 正常，业务调用失败 | 健康检查只检查服务进程；继续检查禅道地址、Token、账号权限和禅道版本 |
| 工具返回 `E1004` | Token 无效或已失效，用户从对应的禅道站点重新获取 |
| 工具返回 `E2006` | 检查账号在禅道中的权限 |
| 看不到某个工具或动作 | 检查站点版本、`--modules` 和 `--read-only`，可通过 `zentao_action_help` 查看动作的最低版本 |
| 工具返回 `E2010` | 当前禅道版本不支持该操作 |
| 工具返回 `E5001` / `E5002` | 服务访问禅道超时 / 证书验证失败，检查网络、`--timeout` 或[部署前确认](#部署前确认)中的证书配置 |
| 无法上传本地附件 | HTTP 模式不支持，需要上传附件的用户请在本机使用禅道 CLI |
| `zentao_profile` 返回 `account=null` | HTTP 模式通过 `my/profile` 查询当前 Token 所属账号。较早版本的禅道缺少该接口，可调用有权限的只读业务工具验证连接。该接口自 23.0、biz14.0、max9.0、ipd6.0 起支持 |

接入页面（`/start`）的常见提示：

| 页面提示 | 原因与处理 |
| --- | --- |
| 请求来源不正确或服务已重启，请刷新页面后重试 | 服务已重启，用户刷新即可；仍出现时，检查代理是否保留了 `Host`、`Origin`、`X-Zentao-Start` 头，以及多实例的会话保持 |
| 请通过管理员提供的 HTTPS 地址获取 Token | 通过非本机的 HTTP 地址访问了页面；只有 `localhost`、`127.0.0.1` 或 `[::1]` 允许使用 HTTP |
| 获取 Token 的用户较多，请稍后重试 | 同时获取 Token 的请求超过 8 个，或触发了代理限流 |
| 禅道的 HTTPS 证书验证失败 | 同 `E5002` |
| 连接禅道超时 | 同 `E5001` |
| 连接失败，请检查网络后重试 | 浏览器没有收到服务的正常响应，例如网络中断、代理返回 502 或非 JSON 错误页；检查代理是否转发了 `/start/token` |
