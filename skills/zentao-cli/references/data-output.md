# 数据与输出

默认 table 适合终端，markdown 适合文档，json 适合程序。JSON 成功封装为 `{ok:true,data,meta}`，失败为 stderr 上的 `{ok:false,error:{code,message,details?}}`。批量 data 含逐项 objectID、ok、data/error/skipped，meta 含成功、失败和跳过数量；部分失败退出码为 1。

table、markdown 和 json 默认按视图选择字段。列表默认 `basic`（基础字段），详情含批量详情默认 `standard`（基础和常用字段）。`--view full` 保留接口返回的所有字段，包括自定义字段。`--fields` 优先于 `--view`，支持 `assignedTo.account` 等嵌套路径。账号可分别设置 `defaultListView` 和 `defaultDetailView`。MCP 继续使用 `pick`。

JSON 不隐式修改 HTML 内容，不截断字段值。需要转换富文本时使用 `--html-to-markdown`。raw 输出原始服务端响应，忽略字段视图，不能与本地过滤、排序、字段摘取、自动分页组合。

```bash
zentao product list --page 2 --page-size 50 --format=json
zentao my tasks --all --view full --format=json
zentao bug list --product 1 --all --fields id,title,status --format=json
zentao product list --all --max-items 100 --sort id:desc --format=json
```

支持分页的操作默认只取一页。CLI 用 `--all`，MCP 用 `all: true`，取回全部页面后再过滤、搜索和排序。自动翻页时可以指定每页条数，不能指定页码。分页信息缺失、前后不一致或条数不符时会报错（`E2008`）。CLI 的 `--max-items` 只限制最终返回数量，不改变服务端原生 `limit` 的含义。

meta 的 returned 是实际返回数，fetched 是获取数，total 为服务器本地处理前总数；hasMore 表示服务器是否还有页，truncated 表示是否被 max-items 截断，processingScope 是 page 或 all。未知分页为 null，不宣称完整。空筛选结果可能仍有下一页。

filter/search/sort 都仅作用于已获取范围；复杂查询可用 jq。业务查询字段（如 browse-type、filters、order-by）由服务端处理，不能与客户端 filter 混淆。

quiet 仅压制进度，结果仍输出。诊断和错误使用 stderr。`--timeout` 限制单次 HTTP 请求，`--command-timeout` 限制整条命令，包括认证和预取，单位均为毫秒。取消不会回滚已完成写入。
