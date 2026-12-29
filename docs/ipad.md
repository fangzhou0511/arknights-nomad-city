# 游城拓荒 · iPad 端开发手册

[开发计划与逐项验收](ipad-plan.md) · [本地运行与素材准备](quickstart.md) · [贡献说明](../CONTRIBUTING.md)

**当前阶段**　已完成 IP00 分支、开发计划和开发素材交接。Mac 从 IP01 环境和基线检查开始。尚无 iPad 原生工程或安装包，未进行 iPad 测试。

## 1. 在 Mac 上开始

准备 Node.js 24.14 或更新的 24.x 和 pnpm 11.25.0。首次检出时，在新目录执行以下命令。Git 负责检出代码，macOS 在安装依赖时自动从个人 Fork 的 Release 获取素材。无需手动传输 Windows 目录或登录 GitHub。

```sh
git clone --branch feat/ipad-client --single-branch https://github.com/fangzhou0511/arknights-nomad-city.git nomad-ipad
cd nomad-ipad
pnpm install --frozen-lockfile
```

若已克隆较早的版本，先检查 `git status --short --branch`。工作区干净且处于 `feat/ipad-client` 时，运行 `git pull --ff-only origin feat/ipad-client` 并重新执行安装命令。依赖已齐全时 pnpm 可能跳过安装脚本，补跑一次 `pnpm assets:ipad:full` 即可。若有本地改动或分叉，先保留改动并核对差异。

### iPad 开发素材

