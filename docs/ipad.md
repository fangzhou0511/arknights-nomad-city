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

## 共享代码审查与回归

2026-12-30 在提交 `066ce7f` 修复 R1–R7。iPad、iPhone 和 Mac 共用规则、房间服务和离线存储。表内的 Node 依赖只用于服务端，应用内使用本地通信实现。

| 编号 | 修复 | 验证结果 |
|---|---|---|
| R1 | 限制自制卡公式的列表、文字和嵌套内容，并按结果大小扣除计算预算。 | 36 次翻倍用例提前中止，600 项列表和 2,000 字边界通过。 |
| R2 | 跳过导入后未认领席位的空凭证摘要。 | 旧凭证返回 409 并列出可认领席位，有效席位仍出现在「我的对局」。 |
| R3 | 人机计划为空或被拒时尝试可执行的合法行动，丢弃原计划记忆。全部被拒时停止在该版本重算，代打记录实际行动。 | 空计划、非法计划、全部被拒及代打服务回归通过。 |
| R4 | 导入前续期已存在的卡包，事务成功后同步把房间正文交给离线服务，历史和存档按需加载。 | iPad 模拟器中导入后未打开即删除另一局，席位、卡图和技能保留。两端网页测试还验证了最后一局删除后清理过期包。 |
| R5 | 房间聊天超过 500 份后，按最近发言顺序淘汰空房，保留在线房间。 | 活跃连接和最近发言的房间都保留，最久未发言的空房被清理。 |
| R6 | Node 服务端锁定 `ws` 8.23.4。 | 当次 `pnpm audit --prod` 未报告已知漏洞。 |
| R7 | 共享开房转发层只允许当前房间的规范路径，保留原生层检查。 | 拒绝点段、编码点段、反斜杠和重复斜杠，正常房间路由通过。 |

全量 `pnpm test` 通过 190 个测试文件、2,343 项测试。重跑针对性检查时，在仓库根目录执行以下命令。

```sh
pnpm exec vitest run tests/pack-limits.test.ts tests/guest-path.test.ts tests/bot-scheduling.test.ts tests/phone-packs.test.ts tests/server.test.ts
pnpm check
node deploy/android/full/tests/services.mjs
```

构建对应客户端后，在 macOS 受限环境中先为 Chrome 申请沙箱外执行权限，使用独立临时配置运行 `node deploy/ipad/tests/import-packs.mjs`。验证 iPhone 或 Mac 时，在命令前分别加 `NOMAD_TEST_CLIENT=iphone` 或 `NOMAD_TEST_CLIENT=mac`。测试只调整临时测试环境里离线服务的时钟，用于模拟卡包过期。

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
