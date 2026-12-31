# 开发指引

本文档面向希望为项目做贡献或了解项目结构的开发者。

## 技术栈

* 使用 Bun + TypeScript 开发，构建为 Node.js 兼容产物，通过 npm 发布，用户无需安装 Bun
* 用户配置存储：[configstore](https://github.com/sindresorhus/configstore)
* 终端开发辅助库：[commander.js](https://github.com/tj/commander.js)
* HTML 转 Markdown：[turndown](https://github.com/mixmark-io/turndown)
* [Node.js CLI 应用程序最佳实践](https://github.com/lirantal/nodejs-cli-apps-best-practices/blob/main/README_zh-Hans.md)

## 项目结构

```sh
zentao-cli/
├── src/
│   ├── commands/           # 命令实现
│   ├── api/                # API 客户端（HTTP 请求封装、Token 管理）
│   ├── auth/               # 认证逻辑
│   ├── utils/              # 工具函数
│   ├── config/             # 配置管理
│   ├── types/              # TypeScript 类型定义
│   └── index.ts            # 入口文件
├── tests/                  # 测试
├── bin/                    # CLI 入口
├── docs/                   # 文档
├── scripts/                # 脚本
└── package.json
```

## 本地检查

首次开发时，在仓库根目录和 `site/` 下分别执行 `bun install --frozen-lockfile`。检查在本机运行，无需 GitHub Actions。

| 命令 | 使用时机 | 检查范围 |
| --- | --- | --- |
| `bun run check:quick` | 开发中 | 相对 HEAD 的增量 lint 和测试、Bun 增量类型检查 |
| `bun run check` | 功能完成、合并后 | 工作区的全量 lint、Bun 和 TypeScript 类型检查、全量测试、命令参考、构建、Node.js 入口版本 |
| `bun run check:staged` | 暂存后、提交前 | 在隔离的暂存区快照上完整执行 `check`，结果可供推送复用 |
| `bun run check:release` | 创建发布提交和标签前 | 完整执行 `check`，再验证本机独立版、npm 包清单、官网与品牌构建、WorkBuddy 本地安装和连接 |

发布检查需要 npm 和 Node.js 22。当前 Node.js 版本不匹配时，脚本会尝试用 fnm 已安装的 22 版本执行 WorkBuddy 检查。该步骤可能需要访问 npm 仓库，整个检查过程不会发布或打标签。

每个克隆只需启用一次推送检查。若已使用自定义钩子，请先整合现有钩子。

```bash
git config --local core.hooksPath .githooks
```

准备提交时，先用 `git diff --cached` 核对暂存内容，再运行 `bun run check:staged`。它每次都会重新检查暂存区对应的完整 Git 文件树，不包含未暂存的改动。直接推送到远端 `main` 也会检查实际推送的提交。

两种检查都将文件树导出到临时目录，按两个锁文件安装依赖，并用 6 个进程跑全量测试。首次运行可从工作区的 `.cache/test-timings.json` 读取耗时记录，之后用上次快照的耗时安排测试顺序。

推送钩子只复用当前工作树 Git 目录下 `zentao-check.json` 记录的最近一次成功检查。文件树、Bun 和 Node.js 版本、操作系统及 CPU 架构都必须一致，有效期为检查完成后 1 小时。仅修改提交说明可以复用。记录缺失、损坏、过期或不匹配时会重新完整检查，失败则中止推送。`check`、`check:quick` 和 `check:release` 都独立执行。

单独推送其他分支或标签不会触发检查。通过 GitHub 网页合并 PR 时，先在本地验证合并结果。

## 测试

项目使用 Bun 1.5 的 [bun:test](https://bun.com/docs/test/parallel)。`bun run test` 默认由 4 个进程并行执行测试文件。每个文件使用独立的全局环境，文件内的测试仍按原顺序执行。Bun 将文件耗时保存在 `.cache/test-timings.json`，后续优先运行耗时较长的文件。

```bash
# 全量测试和覆盖率
bun run test
bun run coverage

# 资源有限时使用 2 个进程
bun run test -- --parallel=2

# 串行排查或只运行一个文件
bun test
bun test tests/module-handler.test.ts

# 只跑本地改动涉及的测试（与 HEAD 比较）
bun run test -- --changed=HEAD
```

`--changed` 适合开发时快速反馈。通过子进程启动 CLI、读取技能文件等依赖关系可能无法静态识别，功能完成后请运行 `bun run check`。

### 跨平台验收

本地检查只覆盖当前环境。发布前或修改平台相关逻辑时，在对应环境补测并记录实际使用的系统和 Node.js 版本。

- Linux 上使用最低支持版本 Node.js 18 运行 `bun run check`。
- Windows 上分别使用 Node.js 24.14.0、24.16.0 和 24.20.0 运行 `bun test tests/node-exit.test.ts`，检查登录和项目创建时的退出码、JSON 输出、凭据和 `UV_HANDLE_CLOSING` 断言。
- macOS、Linux 和 Windows 上使用 Node.js 22 运行 `bun run build:workbuddy --local`。发布检查已包含当前平台的这一步。

## 代码检查

```bash
# 检查全部代码，或只检查本地改动（与 HEAD 比较）
bun run lint
bun run lint -- --changed=HEAD

# Bun 增量类型检查和 TypeScript 复核
bun run typecheck
bun run typecheck:tsc
```

lint 发现警告也会失败。Bun 的增量类型检查缓存保存在 `.cache/`。

## 构建

独立版使用 Bun 1.5 构建。`build:sf` 默认开启 `trim` 裁剪运行时。单独构建本机目标时使用 AOT 预编译，跨平台或一次构建多个目标时统一使用 ESM 字节码，包括列表中的本机目标。npm 包仍面向 Node.js 18 及以上版本。

```bash
# 构建 npm 发布产物
bun run build

# 构建本机 AOT 独立版，输出到 release/
bun run build:sf

# 在本机验证发布用的字节码版本
bun run build:sf -- --bytecode --outfile ./release/zentao-bytecode

# 构建全部五个发布目标，等同于 bun run build:sf -- --targets=all
bun run build:sf:all

# 指定目标平台和输出目录
bun run build:sf -- --targets=linux-x64,darwin-arm64 --outdir ./artifacts

# 单目标构建时指定完整输出文件
bun run build:sf -- --targets=linux-x64 --outfile ./release/zentao

# 生成 WorkBuddy 的禅道MCP 连接器资源包
bun run build:workbuddy
```

`--aot` 只接受单个本机目标，不能和 `--bytecode` 同用。Bun 1.5 的 AOT 和 `trim` 仍属实验性功能。需要对照原始构建时，运行 `bun run scripts/build.ts --compile --minify`，可单独追加 `--trim`、`--bytecode` 或 `--aot`。构建 npm 包后，运行 `bun run scripts/verify-build-artifacts.ts` 校验 Node.js、AOT 和字节码三个版本的命令帮助与技能导出。

WorkBuddy 用户可查看[接入说明](use-zentao-in-agents.md#workbuddy)。原生凭证表单、本地预览与发布前校验见[连接器说明](../connectors/workbuddy/README.md)。

### 分析构建体积

给构建命令加上 `--analyze`，即可在终端查看体积报告。多平台构建会逐个目标输出，发布目录中不会写入分析文件。

```bash
bun run build -- --analyze
bun run build:sf -- --analyze
bun run build:sf -- --targets=linux-x64,darwin-arm64 --analyze
```

`On disk` 是 npm 入口脚本或独立版可执行文件的实际大小。报告按 Bun [metafile](https://bun.com/docs/bundler#metafile) 的 `bytesInOutput` 分别统计项目文件和打包依赖的体积，列出各自最大的五项。npm 版单独列出外部依赖。独立版的 `Bun bundle` 是编译过程中的中间产物，运行时和部分编译数据无法归到具体源码。比较体积变化时，请使用相同的目标平台和编译模式。

<!-- standalone:start -->
### 发布离线版

在 macOS 或 Linux 上准备 Git、Bun、`file`、`tar`、`gzip`、`zip` 和 `unzip`。发布时还需用 GitHub CLI 登录具有仓库发布权限的账号。将示例中的标签替换为已推送的正式版本。

```bash
# 仅构建并校验
bun run release:standalone -- v0.5.3

# 构建、校验并发布到 GitHub Releases
bun run release:standalone -- v0.5.3 --publish
```

命令核对本地和远端标签，从对应提交导出干净源码，按锁文件安装依赖。五个压缩包及 `SHA256SUMS` 输出到 `release/standalone/v0.5.3/`。逐包检查解压内容、架构和权限，并在本机平台运行版本、帮助与技能导出测试。

发布时先上传至草稿，校验所有文件后公开。中断后使用相同环境重跑可补传缺失文件。草稿文件有差异时先核对，已公开版本不会被覆盖。官网直链依赖固定文件名，发布后应核验[离线版下载入口](https://zentao-cli.catou.se/?install=standalone#start)。

<!-- standalone:end -->
## 更多技术文档

完整的用户命令参考提供 [Markdown 版本](./command-reference.md) 和 [可搜索的 HTML 版本](./command-reference.html)。HTML 是单文件页面，可直接用浏览器打开，无需启动服务。更新命令或升级 `zentao-api` 后，运行以下命令同时同步两种格式，并检查文档是否过期：

```bash
bun run scripts/generate-command-reference.ts
bun run scripts/generate-command-reference.ts --check
```

`--check` 只读取文件。任一文档缺失或过期时，脚本会以状态码 1 退出，并给出重新生成命令。每个过期文件最多展示 3 处差异，超长的 HTML 数据行只显示改动附近的文字。

用法与场景示例维护在 `docs/command-guide.md`；生成标记之后的内容来自共享命令契约与实际 Commander 命令树。HTML 页面模板位于 `scripts/command-reference.template.html`，与 Markdown 共用同一份正文。生成过程只读取离线帮助，不访问禅道服务。

* [技术方案与实现细节](./implementation.md) - 详解内部接口调用规则、验证机制与持久化配置
* [常见错误排查与参考手册](./errors.md) - 使用命令遇到错误（格式：Exxxx）时进行查阅
* [后续计划](./roadmap.md) - 待实现的功能和改进计划
