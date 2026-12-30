# Hermes Bot 安装与更新

[返回首页](../README.zh-CN.md) · [使用指南](guide.md) · [更新日志](../CHANGELOG.md) · [设置插件](../plugins/hermes-bot-settings/README.md)

---

## 普通用户：安装与自动更新

### 安装与迁移

- 在 Windows x64 上运行 `Hermes-Bot-Setup.exe` 即可按当前 Windows 用户完成安装，原有账户数据目录会自动保留。
- 如果你此前使用的是旧版免安装客户端，请先从系统托盘彻底退出旧程序，再运行安装程序，并改用新创建的快捷方式启动。

### 检查与安装更新

- **检查入口**：登录前可点击左下角「检查更新」；登录后可点击左下角向上箭头、选择「头像 → 检查更新」，或在单聊中直接发送「帮我检查一下软件更新」。
- **后台自动更新**：默认开启（启动约 45 秒后检查一次，之后每 6 小时检查一次）。检测到新版会在后台静默下载，就绪后在左下角显示提示点；关闭自动开关后仍可随时手动检查。
- **安装重启**：确认版本号与更新日志后（建议先保存草稿并结束通话），点击「立即更新并重启」。客户端会自动校验安装包签名、退出所有窗口、完成安装并重新打开。
- **跳过版本**：点击「跳过此版本」后，客户端仍会提示后续新版本。可随时恢复已跳过的版本。
- 更新清单和安装包均从 GitHub Releases 的最新正式版获取，无需填写地址。客户端无需 GitHub 账号即可获取公开更新。
- **配套插件**：进入单聊时自动检测。开启自动更新后，客户端也会定期检查当前智能体的插件版本。安装、启用和升级需要用户确认，详见[安装说明](../plugins/hermes-bot-settings/README.md)。

---

## 维护者指南：构建、签名与发版

### 1. 构建环境与首次初始化

1. 准备 Windows x64、Node.js 24、npm 11、.NET Framework 4.x 编译器，以及与 `hermes-bot-desktop` 同级的 `hermes-agent-main` 源码目录。
2. 在 `hermes-bot-desktop` 目录执行 `npm ci`。
3. **仅首次发布时**执行 `npm run update:init` 生成发布签名密钥；同一发布者后续发版应持续复用该密钥。

### 2. 打包与发布步骤

1. 更新 `package.json` 和 `package-lock.json` 中的版本号（例如 `0.18.0`），并在 `CHANGELOG.md` 中添加对应的二级版本标题与更新说明。
2. 运行 `npm run dist`。构建完成后会生成：
   - 安装程序：`release/Hermes-Bot-Setup.exe`
   - 更新清单：`output/updates/stable.json`
3. 每次发版都必须递增版本号。**先上传安装包，再上传更新清单**，避免新旧文件混用；请勿手工编辑清单文件。对外分发时只需提供安装包下载链接。
4. 建议先在隔离的 Windows 用户环境中验证从上一版本升级成功，再正式公开。

### 3. 通过 GitHub Releases 发布

将 `Hermes-Bot-Setup.exe` 和 `stable.json` 作为同一次[正式发布](https://github.com/peylen/hermes-bot-desktop/releases)的附件，并设为 Latest。客户端固定从 `releases/latest/download/` 获取两份文件，校验清单签名、正式版本号、文件大小与 SHA-256。

如已有 Ed25519 发布私钥，可通过 `HERMES_SIGNING_KEY_FILE` 指定本机 PEM 文件。请妥善保管密钥。

### 4. 签名密钥与自动回滚保护

- **私钥安全**：`update:init` 初始化的私钥保存在 `%LOCALAPPDATA%\HermesBotPublisher\release.dpapi`，由当前 Windows 用户的 DPAPI 保护。切勿将私钥、令牌或网关账号提交至 Git；更换机器或账户前需做好私钥迁移，丢失私钥会导致旧版客户端无法验证新密钥签名的更新。
- **代码签名区分**：内置 Ed25519 签名用于保障应用内更新安全；若希望消除 Windows 首次安装时的未知发布者提示，需另行配置 Authenticode 证书。
- **异常回滚保护**：升级过程中由独立的保护进程监控安装结果，并核对新版启动后的就绪信号与版本号。若安装失败、60 秒内未就绪或启动后 7 秒内异常退出，保护进程会自动回滚至上一版本并跳过问题版本（不影响网关数据与用户偏好；遇到断电、磁盘损坏或系统拦截时可能需要手动重装）。

### 5. 配套插件打包与发版验证

配套插件 [hermes-bot-settings](../plugins/hermes-bot-settings/README.md) 独立维护版本号，运行 `npm run plugin:zip` 可单独生成插件包。

发版前可使用以下命令验证更新链路：

- `npm run test:updates` — 校验签名、正式版来源、旧设置迁移、缓存与跳过状态
- `npm run test:guard` — 模拟安装失败、启动超时与异常退出后的自动回滚
- `npm run test:chat-settings` — 验证聊天内更新与设置入口
- `npm run test:packaged -- "<已安装的 Hermes Bot.exe 路径>"` — 在隔离用户目录检查已安装客户端控件
- `node tests/update-ui.mjs` — 验证登录页更新状态、简化布局与明暗主题
- `node tests/release.mjs` — 使用本地文件模拟分发、签名校验与整包流式下载（不实际安装）

[返回首页](../README.zh-CN.md)
