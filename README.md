# CampusLink

校园网文件传输桌面工具，支持 SFTP、客户端互传和临时浏览器下载。界面跟随系统明暗模式，macOS 使用窗口材质和半透明控件。

## 下载与安装

前往 [GitHub Releases](https://github.com/Ruochen0513/CampusLink/releases/latest) 获取最新版本，或直接下载 v0.1.0。

| 系统 | 下载 | 安装方法 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Ruochen0513/CampusLink/releases/download/v0.1.0/CampusLink-0.1.0-macOS-arm64.dmg) | 打开磁盘映像，将 CampusLink 拖入「应用程序」 |
| Windows · x64 | [便携版 ZIP](https://github.com/Ruochen0513/CampusLink/releases/download/v0.1.0/CampusLink-0.1.0-Windows-x64.zip) | 完整解压后运行 `CampusLink.exe`，保留同目录下的运行时文件 |
| Ubuntu · Intel / AMD 64 位 | [amd64.deb](https://github.com/Ruochen0513/CampusLink/releases/download/v0.1.0/campuslink_0.1.0_amd64.deb) | 在下载目录用 apt 安装 |
| Ubuntu · ARM 64 位 | [arm64.deb](https://github.com/Ruochen0513/CampusLink/releases/download/v0.1.0/campuslink_0.1.0_arm64.deb) | 在下载目录用 apt 安装 |

[SHA-256 校验值](https://github.com/Ruochen0513/CampusLink/releases/download/v0.1.0/SHA256SUMS.txt) · [版本说明](https://github.com/Ruochen0513/CampusLink/releases/tag/v0.1.0)

Mac 采用本机临时签名，未公证。Windows 包没有发布者签名。首次使用时请按系统提示授予所需的本地网络和文件夹访问权限。关闭窗口会结束应用，正在传输的任务和浏览器分享随之停止。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dark.png">
  <img alt="CampusLink 主界面" src="docs/home.png">
</picture>

### Ubuntu 桌面安装

把对应架构的安装包复制到 Ubuntu，在安装包所在目录打开终端。以下命令会自动匹配当前系统架构。

```sh
dpkg --print-architecture
sudo apt install "./campuslink_0.1.0_$(dpkg --print-architecture).deb"
campuslink
```

安装时需要能从 Ubuntu 软件源获取缺少的依赖。安装后也可以在应用菜单中搜索 CampusLink，以普通用户身份启动。该客户端需要图形桌面。若只想连接一台无桌面的 Linux 服务器，直接在自己的电脑上使用「服务器文件」连接该服务器即可。

程序位于 `/opt/campuslink`，启动入口为 `/usr/bin/campuslink`。执行 `sudo apt remove campuslink` 可卸载程序，已接收的文件与用户配置会保留。

## 电脑之间快传

1. 接收端在右上角点「隐身 · 开启接收」，选择「所有人可见 · 10 分钟」。超时后切换为仅可信设备，重启应用后恢复隐身。
2. 发送端拖入文件或文件夹，点击对方设备。接收端在「收件箱」查看请求。
3. 双方核对设备和 6 位验证码，分别确认发送与接收。配对时可勾选「记住这台设备」。可信设备仍需逐次确认。
4. 默认保存到下载目录中的 CampusLink。可在设置中改保存位置。默认保留同名文件，也可设置跳过。

找不到设备时，在接收端左下角点击设备名获取 IPv4 地址和端口，在发送端点「手动连接」。快传默认使用 TCP 53318，占用时自动使用其他端口。附近设备发现使用 mDNS。不同网段可能无法自动发现，手动连接仍要求双方网络可达。校内无线隔离、主机防火墙或 VPN 路由都可能影响连接。本版本没有中转服务。

发送请求含文件名和大小，文件内容在双方确认后发送。客户端使用自签名 TLS 设备证书和配对指纹，按 4 MiB 分块并逐块校验 SHA-256。网络短暂中断可在同一会话内从已写入位置恢复，超过自动重试次数可在任务列表重试。接收端会回收超过一小时无活动的会话。不支持跨应用重启续传。

## 分享给未安装应用的人

选择「浏览器分享」，添加文件，选择对方可访问的本机网卡和有效期。默认需要提取码且仅允许一次成功下载。点击「生成下载链接」，分别复制链接和提取码交给接收方。接收方只需浏览器。

- 下载使用绑定到所选 IPv4 地址的临时 HTTPS 端口。请保持电脑唤醒和应用运行。更换网络后请重新分享。
- 本机证书未由公共证书机构签发。浏览器可能提示不受信任。请通过可信渠道核对分享页显示的 SHA-256 证书指纹，无法核实时停止使用该链接，改用客户端配对。不要全局关闭证书验证。
- 同时只提供一个活动分享、一个下载。预览页使用真实链接，完成下载会消耗单次额度。连续输错 8 次需要停止并重新生成链接。
- 快传和浏览器分享会将多项或文件夹临时打包为 ZIP，保留目录结构。请预留接近源文件总大小的磁盘空间。单个普通文件直接传输。分享期间请勿修改源文件。

## 服务器文件

在「服务器文件」添加主机、端口和用户名，选择 SSH Agent、私钥文件或密码。默认远程路径为登录目录。首次连接请与管理员核对 SSH 主机指纹，已保存主机的指纹变更时连接将被阻止。密码和密钥口令不会写入配置。

双击进入目录，或在路径栏输入路径并回车。支持按住 Command / Ctrl 多选、Shift 区间选择、左右拖放和上传下载按钮。文件夹按目录结构递归传输，不跟随符号链接。SFTP 在连接存续时可暂停和继续，连接断开后需重连并重试，重试会从头开始。接收文件先写入临时文件再发布，建议使用支持硬链接的本地磁盘，例如 APFS 或 NTFS。

## 数据与构建

设备证书和私钥保存在应用数据目录的 `device.json`。服务器配置、主机指纹、可信设备、偏好及最近 80 条完成记录保存在 `settings.json`。请勿共享这些配置文件。Mac 上目录一般为 `~/Library/Application Support/CampusLink`。

使用 Node.js 24 和 npm。桌面框架为 Electron，界面使用 React 和 Lucide，传输层使用 Node HTTPS、ssh2、bonjour-service 和 yazl。

```sh
npm ci
npm start
npm test
npm run package
npm run package -- win32 x64
npm run package:deb -- amd64 arm64
```

单独生成 Ubuntu 安装包可执行 `npm run package:deb -- amd64` 或 `npm run package:deb -- arm64`。Linux 构建机需要 `dpkg-deb`、GNU coreutils 和 xz，macOS 构建机使用 Docker Desktop 内的 Ubuntu 24.04 镜像。目标机不需要 Node.js 或 Docker。

本机自动化测试只在回环地址建立临时连接。macOS 的 SFTP 往返测试需要系统自带的 sftp-server。开发时可用 `CAMPUS_UI_TEST=1 npm start` 检查隐藏窗口并生成截图。Mac 安装包可运行 `release/CampusLink-darwin-arm64/CampusLink.app/Contents/MacOS/CampusLink --check-startup` 做隔离启动检查。
