# 游城拓荒 · iPad 试玩版

iPad 使用三栏棋桌，支持离线人机、存档导出与局域网联机。与 [iPhone 版](iphone.md) 共用 WKWebView、离线服务和构建脚本。两端使用独立的应用容器。请仅在可信 Wi-Fi 内联机，房主保持前台。

## 在 Mac 上运行

使用 Node 24.14 或更新的 24.x、pnpm 11.25.0 和 Xcode。首次构建需要自行准备有权使用的本地开发素材包。依赖安装不会下载游戏素材。

```sh
pnpm install --frozen-lockfile
NOMAD_IPAD_ZIP="/path/to/nomad-ipad-3bbb57bf3cef.zip" pnpm assets:ipad:full
pnpm build:ipad
open deploy/ipad/native/NomadPad.xcodeproj
```

选择 NomadPad 和 iPad 模拟器，按 ⌘R。网页输出在 `.data/ipad/www`。修改网页、规则或素材后重新构建。真机需要在 Xcode 中选择自己的签名团队。

## 素材校验

[恢复脚本](../tools/ipad-assets.mjs) 校验压缩包、文件路径、音乐和封面，只补齐缺失文件。已有文件内容不一致时停止。首次成功后可复用本地缓存。详见[素材来源与权利](../THIRD_PARTY_NOTICES.md)。

| 项目 | 说明 |
|---|---|
| 固定版本 | `nomad-ipad-3bbb57bf3cef.zip`，108,299,090 字节。固定到此附件，以免其他 Release 更新后拉错版本。 |
| SHA-256 | `3bbb57bf3cefba85dde59fbd7f92a52c086975fcd8c62d00f09d43d315f005e9` |
| 内容 | 352 张图像（包含 85 张同人图和 V71 手册封面）、9 个操作音效、276 段中日语音、5 首背景音乐及 5 张封面。合计 647 个文件。存档与签名不在包内。 |
| 路径 | ZIP 缓存在 `.data/ipad/cache/`。校验成功后补到 `apps/web/public/` 下的 `assets/`、`audio/sfx/`、`audio/voices/` 和 `audio/music/`。不要把生成文件加入 Git。 |
| 适用范围 | 供源码构建使用。网页内「导入 ZIP」要求另一种[浏览器资源包](resource-pack.md)。勿用旧版网页 ZIP 替换开发包。 |

## 待修问题 · 2026-12-30 代码审查

以下问题在 `ebfd249`（v0.46.0）上逐条核对过源码，尚未在 iPad 上复现。同样的代码在 #32 所在的 `fix/v71-desktop-mobile-cards` 分支已修好，对应提交是 `23c6452` 和 `beb4dc1`。

**先确认这两个提交是否已推送。** 能拉到时直接取用，不要手工重写，以免以后合并 #32 时冲突。在 `ebfd249` 上试过，两个提交依次取用没有冲突，合入后的测试还没有跑。

```sh
git fetch origin fix/v71-desktop-mobile-cards
git cherry-pick -x 23c6452 beb4dc1
pnpm install --frozen-lockfile
```

拉不到时按下表修改。远端名不是 `origin` 时，换成自己 Fork 的远端名。

