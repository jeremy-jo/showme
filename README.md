<p align="center">
  <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/logo.png" alt="ShowMe logo" width="96" height="96" />
</p>

<h1 align="center">ShowMe</h1>

<p align="center">
  <strong>Show, don’t tell — inside your AI chat.</strong><br />
  A zero-bloat, pen- and touch-ready visual sketch canvas built on the open
  <a href="https://github.com/modelcontextprotocol/ext-apps">MCP Apps</a> standard (<code>io.modelcontextprotocol/ui</code>).
</p>

<p align="center">
  <a href="#how-it-works">How It Works</a> ·
  <a href="#compatibility-matrix">Compatibility</a> ·
  <a href="#install-pick-the-easiest-path">Install</a> ·
  <a href="#security--privacy">Security</a> ·
  <a href="https://github.com/jeremy-jo/showme/blob/main/docs/LAUNCH_COPY.md">Launch Copy</a>
</p>

---

Agents love good direction, and sometimes a picture really is worth a thousand words, and this app lets you speak to your agent "visually" with a super simple canvas to direct your agent beyond words.

For me, I often find myself clipping screenshots, sharing links, or sketching ideas on paper (and taking a photo) or in tools like Figma. When the change is small, though, switching apps feels like too much friction; I just want to scribble it directly inside my session. That’s why I built **ShowMe**.

I use a variety of AI tools, and lately I’ve been using Google’s **Antigravity** for many personal projects. They also have a great web view, which makes it easy to work from around the house on my phone, so being able to grab my Apple Pencil and my iPhone Duo and sketch a change right inside the chat has been super handy. Because ShowMe is built on the open MCP Apps standard, the same tiny canvas works in Antigravity, Claude, Cursor, ChatGPT, or a standalone browser.

## Why ShowMe?

- **Built for quick visual intent, not bloated whiteboards.** No accounts, no watermarks, no megabyte diagramming runtime. One self-contained HTML bundle (~68 KB gzipped, zero external dependencies).
- **Raw Pointer Events for every pen & touch device.** Uses `pointerType` (`pen` / `touch` / `mouse`), stylus pressure curves, and `getCoalescedEvents()` for responsive ink, plus a stylus-detected **Pen only (palm rejection)** toggle.
- **Non-destructive screenshot annotation.** Paste (`Cmd/Ctrl+V`), drag & drop, or pick a screenshot. The eraser operates on a separate offscreen ink layer so you never erase your background image.
- **Smart inline vs. pop-out browser fallback.** Automatically checks `io.modelcontextprotocol/ui` via MCP `clientCapabilities`: UI-capable hosts render inline right in chat; terminal CLIs automatically return a local browser link; hybrid mobile/desktop users can opt into expiring Wi-Fi links with `SHOWME_LAN_FALLBACK=1` (or ask for `open_mobile_canvas` anytime).
- **100% local & MIT licensed.** Zero cloud relay, zero telemetry, zero third-party branding.

---

## How It Works

Ask for the canvas in plain English (or invoke `/sketch`), and ShowMe opens right inside your conversation:

<p align="center">
  <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/canvas-clean.png" alt="Clean ShowMe canvas with compact toolbar, dot grid, note field, and Save/Attach action" width="820" />
</p>

### Example 1 — Freehand Sketch → UI Wireframe

> *"This is a sketch for a site that has new and upcoming UI widgets for agentic design. I just need a rough wireframe mock, something that looks modern and friendly and a dark mode aesthetic."*

| Sketch (Dark Paper + Chalk Ink) | Output |
|---|---|
| <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/example1-sketch.png" alt="Hand-drawn dark-mode wireframe sketch with logo, nav links, mega-menu dropdown, SALE box, and search bar" width="400" /> | <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/example1-output.jpg" alt="Modern dark-mode AgenticUI wireframe mockup generated from the hand-drawn sketch" width="400" /> |

### Example 2 — Annotate an Imported Graphic → Updated Outcome

