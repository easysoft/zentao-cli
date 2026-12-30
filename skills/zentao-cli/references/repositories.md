# 代码库与评审

先核对站点、账号和动作帮助。`space list`、`repo list`、`repo create` 支持 22.7 / biz13.7 / max8.7 / ipd5.7 起的站点。下文其余 `space`、`repo` 和 `ppm` 动作需要 23.1 / biz14.1 / max9.1 / ipd6.1 或更新版本。示例中的 ID、账号和分支名按实际目标替换。

## 定位空间和代码库

```bash
zentao space list --fields id,name,code --format=json
zentao repo list-all --space-id 10 --all --fields id,name,spaceID,acl --format=json
zentao repo list 10 --all --fields id,name,url --format=json
zentao product repos 12 --format=json
```

`repo list-all` 查询当前账号可见的代码库，去掉 `--space-id` 可跨空间查询。需要克隆地址时用 `repo list <空间ID>`，按原样返回可用的 `url.http` 和 `url.ssh`。按产品查关联代码库用 `product repos`。同名库先核对空间和代码库 ID。

## 维护空间成员

```bash
zentao space get 10 --fields id,name,manager,member --format=json
zentao space members 10 --fields account,role,group,repo --format=json
```

只移除一个普通成员时，核对账号后用 `zentao space remove-member 10 --account dev1 --yes`。列表的 `id` 是行号。移除会同时取消此人在该空间的权限组和代码库成员关系。

**`space manage-members` 会替换一个空间的全部普通成员，未列出的普通成员将被移除。** 不能用 `--ids`。先按账号对照最新名单，保留未授权变更的成员、权限组和私有库访问权限。缺少完整权限信息时先补查。管理员由 `space update` 的 `manager` 维护，空间代号不能改。

按同一顺序构造等长的 `account`、`role`、`group`、`repo` 数组。账号非空且唯一，角色均为 `member`。每一行的组和私有库都用不重复的正整数 ID 数组，无授权时保留 `[]`。例如下列请求只保留 dev1 和 dev2 两位普通成员。仅在完整差异已获授权后执行，写完再读 `space members` 逐行核对。

```bash
zentao space manage-members 10 --data '{"account":["dev1","dev2"],"role":["member","member"],"group":[[3],[]],"repo":[[],[9]]}'
```

## 创建、导入和编辑

```bash
zentao repo create --data '{"space":10,"product":[12,13],"name":"demo_repo"}'
zentao help repo import --format=json
zentao repo update 9 --product 12 --product 13 --acl open --default-branch main --data '{"space":10,"name":"demo_repo"}'
```

- 创建时 `space` 是数字，`product` 是非空正整数数组。导入时用 `spaceID`，`product` 用字符串。`provider` 必须包含 `type`、整数 `id`、`host`、`slug`。创建、导入或编辑私有库时提交非空 `members` 账号数组。
- `repo update` 需传关联产品、访问权限和默认分支。列表可能缺少产品、成员或默认分支，先核实要保留的原值，不能猜测为 `main`。仅当服务端要求核验时，才像示例一样用 `--data` 补传原 `space` 和 `name`。MCP 用 `params.data`。不要用这两个字段迁移或重命名代码库。
- 创建或导入超时后，先查目标空间核实是否已有记录，再决定是否重试。

## 关联分支和读取提交

```bash
zentao repo create-branch 9 --branch-from main --branch-name fix/task-42 --link-object-type task --link-object-id 42
zentao repo get-commit 9 --revision abc123 --fields commit,diff --format=json
```

分支可以独立创建。关联时同时提供对象类型（`task`、`bug` 或 `story`）和 ID。返回的 `id` 是代码库 ID，核对 `branchName`。`data.diff` 是相对第一个父提交的差异，首次提交可能为空字符串。

## Webhook 与凭据

```bash
zentao repo webhooks 9 --fields id,name,status,latestStatus --format=json
zentao repo webhook-logs 9 --webhook-id 2 --fields id,createdDate,triggerType,result,respStatusCode,duration --format=json
```

`create-webhook` 和 `update-webhook` 都需要名称与回调地址。核对接收方和事件范围，HTTPS 回调显式传 `--ssl` 校验证书。默认发送所有事件，限定事件时同时传 `--trigger-event 1` 和 `--custom-event branch_created` 等事件名。编辑时位置参数是代码库 ID，`--webhook-id` 指定该库中的 Webhook。`--ids` 会在多个代码库使用同一个 Webhook ID。

`provider.token`、`provider.password` 和 Webhook 的 `key` 只由本地安全来源写入 JSON。用 `--data @-` 从管道传入，或用 `--data @文件路径` 读取受保护的文件。不要把凭据放入命令行参数、网页表单、对话或 MCP 示例。导入时在同一份 JSON 中提供完整 `provider` 对象。

## 合并请求（PR/MR）

```bash
zentao ppm list --repo-id 9 --fields id,title,sourceBranch,targetBranch,status,reviewStatus --format=json
zentao ppm list --all-repo 1 --all --fields id,repoID,title,status,reviewStatus --format=json
zentao ppm list --repo-id 9 --mode status --param closed --all --format=json
```

默认查打开的合并请求。`--all-repo 1` 扩大到所有可见代码库，`--all` 遍历选定范围的全部分页。按 ID、源分支和目标分支核实对象。创建、评审、关闭分别按用户授权执行。

```bash
zentao ppm create --repo-id 9 --source-branch fix/task-42 --target-branch main --title '修复任务 42' --reviewer alice
zentao ppm review 17 --decision rejected --opinion '请补充回归测试'
```

`ppm update` 只支持标题和描述，编辑时须传标题。当前账号须为评审人，通过用 `approved`，拒绝用 `rejected` 并填写意见。审批流要求指定下一审批人时再传 `--set-reviewer alice,bob`。

评审后用 `ppm list` 回查 `reviewStatus` 和 `status`。评审通过不代表已合并。关闭用 `zentao ppm close 17`，回查用 `--mode status --param closed`。核实合并结果用 `--param merged`。当前没有 `ppm get` 或 `ppm merge`。

MCP 使用 `zentao_space`、`zentao_repo`、`zentao_ppm`，动作名保留 `manageMembers`、`listAll`、`getCommit` 等原名。字段用顶层 `pick` 指定，跨库翻页用 `{"action":"list","params":{"allRepo":1},"all":true}`。
