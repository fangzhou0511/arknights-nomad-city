# 素材与第三方内容

本项目为《游城拓荒：铸基者》的非官方好友联机实现，与鹰角网络及《明日方舟》官方无隶属关系。

《明日方舟》《游城拓荒》的角色、美术、牌面、地图、标志、声音与相关内容归鹰角网络及各自权利人所有。公开网页可访问不等于取得再分发授权；本仓库不对这些内容授予许可。社区扫描资料的提供者、来源链接、处理方式和文件摘要记录在 `assets/manifest.json`。

操作声音来自明日方舟原版 UI 音效的公开资源镜像，锁定来源提交、原文件摘要、压缩方式与运行文件摘要记录在 `assets/audio-manifest.json`。此处记录事实来源，不将镜像仓库的代码许可解释为游戏音频授权。

初版五首背景音乐由项目用户提供本地 MP3，保留原始编码、标签及内嵌封面，文件名、时长和摘要见 `assets/music-manifest.json`；仓库只保留播放清单和摘要，音乐原件及运行文件保留在本地。

仓库保留代码、规则数据、来源记录与处理脚本。运行图像和音频、研究原件、个人存档、席位凭证、服务器密钥和备份不进入 Git 历史。`pnpm assets:restore` 在本地按清单获取并核验运行素材；获取行为不改变素材权利，使用者应按用途确认所需许可。

`docs/media/` 单独保留用于项目介绍的实机截图，采用独立演示房间与虚构昵称，不包含玩家资料或席位凭证。截图记录与摘要见该目录说明；其中原有游戏美术与标识仍归各自权利人，截图不代替运行素材包。

界面补绘记录见 `assets/fan-table-art.md`，原始素材与生成处理分别标注。依赖库使用各自发布的许可证，版本锁定于 `pnpm-lock.yaml`。
首页八字矢量标题由 Adobe Source Han Sans SC Heavy 字形导出，适用 SIL Open Font License 1.1，许可全文保存在 `assets/licenses/source-han-sans-OFL.txt`。字体原件与运行 SVG 位于忽略目录；重建脚本、来源与摘要见 `assets/entry-art-direction.md`。

棋桌字签使用 Ma Shan Zheng 手写体。应用图标中的「105」采用同一字体的数字轮廓。随游戏分发的 WOFF2 按界面与规则用字裁切，保留原作者声明和 SIL Open Font License 1.1。[字体来源](https://github.com/google/fonts/tree/406197b91ff39a93061c2c2eeaee67ddf2ae1f0d/ofl/mashanzheng) · [随附许可](apps/web/public/licenses/ma-shan-zheng-OFL.txt)

资源盘的至纯源石网格、金券票面和六角分牌为本项目绘制。源石以《铸基者》说明书配件页和豪华版实物的轮廓为造型参考，构建时从 OBJ 网格及材质渲染。[官方配件照片](https://web.hycdn.cn/arknights/boardgame_nomadcity/_next/static/media/07.92ec29c8.png)

角色语音来源于 PRTS 公开语音索引与 torappu 音频资源，权利归鹰角网络及各自权利人；公开仓库仅保留出处、摘要、清单和播放代码。逐段来源见 `assets/voice-manifest.json`。唱片封面来自用户提供的音乐原件内嵌图像，运行封面与 MP3 一并忽略。

《感染者》规则书来自鹰角官方静态文件，运行牌面取自与其对应的公开原版扫描；来源与摘要见 `assets/oripathy-evidence.json`。规则书、研究图像及归一化牌面保存在忽略目录，原件及水印保留；公开 Git 只保留规则数据、处理工具和来源登记。
