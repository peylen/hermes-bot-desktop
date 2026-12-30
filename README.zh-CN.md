<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/hermes-bot-dark-zh-CN.png">
  <img src="docs/public/hermes-bot-zh-CN.png" width="100%" alt="Hermes Bot · Hermes Agent 的 Windows 桌面客户端">
</picture>

<p align="center">
  <strong>简体中文</strong> · <a href="README.md">English</a>
</p>

<p align="center">
  <strong>专为自建 Hermes Agent 网关打造的 Windows 桌面客户端。</strong><br>
  以熟悉的即时通讯体验与多个智能体对话、实时语音通话、查看交互式图表卡片，并轻松管理例行任务与扩展能力。
</p>

<p align="center">
  <strong>特别感谢 Grok Bot 团队</strong>为 Hermes Bot 的界面布局和交互设计带来灵感。<br>
  从自然的回复节奏到小角色偶尔的眨眼，这些巧思让人感觉就像在和队友聊天。
  <a href="https://grok.com/product/bot">了解 Grok Bot ↗</a>
</p>

<p align="center">
  <a href="https://github.com/peylen/hermes-bot-desktop/releases/latest/download/Hermes-Bot-Setup.exe"><strong>下载 Windows 版</strong></a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#核心亮点">核心亮点</a> ·
  <a href="docs/guide.md">使用指南</a> ·
  <a href="docs/development.md">从源码构建</a> ·
  <a href="plugins/hermes-bot-settings/README.md">设置插件</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/desktop-dark-zh-CN.png">
  <img src="docs/public/desktop-zh-CN.png" width="100%" alt="Hermes Bot 桌面主界面，左侧列出分组后的多个智能体，右侧为会话窗口">
</picture>

## 核心亮点

- **轻量纯粹的远程客户端** — 通过 HTTPS/WSS 连接你自建的 Hermes 网关。所有智能体、模型和工具都在服务端运行，客户端不会在本机安装 Python，也不会开放本地命令执行。
- **高效的多智能体协作** — 支持置顶、分组管理、拖拽排序、多窗口与群聊。在输入框键入 `@` 即可快速提及智能体、群成员、工作区文件或技能。
- **实时语音通话与听写** — 单聊一键开启实时语音对话（支持 GPT-Live、Grok Voice、Gemini Live、ElevenLabs Realtime 及分轮回退），支持随时插话与临时字幕；按住 `Ctrl+D` 即可语音转文字输入。
- **工作过程透明可控** — 实时查看工具调用进度与耗时，支持在输入框旁快速切换命令审批模式（手动 / 智能 / 关闭）与会话模型、推理强度，敏感操作一键确认。
- **全能附件预览与资料库** — 支持拖拽发送图片、音视频、PDF、表格与代码，内置预览和图片标注；点击会话标题即可在「资料库」中按类型检索与星标收藏资源。
- **例行任务与远程桌面** — 用自然语言即可让 Bot 安排定时任务，在右侧「动态」中统一管理；支持通过 noVNC 查看或接管远端 Bot Desktop 屏幕。
- **连接管理与 Hermes Market** — 集中管理各智能体的外部服务账号、MCP 服务与消息渠道，并在 Hermes Market 中直接浏览与安装插件和技能。

## 角色动画与可视化卡片

<p align="center">
  <img width="48%" src="docs/public/create-bot-zh-CN.webp" alt="新建 Bot 时预览 14 种带动作的职业角色与主题配色">
  <img width="48%" src="docs/public/visual-cards-zh-CN.webp" alt="在柱状图、折线图之间自由切换，悬停查看数值并切换多日天气">
</p>

- **14 种动态职业角色** — 按 `Ctrl+N` 新建 Bot，自由挑选带动作效果的职业头像与主题强调色，让办公、设计、开发、数据分析等助手一目了然。
- **交互式可视化卡片** — 直接把数据生成图表、可排序表格、清单或天气卡片（例如发送：「把周一 12 单、周二 18 单、周三 15 单画成折线图」）。切换视图、排序筛选或查看明细均在本地完成，**不消耗额外的模型调用**。

## 快速开始

1. **下载安装** — 前往 [Releases](https://github.com/peylen/hermes-bot-desktop/releases) 下载并在 Windows x64 上运行 `Hermes-Bot-Setup.exe`。
2. **连接网关** — 填写你的 Hermes 网关地址（例如 `https://hermes.example.com`），使用 Hermes 网页版账号登录即可开始使用。
3. **保持更新** — 默认支持后台静默下载与签名校验更新，也可以随时在左下角手动检查更新。

如果你希望从源码自行编译，请查看[开发与构建指南](docs/development.md)。

## 文档导航

| 文档 | 说明 |
| --- | --- |
| [使用指南 (中文)](docs/guide.md) · [User Guide (EN)](docs/guide.en.md) | 登录连接、快捷键、可视化卡片、语音通话、审批、资料库与设置详解 |
| [安装与更新](docs/updates.md) | GitHub 自动更新、失败回滚机制与发布者发版流程 |
| [开发与构建](docs/development.md) | 开发环境搭建、本地运行、测试套件与源码发布前隐私检查 |
| [设置插件](plugins/hermes-bot-settings/README.md) | 可选服务端插件，让智能体可查询客户端能力并在聊天中唤起设置卡片 |

## 许可证

Copyright (c) 2026 peylen

Hermes Bot 及其设置插件采用 [GNU 通用公共许可证第 3 版](LICENSE)（`GPL-3.0-only`），仅适用第 3 版，不提供任何担保。[Hermes Agent](LICENSE-Hermes.txt)、[Inter 字体](LICENSE-Inter.txt) 等第三方组件仍适用各自的许可证。
