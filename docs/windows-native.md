# Windows 原生窗口

## 开始游戏

在 Windows 10 或 11 x64 上安装 Node.js 24.14 或更新的 24.x、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。请把 `node.exe` 所在目录加入 PATH。完整解压 `nomad-city-windows-native.zip` 后双击 `NomadCity.exe`。在「拓荒通行证」选择「本地游玩」，即可开房或添加人机。联机配置和资源要求见[客户端接入](client-platform.md)。

- 顶栏可缩小、恢复 100% 或放大页面。按 F11 切换全屏，按 Esc 退出全屏。
- 关闭窗口会同时停止这个窗口启动的本机服务。重新打开前请等它退出。
- 原包内的 `start-client.cmd`、`start-demo.cmd` 及其他脚本仍可独立使用。它们继续使用各自原有的存档和浏览器资料。

## 资料与端口

默认资料目录为 `%LOCALAPPDATA%\NomadCity\Native`。`state\nomad-city.sqlite` 保存本机对局，`backups` 保存服务生成的备份，`webview` 保存 WebView2 浏览资料，包括本机席位信息。请妥善保管整个目录。窗口不会扫描、导入或替换其他安装目录的存档。同一个资料目录一次只允许一个窗口使用。

本机服务只监听 `127.0.0.1`，默认端口为 `32178`。如果端口被占用，窗口会提示并退出。可在 PowerShell 中为本次启动指定其他端口或独立的资料目录。以下示例从解压目录启动。

```powershell
$env:NOMAD_NATIVE_PORT = '32179'
$env:NOMAD_NATIVE_HOME = Join-Path $env:LOCALAPPDATA 'NomadCity\SecondProfile'
.\NomadCity.exe
```

请为同一份进度保持固定目录和端口。浏览器按来源保存席位，换端口后即使数据库仍在，也可能找不到原席位。请恢复原端口后再试。`NOMAD_NATIVE_HOME` 需为可写的绝对路径。`NOMAD_PLATFORM_URL` 沿用[客户端接入](client-platform.md)的规则，留空即可只在本机游玩。

## 从源码打包

在上述环境中准备 pnpm 11 和 Windows PowerShell 5.1。按[完整启动说明](quickstart.md)准备依赖与运行素材。在仓库根目录先生成 Windows 运行包，再添加原生窗口。

```powershell
pnpm package:windows
pnpm package:windows:native
```

第二条命令从 NuGet 下载 Microsoft.Web.WebView2 1.0.4402.50，校验 SHA-256 后用 .NET Framework 自带的 x64 C# 编译器生成窗口。离线构建可用以下命令替换第二条。脚本会按相同的摘要校验本地文件。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File deploy/windows/native/build.ps1 -Sdk .\microsoft.web.webview2.1.0.4402.50.nupkg
```

`.data/releases/nomad-city-windows.zip` 保持原样。`.data/releases/nomad-city-windows-native.zip` 及同名的 `.sha256` 是新产物。新增内容包括窗口程序、`native.mjs`、三个 WebView2 组件以及 `licenses/` 中的许可和声明。Node.js 和 WebView2 运行时需在目标电脑上安装。游戏或素材有变更时，请从第一条命令重新构建。

## 启动和复验

`native.mjs --client` 在同一个 Node.js 进程内调用原有的 `launcher.mjs`。窗口单独设置端口、数据库和备份目录。脚本请求 `/api/health`，确认当前进程实际处理了该次请求且健康状态正常，再通过子进程管道通知窗口加载 `/client`。窗口关闭时，子进程从输入管道读到结束信号，触发原服务的退出处理。若 15 秒后仍未退出，窗口仅终止它所启动的子进程。

打包后在可运行 WebView2 的 Windows 桌面环境执行以下检查。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File deploy/windows/native/smoke.ps1
```

脚本解压新包，在 `.data` 下创建独立的临时资料，使用两个回环端口运行原版命令行客户端和隐藏的原生窗口。检查覆盖端口占用、重复打开、客户端入口、桌面接口、资料隔离、缩放、全屏和退出。结束时先确认另一服务仍可访问，再关闭测试进程并清理临时目录。

增加 `-Play` 参数可验证实际开房与重启续局。准备好游戏所需素材后运行以下命令。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File deploy/windows/native/smoke.ps1 -Play
```

检查会在独立窗口里进入本地大厅，创建新房间、添加人机、准备并开局。关闭窗口和游戏服务后，使用同一测试资料目录和端口重新启动，再从「我的对局」选回刚才的房间，确认仍能进入棋桌。
