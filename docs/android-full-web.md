# Android V71 增强版的网页构建与回归

从仓库根目录运行下列命令。只构建网页和跑浏览器测试时不需要 Android SDK、已安装的游戏或 Windows 运行包。APK 构建、签名、权限、设备安装和局域网回归见[增强版](android-full.md)。

## 准备和构建

准备 Git、Node.js 24.14 或更新的 24.x 和项目指定的 pnpm。按[本地运行与开发](quickstart.md)准备有权使用的本地素材，确认 `apps/web/public/` 下有 `assets`、`audio/sfx`、`audio/music.json` 和 `audio/voices.json`。音乐和语音列表只显示实际打入预览包的条目。

```sh
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit --project deploy/android/full/host/tsconfig.json
pnpm build:android:full
```

`pnpm build:android:full` 运行 `node deploy/android/full/build-web.mjs`。每次构建会重新生成 `.data/android/full-www`，请在测试或打包结束后再构建下一版。输出仅供本地使用，勿把素材、测试截图、存档或构建目录加入提交。

1. `source-tree.mjs` 将当前工作树中的游戏源码和本地素材复制到 `.data/android/full-src-*`。尚未提交的修改也会进入副本。脚本在副本中执行 `git apply`，退出时清理本次临时目录。手机独立组件放在 overlay/，共享前端的增量改动按源文件放在 patches/，phone.patch 只保留本机服务端及通信适配。专用组件不能覆盖共享文件，构建时检查首页与创房样式保持一致。请勿在仓库根目录手动应用补丁。
2. 应用补丁前，脚本从 `packages/rules/src`、`packages/shared` 和 `apps/server/src` 的 TypeScript 文件计算联机规则摘要。核对不同客户端时比较构建日志中的 `rules`。同一版本号下也可能有不同规则。
3. 手机补丁修改副本的界面和服务端。`source-plugin.mjs` 给本机服务的抉择补充来源，`relief-plugin.mjs` 接入离线托管。若补丁冲突或适配位置改变，先对照当前引擎和服务器源码调整对应文件，再重新构建。
4. `index.html` 在游戏入口前加载 `local/page.js`，本机服务与人机分别运行在 `local/server.js` 和 `local/bot.js` 的 Worker 内。浏览器来宾通过 `guest.html` 加载 `local/guest.js`，请求由房主处理。两种入口共用 `local/local.css`。

要在浏览器手动查看，可运行 `node deploy/android/full/serve.mjs .data/android/full-www 3020`，打开 <http://127.0.0.1:3020/>，结束后按 Ctrl+C。该服务仅监听回环地址。下面的自动测试会自行启动所需服务。

未提供本地曲目时，成品 `audio/music.json` 应为 `{"tracks":[]}`。点首页「设置 → 唱片机」，应显示“暂无曲目”，背景音乐开关不可用，浏览器网络面板中没有对 `/audio/music/` 下文件的请求。操作音效和角色语音可在各自的选项卡里检查。

## 电脑上复测

安装 Playwright Chromium（`pnpm exec playwright install chromium`），或在 PowerShell 中设置 `$env:BROWSER_CHANNEL = "msedge"` 使用已安装的 Edge。`interaction.mjs` 还需要 JDK 17 或更新版本，设置 `JAVA_HOME` 或将 `java` 和 `javac` 加入 PATH。

```sh
node deploy/android/full/tests/services.mjs
node deploy/android/full/tests/host.mjs
node deploy/android/full/tests/regress.mjs .data/android/full-www .data/android/screens 0
node deploy/android/full/tests/interaction.mjs .data/android/interaction
node deploy/android/full/tests/V70工坊.mjs .data/android/workshop deploy/android/full/tests/V69-draft.json .data/android/full-www 640
node deploy/android/full/tests/campaign.mjs .data/android/campaign
```

| 脚本              | 检查范围与结果                                                                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `services.mjs`    | 在单独源码副本上使用内存数据库，检查房间权限、入座、托管、存档、建议及席位转移。日志中故意触发的“模拟写入失败”应紧跟“写入失败保留旧档”。                                                                                            |
| `host.mjs`        | 用独立浏览器上下文模拟应用的 HTTPS 域名、文件和联机接口。检查没有 `Request.body` 时的 JSON 请求、工坊依赖校验、人机、冷启动续局和备份。注入同步写入异常、异步事务中止及存储不可用，验证失败时不发成功回执、关闭分享、重载保留旧档。 |
| `regress.mjs`     | 检查旧 WebView 样式兼容性，模拟 915×412、800×360、740×360、640×360 横屏触控。915 与 740 分别预留 48 和 36 像素左侧安全区。末尾的 `0` 表示自动分配端口。查看输出目录的 `report.json` 和截图。                                        |
| `interaction.mjs` | 顺序运行迁移、客人和分享用例。通过 JVM 上的 `Table.java` 和临时浏览器验证入座转移、旧凭证失效、分类备份、失败项重试和更新前保护副本。截图分目录保存，文件分享接口由测试替代。                                                       |
| `V70工坊.mjs`     | 在 640×360 触屏视口从玩法向导建作品、改名、查看目录、删除并从回收站恢复。导入随库的 V69 测试草稿，检查 3 份历史及试玩中的“金券 +3”。第三个参数指定网页目录，第四个参数可更换宽度。                                                  |
| `campaign.mjs`    | 在 640×360 和 915×412 下导入测试战役、建档、核对章节解锁、开局保存、返回档案、重进续局，并保存截图。                                                                                                                                |