Paste (`Cmd/Ctrl+V`), drag & drop, or preload an existing image straight onto the canvas. The eraser only touches the ink layer, so you can iterate freely without damaging the underlying graphic.

> *"Can you move the nav items over to the right and in the background of that main hero box, a water and beach scene?"*

| Annotated Graphic | Updated Outcome |
|---|---|
| <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/example2-annotated.png" alt="AgenticUI wireframe annotated with a red box and arrow moving nav links right, plus a white ocean horizon and palm tree drawn over the hero box" width="400" /> | <img src="https://raw.githubusercontent.com/jeremy-jo/showme/main/assets/example2-output.jpg" alt="Updated AgenticUI mockup with right-aligned nav, aligned mega-menu caret, and twilight ocean beach hero background" width="400" /> |

*(In UI-capable hosts, the canvas attaches a `showme://sketch/...` PNG resource link + your optional note directly onto your next message. Any vision model without `updateModelContext` can call `get_latest_sketch` to pull the same PNG.)*

---

## Compatibility Matrix

ShowMe adapts cleanly to whichever harness, app, CLI, or OS you’re using:

| Harness / Client | Inline MCP App | Side Pane | Browser Pop-Out Fallback | Notes |
|---|:---:|:---:|:---:|---|
| **Google Antigravity Desktop App** | Yes | Yes (`+` menu) | Optional (`SHOWME_LAN_FALLBACK=1`) | `open_canvas` renders inline; `open_canvas_pane` adds the side-pane tab |
| **Google Antigravity Web (`antigravity.google.com`)** | Yes | Yes | Optional (`SHOWME_LAN_FALLBACK=1`) | Works cleanly with touch & stylus right in a mobile/tablet browser |
| **Google Antigravity Mobile App** (iOS / Android / Duo) | Not yet | — | Yes (`open_mobile_canvas` or `SHOWME_LAN_FALLBACK=1`) | Use the web view for inline canvas, or tap the tokenized Wi-Fi link |
| **Google Antigravity CLI (`agy`)** | No | — | **Auto** (localhost URL) | Auto-detected via missing `io.modelcontextprotocol/ui` capability |
| **Claude Desktop & Claude Web** | Yes | — | Optional | Standard SEP-1865 MCP App iframe |
| **Claude Code (CLI)** | No | — | **Auto** (localhost URL) | Opens local canvas URL; agent reads PNG via `get_latest_sketch` |
| **Cursor** | Yes | — | Optional | Renders inline when MCP Apps UI is enabled; falls back cleanly otherwise |
| **ChatGPT (MCP Apps–enabled tiers)** | Yes | — | Optional | Uses standard `ui://` resource + `RESOURCE_MIME_TYPE` |
| **Standalone Browser (`--open` / `--lan`)** | — | — | **Direct** | No MCP host needed — saves PNG to `~/.showme/sketches/` and copies path |

### Operating Systems & Input Devices

| Platform | Pen / Stylus | Touch | Mouse / Trackpad |
|---|:---:|:---:|:---:|
| **macOS** (desktop, Sidecar, touch) | Yes (via Sidecar / browser) | Yes | Yes |
| **Windows 10 / 11** (Surface, touch laptops) | Yes (pressure + palm rejection) | Yes | Yes |
| **Linux** (desktop, touchscreens, Wayland/X11) | Yes (where browser exposes Pointer Events) | Yes | Yes |
| **iPadOS** (Apple Pencil in browser / web view) | Yes (pressure + coalesced events) | Yes | Yes |
| **iOS** (iPhone / iPhone Duo) | Yes (iPhone Duo pen) | Yes | — |
| **Android** (tablets & phones, S Pen / USI) | Yes (pressure + palm rejection) | Yes | — |

> **Switching between desktop & mobile mid-conversation?**  
> An MCP server talks to your host machine — it can’t tell if you switched from your laptop to a native mobile app inside the same chat. Set `SHOWME_LAN_FALLBACK=1` (or pass `--lan-fallback`) to always print an expiring, token-protected Wi-Fi fallback link underneath the inline canvas, or ask for `open_mobile_canvas` whenever you need one.

