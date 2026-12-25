# 项目开发规范

使用 Node.js 24 与 pnpm，前后端及规则包均使用 TypeScript。修改规则时同时更新证据及对应规则测试；界面修改复用原有桌游配色和素材，不在客户端推算或绕过服务端行动裁定。

每轮交付执行：

1. 完成实现，运行 `pnpm check`、受影响的规则或服务测试，以及相关浏览器检查；浏览器使用 3011 端口及隔离存档。
2. 执行 `pnpm release:prepare --note '更新说明'` 自动递增 patch。新增功能加 `--type minor`，明确的大版本调整使用 `--type major`，可重复传入 `--note`。一次交付集中整理一个版本。
3. 执行 `pnpm release:check --base origin/main`、`pnpm build`。构建将应用版本写入界面；规则版本另行维护，避免把界面更新误当存档迁移。
4. 暂存具体文件，执行 `pnpm public:audit`，提交并推送 GitHub。提交信息说明具体行为，更新记录说明玩家可见的变化，检查结果写入提交说明或 PR，详细验收流水保存在本地忽略目录。
5. 提供本地网址、版本与验收要点，等待用户试玩确认。推送源码不触发云端部署。

禁止将 `music/`、运行素材、`.env`、`.data/`、数据库、席位凭证、服务器密钥或备份加入公开提交。自有音乐导入和文件摘要见 [声音说明](docs/audio.md)。

云端上线必须在用户明确验收并授权该版本后执行，按 [发布流程](docs/release.md) 保留备份和回滚版本。GitHub Actions 只执行检查。

## 玩家来信与 DIY

首页「拓荒信箱」接受三类私下来信，每封最多 2000 字。维护者可在对应实例的 SQLite 数据库以只读模式执行以下查询，按收件时间查看内容。回执为来信编号的前八位。

```sql
SELECT created_at, upper(substr(id, 1, 8)) AS receipt, kind, message
FROM feedback ORDER BY created_at DESC, rowid DESC;
```

玩家可从 [DIY 开发指南](docs/diy.md) 获取本地规则接口与可运行的人机示例。修改或扩展模组工坊前，先看 [模组工坊开发文档](docs/mod-development.md)。

## 文档范围

公开文档保留玩家操作、规则依据、通用开发与部署方法、性能测量和素材出处。更新摘要集中在 `CHANGELOG.md`，截图放在 `docs/media/`；修改文档时同步检查相对链接。

助手指令（如 `AGENTS.md`）、机器专属运维笔记和逐次验收流水仅供本地使用，归入忽略规则；需要归档时放入 `.data/private/`。`pnpm public:audit` 检查暂存区，CI 也运行同一检查，强制暂存内部文件会被拒绝。部署包不包含助手指令或机器专属运维笔记。
