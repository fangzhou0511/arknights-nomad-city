# Windows 便携版

## 快速开始

在 Windows 10 或 11 x64 上准备 .NET Framework 4.8 和 Microsoft Edge WebView2 运行时。把 `nomad-city-windows-full.zip` 完整解压到一个新的可写目录，保留 `portable.id`。双击 `游城拓荒.exe`。便携版内置 Node.js，安装完成后可离线单机游玩。

初次安装从空档开始。请勿解压覆盖其他客户端。单机使用 `127.0.0.1:3000`，先检查端口再打开数据库。若端口被占用，程序会提示退出。请在原窗口正常停止旧服务，等待退出完成后再启动。关闭便携版只会停止它自己启动的服务。需要使用本机平台接入和单独用户资料目录时，可参考[原生窗口](windows-native.md)和[客户端接入](client-platform.md)。

## 窗口和资料

按 F11 切换全屏，Esc 退出全屏。使用 Ctrl 加加号、减号或 0 调整和重置棋盘缩放。F10 打开设置，Ctrl+F 搜索功能，Ctrl+Tab 切换栏目。在「显示与启动」中打开下载记录，可以暂停、继续或查看导出任务。暂停后能否续传取决于来源和本次 WebView2 会话。

- 在「显示与启动」选择主题、字体、间距、启动方式及继续上局的隐私级别。首页可以继续上局、固定对局和编辑备注。
- 在「存档管理」按房间、玩家或日期筛选，可试开快照、对比变化、还原一局或整库。执行恢复前，程序先保存原数据库。需要撤销时，先核对上次恢复前的安全副本。
- 「换机迁移」按需导出 `.nomadmove`。若要保留本人席位，在两端同时选择对局和玩家资料与身份。导入时先校验和预览，再核对覆盖范围。可选择工坊作品、模组及依赖、战役进度、模组历史、备注、启动偏好和收藏主机。迁移文件未加密，只在可信设备间传递。
- 「后台提醒」管理回合、邀请等通知。「故障排查」可查看连接和进程状态、重连或重启服务。主持联机时重启会断开其他玩家。

| 目录                    | 内容                                               |
| ----------------------- | -------------------------------------------------- |
| `游戏文件/.data/state/` | 本机房间数据库、创作台收件箱                       |
| `游戏文件/backups/`     | 游戏服务的自动备份                                 |
| `客户端数据/`           | 本机席位、工坊、窗口设置、历史记录和独立的做客资料 |
| `备份/`                 | 存档、工坊、迁移前副本、旧游戏和更新暂存           |
| `客户端升级备份/`       | 启动器独立升级和回退记录                           |

单独复制数据库无法保留本机浏览器身份。要保留所有资料，正常退出后备份整个便携版目录。不要公开分享资料、迁移文件或备份。

## 局域网联机

请只在可信局域网内使用。房主在「联机大厅」选择网卡并确认开启联机。便携版使用同一份本机档，保留回环地址，在选中的私有 IPv4 地址额外监听 TCP 3000。网卡变化时会断开对外监听，恢复时重新核对网卡和地址。客人与本机使用分开的 WebView2 资料。

- 电脑之间可用房间地址、二维码、附近搜索和邀请收件箱。电脑发现使用 UDP 43856，邀请及回执使用 UDP 43857。
- 手机预览版可扫码或输入带端口的完整房间地址。电脑可粘贴手机发来的局域网地址或 `nomadcitypreview://join` 邀请。附近发现使用 UDP 18105，手机房间使用 TCP 18105，备用端口为 18106 至 18114。附近列表只从公开大厅取房间信息，电脑向手机展示第一个符合条件的公开房间。
- 如果路由器阻止广播，请改用房间地址。加入前自动核对平台版本、同步协议、规则和资源摘要。房主需提供 /api/platform 接口，房间内再核对所需模组。`游戏文件/portable-runtime.json` 提供该包的规则摘要，用于和手机构建比对。只有在确认后才会切换模式。

## 更新和回退

| 文件                             | 用途                                                               |
| -------------------------------- | ------------------------------------------------------------------ |
| `nomad-city-windows-full.zip`    | 新装完整客户端                                                     |
| `nomad-city-windows-game.zip`    | 在 F10「游戏更新」选择，或用「一键更新.cmd」进入修复               |
| `nomad-city-windows-upgrade.zip` | 解压到新目录，关闭游戏，双击「升级客户端.cmd」并选择已有便携版目录 |

只使用可信来源的同系列安装包。启动器升级要求目标目录有对应的 `portable.id`，游戏更新检查归档路径、发行系列和所需组件。程序会在临时目录验证服务接口、保护旧档，并在切换后检查实际页面。首次启动失败时可从独立升级包运行「回退客户端.cmd」。更新遇到中断时请保留暂存和回退副本，按启动时的提示恢复。「历史版本」按类别列出旧版本和备份，可标记保留。

