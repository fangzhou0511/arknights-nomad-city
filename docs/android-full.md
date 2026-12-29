# Android 增强版

增强版在手机上运行房间服务和人机。单机可离线使用，点「和朋友玩」可在同一局域网开房、找房，或邀请朋友通过浏览器加入。只需验证离线玩法时可使用[离线预览版](android-offline.md)。

## 构建与安装

[网页构建与回归](android-full-web.md)包含触控、工坊、迁移和宿主故障验证。使用下方环境也可执行 `pnpm package:android:full` 连续构建网页和正式 APK。

使用 Node.js 24.14 或更新的 24.x、项目锁定的 pnpm、JDK 17 或更新版本，以及 Android SDK Platform 和 Build Tools 35 或更新版本。安装到设备时还需 Platform Tools。设置 `JAVA_HOME` 和 `ANDROID_HOME`。非标准 SDK 布局可设置 `ANDROID_BUILD_TOOLS` 指向包含 aapt2、zipalign 和 lib 的目录，设置 `ANDROID_JAR` 指向平台的 android.jar。

按[快速开始](quickstart.md)准备有权使用的本地素材。网页构建后需有 assets、audio/sfx、audio/music.json 和 audio/voices.json。可选的启动图标放在 `.data/android/full-icon.png`，缺省使用项目内的矢量图标。图标原图、运行素材、签名和 SDK 留在本机。

从仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm check
node deploy/android/full/build-web.mjs
node deploy/android/full/build-apk.mjs
```

网页输出到 `.data/android/full-www`。打包脚本在临时目录编译原生层、附加网页、对齐并签名，核验权限、入口、资源、签名后才写入 `.data/releases/nomad-city-full-v0.44.1.apk`。文件名中的版本取自 package.json。增强版使用与轻量版相同的发布签名目录，可通过 NOMAD_ANDROID_KEY_DIR 指定。缺少 pioneer.p12 或 key.pass 时构建会中止。版本编号按主版本乘 1000000、次版本乘 1000 再加修订号计算。只有 --self-test 使用本地调试签名。

目标系统为 Android 8.0 或更新版本，建议使用更新的 Android System WebView，网页以 Chromium 101 为兼容基线。确认设备序列号后替换下面的 `SERIAL`。

```sh
adb devices
adb -s SERIAL install -r .data/releases/nomad-city-full-v0.44.1.apk
adb -s SERIAL shell am start -n cn.nomadcity.expedition/cn.nomadcity.v71preview.MainActivity
```

桌面名称为「游城拓荒 · 增强版」。增强版的应用、私有存档、设置与其他版本相互独立。卸载或清除数据前请先导出对局。Android 10 及以上可保存到 `Download/游城拓荒V71`，旧系统可用分享。分享通过 `cn.nomadcity.expedition.record` 只读提供最近导出的文件。

## 联机与权限

房主点「和朋友玩 → 开房」，客人可选「附近的房间」、扫码或输入房主显示的地址。TCP 默认使用 18105，占用时依次尝试至 18114，最后由系统分配。找房使用 UDP 18105。深链 `nomadcity105://join?at=192.168.1.5:18105&room=ABC123` 只填入邀请，仍需用户确认。测试应使用可信局域网，局域网内的 HTTP 和 WebSocket 流量使用明文。退出房间后请关闭开房服务。

| 用途                         | Android 权限                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| 局域网开房、加入、发现       | INTERNET、ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE、CHANGE_WIFI_MULTICAST_STATE         |
| 扫码时申请相机访问           | CAMERA                                                                                 |
| 触感反馈                     | VIBRATE                                                                                |
| 房主切到后台时保持服务及提醒 | FOREGROUND_SERVICE、FOREGROUND_SERVICE_CONNECTED_DEVICE、POST_NOTIFICATIONS、WAKE_LOCK |
| 由用户选择放宽后台电池限制   | REQUEST_IGNORE_BATTERY_OPTIMIZATIONS                                                   |

WebView 从 `https://appassets.androidplatform.net/` 加载安装包内的 `assets/www`。入口 `index.html` 使用本地页面脚本和房间、人机 Worker，浏览器客人使用 `guest.html`。原生接口 `nomadShell`、`nomadSounds` 和 `nomadWire` 分别处理系统功能、音效和联机。调试构建会打开 WebView 调试，仅用于开发验证。

## 独立回归

只检查原生层时运行 `node deploy/android/full/build-apk.mjs --self-test`。此命令不需要游戏网页，使用合成网页验证 APK，并在 JVM 上用真实的 Table 类检查回环找房、HTTP、WebSocket、掉线重连和关房。输出 `.data/android/full-shell-test.apk` 使用增强版的应用 ID，安装它会替换增强版中的游戏页面。

以下联机回归需要已构建的完整网页和 Playwright Chromium。可用 `pnpm exec playwright install chromium` 安装浏览器，或将环境变量 `BROWSER_CHANNEL` 设为 `msedge` 使用已安装的 Edge。先在一个终端启动本机网页服务。

```sh
node deploy/android/full/serve.mjs .data/android/full-www 32105
```

在另一个终端运行联机用例。最后的可选参数为截图文件名前缀。

```sh
node deploy/android/full/tests/联机回归.mjs .data/android/full-www 32105 .data/android/lan-
```

结束后按 Ctrl+C 停止网页服务。用例通过临时 JVM 和浏览器上下文连接房主、应用客人与浏览器客人，仅使用回环接口。仍需在独立设备上检查系统返回、文件选择和分享、相机、锁屏及切后台保活，以及两台设备之间的局域网发现、入房与续局。
