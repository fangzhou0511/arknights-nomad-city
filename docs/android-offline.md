# Android 离线预览版

在横屏下打开「游城拓荒 · 离线预览」，选择「开始拓荒」，输入昵称并创建房间。点空席位添加人机，准备后开局。在同一设备上重开应用，可从「我的对局」继续。

应用 ID 为 `cn.nomadcity.preview`。这是供本地验证的调试版，未申请网络、相机或存储权限。房间留在当前应用里，无法通过房间码、平台或局域网邀请其他玩家。清除应用数据或卸载会删除这些记录。安卓应用的调试通道只在可调试的构建中启用。

## 构建

1. 使用 Node.js 24.14 或更新的 24.x、项目锁定的 pnpm 版本，以及 JDK 17 或更新版本。
2. 安装 Android SDK Platform 35 或更新版本、Build Tools 35 或更新版本以及 Platform Tools。设置 `JAVA_HOME` 和 `ANDROID_HOME`。若使用非标准 SDK 布局，可分别设置 `ANDROID_BUILD_TOOLS` 指向含 aapt2、zipalign 和 lib 的目录，`ANDROID_JAR` 指向对应的 android.jar。
3. 按[快速开始](quickstart.md)准备与当前源码配套的本地素材。构建直接读取网页工程的 public 目录，运行素材留在本机。构建完整体验时需自行准备有使用权的资源。

从仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm package:android:preview
```

网页生成到 `.data/android/www`，预览安装包位于 `.data/android/nomad-preview.apk`。安装前核对目标设备，以下命令中的 SERIAL 替换为测试机序列号。

```sh
adb devices
adb -s SERIAL install -r .data/android/nomad-preview.apk
adb -s SERIAL shell am start -n cn.nomadcity.preview/.MainActivity
```

最低 Android 8，建议更新系统 WebView。首次构建在本工作目录的 `.data/android/debug/` 生成独立调试证书，重复构建沿用这份身份。不要将该目录或安装包加入 Git。同名应用如由不同证书签发，须先保留原设备上的进度，改用另一台测试机验证。

## 运行方式

- WebView 将应用内的 `assets/www` 映射到本地安全来源 `https://appassets.androidplatform.net/`。房间链接返回应用入口，原生层拒绝外部导航和文件访问。系统返回键优先退出全屏，再按网页历史返回，在根页面将应用切换到后台。
- 页面把 HTTP 和 WebSocket 事件交给服务 Worker。它直接使用本次构建的房间服务、规则及人机代码。数据适配层用 IndexedDB 持久化房间、历史、手动存档和回执。卡包依赖与操作合法性仍由原服务判定。
- 运行过程不需要电脑原包或后台 Node 服务。联机客户端另见[客户端协议](client-platform.md)，离线预览包没有连接该平台的能力。

## 复验

准备 Playwright Chromium，或在 Windows PowerShell 中设置 `$env:BROWSER_CHANNEL = 'msedge'` 使用已安装的 Edge。

```sh
pnpm build:android:web
pnpm test:android
```

第一组测试模拟本机资源来源，验证开房、人机、存读档、冷启动、异常存储、重复指令及卡包依赖。第二组用四档横屏触控窗口检查主要按钮、弹窗与配件盘。浏览器结果不代表手机系统行为，仍应在设备上实测首次启动、系统返回、切后台再打开、冷启动续局。

只验证原生层时，可运行 `node deploy/android/build-apk.mjs --self-test` 生成 `.data/android/shell-test.apk`。自测包使用同一预览应用 ID，安装会替换预览版的页面。请在独立测试设备上运行，再安装游戏预览包。
