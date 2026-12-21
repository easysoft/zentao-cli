# 在 Agents 中使用禅道

你是否希望在 AI Agents 中使用禅道？没问题，可以通过安装禅道 CLI 技能来实现。CLI 技能会利用 [zentao-cli](https://github.com/easysoft/zentao-cli) 工具来访问和操作禅道数据。

如果公司管理员已经统一部署了 `zentao mcp-server`，你只需用服务地址和自己的禅道 Token 配置 Agent，无需安装 CLI 或技能。请直接阅读[在 Agent 中接入禅道 MCP 服务](mcp-user-guide.md)，优先让 Agent 协助完成配置。下文介绍在个人环境中安装和使用 CLI 技能。

关于 zentao-cli 的主要特性，请参考 [README](../README.md#主要特性)。

## 支持的 Agents 工具

支持在所有支持技能或 MCP 的 Agents 工具中使用，下面以上手难度从易到难列举可以使用的工具：

- [WorkBuddy](#workbuddy)，可通过「禅道MCP」连接器直接登录
- Cherry Studio，可配置国内模型 API，智能体能力稍弱
- Cursor，可免费使用，推荐新手使用
- VS Code Copilot，可免费试用，推荐
- Trae，需要付费订阅
- Cline，可配置国内模型 API，推荐开发者使用
- Codex，需要付费订阅以及特殊网络环境，推荐有条件的用户
- Antigravity，需要付费订阅以及特殊网络环境，推荐有条件的用户
- OpenClaw，可配置国内模型 API，推荐开发者使用
- OpenCode，可配置国内模型 API，推荐开发者使用
- Claude Code，可配置国内模型 API，推荐开发者使用
- Codex CLI，可配置国内模型 API

## WorkBuddy

WorkBuddy 5.0 及以上版本可通过「禅道MCP」连接器独立登录，无需手动安装 CLI。

1. 打开 WorkBuddy 的[连接器](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector)，找到「禅道MCP」，点击卡片上的「+」。如果列表中没有该连接器，可改用[自定义连接器](#workbuddy-自定义连接器)。
2. 在表单里填写禅道地址和账号。站点部署在子目录时，地址要保留子目录，例如 `https://example.com/zentao/`。
3. 填写密码或 Token，再连接。要使用已有 Token，请将密码留空。凭据只填在表单中，不要发到对话里。
4. 点击「去对话」，发送下面的提问来验证登录。

> 请调用 zentao_profile，告诉我当前的禅道站点和账号。

显示「已连接」后，首次调用工具时才会验证凭据。切换站点、账号或更新 Token 时，修改连接器表单并重新连接。

### WorkBuddy 自定义连接器

本地 MCP 会复用 CLI 的当前账号。在运行 WorkBuddy 的电脑上执行以下命令。已登录的用户只需运行最后一条确认账号。

```sh
npm install -g zentao-cli
zentao login
zentao auth status --verify
```

打开「连接器 → 自定义连接器」，编辑 `~/.workbuddy/mcp.json`。已有其他服务时，只把 `zentao` 条目合并到现有的 `mcpServers` 中。

```json
{
  "mcpServers": {
    "zentao": {
      "command": "zentao",
      "args": ["mcp"]
    }
  }
}
```

保存并启用 `zentao`，新开对话，用上面的提问核对站点和账号。切换 CLI 账号后需重连服务。

### 安装 WorkBuddy Skill

想让 WorkBuddy 直接运行 CLI 命令，可以在[技能](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Skills-Market)中搜索「禅道 CLI」并安装。也可以在本机安装并登录 CLI 后，导出内置技能。

```sh
zentao skill export ~/.workbuddy/skills
```

新开对话，发送「用 zentao-cli 技能列出分配给我的任务」。这种方式无需配置 MCP。

## 安装方式

现代的 Agents 工具都支持自动发现安装技能，可以将如下内容发送给 Agent 来进行安装：

```sh
参考 https://github.com/easysoft/zentao-cli 来安装 zentao-cli，并安装仓库内的所有技能。
```

如果你是开发者，可以直接在终端中执行命令来安装：

```sh
# 全局安装 zentao-cli 工具
$ npm install -g zentao-cli

# 其他安装与运行方式
# bun install -g zentao-cli  # ← 使用 bun 安装
# npx zentao-cli             # ← 通过 npx 免安装运行
# pnpm dlx zentao-cli        # ← 通过 pnpm 免安装运行

# 安装完成之后可以一键安装技能到 Agents
$ zentao skill install

请选择要安装的 AI Agent:
  1) Claude Code
  2) Cursor
  3) Cherry Studio
  4) Codex
  5) OpenCode
  6) VS Code
  7) Antigravity
  8) Gemini
  9) 全部安装
请输入编号 (1-9):9
```

如果需要将技能用于其他支持 Skills 的工具，也可以将所有内置技能导出到指定目录：

```sh
$ zentao skill export ./skills

# 将生成：
# ./skills/zentao-cli/
# ./skills/zentao-tour/
```

## 账号登录

以下命令适用于 0.4.4 及以上版本。`auth login` 只保存凭据，随后用 `zentao profile list` 获取 key，再用 `zentao profile use <key>` 设置默认身份；也可在每次命令上显式加 `--profile <key>`。

安装完成后，推荐让 Agent 发起浏览器登录：

```sh
zentao auth login --web
```

Agent 应保持命令进程运行，提示用户在本机浏览器中输入禅道地址、用户名和密码。浏览器没有自动打开时，将命令输出的本机链接交给用户手动打开。登录成功后 CLI 保存 Token 并退出，Agent 再重试原业务命令。不要在对话中收集密码或 Token，也不要替用户读取浏览器表单中的凭据。

可添加 `--message "完成登录后，回到 Codex 即可继续使用禅道。"` 自定义登录页副标题，指引用户回到当前 Agent；提示按纯文本显示。

桌面环境直接运行 `zentao auth login` 也会自动打开浏览器。远程服务器或容器中的本机链接属于 CLI 执行端，不能在另一台电脑上直接打开；此时可让用户在相同执行环境中运行 `zentao auth login --no-browser` 完成终端交互登录。沿用原业务命令的 `--config` 或 `ZENTAO_CONFIG_FILE`，确保登录记录保存在相同位置。

已有自动化环境可提供完整环境凭据直接执行业务命令，无需先登录或保存配置；仅在需要验证并保存环境凭据时执行 `zentao auth login --use-env`。业务命令缺少凭证时只报错，Agent 应显式启动登录，不会自动弹出页面。

## Agent、CI 与容器中的凭据

通过离线命令检查实际生效的认证来源：

```sh
zentao auth status --format=json
```

`source=environment` 表示完整环境凭据，`source=profile` 表示当前保存的账号。输出只包含站点、账号、凭据类型和实际使用的配置路径；环境凭据的 `configFile` 为 `null`。该命令不请求服务器，`verified=false` 表示尚未验证凭据。确认站点和账号后，在用户指定范围内执行一次只读查询来验证连接。

### 方式一：由运行环境注入凭据

让 Agent 启动器或 CI 的 Secret 配置注入 `ZENTAO_URL`、`ZENTAO_ACCOUNT`，以及 `ZENTAO_TOKEN` 或 `ZENTAO_PASSWORD`。两项凭据都非空时默认使用 Token，添加 `--prefer-password` 可在本次运行中用密码换取新 Token。不要让 Agent 打印环境变量、读取凭据文件，或把真实 Token 写入聊天、命令参数与仓库。

```sh
# 完整凭据已由运行环境注入
zentao auth status --format=json
zentao product list --fields=id,name --page=1 --page-size=5 --format=json
```

这种方式不读取或写入本地 Profile，不继承本地账号的配置。需要调整超时等参数时，显式使用 `--timeout` 等命令选项。使用环境密码时，业务请求和 `auth status --verify` 会先用密码换取 Token。

### 方式二：只读挂载已有配置

先在宿主机完成人工登录，再由运行环境把配置目录只读挂载到例如 `/run/zentao`。运行 CLI 的用户需要能读取文件并访问其父目录：

```sh
zentao --config /run/zentao/zentao.json auth status --format=json
zentao --config /run/zentao/zentao.json product list --fields=id,name --page=1 --page-size=5 --format=json
```

读取与业务认证不会修改配置内容、最近使用时间或文件权限。登录、退出、切换本地账号和修改配置仍需写入权限；只读挂载环境的凭据更新由宿主机或部署端负责。若环境同时注入了完整凭据，业务命令仍优先使用环境来源。

### 方式三：指定可访问的配置路径

由运行环境提供 Agent 可以访问的配置目录，例如 `/agent-config`，并在同一路径完成人工登录：

```sh
# 本机人工登录；远程执行端可改用 login --no-browser
zentao --config /agent-config/zentao.json auth login --web
zentao --config /agent-config/zentao.json profile use admin@https://zentao.example.com

# Agent 后续调用沿用相同的配置文件
ZENTAO_CONFIG_FILE=/agent-config/zentao.json zentao auth status --format=json
ZENTAO_CONFIG_FILE=/agent-config/zentao.json zentao product list --fields=id,name --page=1 --page-size=5 --format=json
```

需要统一配置根目录时，可设置 `XDG_CONFIG_HOME=/agent-config`，此时默认文件为 `/agent-config/zentao/zentao.json`。优先级为 `--config` → `ZENTAO_CONFIG_FILE` → 绝对路径 `XDG_CONFIG_HOME` → `~/.config`。显式更换目录后不会迁移或回退读取旧文件；登录与后续调用要使用相同路径。凭据目录应位于仓库之外，目录选择也不会改变操作系统或 Agent 沙箱授予的权限。

### 根据错误处理

| 结果 | 下一步 |
| --- | --- |
| 生效来源或账号不符合预期 | 检查启动器注入的凭据和配置路径；切换本地 Profile 不会覆盖完整环境凭据 |
| `E1006` | 当前来源缺少可用凭据；沿用所选路径登录，或由运行环境补齐环境凭据 |
| `E1005` | 按 JSON 输出的 `error.details.reason` 区分 JSON 损坏、结构错误和不可读；核对路径与权限，保留原文件 |
| `E1011` | 写入失败，检查目录权限和磁盘空间；`error.details.systemCode` 提供系统错误码，不要重复发起登录 |
| 业务请求返回 `E1004` | Token 被禅道拒绝；由对应凭据来源的维护者更新后重试 |

这些规则适用于 CLI 和本地 stdio MCP。HTTP MCP 的 Token 由每次请求提供，见[在 Agent 中接入禅道 MCP 服务](mcp-user-guide.md)；完整错误说明见 [排查手册](errors.md)。

## 使用示例

安装登录完成之后，可以在对应 Agent 工具中使用禅道 CLI 技能，下面为一些使用示例：

创建产品：

```txt
我想创建一个产品，用来在线收集用户信息，请帮我整理下思路，然后生成第一版需求和计划。如果有问题尽管问我。
```

查询最新的需求：

```txt
上周增加了哪些新的需求？哪些需求比较难？我想针对比较难的需求提前制定方案。
```

查询 BUG，尝试分析原因和方案：

```txt
BUG 329 是什么问题？可能的原因是什么？有解决方案吗？
```

查看迭代情况，分析可能的风险：

```txt
迭代 10 的执行情况如何？有哪些风险？
```

## 升级

通过 npm 或 Bun 安装的 CLI，运行 `zentao self update` 升级。升级成功后，CLI 会列出可更新的技能，确认后再更新。

通过包管理器直接升级或替换离线版后，首次在终端使用新版 CLI 时会检查本地技能。有更新时，每个 CLI 版本只提醒一次。

```sh
# 检查已安装的技能
$ zentao skill update --check

# 更新已安装的技能，也可只更新指定 Agent
$ zentao skill update
$ zentao skill update codex

# 在脚本中同时升级 CLI 和技能
$ zentao self update --with-skills --yes
```

CLI 按各技能的版本分别更新，保留你添加的文件，跳过已修改的技能。旧版安装没有文件摘要，CLI 无法判断是否有本地改动，首次更新需单独确认。`--yes` 会跳过这类技能。通过 `skill export` 导出的技能需自行维护。

## FAQ

### 与之前发布的 [zentao-api](https://github.com/easysoft/zentao-skills/tree/main/skills/zentao-api) 技能有何不同？我该用哪个？

推荐使用禅道 CLI 技能，CLI 支持更多功能，而且更省 Token，大模型不需要关注 API 调用细节，可以更专注于解决真实的问题。
[zentao-api](https://github.com/easysoft/zentao-skills/tree/main/skills/zentao-api) 技能是基于禅道 API 实现的技能，大模型需要关注 API 调用细节，且存在更多出错的情况。

### 我不懂 Agents、技能等概念，我该怎么使用？

在 AI 没有接管地球之前，无需着急，可以慢慢熟悉这些概念，慢慢来。目前受限于 Agents 能力，并不能完全代替禅道 GUI 使用，但可以作为一个辅助工具优先推荐给开发和测试人员使用。

如果你已经使用上了 Agents，并且安装了 CLI 技能，推荐先使用内置的 `zentao-tour` 技能，它会通过有趣的方式引导你以不同的角色体验在 Agents 中使用禅道。

### 可以在禅道 AI 里面使用吗？

目前还不支持在禅道内使用 CLI 提供的功能，不过我们在加速开发 ZAI Agents 平台，后续也可以在禅道里面直接安装技能来实现同样效果。

### 目前一些操作好像无法实现，比如操作模块、读写禅道文档等，这个无法支持吗？

CLI 目前以来禅道 API 2.0，一些接口还在完善中，我们正在加速开发中，敬请期待。
