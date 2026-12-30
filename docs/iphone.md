# 游城拓荒 · iPhone 试玩版

使用 iOS 17 或更新版本，支持左右横屏。先从首页进入「实操练习」，切到「专项练习」第一课，展开「角色手牌」，点上半张看图，下半张预选，再点「确认盖放」。地图支持拖动和双指缩放。

## 在 Mac 上运行

在仓库根目录使用 Node 24.14 以上的 24.x、pnpm 11.25 和 Xcode。首次检出按 [iPad 手册](ipad.md) 安装依赖并准备同一份 647 文件开发包。已有 iPad 工作区可直接运行以下命令。

```sh
pnpm build:iphone
open deploy/iphone/native/NomadPhone.xcodeproj
```

选择 NomadPhone 和一台 iPhone 模拟器，按 ⌘R。修改网页、规则或素材后重新执行构建。网页输出在 `.data/iphone/www`。

## 回归

> **自动化测试前先检查 Chrome 启动权限**
>
> `node deploy/iphone/touch.mjs` 和 `node deploy/iphone/four.mjs`会启动 Chrome。在 macOS 受限沙箱中用 Playwright 启动 Chrome 时，图形服务访问可能被拒绝，导致浏览器启动即闪退。即便使用无头模式，也应在首次启动前为该测试命令申请沙箱外执行权限，获批后再运行。不要先在沙箱内试跑或反复重试。
>
> 使用 Playwright 默认的独立临时浏览器配置，测试结束后关闭浏览器。不要复用日常 Chrome 用户目录或关闭系统安全保护。若未获批，跳过浏览器测试并注明未验证项，继续执行不依赖 Chrome 的检查。

本端共用 [iPad 手册所列的规则、房间和离线存储修复](ipad.md#共享代码审查与回归)。构建后运行 `NOMAD_TEST_CLIENT=iphone node deploy/ipad/tests/import-packs.mjs`，核对未打开的导入局仍可读取自制卡、最后一局删除后过期卡包可被清理。该脚本同样会启动 Chrome。

`pnpm verify:iphone` 会构建网页并在 iPhone 17 Pro 模拟器运行演习触控、离线资源及两轮启动检查。已有网页时可运行 `bash deploy/iphone/verify.sh`。用 `IPHONE_SIMULATOR` 指定其他 iPhone 的名称或 UDID。脚本只接受唯一匹配的 iPhone，自动化会重启该设备上的试玩应用，建议使用专门的测试设备。测试附件位于 `.data/iphone/DerivedData/Logs/Test`。

已安装 Chrome 时，可运行 `node deploy/iphone/touch.mjs`。脚本在 667×375、734×354、750×382、754×381 和 818×419 五个横屏视口离线进入专项练习、展开手牌、选择并确认盖放。同时检查地图图片、SVG 热区和可见头像的宽高比。运行 `node deploy/iphone/four.mjs` 可在同一组尺寸检查四人感染者专家局的选人页。脚本检查五个候选头像、三名对手的头像比例和席位间距，以及选人确认按钮的可见范围。截图与请求记录在 `.data/iphone/reports`。

## 实现与边界

- 通过 [安卓完整版构建](android-full-web.md) 的临时源码树复用手机棋桌与触控交互。跳过 iPad 三栏布局，使用 SwiftUI 安全区和手机专用样式。
- 复用 iPad 的 WKWebView、离线服务、键盘处理、文件导出和局域网桥接。局域网仅在可信 Wi-Fi 下使用，房主需保持前台。
- 手机应用标识为 `app.nomadcity.iphone.preview`，离线服务固定使用 `127.0.0.1:39717`。iPad 继续使用 39716。两端存档独立，端口属于存档来源，改端口会导致看不到旧进度。
- 此版本依赖同一工作区的 `deploy/ipad` 和 `deploy/android/full`。真机签名、长局性能、局域网互联和系统分享仍需单独验证。