| 编号 | 问题与影响 | 位置 | 修法 | 完成条件 |
|---|---|---|---|---|
| R1 · 高 | 自制卡公式反复翻倍列表或文字时，计算量很小，内存却按指数增长。一个卡包就能让网页进程退出。 | `packages/rules/src/mods/formula.ts`、`library.ts`、`blocks.ts` | 一组最多 600 项，一段文字最多 2,000 字，嵌套内容总量最多 50,000。列表、记录、函数结果和加法都要检查，并把大小计入 `fuel`。 | 翻倍 36 次的公式报「太多」或「太长」，内存不明显上涨。600 项以内的列表照常使用。 |
| R2 · 高 | 导入的对局里，未认领席位的 `tokenHash` 是空串。带旧凭证重新加入时，`timingSafeEqual` 因长度不同抛错，返回 400，看不到可认领的席位。 | `apps/server/src/server.ts` 的 `validToken` | 比较前先判断 `stored.length !== 64`，成立就返回 `false`。 | 旧凭证加入返回 409 和可认领席位。「我的对局」仍能列出有效席位。 |
| R3 · 高 | 人机给出的行动被规则拒绝后，按原局面反复重算，对局停住。 | `apps/server/src/server.ts` 的 `acceptBotPlan`、`scheduleBot`，以及 `deploy/android/full/relief-plugin.mjs` 的对应插入点 | 改走第一个能执行的合法行动，不保存被拒计划的人机记忆。都走不了时记录错误并停下，局面变化后再试。 | 不合法计划和空计划都能继续。全部被拒时只请求一次人机。代打仍显示实际执行的行动。 |
| R4 · 高 | 刚导入、还没打开的对局不在 `rooms` 里。此时删掉另一局，会把它要用的旧卡包一起清掉，之后自制卡无法加载。 | `deploy/android/full/host/database.ts` 的 `roomAdded`、`tidyPacks`，以及 `record.ts` 的 `importRecord` | 导入后读入正文，读完之前不清理。导入前用 `/api/packs/check` 给已有卡包续期。 | 导入后不打开，删除另一局，卡包仍在。用到它的对局都删掉后，卡包才清理。 |
| R5 · 中 | 房间聊天只增不减，服务重启才释放。App 里房间少，影响有限。 | `apps/server/src/server.ts` 的 `publishChat` | 只留最近说过话的 500 个房间，跳过有人连接的房间。 | 超出上限时先清最久没人说话的空房间。 |
| R6 · 中 | `ws` 锁定在 8.22.0，有内存耗尽漏洞。影响电脑和服务器，App 使用自带的替代实现。 | `package.json`、`pnpm-lock.yaml` | 升到 8.23.4，只改相关的锁定行。 | `pnpm audit --prod` 无已知漏洞。 |
| R7 · 低 | 共用的开房代码只按文字前缀核对房间路径，安卓可用 `..` 绕过。iPad 的 `HostProtocol.swift` 已用严格格式挡住，这里是第二道检查。 | `deploy/android/full/host/table.ts` 的 `answer` | 新增 `guest-path.ts`，规范化后与原路径不同就拒绝。 | 带 `..`、`%2e%2e`、反斜杠或双斜杠的地址都得到 404。 |

R1～R7 都在共用代码里，修完后除 iPad 回归外，还要跑下面的测试。前四个新测试文件随两个提交带入，手工修改时需自行补写。

```sh
pnpm exec vitest run tests/pack-limits.test.ts tests/guest-path.test.ts tests/bot-refused.test.ts tests/phone-packs.test.ts tests/server.test.ts
pnpm check
pnpm test
node deploy/android/full/tests/services.mjs
```

R4 请在模拟器再走一遍：导入带自制卡的对局，先不打开，删除另一局，然后打开导入的对局，核对卡图和技能。修好一项就在此处标明提交和测试结果。

## 回归

> **自动化测试前先检查 Chrome 启动权限**
>
> `pnpm test:ipad`、`pnpm verify:ipad` 和 `verify.sh` 的网页及完整回归会启动 Chrome。在 macOS 受限沙箱中用 Playwright 启动 Chrome 时，图形服务访问可能被拒绝，导致浏览器启动即闪退。即便使用无头模式，也应在首次启动前为该测试命令申请沙箱外执行权限，获批后再运行。不要先在沙箱内试跑或反复重试。
>
> 使用 Playwright 默认的独立临时浏览器配置，测试结束后关闭浏览器。不要复用日常 Chrome 用户目录或关闭系统安全保护。若未获批，跳过浏览器测试并注明未验证项，继续执行不依赖 Chrome 的检查。

- `bash deploy/ipad/verify.sh --web` 检查素材、类型、构建产物和 Chrome 离线启动。
- `pnpm verify:ipad` 追加模拟器检查。用 `IPAD_SIMULATOR` 指定专用测试模拟器，避免测试影响日常存档。
- `bash deploy/ipad/verify.sh --full` 扩展到棋桌交互、存档迁移、工坊、局域网及原生测试。需要 Xcode 和 Chrome。

真机性能、跨设备互联、系统分享与覆盖安装仍需单独验证。
