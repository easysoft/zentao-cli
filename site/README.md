# ZenTao CLI 官网

首页用模拟对话演示如何让 Agent 查询禅道任务、Bug 和需求。访客可以接入自己的客户端、单独安装 CLI、查找命令和参数，或进入站内文档。

采用独立的 Vite + TypeScript 静态网站，使用 Bun 安装依赖和运行工具。网站配置和依赖均位于 `site/`，与项目根目录的 CLI 构建分开。

## 开发

```bash
cd site
bun install
bun run dev
```

开发服务器仅监听本机地址，默认访问 `http://127.0.0.1:5173`。页面中的命令和输出为演示数据，不会连接禅道实例或执行真实请求。

## 构建与预览

```bash
cd site
bun run build
bun run preview
```

构建会先进行 TypeScript 检查，再生成 `site/dist/`。Agent 接入指南在构建时写入 HTML，无需浏览器请求数据或运行服务端渲染。预览服务器默认地址为 `http://127.0.0.1:4173`。开发、构建和预览中的 Vite 均显式使用 Bun 运行。

## Agent 接入指南

当前支持 13 个客户端。

- Claude Code、Cursor、Codex、VS Code Copilot、OpenCode、Gemini CLI、Antigravity：优先展示 Skill 安装方法，可以切换到本地 MCP。
- WorkBuddy 默认展示「禅道MCP」连接器的表单登录步骤，无需安装 CLI。也可切换到自定义连接器，复用本机的 CLI 登录。详见 [WorkBuddy 接入说明](../docs/use-zentao-in-agents.md#workbuddy)。
- Claude Desktop、Cherry Studio、Windsurf / Cascade、Cline、TRAE：直接显示 MCP 方法。

本地接入先在运行 Agent 的电脑上全局安装 ZenTao CLI，或将离线版所在目录加入 `PATH`。登录禅道后用 `zentao product list` 验证连接。本地 MCP 通过 `zentao mcp` 复用本机登录，切换账号后应重连服务。操作权限来自禅道账号。公司已部署远程 MCP 服务的用户可以从指南标题旁的链接直接打开用户接入文档。

管理员在首页「部署 MCP」中安装服务端 CLI、启动并检查服务，再通过 HTTPS 向团队提供接入页。服务器无需登录。完整配置见[部署指南](../docs/mcp-server.md)。

[`src/agent-guides.ts`](./src/agent-guides.ts) 维护客户端名称、Skill 命令与目录、MCP 配置、验证步骤和官方文档链接。[`guide-renderer.ts`](./guide-renderer.ts) 在 Vite 开发和构建时生成桌面标签、移动选项与对应面板。个人安装与服务器部署共用安装命令和离线下载清单，分别记录安装方式。禁用 JavaScript 时仍可阅读静态指南。

[`src/main.ts`](./src/main.ts) 负责接入方式切换和深链接。接入指南最后一步的示例提问跟随本轮查询，分享的指南链接会保留对应的提问。命令按单行复制，配置和表单字段保留缩进与换行。

| 地址示例 | 打开后的内容 |
| --- | --- |
| `./#agents` | 默认 Claude Code 的接入步骤 |
| `./?agent=codex&method=mcp&demo=bug#agents` | Codex 本地 MCP 和查询 Bug 的提问 |
| `./?agent=workbuddy#agents` | WorkBuddy 的「禅道MCP」连接器及账号验证 |
| `./?agent=workbuddy&method=mcp#agents` | WorkBuddy 自定义连接器的本地 MCP 配置 |
| `./?install=npx#start` | 在终端用 npx 试用 CLI |
| `./?install=standalone#start` | 按系统和架构下载离线版及 SHA256 校验文件 |
| `./#deploy` | 管理员部署 MCP Server 的快捷指南 |
| `./?deploy=standalone#deploy` | 下载服务器离线版并查看启动与健康检查命令 |
| `./#features` | CLI 输出示例和常用模块 |
| `./docs/command-explorer.html#action-my-tasks` | 直接查看我的任务命令及参数 |

## 站内文档

主导航中“文档”打开 `docs/index.html`，“命令查询”打开 `docs/command-explorer.html`。文档首页按接入、终端和部署给出入口。项目概览为 `docs/overview.html`，英文概览为 `docs/overview.en.html`，更新日志为 `docs/changelog.html`。其他 Markdown 文档保持源文件名并改用 `.html` 后缀。

- `docs-generator.ts` 直接读取根目录 `README.md`、`README.en.md`、`CHANGES.md` 和 `docs/` 内全部 Markdown，在开发与生产构建时生成页面。正文只在原 Markdown 中维护，新增 `docs/*.md` 会自动加入目录。
- `docs-template.html` 定义阅读布局和三类页面共用的页头，`src/docs.css` 与 `src/docs.ts` 提供文档目录、页内目录和代码复制。首页、文档和命令查询共用 `src/theme.ts` 的主题按钮和 `src/palette.ts` 的搜索面板。图标、移动导航和复制反馈在 `src/ui.ts`，首页交互由 `src/main.ts` 处理。
- 文档相对链接及本仓库 GitHub 文档链接映射为站内页面，保留原有章节锚点、表格、折叠内容和代码原文。GitHub 仓库、Issue、Release 与外部项目文档仍保留外链。
- 搜索入口在页头，`⌘K`（Windows 和 Linux 为 `Ctrl K`）在任意页面打开，首页和文档还可以按 `/`。命令查询的 `/` 留给左侧列表的筛选框。首次打开时才加载 `docs/search-index.json`。
- 索引按章节建立，分为命令、指南、错误码、开发与版本四组。命令标题直接打开命令查询，每个错误码单独成条，更新日志每个版本一条。`src/search.ts` 负责分词、同义词和排序，日常说法（新建、提、改）与命令名称互相匹配，新增说法时补充其中的 `concepts`。没有完全匹配的内容时列出包含部分关键词的结果。搜索客户端名称会显示接入指南，加入 MCP 关键词可直达对应配置。
- `docs/errors.md` 表格中的错误码在生成时获得固定锚点，例如 `docs/errors.html#e1006`。
- 构建同时输出 `llms.txt` 和各页对应的 Markdown。文档页可以复制本页 Markdown，首页除外。
- `command-explorer.ts` 从 `docs/command-reference.html` 适配站内命令查询。页头换成站内共用的页头，打开后先列出常用命令。业务操作带上动作契约，`scripts/command-composer.js` 据此拼出命令行、MCP 调用和对 Agent 说的话。完整命令帮助仍可展开。原始 Markdown 生成的 `docs/command-reference.md` 保留参数表，供打印和离线查阅。
- Markdown 解析与 HTML 清理仅在开发服务器和构建时运行，不进入浏览器脚本。输出的所有文档页可在普通静态服务器直接打开、刷新和分享，无需 SPA 回退配置。

从仓库根目录运行 `bun test tests/site.test.ts tests/command-composer.test.ts tests/skill-contract.test.ts` 检查选项和面板、复制目标、命令拼装、参数帮助，以及搜索的排序、分组和结果链接。用 `bun run build:site` 构建网站，`bun run scripts/verify-site-build.ts` 检查自定义品牌构建。页面验收步骤见 [DESIGN.md](./DESIGN.md#验收)。

## 部署

将 `site/dist/` 中的全部内容部署到静态托管服务。默认使用相对资源路径，支持部署在站点根目录或子目录。若托管服务要求固定路径，可在构建时指定：

```bash
BASE_PATH=/zentao-cli/ bun run build
```

[官网](https://zentao-cli.catou.se/)由 Cloudflare Pages 部署。离线版由上游仓库的 GitHub Releases 托管，首页在构建时使用 [共享文件名](../scripts/standalone-assets.ts) 生成最新正式版直链。发布步骤见[开发指引](../docs/development.md#发布离线版)。自定义品牌构建省略离线版入口。

## 品牌与资源

`public/brand/` 保存现有的 Pixel Tao SVG 和 512 PNG。`favicon.png` 使用原始 flat 32 PNG。字体通过 Fontsource 随站点构建。默认品牌的字标由 `src/pixel-wordmark.svg` 蒙版绘制，链接保留文字名称。界面使用 Phosphor Icons 和基于 `src/pixels.ts` 的像素图标。

首页天空与对话区共用同一行网格，上沿延伸到导航背后。`src/sky.css` 用 `src/sky/` 中的像素 SVG 绘制昼夜天空。首屏移出视口后暂停动画，开启系统的减少动态效果后使用静态画面。

首页按主题加载 `src/lake.webp` 或 `src/lake-night.webp`。湖景、施工图层和动画共用 1440 × 266 的像素网格，画面宽 1440 像素时每格占 1 个 CSS 像素。交互和 SVG 路径沿用 720 × 133 的场景坐标，`src/lake-effects.ts` 中的 `lakeDensity` 将每个坐标单位换算为 2 格。`src/styles.css` 中的 `--scene-pixel` 控制天空景物和帆船的缩放。

随机出现的热气球、燕子风筝、鲸鱼飞艇、滑翔伞和飞碟与湖景共用像素网格。`src/sky/` 下的 WebP 上半幅是日景，下半幅是夜景。`index.html` 中每个角色的 SVG 使用单帧的像素尺寸定位特效，`src/sky-visitors.css` 按 `data-sky` 切换画面。

宽屏上中央画面保持 1440 像素宽，两侧按主题加载 3840 × 266 的 `src/lake-banks.webp` 或 `src/lake-banks-night.webp`。每张图的左端接右岸，右端接左岸。两端各有 24 列像素与中央画面重合。

左岸风机的轮毂位于场景坐标 (68, 30)，塔底落在原图第 132 行的树丛里。`src/turbine.webp` 纵向排列 120 帧 120 × 120 的叶片，每帧转动 1°。三片叶片每转 120° 重复一次。`src/lake.css` 控制匀速旋转，点击时 `src/lake.ts` 沿用湖面的动画循环叠加转角。

首页的「小镇任务」由 `src/task-demo.ts` 和 `src/chat.css` 控制。首次进入时对话区处于 `inert` 状态。帆船与对话入口共用一个定位容器，点击「开始对话」气泡展开对话，点击船身加速。展开后，像素小手移到「发送」按钮旁。首次倒计时 5 秒后自动发送，提前点击或移开焦点会取消倒计时。后续请求和重新体验都需手动发送。

Agent 回复结束后才出现下一条请求。七轮请求依次查询待办、查找需求、联动风车与帆船、搭建展馆、点亮两岸、处理 Bug、验收任务。气泡按调用顺序显示本轮查询命令，支持复制和查看参数，命令前缀跟随安装方式与品牌。「重新体验」和「关闭」都会中止演示并恢复湖景。「重新体验」保持对话展开，「关闭」则收起对话，恢复船上的气泡。再次打开时重新倒计时。所有查询、修复和验收都在页面内模拟。

首次发送小镇请求时，`src/lake.css` 才加载草地、山坡和展馆图层。每张图上半幅是白天，下半幅是夜晚，每幅 1440 × 266。变化区域向外多留 6 格，避免缩放时露出原建筑的轮廓。`src/shore.ts` 按对话进度显示建筑并启用对应的景物按钮。剧情的昼夜变化只影响首屏，保留网站原有主题设置。

`src/sailboat.webp` 的帆船占 80 × 72 格，船尾的 `src/sailor.svg` 占 30 × 32 格。人物敲键盘和验收时的屏幕光由内联 SVG 绘制。转向时 `src/lake.css` 翻转整艘船，保持帆上的品牌标志正向，`src/lake.ts` 同步翻转倒影。风从左岸移向船帆，到达后帆船向右加速。水面波纹和船尾波纹独立触发，只重绘湖面底部的 42 行像素。宽屏下画布从中央的 1440 像素向两侧等量扩展。湖景移出视口或标签页隐藏时暂停运动。

`src/lake-effects.ts` 沿用湖面的动画循环。展馆施工和烟花共用一张按需创建的 1440 × 266 画布，湖景可见面积达到 70% 时播放，结束后释放。施工区域来自 `#east-halls` 的三条 SVG 路径，顺序与施工时间表对应。

`src/shore.ts` 等待湖岸素材就绪后，用同一时间轴控制天空、湖岸、日月和窗灯。中途切换时反向播放。`data-shore` 标记目标景色，`data-sky` 在过渡中段切换首屏文字和导航的配色。`.panorama-mask` 覆盖中央湖景和两侧延伸的湖岸，天空在其下延伸 4 像素，避免不同缩放比例下露出底图。太阳的遮罩在 `src/sky.css` 中，轮廓与远山对齐。

`src/shore.ts` 以场景坐标定位住宅，按原图分辨率提取三处窗灯和倒影，按需生成熄灯和亮灯预览图层。熄灯图层保留窗框，避免缩放时漏光。日间点住宅触发飞鸟，夜间切换对应的窗灯。预览两岸灯光时保留各户开关状态。双塔外环沿 `index.html` 中的 `tower-orbit` 路径反光，`orbit-visible` 遮挡塔身背后的部分。更换湖景素材时需同步校准这些坐标，并检查日夜交界处的天空颜色。

Agent 客户端 LOGO 使用 [lobe-icons](https://github.com/lobehub/lobe-icons) 的单色 SVG，按需保存在 `public/brand/agents/`。`src/agent-guides.ts` 的 `icon` 指定文件名，指南渲染器在构建时内联到选择项和标题中，以继承浅深主题颜色；页面不需要额外下载图标库或访问 CDN。版本、来源和 MIT 许可证见 `public/licenses/`。

Manrope 与 JetBrains Mono 使用 SIL Open Font License 1.1，Phosphor Icons 使用 MIT 许可证。原始许可证从对应已安装包的 `LICENSE` 文件完整复制到 [`public/licenses/`](./public/licenses/)，来源、版权与版本见 [`THIRD-PARTY-NOTICES.txt`](./public/licenses/THIRD-PARTY-NOTICES.txt)。Vite 会将这些文件一并输出到 `dist/licenses/`，部署时保留该目录。

## 维护

- 首页结构和演示内容在 `index.html`，Agent 指南数据在 `src/agent-guides.ts`，交互在 `src/main.ts`。视觉方向见 [`DESIGN.md`](./DESIGN.md)。`src/base.css` 定义与 CLI 登录和 MCP 接入页共用的变量和控件，网站专用样式在 `src/styles.css`。
- 修改接入方法时，核对指南 `docs` 中对应客户端的官方文档，以及项目 [`skill install / export`](../src/commands/add-skill.ts)、[`add-mcp`](../src/commands/add-mcp.ts) 命令的实际行为。注意个人与项目目录、客户端配置格式和重启或刷新步骤的差异；保留可追溯的官方来源链接，不将静态构建通过等同于客户端接入已实测。
- 模块数和操作数由命令参考自动生成。更新示例时用实际 CLI 验证，保留演示数据标识，不引入真实账号或项目数据。
- 更新字体、图标依赖后，同步 `bun.lock`、对应许可证及第三方资源清单中的版本信息。
- 修改后运行 `bun run build`，确认 `dist/index.html` 包含全部 Agent 指南且不再包含占位符。用 `bun run preview` 检查桌面和移动布局、浅深主题、键盘切换、导航及复制反馈；确保长客户端名称和长命令不会导致页面横向溢出。
- 逐项检查 Agent 切换后的标题、命令、配置与官方链接，核对方向键、Home/End 和焦点状态。检查各客户端支持的接入方式，确认只有一种方式时隐藏选择器。复制多行 JSON 后检查换行与 JSON 可解析性，Cherry Studio 的字段文本按多行核对，示例提问及安装方式的复制文本也应与显示内容一致。
