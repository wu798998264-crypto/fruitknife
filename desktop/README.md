# 水果刀 3.2.0 桌面源码

Windows 封面浏览、选集和五档下载。取目录/播放使用固定 openhongguo 0.4.1，搜索和分享解析采用 guoapp。完整公开源码与许可在本目录，安装包不含用户资料。

## 构建

需要 Node.js 24 和 Windows x64。执行 `npm ci`，从本仓库 v3.2.0 Release 下载 `fruitknife-3.2.0-runtime-win.zip`，把里面的 `tools` 目录解压到本目录的 `runtime/tools`，然后 `npm run dist:win`。运行组件的来源、版本和 SHA256 见 `runtime/tools/NOTICE.txt`。构建使用锁定的 Electron 42.4.0、electron-builder 26.15.3。

构建输出位于 `build/windows/dist`。再次构建请设置全新的 `FRUITKNIFE_BUILD_DIR`。构建可使用 `FRUITKNIFE_ELECTRON_DIST`、`FRUITKNIFE_BUILDER_ROOT`、`FRUITKNIFE_MODULES_DIR`、`FRUITKNIFE_TOOLS_DIR` 复用已有本机工具；这些路径只用于构建，不写进产品和上传源码。

## 数据与升级

安装在 `封面下载版` 子目录时，数据保存在父目录 `userdata/cover-downloads`，原播放器的资料继续留在原位。安装到其他目录时，数据放在 `%APPDATA%/Fruitknife/cover-downloads`，默认下载到用户下载目录的“水果刀”文件夹。数据与安装目录分离，卸载不清除用户资料。

便携包包含旧版原播放器的公开文件，运行 `启动水果刀.exe` 进入新界面；侧栏可打开原播放器。Windows 安装器只安装新版封面下载组件；装进原水果刀目录的 `封面下载版` 子目录后会识别原播放器。旧播放器收藏和新界面收藏分别保留，没有自动合并。

下载进行整集时长、音轨、实际尺寸和全片解码校验；明确选择清晰度时不降档。中断任务保留记录，由用户点击继续；未完成分集重新下载，不声称支持字节断点续传。来源拒绝、限流时明确报错，不更换匿名设备。

## 验证范围

本轮新界面第4集540p完整下载与持久化通过；此前同一第4集360p/720p也通过。五档参数有定向合成媒体回归。480p、1080p和整部连续批量实网验收范围见根目录发布说明，不将可选档位等同已实测成功。
