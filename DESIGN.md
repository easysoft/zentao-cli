---
version: alpha
colors:
  page: "#ffffff"
  ink: "#0b2a43"
  primary: "#174d70"
  page-dark: "#06111e"
  accent-dark: "#8cd4ee"
  surface: "#ffffff"
  input-border: "#88acbe"
typography:
  body:
    fontFamily: '"Manrope Variable", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
  mono:
    fontFamily: '"JetBrains Mono Variable", "SFMono-Regular", Consolas, "PingFang SC", monospace'
rounded:
  panel: "6px"
  control: "4px"
  label: "2px"
---

# CLI 浏览器登录与 MCP 接入

登录页供用户在本机登录禅道，完成后回到 CLI。MCP 接入页引导用户准备个人 Token、配置 Agent 并验证连接。两页沿用[文档站](site/DESIGN.md)的页头、标题图标和表单配色，页头只保留品牌、语言与外观设置。

## 视觉与运行时映射

- [site/src/base.css](site/src/base.css) 定义明暗配色、字号、像素切角、按钮和分段选择器。[site/src/pixels.ts](site/src/pixels.ts) 提供图标。默认品牌使用 Pixel Tao 和网站的像素字标。
- [src/web/page.ts](src/web/page.ts) 和 [src/web/page.css](src/web/page.css) 共用页头、表单和反馈样式。页面随 CLI 构建，直接内联样式和 SVG，使用本机可用的字体。
- 页头高 56px，内容最宽 1248px。表单居中单列，最宽 480px。手机输入框保留 16px 字号，窄屏将语言菜单收为图标。MCP 步骤编号在窄屏上移到文字上方，长配置在代码区内滚动。
- [登录页](src/auth/browser-page.ts) 提供简体中文、繁体中文和英文，外观默认跟随系统，也可选择浅色或深色。[MCP 接入页](src/mcp/start-page.ts) 提供中文和英文，首次默认浅色，日月按钮切换主题。两页分别保存语言和外观偏好。

## 交互与边界

两页使用原生表单，提交期间防止重复请求，失败时清空密码并就近显示反馈。MCP 页另提供密码和 Token 的显示与隐藏操作。远程页面固定禅道地址，不读取或保存服务机 Profile。临时 Token 获取由 `src/auth/token.ts` 与 CLI 共用。

| 能力 | 所有者 | 约定 | 验证 |
| --- | --- | --- | --- |
| Form | `src/auth/browser-page.ts`、`src/mcp/start-page.ts` | 原生字段与内联反馈，MCP 切换方式时取消未完成请求 | 请求测试与浏览器成功、失败流程 |
| Select/Listbox | 原生 select | 语言、登录页外观和 Agent 选择使用系统菜单 | 弹出菜单、键盘与窄屏 |
| Scrollbar | `site/src/base.css`、`src/mcp/start-page.css` | 页面与代码区保留可操作的滚动条 | 浅深主题、长内容 |
| Feedback | 两页的内联 live region | 加载、成功、失败均有文字 | 浏览器与请求测试 |
| Segmented choice | 原生 radio 与 `.method-options` | Token 获取和配置方式使用相同的方向键操作。配置方式切换保留 Token、复制授权和客户端选择 | 键盘与切换测试 |
| Locale/Theme | `src/auth/browser-page.ts`、`src/mcp/start-script.ts` | 首次按浏览器语言选择，存储不可用时仍能切换 | 语言切换、刷新、禁用存储 |

## MCP 接入

密码和 Token 默认遮蔽，只存于当前页面内存；离开页面清空。推荐不向 AI 提供真实 Token，由 Agent 告知 MCP 配置文件完整路径、Token 字段和设置方法，用户在本机填写。真实 Token 默认不出现在说明或配置中，用户主动勾选后才加入复制内容，预览仍使用占位符；选项标明风险，勾选后在旁边说明 AI 服务商处理、对话记录或日志留存及凭据泄露的风险，并与复选框建立可访问说明关联。复制操作反馈不包含秘密。通过 HTTPS 或本机回环地址填写凭据；获取 Token 只允许同源 JSON 请求，并验证页面密钥。上游错误只返回固定提示。

配置步骤顶部用“让 Agent 配置 / 手动配置”分段选择，默认让 Agent 配置。两种方式共用独立的个人 Token 区域：未填写时提供填写入口；填写后直接显示遮蔽值、显示/隐藏、复制、更换、清除和附带 Token 的勾选。更换回到第一步，返回后恢复配置方式和客户端；清除后撤销复制授权。Token 操作、接入说明复制、手动配置复制各自在操作附近反馈。无需常驻占位符说明。

接入说明默认显示前两行预览，整个预览按钮可展开，展开后可滚动阅读和手动复制全文；再次点击标题收起。中英文均保留两行显示上限，复制按钮始终复制完整说明。预览切换有明确的展开状态和区域关联，不依赖鼠标悬停。

手动配置与 Agent 协助配置共享地址与 Token 选择；各客户端的格式、入口和官方文档在 `mcpStartGuides` 中维护。第三步固定验证提问为“请通过 zentao-mcp MCP 查询我有权访问的产品列表，只显示 ID 和名称。”，用户在 Agent 中检查结果。获取 Token、复制配置、跳到验证步骤均不代表 Agent 已连接成功。

## 发行品牌

自定义发行构建使用同一 CliBrandConfig 替换名称、官网和 LOGO，布局、颜色、字体、响应式和凭证处理保持一致。品牌 SVG 由构建读取并内联，页面运行时不读取品牌文件。未指定品牌继续使用原 Pixel Tao 标识。
