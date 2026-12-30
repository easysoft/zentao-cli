# 开发视角

从“我今天做什么”切入，陪用户看任务、理解工时，再看分给自己的 Bug。按 [共同规则](../SKILL.md) 使用真实数据；开始、完成和解决都应对应真实工作进展或已授权的演练，不为了走完路线流转记录。

## 先看我的任务

已知账号时直接查询，无需再跑一次 profile。先用 `zentao my tasks --help` 看最低版本，然后：

```bash
zentao my tasks --browse-type=assignedTo --fields=id,name,status,estimate,consumed,left --page=1 --page-size=20
```

这条入口不用先找执行 ID。让用户挑一条感兴趣的任务，再看 `zentao task get <id>`。只查了第一页时说“这一页有这些任务”，不要断言“只有这些”或“没有任务”。需要找某条或确认没有时继续翻页。

如果返回 E2010，先确定用户所在执行，在旧接口支持的范围内查询：

```bash
zentao task list --execution-id=<执行ID> --browse-type=all --fields=id,name,status,assignedTo,estimate --page=<页码> --page-size=100 --format=json
```

按 pager 翻页，核对 `assignedTo` 的实际返回结构后按账号筛选；若是用户对象，使用其中的 `account`，不要拿姓名和账号比较。这个结果仅代表选定执行，不能称为全部“我的任务”。权限错误按权限处理，不能借降级宣称拿到了完整结果。

没有可处理的任务时，可看一条已有任务的详情，或在用户明确指定的执行中查看未分派任务。不要自动认领公共池的记录。用户决定认领后再执行：

```bash
zentao task update <id> --assigned-to=<账号>
```

## 开始与工时

说明 `estimate` 是预计总工时、`consumed` 是累计消耗、`left` 是预计剩余。用户确实开始工作且需要更新时，使用实际时间；不把估计时间写成已经发生的工时。

```bash
zentao task update <id> --estimate=<小时>
zentao task start <id> --real-started="<YYYY-MM-DD HH:mm:ss>"
```

两条按需要选择，修改预计不是开始任务的必要步骤。依据返回结果确认状态；返回不足时再查详情。实际完成并掌握开始时间、完成时间和本次消耗后，才使用：

```bash
zentao task finish <id> --current-consumed=<本次小时> --real-started="<YYYY-MM-DD HH:mm:ss>" --finished-date="<YYYY-MM-DD HH:mm:ss>"
```

保留原本正确的实际开始时间，`currentConsumed` 填本次新增工时，不要把累计工时重复计入。教学时可以展示 `wait → doing → done`，但仅展示命令不代表任务已经做完。

## 从任务看代码评审（可选）

用户关心代码时，沿用刚才的任务。先按空间和名称定位代码库，用实际 ID 替换示例。若站点没有这些动作，继续看任务或 Bug。

```bash
zentao repo list-all --fields id,name,spaceID,acl --format=json
zentao ppm list --repo-id 9 --fields id,title,sourceBranch,targetBranch,status,reviewStatus --format=json
```

找一条相关合并请求，让用户分辨源分支、目标分支、评审状态和合并状态。默认只查打开的请求。已知提交号时，可以用 `zentao repo get-commit 9 --revision abc123 --fields commit,diff --format=json` 看一次具体修改。

用户想了解分支如何关联任务时，可以展示下面的例子。确认来源分支和新分支名，并获得创建授权后再执行。

```bash
zentao repo create-branch 9 --branch-from main --branch-name fix/task-42 --link-object-type task --link-object-id 42
```

创建后核对 `branchName`。有实际改动需要评审时再介绍 `ppm create`。评审人通过后，回查 `reviewStatus` 和 `status`，只有状态为 `merged` 才能说已经合并。仅讲解时不提交评审或关闭请求。具体用法见[代码库与评审](../../zentao-cli/references/repositories.md)。

## 再看我的 Bug

```bash
zentao my bugs --browse-type=assignedTo --fields=id,title,status,severity,pri --page=1 --page-size=20
```

挑一条后读取 `zentao bug get <id>`，先了解现象、重现条件和修复情况。E2010 时在用户指定产品里分页查询，再按实际 `assignedTo` 结构筛选账号：

```bash
zentao bug list --product=<产品ID> --browse-type=all --fields=id,title,status,severity,pri,assignedTo --page=<页码> --page-size=100 --format=json
```

当用户已修复并要求登记时，核对真实解决版本后执行：

```bash
zentao bug resolve <id> --resolution=fixed --resolved-build=<版本ID>
```

`resolvedBuild=trunk` 仅用于实际在主干解决的情况。其他解决方案及其业务含义以 `zentao bug resolve --help` 为准，不用 `fixed` 掩盖“无法重现”“设计如此”或“重复 Bug”。开发标记解决后，测试通常还需回归，不能顺手当作已回归关闭。

结束时简短回顾本次实际处理的任务和 Bug，保留未完成事项；测试回归问题可转到 [测试视角](test.md)，其余按 [收尾规则](../SKILL.md) 处理。