探索事件回归使用「外露矿床」固定局面。四个视口都要显示两个选项，分页区域高度必须大于零。模拟触屏选择第一项并确认后，弹窗应关闭，测试存档中应增加 4 源岩。在 WebView 101 设备上另开一局探索，确认牌面和结果选项可见，点选并确认后核对资源变化。

四档脚本会在独立测试资料中构造难以随机遇到的局面，用于检查显示与点选。排查单个宽度时可设置 `VIEWS=640`，只查大图、抽屉、地图按钮和企业家抉择时可设置 `ONLY=layers`。完整回归前清除这两个环境变量，检查报告中包含四个视口，且 `failed` 为 0。

“备份与换机”覆盖可选的单机记录、工坊卡包和草稿、开局方案、常用房主与偏好等。工坊草稿的版本历史和战役进度不在此备份范围内。请单独导出需要保留的创作内容，并在更换设备前核对存档。

## 可选的 Android WebView 验证

只在独立测试设备或模拟器上使用。先打开已安装的V71 增强版调试包 `cn.nomadcity.v71preview`，结束联机并返回首页。用 `adb devices` 确认测试设备，将下方的 `SERIAL` 替换为实际序列号。若 `adb` 不在 PATH，可设置环境变量 `ADB` 指向可执行文件。以下为 PowerShell 示例。

```powershell
$env:MUMU_SERIAL = "SERIAL"
New-Item -ItemType Directory -Force .data/android/device | Out-Null
node deploy/android/full/tests/V69人机.mjs .data/android/device
node deploy/android/full/tests/V70工坊.mjs .data/android/device
```

`mumu.mjs` 仅连接指定设备上V71 增强版的 WebView，结束时移除本次端口转发。人机脚本用当前源码和设备 Worker 对照 24 步固定局面，再新建普通、困难两局跑到第二回合，最后清理测试局并核对原对局列表。默认人机间隔为 650 毫秒，测试玩家等待页面绘制后再发指令。命令末尾追加 `--stress` 可测 1 毫秒人机间隔，追加 `--unpaced` 可让测试玩家跳过绘制等待。

工坊脚本省略网页目录时连接测试设备，使用临时存储前缀隔离作品，默认通过 CDP 发送触屏事件。仅排查页面逻辑时可将 `TOUCH70` 设为 `dom` 调用页面按钮，记录结果时请注明输入方式。浏览器与模拟器结果仍需结合实体机验证系统返回、分享、相机、后台保活和跨设备联机。

## 双端牌面与结算

[双端规则与回放说明](card-audit.md#v0442-双端联动复核)列出了本轮裁定。电脑端用鼠标检查投资窗口的确认栏、灰礼帽兑换后继续发动、同名标记的余次和格号。安卓端再检查长选项滚动、改选与取消、确认后的资源变化、工坊筛选及建设拖放。

在仓库根目录按上文构建网页，再用 PowerShell 运行下列命令。图像核对需要本机具有使用权限的牌面素材。测试使用临时对局，输出位于被忽略的 `.data` 目录。

```powershell
$env:UI_LOG = Join-Path $PWD ".data/card-audit"
$env:BROWSER_CHANNEL = "msedge"
node deploy/android/full/tests/card-matrix.mjs
node deploy/android/full/tests/settle.mjs
node deploy/android/full/tests/settle-suite.mjs
$env:UI_SCENE = $null
node deploy/android/full/tests/ui71.mjs .data/android/full-www 854
foreach ($scene in "实测马丁","实测马丁异色","实测水月","实测水月满城","实测水月普通","邦德","投资") {
    $env:UI_SCENE = $scene
    node deploy/android/full/tests/ui71.mjs .data/android/full-www 854
    if ($LASTEXITCODE) { throw $scene }
}
$env:UI_SCENE = $null
```

先检查 `matrix.json` 中没有失败项，再核对 `actual.json` 的资源与落点，`failures.json` 应为空数组。结算用例包含同一张牌的多种条件，数量不代表独立牌数。触屏脚本首次运行生成临时测试局，后续按场景复用。马丁同色场景应先叠图纸再置底，异色时不得消耗次数。水月满城时不打开建设界面。

可选的 WebView 对照只在独立模拟器和可调试的完整增强版中执行。确认 `MUMU_SERIAL` 为测试设备，按本机环境设置 `ADB`。在同一输出目录先运行 `node deploy/android/full/tests/settle-device.mjs`，再运行 `node deploy/android/full/tests/settle-report.mjs` 生成逐牌对照页。仅含原生自检页面的 APK 不提供完整游戏。
