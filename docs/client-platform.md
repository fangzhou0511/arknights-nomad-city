# 客户端接入

## 从电脑试玩

需要完整启动器、存档换机、联机邀请及更新回退时，可[构建 Windows 完整预览版](windows-portable.md)。

需要独立游戏窗口时，可在原运行包基础上[构建 Windows 原生窗口](windows-native.md)。从命令行或浏览器试玩仍可使用下面的入口。

完整 Windows 运行包使用 Node.js 24.14 或更新的 24.x。将压缩包解压到固定目录。

- 双击 `start-demo.cmd` 同时启动本机客户端和独立测试平台。打开 [拓荒通行证](http://127.0.0.1:3000/client)，测试平台监听本机下一端口。两个服务的房间分别保存在 `.data/state` 和 `.data/demo`。保持两个端口固定，以便浏览器下次找回席位。
- 双击 `start-client.cmd` 使用环境变量 `NOMAD_PLATFORM_URL` 指定的平台。留空可单机游玩。地址由电脑使用者在启动前设置，例如 `https://games.example.org`。只接受 HTTPS 根地址，回环地址可用 HTTP 做本机联调。
- 本地游玩从本机开房、添加人机或恢复本机席位。联网时可选择找房、匹配、创建房间或输入 6 位房间码。切换前返回首页。工坊和昵称共用，席位、待确认指令、认领申请与匹配记录按平台隔离。邀请链接指向实际平台。
- 从源码运行时，放入配套素材，执行 `pnpm build` 后使用 `pnpm client:demo` 或 `pnpm client`。原有 `pnpm start`、`start-game.cmd`、局域网及浏览器入口继续可用。

## 安卓和其他客户端

需要触控棋桌、创作工坊、存档迁移和局域网联机时，可[构建 Android 完整预览版](android-full.md)。

如需直接在安卓设备上运行本地对局，可先[构建安卓离线预览版](android-offline.md)。下文的在线平台接入另需网络权限和配套资源。

从同一发布提交和资源构建，执行 `pnpm client:manifest`。将生成的 `build.json`、`contents.json`、`platform.mjs` 随客户端打包。版本数据取自本机构建。应用启动时读取安装包内资源，联网时再取目标平台信息。不要把在线返回值写回本机构建清单。

1. 用 `checkFiles(build, contents, read)` 对照实际资源。每次读取一个文件，`read(path)` 返回该文件的 Uint8Array。目录按构建顺序列出路径与 SHA-256，JSON 和 SVG 统一为 LF。资源更新后重新校验。
2. 通过原生网络层请求 `GET /api/platform`，用 `checkBuild(build, reply.build)` 核对接口、应用版本、状态同步、两套规则及其代码摘要、资源包和解压清单。通过后进入大厅。网络不可用时保留本地入口。
3. 进房、认领或重连前调用 `GET /api/platform/rooms/{六位房间码}`。重新核对构建后调用 `checkRoom`，再用 `checkModules` 校验清单和卡包。接口只返回构建信息及房间编号、感染者开关、规则版本、所需卡牌编号。查询不会占座。
4. 后续 HTTP 和 WebSocket 升级请求带 `X-Nomad-Client`，值为本机 `build.fingerprint`。平台版本变化时停止发送，回到入口重新校验。HTTP 返回 409，WebSocket 在升级前拒绝。普通网页继续沿用同源连接。
5. 联机状态下将大厅、匹配、卡包、房间、我的对局、反馈和 `/ws` 统一指向选定平台。原生层保留平台地址白名单，离线接口与本机创作台留在本地。按平台与房间分别保存令牌。断线时只保留尚未收到回执的指令及原编号，重连后等待平台状态。服务器负责合法行动、随机结果、私有视图与存档。

### 接入示例

以下代码中的 `local` 和 `contents` 取自安装包，`readAsset`、`getJSON`、`join` 由客户端提供。卡包方法沿用游戏前端。

```js
import { checkFiles, checkBuild, checkRoom, checkModules } from "./platform.mjs";

await checkFiles(local, contents, readAsset);
const profile = await getJSON("/api/platform");
checkBuild(local, profile.build);
const headers = { "X-Nomad-Client": local.fingerprint };

async function enterRoom(id, name) {
  const data = await getJSON("/api/platform/rooms/" + id);
  checkBuild(local, data.build);
  const ids = checkRoom(local, id, data.room);
  const required = await checkModules(ids, {
    installed: installed(),
    load: ids => fetchPacks(missingPacks(ids)),
    select: fanSelection,
  });
  return join(id, { name, installed: required }, headers);
}
```

内置同人清单由玩家主动安装。房间自制包按编号中的内容摘要去重，使用 `GET /api/packs/{hash}` 获取，先 `readPack` 校验结构并复算 `packHash`，一致才临时注册。创建房间之前可用 `POST /api/packs/check` 传入 `{ hashes }`，只上传返回的 `missing`。平台仍按房间要求检查入座与重连。构建摘要仅用于兼容性检查，不能证明客户端可信。
