# CampusLink

校园网文件传输桌面工具，支持 Google Drive、SFTP、客户端互传和临时浏览器下载。界面跟随系统明暗模式，支持减少动态效果与透明度。

当前正式版为 **v0.3.0**。支持将服务器目录保存到 Google Drive 桌面同步文件夹。

## 下载与安装

前往 [GitHub Releases](https://github.com/Ruochen0513/CampusLink/releases/latest) 获取最新版本，或直接下载 v0.3.0。

| 系统 | 下载 | 安装方法 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Ruochen0513/CampusLink/releases/download/v0.3.0/CampusLink-0.3.0-macOS-arm64.dmg) | 打开磁盘映像，将 CampusLink 拖入「应用程序」 |
| Windows · x64 | [便携版 ZIP](https://github.com/Ruochen0513/CampusLink/releases/download/v0.3.0/CampusLink-0.3.0-Windows-x64.zip) | 完整解压后运行 `CampusLink.exe`，保留同目录下的运行时文件 |
| Ubuntu · Intel / AMD 64 位 | [amd64.deb](https://github.com/Ruochen0513/CampusLink/releases/download/v0.3.0/campuslink_0.3.0_amd64.deb) | 在下载目录用 apt 安装 |
| Ubuntu · ARM 64 位 | [arm64.deb](https://github.com/Ruochen0513/CampusLink/releases/download/v0.3.0/campuslink_0.3.0_arm64.deb) | 在下载目录用 apt 安装 |

[SHA-256 校验值](https://github.com/Ruochen0513/CampusLink/releases/download/v0.3.0/SHA256SUMS.txt) · [版本说明](https://github.com/Ruochen0513/CampusLink/releases/tag/v0.3.0)

Mac 采用本机临时签名，未公证。Windows 包没有发布者签名。首次使用时请按系统提示授予所需的本地网络和文件夹访问权限。

### 后台运行（0.2.1 起）

点击窗口关闭按钮默认最小化，macOS 全屏时隐藏应用。传输、SSH 连接、接收和分享会按原设置继续，电脑仍需保持唤醒和联网。点击程序坞、任务栏图标或从菜单栏、系统托盘选择「显示 CampusLink」即可返回。再次启动也会恢复原窗口。

按 macOS 的 ⌘Q、Windows 或 Ubuntu 的 Ctrl+Q，或选择「设置 → 退出 CampusLink」即可彻底退出。传输或分享进行中会先请求确认。想恢复关闭窗口即退出，可在「设置」关闭「点击关闭按钮时最小化到后台」并保存。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dark.png">
  <img alt="CampusLink 主界面" src="docs/home.png">
</picture>

### Ubuntu 桌面安装

把对应架构的安装包复制到 Ubuntu，在安装包所在目录打开终端。以下命令会自动匹配当前系统架构。

```sh
dpkg --print-architecture
sudo apt install "./campuslink_0.3.0_$(dpkg --print-architecture).deb"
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

## Google Drive

### 桌面同步（macOS 和 Windows 默认）

安装并登录 Google Drive 桌面端，在 CampusLink 选择「Google Drive → 桌面同步」。应用会查找 macOS 的 Google Drive 同步目录和 Windows 常见的 G 盘位置。如有多个账号，请先选定同步目录。未识别或使用自定义镜像路径时，点「选择目录」指定桌面端已经同步的文件夹。选择普通文件夹不会自动为它启用云同步。此模式无需导入 OAuth JSON。

左侧为本机，右侧为同步目录。跨栏拖放可以双向复制。双栏底部可以新建文件夹或将选中项目移到系统回收站。在同步目录删除文件会同步影响云端和其他设备。系统无法移到回收站时，应用不会改为永久删除。

![Google Drive 桌面同步，示例文件](docs/sync.png)

### 保存服务器目录到 Google Drive

1. 在「服务器文件」通过 SSH 连接服务器，选中右侧文件或目录，点击「存入云盘」。未选中时可复制当前服务器目录，不能整盘转存服务器根目录。
2. 核对来源和同步账号。选择目标文件夹，或点文件夹加号新建并进入。默认跳过目录中以点开头的隐藏项目，显式选中的项目会保留。确认无敏感文件后再勾选包含隐藏项目。
3. 点击「保存到这里」。CampusLink 经本机 SFTP 复制并保留目录结构和服务器原件，Google Drive 桌面端负责上传。这是一次性复制，不会持续监控服务器。

![存入云盘，示例路径](docs/save-drive.png)

任务提示「已写入同步目录」只表示本地复制结束。保持 SSH 连接直至复制完成，并保持电脑唤醒、联网和 Google Drive 运行直至同步完成。请在 Google Drive 中核实云端进度。大文件请预留本机缓存和临时文件空间。

### API 连接（Ubuntu 默认，可选）

1. 打开 [Google Cloud 控制台](https://console.cloud.google.com/apis/library/drive.googleapis.com)，创建或选择项目，启用 Google Drive API。
2. 在 Google Auth Platform 完成品牌和受众设置。个人测试可选择外部受众并添加自己的 Google 账号作为测试用户。在数据访问权限中添加 `https://www.googleapis.com/auth/drive`。该权限涵盖查看、创建、编辑和删除整个云盘的文件，公开分发共用客户端可能需要 Google 审核。详见 [Drive API 权限说明](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)。
3. 在[客户端页面](https://console.cloud.google.com/auth/clients)创建「桌面应用」类型的 OAuth 客户端，下载 JSON。将文件保存在项目目录之外，请勿上传到仓库或发给他人。
4. 在 CampusLink 侧栏打开「Google Drive → API 连接」，导入 JSON，点击「在浏览器中登录 Google」。检查应用名称和授权范围后决定是否授权。浏览器将通过本机回环地址返回结果。连接需要能访问 Google 服务，学校管理的账号可能受管理员限制。

### API 模式的传输与管理

左栏为本机，右栏可切换「我的云端硬盘」「与我共享」和「共享云端硬盘」。双击进入目录，跨栏拖动或选中后点上传、下载。支持多选和文件夹递归传输。共享视图需先进入有写入权限的文件夹才能上传。工具栏可新建文件夹、重命名或确认移至云端回收站。

![Google Drive 双栏界面，示例账号和文件](docs/drive.png)

大文件分块上传，同一运行会话内可在短暂断网后续传。关闭应用后需重新发起传输。取消任务不会撤回已经完成的项目。Google 文档、表格、演示和绘图会分别导出为 DOCX、XLSX、PPTX 和 PDF，导出受 Google 的格式和大小限制。快捷方式等特殊类型需用网页版处理。

退出账号会清除此设备上的登录凭据。可在连接页移除客户端配置，或前往 [Google 账号连接管理](https://myaccount.google.com/connections)撤销应用权限。测试模式下授权可能过期，请重新登录。

## 服务器文件

在「服务器文件」添加主机、端口和用户名，默认使用密码登录，远程路径为登录目录。首次连接请与管理员核对 SSH 主机指纹，已保存主机的指纹变更时连接将被阻止。

- 密码登录可打开「在此设备上保存密码」。只在连接成功后加密保存，下次点击常用服务器即可重连。密码绑定服务器地址、端口、用户名和主机指纹。编辑连接时可点击「忘记密码」，移除连接也会清除对应的密码。
- 「密钥代理 (SSH Agent)」使用本机代理中已加载的 SSH 私钥进行认证。已配置公钥登录的用户也可直接选择私钥文件。私钥口令不会保存。

若提示「无法更新系统密钥库」，请取消勾选「在此设备上保存密码」后重新连接。v0.3.0 在保存密码失败时会断开已通过认证的连接。

![添加 SSH 服务器](docs/ssh.png)

双击进入目录，或在路径栏输入路径并回车。支持按住 Command / Ctrl 多选、Shift 区间选择、左右拖放和上传下载按钮。文件夹按目录结构递归传输，不跟随符号链接。SFTP 在连接存续时可暂停和继续，连接断开后需重连并重试，重试会从头开始。接收文件先写入临时文件。两栏底部都可新建文件夹和删除项目。服务器使用 SFTP 永久删除文件或空目录，操作前会列出完整位置和选中项目供确认。

![服务器双栏文件管理，示例文件](docs/server.png)

## 数据与构建

Google 桌面客户端配置、刷新令牌与选择保存的 SSH 密码由 Electron safeStorage 加密后存入应用数据目录的 `vault/`。操作系统密钥库不可用时不会回退到明文存储。Ubuntu 桌面需可用的系统密钥库，例如 GNOME Keyring 或 KWallet。Google 登录令牌不会送到界面进程。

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

本机自动化测试只在回环地址建立临时连接，Google Drive 接口使用模拟响应，界面截图中的云端文件与账号为示例。macOS 的 SFTP 往返测试需要系统自带的 sftp-server。开发时可用 `CAMPUS_UI_TEST=1 npm start` 检查隐藏窗口并生成截图。Mac 安装包可运行 `release/CampusLink-darwin-arm64/CampusLink.app/Contents/MacOS/CampusLink --check-startup` 做隔离启动检查。
