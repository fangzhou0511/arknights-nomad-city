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

## 回归

- `bash deploy/ipad/verify.sh --web` 检查素材、类型、构建产物和 Chrome 离线启动。
- `pnpm verify:ipad` 追加模拟器检查。用 `IPAD_SIMULATOR` 指定专用测试模拟器，避免测试影响日常存档。
- `bash deploy/ipad/verify.sh --full` 扩展到棋桌交互、存档迁移、工坊、局域网及原生测试。需要 Xcode 和 Chrome。

真机性能、跨设备互联、系统分享与覆盖安装仍需单独验证。