---

## Install (Pick the Easiest Path)

### Option 1 — Easiest for designers & PMs: Ask your AI to install it

No terminal commands required. Paste this one sentence into **Google Antigravity**, **Claude Code**, or **Cursor** and let your assistant set it up for you:

```text
Add the @jeremyjo/showme-mcp MCP App server (via npx -y @jeremyjo/showme-mcp) so I can sketch visuals in chat, and let me know when it's ready to use.
```

*(Requires [Node.js 20+](https://nodejs.org/) on your computer — if you don't have it, your assistant can help install it.)*

### Option 2 — One-line run (no cloning or building)

```bash
npx -y @jeremyjo/showme-mcp --open   # Try it instantly in your browser
npx -y @jeremyjo/showme-mcp --lan    # Open with a token-protected Wi-Fi link for phone/iPad/iPhone Duo
```

### Everyday use (no commands to memorize)

Once installed, just talk normally:

1. **Say:** *"Let me sketch this"* or *"Open the ShowMe canvas."*
2. **Draw or mark up:** Sketch with a pen, finger, or mouse — or paste (`Cmd/Ctrl+V`) / drag a screenshot onto the canvas to annotate it.
3. **Send it:** Tap **Attach**, type what you want in your regular chat box (the optional caption box inside the canvas is just for labeling your sketch!), and hit **Send**.

> **On a phone, iPad, or iPhone Duo?**  
> If your AI app's web view supports MCP Apps (like `antigravity.google.com` or Claude on the web), the canvas opens right inside chat. If you're in a native mobile app that doesn't show it yet, just say *"give me a mobile link"* (or enable `SHOWME_LAN_FALLBACK=1`) to draw in your mobile browser.

---

<details>
<summary><strong>Manual setup (for developers &amp; custom configs)</strong></summary>

<br />

Requirements: **Node.js >= 20**.

#### Claude Code (one command)

```bash
claude mcp add showme -- npx -y @jeremyjo/showme-mcp
```

#### Claude Desktop / Cursor (`mcp.json`)

```json
{
  "mcpServers": {
    "showme": {
      "command": "npx",
      "args": ["-y", "@jeremyjo/showme-mcp"]
    }
  }
}
```

#### Google Antigravity (Plugin — includes MCP App + `showme` skill)

```bash
git clone https://github.com/jeremy-jo/showme.git
cd showme
npm install && npm run build && npm run test:mcp
ln -s "$(pwd)" ~/.gemini/config/plugins/showme
```

Once discovered, **ShowMe** gives you:
- Inline `open_canvas` in chat (and `/mcp:showme_showme:sketch`)
- **ShowMe Canvas** in the desktop side pane **`+`** menu (`open_canvas_pane`)
- The `showme` skill (*"let me sketch this"* opens it automatically)
- On-demand `open_mobile_canvas` for native mobile apps

To always include a tokenized local Wi-Fi fallback link for switching between desktop and phone/iPad/iPhone Duo, add `env` to `mcp_config.json`:

```json
{
  "mcpServers": {
    "showme": {
      "command": "npx",
      "args": ["-y", "@jeremyjo/showme-mcp"],
      "env": {
        "SHOWME_LAN_FALLBACK": "1"
      }
    }
  }
}
```

#### Standalone Browser (no AI app required)

```bash
npx -y @jeremyjo/showme-mcp --open   # Opens localhost-only canvas in your default browser
npx -y @jeremyjo/showme-mcp --lan    # Also prints a token-protected local Wi-Fi link
```

Clicking **Save PNG** writes the image to `~/.showme/sketches/`, prints the file path, and copies your caption + path to your clipboard.

</details>

---

## Controls & Shortcuts

| Tool / Action | Shortcut | Notes |
|---|---|---|
| **Pen** | `P` | Pressure-sensitive when using a stylus (`pointerType === 'pen'`) |
| **Highlighter** | `H` | Translucent marker overlay |
| **Eraser** | `E` | Erases ink layer only — never damages a pasted screenshot |
| **Rectangle / Ellipse / Arrow** | `R` / `O` / `A` | Hold `Shift` for perfect squares & circles |
| **Text Label** | `T` | Click anywhere to type an inline label with contrast halo |
| **Stroke Size** | `[` / `]` | Also in the color/stroke popover (plus White / Warm / Dark paper) |
| **Undo / Redo** | `Cmd/Ctrl+Z` · `Cmd/Ctrl+Shift+Z` | Non-destructive vector operation stack |
| **Paste Screenshot** | `Cmd/Ctrl+V` | Or drag & drop / click the Image icon |
| **Attach / Save PNG** | `Cmd/Ctrl+Enter` | Attaches PNG resource link + note pill (or saves to disk in browser mode) |

---

## Security & Privacy

- **100% local:** Sketches stay in `~/.showme/sketches/` (or `--data-dir` / `SHOWME_DATA_DIR`). Nothing leaves your machine.
- **No unsolicited LAN ports:** By default, ShowMe communicates exclusively over stdio (and binds `127.0.0.1` only when falling back for a non-UI CLI). Local Wi-Fi binding (`0.0.0.0`) happens **only** when you explicitly run `--lan`, set `SHOWME_LAN_FALLBACK=1`, or call `open_mobile_canvas`.
- **Token-protected & auto-expiring:** Every LAN link requires a random `?t=` session token checked via `crypto.timingSafeEqual` and automatically shuts down after 20 minutes of inactivity.
- **Strict validation:** Sketch IDs reject path traversal, payloads are capped at 10 MiB, and PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`) are verified before writing to disk.

---

## Architecture

```text
├── plugin.json                # Antigravity plugin manifest
├── mcp_config.json            # Default stdio MCP config (safe: LAN off by default)
├── skills/showme/SKILL.md     # Companion skill instructing agents when to open ShowMe
├── assets/                    # Logo + README showcase images
├── docs/LAUNCH_COPY.md        # Ready-to-use GitHub, social, and blog launch copy
├── scripts/smoke-test.mjs     # End-to-end stdio MCP + capability + token-auth test
└── src/
    ├── server.ts              # MCP App server (stdio) + localhost / tokenized LAN CLI
    ├── storage.ts             # Validated PNG + JSON persistence
    └── ui/
        ├── index.html         # Accessible toolbar + Popover API menus
        ├── styles.css         # Host-themed CSS using MCP Apps style variables
        ├── icons.ts           # Inline SVG icons (zero external dependencies)
        ├── engine.ts          # Pure Pointer Events vector scene + offscreen ink layer
        └── main.ts            # @modelcontextprotocol/ext-apps bridge + standalone/LAN mode
```

### MCP Surface

| Kind | Name / URI | Purpose |
|---|---|---|
| Resource | `ui://showme/canvas.html` | Self-contained HTML MCP App (`text/html;profile=mcp-app`) |
| Resource Template | `showme://sketch/{filename}` | Persisted PNG blob returned when models read `resource_link`s |
| Prompt | `sketch` | Exposes `/sketch` in hosts that surface MCP prompts |
| Tool | `open_canvas` | Opens the canvas **inline** (auto-falls back to localhost URL if client lacks UI support; adds expiring LAN link if `SHOWME_LAN_FALLBACK=1`) |
| Tool | `open_canvas_pane` | Dedicated Antigravity desktop side-pane entrypoint (`+` menu) |
| Tool | `open_mobile_canvas` | On-demand expiring, token-protected Wi-Fi link for phone/iPad/Duo browsers |
| Tool | `get_latest_sketch` | Returns the latest saved sketch as an `image/png` block + note |
| Tool | `list_sketches` | Lists recent saved sketches |
| App-only Tools | `app_save_sketch`, `app_list_sketches`, `app_load_sketch` | Called only by the canvas UI (`visibility: ["app"]`) |

---

## License

MIT © 2026 [Jeremy Johnson](https://jeremyjohnsononline.com/)
