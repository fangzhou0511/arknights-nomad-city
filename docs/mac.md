# 游城拓荒 · Mac 试玩版

适用于 macOS 14 及以上。双击 `NomadMac.app` 打开。应用内置网页、规则、本地人机和已校验的开发素材。单机可以断网运行，玩游戏时无需启动 Node 或浏览器。

## 开始游玩

从「开始拓荒」选择人机数量与难度。想先熟悉操作，可进入「实操练习」的「专项练习」。单击「角色手牌」展开，悬停查看，单击预选，点「确认盖放」。盖放时可点另一张牌改选。部署时可以直接改点另一个位置，确认前按 Esc 取消。

| 操作 | 键盘与鼠标 |
| --- | --- |
| 放大、缩小棋盘 | ⌘=、⌘−，或在棋盘内按住 ⌘ 滚动 |
| 平移、复位 | 放大后拖动空白处，按 ⌘0 回到全图 |
| 打开拓荒日志 | ⌘L 或左栏「拓荒日志」 |
| 全屏 | 点击窗口绿色按钮或棋桌右上角「全屏棋桌」 |
| 关闭预览或弹窗 | Esc |

「棋桌」菜单也可缩放、复位和打开日志。编辑文本或打开模态窗口时，棋盘快捷操作暂停。窗口最小内容尺寸为 1024 × 690。宽屏沿用 [iPad 棋桌](ipad.md) 的行动栏、地图与资源栏。缩放时，按钮和菜单会尽量让当前选中的落点留在画面内。按住 ⌘ 滚动则以指针为中心。较矮的四人棋桌会缩减右栏间距，基础版设施名最长七个字，仍可整行查看。扩展局或长名单可滚动查看。

## 存档与联机

- **续局**　从「我的对局」打开记录。Mac 使用独立应用标识 `app.nomadcity.mac.preview`，本地网页只监听 `127.0.0.1:39718`。端口是存档来源的一部分，若被占用请关闭另一份 Mac 试玩版再重试。重装或换机前先导出重要对局。
- **文件**　在「分享与反馈」里用「另存为…」选择位置，也可使用 macOS 分享菜单。对局文件含所有人的手牌。与真人联机时需等对局结束后才能导出。跨端迁移优先使用单局文件。多项换机包和 Windows 整机备份只作预览，保留原机数据直至核对成功。
- **和朋友玩**　仅在可信局域网内使用。房主开放房间，来宾在兼容客户端手动输入地址和端口或粘贴邀请。版本、规则、资源和模组需一致。连接使用明文 HTTP，房主在多个网卡中选取首个可用的私有 IPv4 地址。最小化、隐藏应用或系统睡眠会停止开房，恢复后请重新开放。切换到其他应用本身不会主动关闭房间。

## 构建与检查

> **自动化测试前先检查 Chrome 启动权限**
>
> `pnpm test:mac`、`pnpm verify:mac` 和完整回归会启动 Chrome。在 macOS 受限沙箱中用 Playwright 启动 Chrome 时，图形服务访问可能被拒绝，导致浏览器启动即闪退。即便使用无头模式，也应在首次启动前为该测试命令申请沙箱外执行权限，获批后再运行。不要先在沙箱内试跑或反复重试。
>
> 使用 Playwright 默认的独立临时浏览器配置，测试结束后关闭浏览器。不要复用日常 Chrome 用户目录或关闭系统安全保护。若未获批，跳过浏览器测试并注明未验证项，继续执行不依赖 Chrome 的检查。

本端共用 [iPad 手册所列的规则、房间和离线存储修复](ipad.md#共享代码审查与回归)。构建后运行 `NOMAD_TEST_CLIENT=mac node deploy/ipad/tests/import-packs.mjs`，核对未打开的导入局仍可读取自制卡、最后一局删除后过期卡包可被清理。该脚本同样会启动 Chrome。

准备 Xcode、Node 24.14 或更高的 24.x 和 pnpm 11.25.0。首次检出按 [iPad 素材说明](ipad.md#素材校验) 准备有权使用的本地压缩包。已有本地缓存可直接执行 `pnpm build:mac`。

```sh
pnpm install --frozen-lockfile
NOMAD_IPAD_ZIP="/path/to/nomad-ipad-3bbb57bf3cef.zip" pnpm assets:ipad:full
pnpm build:mac
open .data/mac/DerivedData/Build/Products/Release/NomadMac.app
```

- 调试时运行 `pnpm build:mac:web`，打开 [NomadMac.xcodeproj](../deploy/mac/native/NomadMac.xcodeproj)，选择 NomadMac 和 My Mac，按 ⌘R。改动规则、网页或素材后需重建网页。构建脚本会在临时源码树应用三栏布局及 [Mac 适配](../deploy/mac/web/adapt.mjs)，网页和图标输出到 `.data/mac/`。
- 关闭正在运行的 Mac 试玩版，安装 Chrome 后执行 `pnpm verify:mac`。该命令检查构建、签名、随包网页一致性、类型、离线故障恢复、五档窗口、键鼠操作和四人结算。原生测试使用独立的 `.smoke` 应用标识，创建一局三名人机的对局，退出再启动，核对席位、局面、历史与存档。
- 已构建时可单独运行 `pnpm test:mac` 或 `bash deploy/mac/tests/smoke.sh`。执行 `bash deploy/mac/verify.sh --full` 还能复测地图、行动、城市组合、盖牌、工坊、音乐、存档故障和联机界面。报告在 `.data/mac/reports/`，原生截图为 `native-create.png`、`native-resume.png`，浏览器截图在 `desktop/`。
- 本地构建使用临时签名，未做 Developer ID 分发签名或公证。本次在 Apple 芯片 Mac、macOS 26.3 和 Xcode 26.6 上验证。Intel 实机、跨设备局域网、系统分享和长时间运行仍待单独验证。

## 四人局回归

在 1024 × 690 和 1376 × 840 两种窗口下，用一名玩家和三名普通人机检查以下操作。

1. 展开角色手牌并切换预选，确认相邻牌都可以点击。预选地图落点，放大到 200% 和 300%，检查落点仍在视野内。
2. 检查探索的收款人选项、建设报价、付款按钮和确认栏。长说明应能在左栏滚动，付款按钮不能被确认栏遮挡。
3. 用 ⌘L 打开日志并筛选建设记录，按 Esc 返回。退出应用后续局，核对席位、局面和历史记录。终局时逐席打开计分明细。

已有网页构建时，可在项目根目录按上面的 Chrome 测试说明运行以下专项检查。

```sh
pnpm test:mac
NOMAD_TEST_CLIENT=mac node deploy/ipad/tests/map-legibility.mjs
NOMAD_TEST_CLIENT=mac node deploy/ipad/tests/build-summary.mjs
NOMAD_TEST_CLIENT=mac node deploy/ipad/tests/pad-journal.mjs
```
