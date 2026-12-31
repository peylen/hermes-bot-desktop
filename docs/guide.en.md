# Hermes Bot User Guide

[Home](../README.md) · [简体中文](guide.md) · [Updates (中文)](updates.md) · [Development (中文)](development.md) · [Settings Plugin (中文)](../plugins/hermes-bot-settings/README.md)

**Contents:** [Sign In](#sign-in) · [Workspace and Shortcuts](#workspace-and-shortcuts) · [Chat and Mentions](#chat-and-mentions) · [Visual Messages](#visual-messages) · [Voice Calls and Dictation](#voice-calls-and-dictation) · [Progress, Approvals, and Models](#progress-approvals-and-models) · [Attachments and Library](#attachments-and-library) · [Bots, Tasks, and Remote Screen](#bots-tasks-and-remote-screen) · [Connections and Market](#connections-and-market) · [Preferences, Quick Settings, and Security](#preferences-quick-settings-and-security) · [Updates](#updates) · [Build from Source](#build-from-source)

> Screenshots in this guide use demo data. The installed app requires your own Hermes Agent gateway.

---

## Sign In

Hermes Bot is a native Windows x64 desktop client. All agents, models, and tools run on your remote gateway — the client does not install Python, run a local agent, or expose local command execution.

1. Run `Hermes-Bot-Setup.exe` to install (the installer is currently unsigned; verify your download source).
2. Enter your Hermes gateway base URL (for example, `https://hermes.example.com`, or `https://example.com/hermes` if hosted behind a reverse-proxy subpath). Remote gateways require HTTPS/WSS; loopback addresses allow HTTP.
3. Sign in with your Hermes web app account. If password sign-in is not yet configured on your server, an administrator can set it up with `hermes webapp password`.

You can also [check for updates](#updates) from the bottom-left corner before signing in.

<details>
<summary>Saved sessions and reverse proxy notes</summary>

- Checking **Keep me signed in on this PC** stores only the gateway URL, account identifier, and session cookie encrypted via Windows `safeStorage` — your password is never saved locally. Sign out anytime from **Profile → Account** at the bottom left to clear local session data.
- Behind a reverse proxy (Nginx, Caddy, etc.), make sure WebSocket upgrades and subprotocol headers are forwarded for `/api/ws`.

</details>

---

## Workspace and Shortcuts

Hermes Bot uses a familiar three-pane messaging layout: your bot and group roster on the left, the active conversation in the center, and details, tasks, and the session library on the right.

- **Flexible panes**: Drag either divider to resize (double-click to reset). Narrow the left pane into a compact avatar rail, or drag the right pane all the way out to collapse it — click the chat title at the top to reopen it anytime.
- **Organize conversations**: Right-click any item to pin, group, mark unread, open in a new window, or hide. Drag to reorder or move across groups, and hover pinned avatars to preview the latest message.
- **Global search**: Press `Ctrl+K` or `Ctrl+F` to search bots, groups, apps, plugins, skills, settings, and loaded messages at once.

### Keyboard Shortcuts

| Action | Shortcut / Entry |
| --- | --- |
| New bot | `Ctrl+N` or `+` at top left |
| New group chat | `Ctrl+Shift+N` (pick at least 2 members) |
| Global search | `Ctrl+K` or `Ctrl+F` |
| Open settings | `Ctrl+,` |
| View & customize shortcuts | `Ctrl+/` |
| Toggle read / unread | `Ctrl+Shift+U` |
| Send / line break | `Enter` to send, `Shift+Enter` for a newline (configurable to `Ctrl+Enter` in Settings) |
| Voice dictation | Hold `Ctrl+D`, speak, release to insert at cursor (`Esc` to cancel) |

---

## Chat and Mentions

- **Uninterrupted flow**: In direct chats, you can keep sending follow-up messages even while a bot is still replying or running tools. Clicking **Stop** cancels generation while keeping your unsent draft (tasks or reminders already accepted by the gateway are not automatically reverted).
- **Replies & rich formatting**: Hover or right-click any message to reply, copy, or read aloud. Messages render Markdown tables (copyable as TSV, HTML, or Markdown), syntax-highlighted code blocks, LaTeX math, and Mermaid diagrams. Long messages you send (~30+ lines) fold neatly with an **Expand** toggle; agent responses always show in full.
- **Natural message breaks**: Enabled by default under **Settings → General → Chat**. Agents report verified milestones, material changes and decisions that need you. Expand work status for individual operations or ask the agent to report every step. Turn it off to restore single-bubble responses.
- **Share**: Click **Share** at the top right of a chat to copy the loaded transcript to your clipboard without creating any public link.

### Mentions (`@`)

Type `@` in the composer, pick an item with the arrow keys, and press `Enter`:

- **Direct chats**: Reference workspace files and folders (press `Tab` on a folder to drill in), skills, plugins, groups, scheduled tasks, or other bots. When your agent has permission to contact another bot, the message displays that bot's avatar and delivery status; click the name to jump straight to their chat.
- **Group chats**: Type `@` to mention group members. Open the top header to add or remove members.

<img src="public/mentions.png" width="100%" alt="The mention menu in a direct chat listing bots, groups, and workspace files">

---

## Visual Messages

Visual messages turn structured answers into interactive cards across five types: **bar charts, line charts, sortable tables, multi-day weather forecasts, and checklists**.

- **How to enable**: Open the `+` menu next to the composer or go to **Settings → General → Chat** to toggle **Visual messages** (a local preference, off by default). You can also ask once in chat (e.g., *"Show this week's expenses as a visual card"*) or ask the client to turn visual mode on.
- **Local interaction, zero extra calls**: Switch between bar charts, line charts, and tables, sort columns, toggle °C / °F, or expand checklist items right inside the bubble with **no additional model calls**. Turning the preference off keeps existing cards interactive.

<details>
<summary>Advanced: Visual card tag format</summary>

When supported by the gateway, the client instructs the model to emit compact `<h-card>` tags, while the client handles all styling, icons, and interactivity (no scripts or external styles ever run inside cards):

```html
<h-card type="bar" title="Waitlist" unit="people">Thu|32;Fri|56;Sat|125;Sun|68</h-card>
<h-card type="line" title="Weekly orders">Mon|22;Tue|31;Wed|27</h-card>
<h-card type="table" title="Budget">Item|Cost|Owner;Gear|2400|Chen;Materials|680|Lin</h-card>
<h-card type="weather" title="Hangzhou">Sat|Sunny|18|26;Sun|Cloudy|16|23</h-card>
<h-card type="list" title="Itinerary">09:00|Depart|Meet at East Gate;10:30|Tour|Bring booking code</h-card>
```

Up to 8 cards per message are rendered (up to 24 chart points, 14 forecast days, or 8 columns × 60 rows per table); out-of-range blocks fall back to plain text.

</details>

---

## Voice Calls and Dictation

- **Real-time voice calls**: Click the waveform icon in a direct chat to call your agent. By default, Hermes Bot follows the bot's gateway voice settings and connects to **GPT-Live, Grok Voice, Gemini Live, or ElevenLabs Realtime**, falling back to turn-based voice chat when no live engine is configured.
  - Supports barge-in (interrupt while the bot speaks), live captions, mute, and per-bot engine selection (via the `+` menu or by right-clicking the waveform).
  - Tool tasks triggered during a voice call run in the underlying direct chat, with any approval prompts shown inline.
- **Dictation**: Click the microphone icon (or hold `Ctrl+D`, speak, and release) to transcribe speech directly into the composer at your cursor — works in both direct and group chats.
- **Privacy**: Audio recordings and call transcripts are never saved to local disk; the call duration indicator lives only in memory for the current session.

---

## Progress, Approvals, and Models

- **Live work progress**: While an agent is busy, click the status line next to the bot to inspect active tools, step summaries, partial file diffs, and elapsed time. Choose between **Detailed** (shows specific targets) and **Smart** (concise intent summary) under **Settings → General → Chat → Work status**.
- **Command approvals**: Click the shield icon beside the direct-chat composer to check or switch the bot's approval mode:
  - `?` **Manual** — Ask before running sensitive commands.
  - `✓` **Smart** — Auto-approve safe actions, prompt for higher-risk ones.
  - `/` **Off** — Run without prompting (use only in trusted environments).
- **Per-chat model & reasoning effort**: Click the model selector on the right of the composer to switch providers, models, or reasoning effort for the current conversation. To change a bot's default model permanently, use the gear icon in the right details pane.

---

## Attachments and Library

- **Drag, paste, or pick**: Drop files anywhere in the chat window or click `+`. Files stay in your draft until you hit Send — up to **8 files per message, 20 MiB each** (zip folders before uploading).
- **Built-in previews & annotation**:
  - Preview images, videos, and audio right in the chat; annotate images with undo and save as PNG; adjust playback speed and volume on media cards.
  - Read PDFs (zoom & paginate), Excel / CSV / TSV spreadsheets (read-only with cell selection and `Ctrl+C` copy), JSON, Markdown, static HTML, and source code.
  - Expand the chat bar from inside any file preview to ask follow-up questions about that file.
- **Session Library**: Click the chat title at the top to open the **Library** tab and filter loaded media, files, and web links, or star items locally for quick access. Hovering a GitHub repository link previews public repo metadata.

---

## Bots, Tasks, and Remote Screen

### Bots & Group Chats

- Press `Ctrl+N` to create a bot and pick from **14 animated role avatars** and color themes. Each new bot creates a remote profile on your gateway while reusing shared credentials.
- Click the top chat header and open the gear icon to configure a bot's name, avatar, default model, role instructions, toolsets, MCP servers, skills (**Knowledge** tab), and **Advanced Settings**.
- Press `Ctrl+Shift+N` to create a group chat with bots on the same gateway. Use **Hide** to tidy your sidebar without deleting data; **Delete bot** removes the remote profile after confirmation.

### Scheduled Tasks

- Ask a bot in a direct chat to set a reminder. Once confirmed, a clock badge and task name appear in the conversation — click it to jump straight to the task in the right-hand **Activity** pane.
- Create, edit, pause, resume, or delete daily, weekday, weekly, interval, one-time, or custom schedules directly in the **Activity** pane. Schedules execute in the gateway's time zone and display next run times in your local time.

### Remote Screen

When Bot Desktop is enabled on the remote host, open the chat header to connect via built-in noVNC. Sessions start in view-only mode; when permitted by the gateway, you can take control on demand and release it automatically upon closing the view.

While in control, select the remote input and press `Ctrl+V` or click the paste button in the bottom bar. For terminals, use `Ctrl+Shift+V`. Only plain text is sent from this computer on an explicit paste. No plugin is required. The remote clipboard is never copied back. Unicode text requires extended clipboard support on the remote server.

---

## Connections and Market

Click the four-square icon at the bottom left to switch between **Connections** and **Hermes Market**.

### Connections

Select an agent to link external services (Gmail, Notion, Slack, etc.), model providers, remote MCP servers, tool permissions, and messaging channels such as Telegram.

<img src="public/connections.png" width="100%" alt="Connections view displaying service categories and recommended integrations">

### Hermes Market

Browse plugins and skills by category or source, or search your gateway's configured skill sources directly. Sources and commit revisions are checked before installation; manage enabled items from **Installed** at the top right.

<img src="public/market.png" width="100%" alt="Hermes Market catalog showing plugins, skills, and category filters">

---

## Preferences, Quick Settings, and Security

### Appearance, Language & System Tray

- **Language**: Follows your Windows display language automatically (**English, 简体中文, 繁體中文**), or switch manually from the sign-in screen or **Settings → General → Appearance**.
- **Themes**: Light, Dark, or Follow System, with per-bot or fixed accent colors.
- **System tray & notifications**: Enable **Minimize to tray** or **Keep in tray on close** independently under **Settings → General → Startup & layout**. Configure reply, approval, and sound alerts under **Notifications** (message bodies stay hidden for privacy).
- **Bulk bot settings**: Under **Model**, **Permissions**, **Voice**, and **Advanced Settings**, switch scope to **All agents** to update shared settings across multiple bots at once with a diff review before saving.

### Quick Settings in Chat

Send plain requests in a direct chat to open setting panels or apply local preferences immediately without consuming model calls:

- Open a panel: *"Open notification settings"*, *"Open local preferences"*, or *"Open memory settings for this agent"*.
- Apply changes directly: *"Enable desktop notifications"*, *"Switch to light mode"*, or *"Set message font size to 16"* (with one-click undo inside the card).

To let an agent inspect client capabilities, check for updates, or propose setting cards during natural conversation, install the optional [Settings Plugin](#settings-plugin) on your gateway.

### Secure Web Login & Vault Prompts

When a browser-enabled agent needs to sign in to a website, enter a one-time code, or unlock 1Password / Bitwarden, the composer automatically switches to a **dedicated secure form**.

- Always verify the target website and gateway shown on the form. **Never paste passwords, master passwords, or verification codes into a regular chat message.**
- Credentials entered in the form are sent only to the pending vault request — never stored in chat history — and clear automatically if you switch chats or disconnect. Only HTTPS sites and loopback URLs are supported.

---

## Updates

Automatic updates are enabled by default and download signed packages in the background. You can also check manually anytime from the bottom-left menu (or by sending *"Check for updates"* in a direct chat). Review the changelog, finish any active calls, and click **Update and restart**.

Updates come directly from the latest stable release on GitHub. For release signing and rollback recovery details, see [Installation & Updates (中文)](updates.md).

---

## Build from Source

Requires **Windows x64**, **Node.js 24**, and **npm 11**. Place the [Hermes Agent](https://github.com/NousResearch/hermes-agent) repository in a sibling folder named `hermes-agent-main` alongside `hermes-bot-desktop` (the build reads `apps/shared` and `apps/desktop` from upstream):

```text
workspace/
├── hermes-agent-main/
│   └── apps/
│       ├── desktop/
│       └── shared/
└── hermes-bot-desktop/
    └── package.json
```

Then run in `hermes-bot-desktop`:

```powershell
npm ci
npm run dev
```

See [Development & Build (中文)](development.md) for packaging, test suites, and pre-release checks.

---

## Settings Plugin

In a direct chat, select **Enable the full desktop experience** or go to **Check for updates** to review and install the plugin. If the gateway cannot access the repository, export the ZIP under **Manual installation**.

The optional `hermes-bot-settings` plugin runs on your Hermes gateway and lets agents inspect supported desktop capabilities, check for client updates, and suggest setting cards for you to confirm and apply. See [Plugin Installation & Details (中文)](../plugins/hermes-bot-settings/README.md).

[Back to Home](../README.md)
