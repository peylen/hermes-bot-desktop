# 开发与构建

[返回首页](../README.zh-CN.md) · [使用指南](guide.md) · [安装与更新](updates.md) · [设置插件](../plugins/hermes-bot-settings/README.md)

## 环境准备

- **系统与运行时**：Windows x64、Node.js 24、npm 11
- **上游源码**：将 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 源码仓库命名为 `hermes-agent-main`，与 `hermes-bot-desktop` 放在同一个父目录下：

```text
workspace/
├── hermes-agent-main/
│   └── apps/
│       ├── desktop/
│       └── shared/
└── hermes-bot-desktop/
    └── package.json
```

构建时会自动读取上游的共享 JSON-RPC 通道、桌面协议适配器和市场目录，无需在 `hermes-agent-main` 中执行任何 `npm` 命令；打包后的客户端可完全独立运行。

## 本地开发

在 `hermes-bot-desktop` 目录下安装依赖并启动：

```powershell
npm ci
npm run dev
```

启动后从登录页[连接你的 Hermes 网关](guide.md#登录与连接)。如需构建 Windows 安装包与更新清单，请参阅[安装与更新 · 维护者发版指南](updates.md#维护者指南构建签名与发版)。

## 测试与验证

### 基础检查

```powershell
npm test        # 单元测试
npm run smoke   # 冒烟测试
```

开发测试使用隔离的临时目录与本机回环模拟服务，UI 回归截图保存在 `output/playwright`。涉及音视频的测试会调用 `PATH` 中的 FFmpeg 生成静音样本。

<details>
<summary>完整集成与 UI 测试命令</summary>

```powershell
npm run test:chat        # 聊天窗口与消息交互
npm run test:stream      # 流式输出与跟随
npm run test:sync        # 会话同步
npm run test:light       # 浅色主题
npm run test:files       # 附件预览与标注
npm run test:design      # 视觉样式规范
npm run test:library     # 会话资料库
npm run test:composer    # 输入框与提及补全
npm run test:picker      # 模型与角色选择器
npm run test:detail      # 右侧详情与弹窗
npm run test:live        # 实时语音流程
npm run test:natural     # 自然分段回复
npm run test:panes       # 分栏拖拽与折叠
npm run test:drop        # 拖拽上传
npm run test:recordings  # 语音录制与转写
npm run test:gateway     # 网关连接与重连
npm run test:controls    # 审批、澄清与停止控制
npm run test:login       # 登录页与会话状态
npm run test:language    # 三语切换、草稿保留与托盘
npm run test:visual      # 可视化消息卡片
npm run test:hub         # 连接与 Hermes Market
```

**打包后回归测试：**

```powershell
npm run test:updates     # 更新签名、通道与回退
npm run test:guard       # 升级保护与异常回滚
npm run test:packaged    # 已安装客户端端到端校验
```

**国际化说明：** 界面静态文案集中在 `src/i18n/messages.json`，以简体中文为键，依次提供英文与繁体中文。界面统一通过 `ui()` 函数翻译，动态传入的 Bot 名称、文件路径与用户内容不会被二次翻译。

</details>

<details>
<summary>测试环境与实际网关的差异</summary>

- 大多数集成测试运行在本地模拟网关上，实际服务器的权限、模型能力、STT/TTS 配置及远端 Bot Desktop（noVNC）需连接真实网关确认。
- 跨所有会话的全库检索、云电脑托管与跨网关群组不在当前版本范围内。

</details>

## 发布源码前的隐私自检

在公开提交或打包分享源码前，建议执行以下两条命令：

```powershell
npm run check:privacy   # 检查候选源文件与暂存区中是否包含常见密钥、凭据或聊天导出
npm run source:zip      # 自检通过后生成并校验可公开的源码包 output/hermes-bot-source.zip
```

**注意事项：**
- 测试截图、开发笔记、个人指令、聊天导出、密钥与环境配置默认被 `.gitignore` 排除。新增需要公开的源码类型或 `docs/public/` 图片，请在 `.gitignore` 中逐项添加精确例外，不要放行整个截图目录。
- `output/hermes-bot-source.zip` 仅打包当前客户端工作区允许公开的文件，不包含上游源码、安装包和 Git 历史。
- 自动扫描只能拦截常见模式，提交前仍请人工复核 `git diff --cached` 与公开图片内容，切勿提交包含个人聊天记录、网关凭据或本地测试数据的文件。

[返回首页](../README.zh-CN.md)