## 构建和检查

在 Windows x64 桌面环境使用 Windows PowerShell 5.1、Node.js 24.14 或更新的 24.x 和 pnpm 11。按[完整启动说明](quickstart.md)准备依赖和配套资源。在仓库根目录执行以下命令。

```powershell
pnpm package:windows
pnpm package:windows:full
```

第二步校验并读取 `.data/releases/nomad-city-windows.zip` 及校验文件，保留原包内容和命令行入口，加入系统 PATH 中的 `node.exe`、对应许可和便携版组件。它从 NuGet 获取 Microsoft.Web.WebView2 1.0.4402.50 并核对 SHA-256，从 Node.js 官方仓库读取对应发布标签的 LICENSE。离线构建可用下列命令替换第二步，提前准备与运行时版本一致的许可文本。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File deploy/windows/portable/build.ps1 -Sdk .\microsoft.web.webview2.1.0.4402.50.nupkg -NodeLicense .\node-LICENSE.txt
```

三个 ZIP 及各自的 SHA-256 文件写入 `.data/releases/`。原版 `start-*.cmd` 仍需系统 Node.js。游戏文件夹中的「开始游戏.cmd」和「局域网联机.cmd」使用内置 Node.js。后者监听所有网卡，若要限制到单张网卡，请使用便携版窗口。

### 本地声音资源

构建前把有权使用的角色语音和音效分别放到 `apps/web/public/audio/voices/`、`apps/web/public/audio/sfx/`。前者的相对路径应与 `voices.json` 一致。这些目录由 Git 忽略。仅凭源码构建时可能缺少声音文件。

便携版在运行包副本中核对 `audio/music.json`。只保留有本地音频文件的条目，去掉缺失的封面。没有可用曲目时，声音设置会显示「暂无曲目」，并禁用背景音乐开关和音量。音效、语音仍可单独使用。此步骤不会下载音乐，也不会改写源码中的播放清单。清单发生变化时，构建脚本重新生成 `resource-packs/contents.json` 和 `resource-packs/current.json`，清除旧资源包下载地址，以便启动器按实际文件校验。

### 自动复验

先关闭正在占用端口 3000 的测试客户端。以下操作解压到 `.data/` 下不同的临时目录。每条命令都应以退出码 0 完成。测试目录会保留截图和临时存档，便于核对失败项。

```powershell
$tests = 'deploy/windows/portable/客户端工程/tests'
$out = '.data/releases/nomad-city-windows'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tests/smoke.ps1" -Package "$out-full.zip" -GameZip "$out-game.zip"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tests/package.ps1" -Base "$out-full.zip" -Upgrade "$out-upgrade.zip"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tests/transactions.ps1"
```

窗口用例覆盖设置、续局、存档、工坊、迁移、邀请解析、回环下载和历史记录。成品用例覆盖端口冲突、仅回环监听、独立升级、三种缩放设置、退出和回退。事务用例用两个独立目录导出和导入对局，校验损坏包、试开、恢复、撤销、游戏升级和中断恢复。另可在源码目录执行下列脚本。

```powershell
Push-Location deploy/windows/portable/客户端工程
try {
    foreach ($name in 'profile','resume','review','wake','data') {
        node "tests/$name.mjs"
        if ($LASTEXITCODE) { throw $name }
    }
} finally { Pop-Location }
```

在仓库根目录运行 `node deploy/windows/portable/客户端工程/tests/media.mjs` 可验证音乐条目和封面筛选。要复验不含背景音乐但包含完整配音和音效的包，可将解压后的「游戏文件」绝对路径作为第一个参数。此检查用本机 Edge 打开声音设置，在回环地址逐个核对语音和音效，并确认页面没有请求缺失的乐曲。

`wake.mjs` 模拟网卡变化，邀请回执在回环地址收发。实体设备间的广播、断网、物理休眠、多显示器与公网下载仍需单独验证。

## 本机一键打包

构建完整包与游戏原包后，在独立空目录下解压完整包，保留「游城拓荒」目录。创建同级的「安装包/游戏原包」和「安装包/一键打包」目录。把同批 nomad-city-windows-game.zip 复制到「游戏原包」，按 package.json 的版本命名为「游城拓荒-v版本号-配V71.zip」。例如版本为 0.43.0 时使用「游城拓荒-v0.43.0-配V71.zip」。

在仓库根目录执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File deploy/windows/v71/prepare.ps1 -Directory "外层目录的绝对路径"` 生成清单和入口。双击生成的「一键打包.cmd」，将输出目录中的 ZIP 发给使用者即可。工具读取游戏原包及清单列出的客户端文件，跳过运行库、个人存档和备份。版本或客户端变化后请在新目录重新准备同批文件。
