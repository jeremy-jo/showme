---
name: showme
description: Open the ShowMe visual sketch canvas so the user can draw a quick wireframe, arrow, or screenshot annotation with pen, touch, or mouse and attach it to their prompt. Use when the user asks to sketch, draw, mark up a screenshot, or visually show a UI/layout change.
---

# ShowMe

Use the `showme` MCP App whenever showing is faster than explaining:

1. Call `open_canvas` to open the canvas inline in chat (optionally passing a short `title`, a `prompt` hint, or a local `backgroundImagePath` if the user wants to annotate a screenshot).
   - If the user is on a mobile app (phone, iPad, or Surface Duo) that cannot display inline MCP App iframes, call `open_mobile_canvas` instead and share the returned token-protected local Wi-Fi URL so they can sketch in their mobile browser.
2. Tell the user concisely that the canvas is open — they can draw with pen/stylus, touch, or mouse, paste (`Cmd/Ctrl+V`) or drop a screenshot to annotate, add an optional note, and click **Attach** (or **Save PNG** on mobile).
3. Wait for the user's next message. Read the attached `showme://sketch/...` PNG resource link if provided, or call `get_latest_sketch` to inspect the image directly.
4. Implement or critique the visual change based on the sketch and any text note attached with it.