[开发素材 Release](https://github.com/fangzhou0511/arknights-nomad-city/releases/tag/ipad-assets-3bbb57bf3cef) · [ZIP 下载](https://github.com/fangzhou0511/arknights-nomad-city/releases/download/ipad-assets-3bbb57bf3cef/nomad-ipad-3bbb57bf3cef.zip) · [恢复脚本](../tools/ipad-assets.mjs) · [素材来源与权利](../THIRD_PARTY_NOTICES.md)

| 项目 | 说明 |
|---|---|
| 固定版本 | `nomad-ipad-3bbb57bf3cef.zip`，108,299,090 字节。固定到此附件，以免其他 Release 更新后拉错版本。 |
| SHA-256 | `3bbb57bf3cefba85dde59fbd7f92a52c086975fcd8c62d00f09d43d315f005e9` |
| 内容 | 352 张图像（包含 85 张同人图和 V71 手册封面）、9 个操作音效、276 段中日语音、5 首背景音乐及 5 张封面。合计 647 个文件。存档与签名不在包内。 |
| 路径 | ZIP 缓存在 `.data/ipad/cache/`。校验成功后补到 `apps/web/public/` 下的 `assets/`、`audio/sfx/`、`audio/voices/` 和 `audio/music/`。不要把生成文件加入 Git。 |
| 适用范围 | 供源码构建使用。网页内「导入 ZIP」要求另一种[浏览器资源包](resource-pack.md)。勿用旧版网页 ZIP 替换开发包。 |

**从旧包升级**　旧版 637 个文件的 ZIP 不含背景音乐。已有旧目录时，保留原文件，清除指向旧包的环境变量 `unset NOMAD_IPAD_ZIP`，更新分支后运行 `pnpm assets:ipad:full`。会获取完整新 ZIP，原文件一致时只新增 10 个文件。旧版 ZIP 不能通过新版检查。

安装日志出现「iPad 素材校验通过：647 个」即恢复完成。再次执行会校验本地缓存和已装文件，只补缺失项。遇到不同内容的同名文件时，脚本在写入前停止并列出冲突。先备份并移走冲突文件，再执行 `pnpm assets:ipad:full`。缓存损坏时先将报错中的 ZIP 移出缓存目录再重试。

- Windows、CI 或禁用生命周期脚本的环境不会自动恢复。需要时手动运行 `pnpm assets:ipad:full`。在 Mac 仅安装依赖可运行 `NOMAD_SKIP_IPAD_ASSETS=1 pnpm install --frozen-lockfile`。
- 网络中断时可通过上面的链接另行下载 ZIP，在工程根目录执行 `NOMAD_IPAD_ZIP="$HOME/Downloads/nomad-ipad-3bbb57bf3cef.zip" pnpm assets:ipad:full`。指定的完整包通过校验后将自动写入新版本缓存。
- 此包按双端测试版制作。原清单中的 `nomad-founders-cover.jpg` 与 `oripathy-poster.jpg` 缺失，现有网页分别使用 V71 手册封面和角色图。缺少 `turn-guide-amiya.png` 时隐藏提示立绘，保留文字和按钮。通用 `pnpm assets:check` 仍检查原图，会报缺图。iPad 开发使用 `pnpm assets:ipad:full` 校验此包，另用 `pnpm voices:check` 核对语音。不要用替代文件冒充原图。

在已检出的仓库根目录核实工作区，先读本手册及 [16 项计划](ipad-plan.md)，从第一项尚未完成的任务开始。分支应为 `feat/ipad-client`，祖先检查应返回 0。

```sh
git status --short --branch
git log -1 --oneline
git merge-base --is-ancestor e3ea767 HEAD
sw_vers
xcodebuild -version
xcodebuild -showsdks
xcrun simctl list devices available
```

### 分支与目录

- 本分支从 [#32](https://github.com/ignorantichliebedich/arknights-nomad-city/pull/32) 的 `e3ea7674265dbe90346805e837e2d973b50a1d67`（v0.44.2）创建，含双端牌面修复 `2282818` 和回归记录 `e3ea767`。建分支时的上游目标为 `Gerd1en/dusk-0370` 的 `f2cc3ec`（v0.44.1）。此处的 origin 指向个人 Fork。
- 后续同步前先核对上游是否已合并 #32。若采用压缩合并，先比对实际差异，再在独立备份分支验证只重放 `e3ea767..feat/ipad-client` 内的提交，避免重复提交牌面修复。
- 计划在 `deploy/ipad/` 下分别建立 `native/`、`web/`、`tests/` 和构建入口。共享规则保留在 `packages/`。网页生成物放在 `.data/ipad/www/`，测试报告放在 `.data/ipad/reports/`。
- 测试采用独立的应用标识、临时房间和合成档。保持 V71、正式安装目录、个人存档和已有 PR 不变。
- 每项实施后先测试，再更新 [计划表](ipad-plan.md) 的进度及本手册中的操作、限制和验收方法。模拟器和真机结果分开填写。

## 2. 第一版的目标与取舍

首个可玩版本应能在 iPad 飞行模式下冷启动，横屏创建一局、添加人机、完成一回合，退出应用后继续同一局，并把测试档导出到「文件」。先走通这条流程，再扩展到完整工坊、跨端迁移、联机与多窗口。

采用 Swift 原生 App，使用 [WKWebView](https://developer.apple.com/documentation/webkit/wkwebview) 展示随包网页。复用 TypeScript 规则、本地房间服务和人机。Swift 负责文件选择、分享、音频与系统生命周期，局域网能力独立接入。单机不依赖电脑、常驻远程服务器或外网。

| 已有实现 | iPad 端先查什么 |
|---|---|
| [网页构建说明](android-full-web.md) · [构建脚本](../deploy/android/full/build-web.mjs) · [临时源码树](../deploy/android/full/source-tree.mjs) | 区分共享服务适配、安卓界面补丁和 Java 调用。先做最小网页入口，按需复用触屏逻辑，保留大屏布局。 |
| [网页入口](../deploy/android/full/host/page.ts) · [本地服务](../deploy/android/full/host/server-worker.ts) · [人机](../deploy/android/full/host/bot.ts) | 验证同一来源能加载首页、静态资源、服务 Worker 和人机 Worker。核对网页启动顺序与异常提示。 |
| [数据层](../deploy/android/full/host/database.ts) · [记录与迁移](../deploy/android/full/host/record.ts) · [电脑换机](windows-portable.md) | 盘点 IndexedDB、localStorage、玩家身份、草稿和战役进度。逐字段比较单局记录、整包迁移与电脑换机包。 |
| [规则与回放](card-audit.md) · [人机对照程序](../tools/compare-bots.mjs) · [工坊文档](mod-development.md) | 采用相同规则和测试样例，保留旧回放兼容路径。工坊优先共用现有编辑器和校验器。 |
| [安卓原生接口](android-full.md) · [房间通信](../deploy/android/full/host/table.ts) · [共享校验](../packages/shared/platform.ts) | 核对 nomadShell、nomadSounds、nomadWire 的调用与返回。Swift 消息按操作白名单处理，只有受信的包内页面可以调用。 |

**先验证三个可能导致返工的问题。**

1. 用同一份小样在 WKWebView 上实测 Worker、模块加载、fetch、资源路径和 IndexedDB。比较包内资源处理与仅绑定回环地址的本地服务。记录来源、端口变化和重启结果，选定能稳定续局的方案。若来源变化会使旧档不可见，先解决持久化再扩展功能。
2. 保存时等事务成功后再提示已保存。模拟写入失败、进程被回收和空间不足，确认上次成功存档仍可恢复。把可携带备份与应用容器分开验证。
3. 用同一源码、内置卡选项和素材清单生成三端测试包，比较协议、版本、同步、规则、资源和模组。严格执行 checkBuild 与 checkRoom。v0.40.0 日常版与 v0.44.2 基线按版本不一致测试，不承诺直接互联。

## 3. IP01 可直接使用的基线命令

完成第 1 节的克隆和安装后，在 Mac 上从仓库根目录逐条执行。先读取 [贡献说明](../CONTRIBUTING.md)。环境版本以 [package.json](../package.json) 为准。

```sh
git status --short --branch
node --version
pnpm --version
pnpm assets:ipad:full
pnpm voices:check
pnpm check
pnpm test
pnpm exec tsc --noEmit --project deploy/android/full/host/tsconfig.json
pnpm build
git status --short --branch
```

出现失败时记录具体步骤。最后两项构建相关检查分别覆盖现有安卓宿主类型和通用网页。IP02 起再补 iPad 专用命令、工作目录及日志。不要把通用网页、安卓构建或旧 CI 成绩当作 iPad 结果。

仓库另有两个受版本控制的音频清单。完整网页构建的资源清单有 649 项，包含 ZIP 的 647 个文件以及两个音频清单。IP02 起在正式打包前执行 `pnpm assets:ipad:full`。按 [音乐来源清单](../assets/music-manifest.json) 核对五首曲目的标识、标题、路径及 MP3 和封面的 SHA-256。缺少曲目、封面或文件不一致时停止打包，保留本地改动。生成资源摘要前核对目标端实际文件。交付时再从成品确认五首歌均可切换、暂停，封面可显示。

## 4. 测试环境与证据

| 环境 | 应验证的内容 | 留存证据 |
|---|---|---|
| Mac 或 Windows 网页环境 | 类型检查、规则、人机、网页构建、固定局、迁移样例和触屏模拟。建议覆盖 1024×768、1194×834、1366×1024、834×1194、600×800 这五种 CSS 视口。 | 命令、退出码、样例种子、每档截图、失败时控制台日志。尺寸是测试样例，设备实际尺寸待读。 |
| Mac 与模拟器 | 工程编译、WKWebView 资源加载、系统文件选择、弹窗、窗口缩放、持久化及自动化。 | Xcode 和运行时版本、构建日志、模拟器型号、截图和测试报告。 |
| M1 iPad | 飞行模式冷启动、触控、键鼠、系统音频、锁屏唤醒、进程回收、导入导出、更新保档及局域网权限。 | 实际 iPadOS 版本、构建号、屏幕尺寸、测试步骤及脱敏截图。缺少外设时注明未测。 |
| 隔离的三端环境 | 同版本、同规则和资源的测试构建。依次互换房主，检查回合、行动队列、结算、掉线恢复及不兼容提示。 | 各端提交和构建摘要、主客端角色、成功与拒绝原因、回放对照。不得借用日常 V71 存档。 |

性能先取基线，在相同房间、种子与设备上比较冷启动、首个可操作画面、人机等待、连续游玩 30 分钟后的内存和切回前台表现。记录实测数值和异常。网页与真机报告分别保存。

每项证据目录建议为 `.data/ipad/reports/IP编号/日期-环境/`。日志只记录必要信息，去掉个人路径、设备标识、令牌、房间凭证和玩家身份。测试档只用合成数据。回退时只处理本项的测试容器和生成文件，先保留失败样例和可恢复副本。

## 5. Mac 签名与真机准备

1. 使用 [Apple 兼容表](https://developer.apple.com/xcode/system-requirements) 对照 macOS、Xcode、SDK 和设备调试支持。安装目标模拟器运行时。网页基线可先独立验证，原生工程在 IP03 创建。
2. 确认实际设备配对、可用存储、屏幕布局及签名环境。仅在开发机配置签名，保持测试身份稳定并先导出可恢复备份。
3. 用独立开发用 Bundle ID 配置签名和测试容器。Apple 账号在 Mac 的 Xcode 中登录。按设备提示配对、信任及启用开发者模式。先运行最小工程，再执行 IP03。免费 Personal Team 的描述文件有效期为 7 天，到期后需要重新构建安装。更新前先验证测试备份能恢复。见 [Apple 账号说明](https://developer.apple.com/help/account/basics/about-your-developer-account)。
4. 在用户发起联机时申请必要的局域网权限，针对选择的发现协议核对 Bonjour 声明以及组播、广播所需授权。权限不可用时保留单机入口。后台只安排有时限的保存与清理，不能承诺锁屏后持续开房。参见 [局域网隐私](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) 与 [后台执行时间](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time)。

只将可重建的源码、工程配置、测试和公开说明纳入游戏分支。开发证书、签名私钥、描述文件、个人 Xcode 设置、DerivedData、归档、安装包、私人资源和真实存档均留在本机。创建工程时先检查忽略规则，打包后检查文件清单。
