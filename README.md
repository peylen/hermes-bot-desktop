<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/hermes-bot-dark.png">
  <img src="docs/public/hermes-bot.png" width="100%" alt="Hermes Bot · Windows desktop client for Hermes Agent">
</picture>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> · <strong>English</strong>
</p>

<p align="center">
  <strong>A native Windows desktop client for your self-hosted Hermes Agent gateway.</strong><br>
  Chat with multiple agents, start real-time voice calls, visualize data as interactive cards, and manage scheduled tasks — all in a clean, messaging-first workspace.
</p>

<p align="center">
  <strong>Special thanks to the Grok Bot team</strong> for inspiring the layout and interactions in Hermes Bot.<br>
  We love how a well-timed reply or a playful blink makes it feel like you’re chatting with a teammate.
  <a href="https://grok.com/product/bot">Explore Grok Bot ↗</a>
</p>

<p align="center">
  <a href="https://github.com/peylen/hermes-bot-desktop/releases/latest/download/Hermes-Bot-Setup.exe"><strong>Download for Windows</strong></a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#highlights">Highlights</a> ·
  <a href="docs/guide.en.md">User Guide</a> ·
  <a href="docs/guide.en.md#build-from-source">Build from Source</a> ·
  <a href="plugins/hermes-bot-settings/README.md">Settings Plugin</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/desktop-dark.png">
  <img src="docs/public/desktop.png" width="100%" alt="Hermes Bot desktop workspace showing the sidebar of agents and an active chat">
</picture>

## Highlights

- **Lightweight & Remote-First** — Connects directly to your own Hermes gateway over HTTPS/WSS. All agents, models, and tools run on the server; nothing installs Python or runs local shell commands on your PC.
- **Messaging-Style Multi-Agent Workspace** — Organize bots with pins, custom groups, drag-and-drop sorting, and group chats. Type `@` to mention other agents, group members, files, or skills.
- **Real-Time Voice & Dictation** — Jump into live voice calls (GPT-Live, Grok Voice, Gemini Live, ElevenLabs Realtime, or turn-based fallback) with barge-in and live captions, or hold `Ctrl+D` to dictate into any chat.
- **Transparent Progress & Approvals** — Follow live tool execution and elapsed time inline, switch approval modes (Manual / Smart / Off) or models per chat, and review actions before they run.
- **Rich Previews & Session Library** — Drag and drop images, videos, audio, PDFs, spreadsheets, and code with built-in preview and image annotation. Browse and star shared files and links in the session Library.
- **Scheduled Tasks & Remote Screen** — Schedule recurring reminders in chat or the sidebar panel, and view or take control of a remote Bot Desktop via noVNC.
- **Connections & Hermes Market** — Link external services, MCP servers, and messaging channels per agent, and browse or install plugins and skills from Hermes Market.

## Avatars & Visual Cards

<p align="center">
  <img width="48%" src="docs/public/create-bot.webp" alt="Preview animated bot avatars and color palettes when creating a new bot">
  <img width="48%" src="docs/public/visual-cards.webp" alt="Switch between bar charts, line charts, and interactive weather forecast cards">
</p>

- **14 Animated Role Avatars** — Press `Ctrl+N` to create a bot and pick an animated character and accent color to tell your assistants apart at a glance.
- **Interactive Visual Cards** — Ask for a chart, table, checklist, or weather forecast (for example: *"Make a line chart of orders for Monday (12), Tuesday (18), and Wednesday (15)."*). Switching chart types, sorting tables, or browsing days runs locally with **zero extra model calls**.

## Quick Start

1. **Install** — Download and run `Hermes-Bot-Setup.exe` on Windows x64 from [Releases](https://github.com/peylen/hermes-bot-desktop/releases).
2. **Sign in** — Enter your Hermes gateway URL (e.g., `https://hermes.example.com`) and sign in with your Hermes web app account.
3. **Stay up to date** — Automatic signed updates run quietly in the background, or check manually anytime from the bottom-left menu.

Want to compile it yourself? See [Build from Source](docs/guide.en.md#build-from-source).

## Documentation

| Document | Description |
| --- | --- |
| [User Guide (EN)](docs/guide.en.md) · [使用指南 (中文)](docs/guide.md) | Everyday workflows, shortcuts, voice calls, visual cards, approvals, and settings |
| [Installation & Updates (中文)](docs/updates.md) | Signed releases on GitHub, rollback safety, and release steps |
| [Development & Build (中文)](docs/development.md) | Local dev setup, test suites, and pre-release privacy checks |
| [Settings Plugin (中文)](plugins/hermes-bot-settings/README.md) | Optional gateway plugin enabling agents to query client features and open setting cards |

## License

Copyright (c) 2026 peylen

Hermes Bot and its settings plugin are licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). They are provided without warranty. Third-party components retain their own licenses, including [Hermes Agent](LICENSE-Hermes.txt) and [Inter](LICENSE-Inter.txt).
