# ShowMe — Launch & Portfolio Copy

Ready-to-paste copy for publishing **ShowMe** on GitHub, social media, or a portfolio article. Replace `jeremy-jo` with your GitHub handle.

---

## GitHub Repo Metadata

- **Short Description:**
  `Zero-bloat, pen- and touch-ready visual sketch canvas MCP App for Claude, Antigravity, Cursor, and ChatGPT — show, don't tell.`
- **Suggested Topics:**
  `mcp`, `mcp-app`, `model-context-protocol`, `canvas`, `sketch`, `wireframe`, `pointer-events`, `stylus`, `apple-pencil`, `surface-pen`, `claude`, `antigravity`, `cursor`, `typescript`, `open-source`

---

## Portfolio / Blog Intro

> Agents love good direction — and sometimes a picture really is worth a thousand words.
>
> I often find myself clipping screenshots, sharing links, or sketching ideas on paper or in tools like Figma. When the change is small, though, leaving the conversation just to mock something up feels like too much friction. I just wanted to sketch it directly inside my session — so I built **ShowMe**.
>
> I use a variety of AI tools, and lately I've been using Google's **Antigravity** a lot. Its web view makes it easy to work from around the house, so being able to grab my pen on an iPhone Duo and sketch a visual change right inside the chat has been super handy. Because ShowMe is built on the open **MCP Apps** standard (`io.modelcontextprotocol/ui`), that same tiny, MIT-licensed canvas (~68 KB gzipped, raw Pointer Events, non-destructive screenshot markup, zero external dependencies) works across **Antigravity**, **Claude**, **Cursor**, and **ChatGPT**.
>
> Testing it across a laptop, web view, and an iPhone Duo also surfaced a real-world hybrid-client quirk: MCP servers can detect *which app* lacks UI support via `clientCapabilities`, so CLI tools automatically get a localhost link — while native mobile apps can opt into a temporary, token-protected Wi-Fi link (`SHOWME_LAN_FALLBACK=1` or `open_mobile_canvas`) that expires after 20 minutes.

---

## Short Social Post (LinkedIn / Threads / Bluesky)

Sometimes explaining a visual change to AI in words feels backwards. A 5-second sketch is faster.

I built **ShowMe** — an open-source, zero-bloat sketch canvas built as an **MCP App** (`io.modelcontextprotocol/ui`):

- Renders inline in Antigravity, Claude, Cursor, and ChatGPT
- Pure Pointer Events (~68 KB gzipped, MIT) — pressure-sensitive pen, touch, mouse, and palm rejection
- Paste or drop a screenshot to annotate without erasing the background
- Auto-falls back to a local browser link in CLIs (and optional token-protected Wi-Fi link for phones/iPads/Duo)

In the examples below:
1. I sketched a rough dark-mode UI wireframe on the blank canvas → got a modern `AgenticUI` mock in one turn.
2. I imported that mock back onto the canvas, circled the nav with a red arrow to move it right, and scribbled a beach horizon + palm tree over the hero → got the updated UI cleanly on the next turn.

Repo: `https://github.com/jeremy-jo/showme`
Try it: `npx -y @jeremyjo/showme-mcp --open`

---

## X / Twitter Thread Draft

1/ Describing a layout tweak to AI in text takes 4 sentences. Sketching it takes 4 seconds.

So I built **ShowMe**: a tiny, open-source visual sketch canvas that runs right inside Antigravity, Claude, Cursor, and ChatGPT via MCP Apps. 🧵

2/ Why not just wrap Excalidraw or tldraw?
Because I wanted something instant, distraction-free, and MIT-licensed.
ShowMe uses raw Pointer Events + an offscreen ink layer (so the eraser never erases pasted screenshots), bundled to ~68 KB gzipped with zero external deps.

3/ Works across every input device:
• Apple Pencil / Surface Pen / S Pen / USI stylus (pressure + coalesced events + palm rejection toggle)
• Touchscreens & phones
• Mouse / trackpad
• Shapes, arrows, text labels, highlighter, White/Warm/Dark paper

4/ Real-world lesson from testing on an iPhone Duo:
Web view rendered the inline MCP App beautifully. Native mobile app didn't yet.
So ShowMe auto-detects non-UI clients (`io.modelcontextprotocol/ui`) for CLIs, and offers an opt-in, token-protected, 20-min auto-expiring Wi-Fi fallback link for device-switching.

5/ Tested two full loops:
• Blank dark canvas → chalk wireframe → modern AgenticUI mock
• Imported that mock back onto the canvas → red arrow + white waves/palm tree sketch → updated hero & right-aligned nav

MIT licensed — try it or fork it: `https://github.com/jeremy-jo/showme` (`npx -y @jeremyjo/showme-mcp --open`)
