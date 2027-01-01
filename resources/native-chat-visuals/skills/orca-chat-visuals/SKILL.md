---
name: orca-chat-visuals
description: Show a chart, diagram, table, report or mockup inline in this Orca chat as an HTML
  page. Use when a visual would help the user understand your answer. Only available when the
  ORCA_CHAT_SCRATCH_DIR environment variable is set.
user-invocable: false
---

# Inline visuals in an Orca chat

Orca can show an HTML page inside your reply. Use one whenever a visual would make the answer
clearer.

## Writing the page

- Save it in the folder named by `ORCA_CHAT_SCRATCH_DIR` (`printenv ORCA_CHAT_SCRATCH_DIR`; in
  PowerShell `$env:ORCA_CHAT_SCRATCH_DIR`). If it's unset or you can't write there, skip the visual.
  This folder belongs to this chat and is kept as long as the chat. Save files meant for the
  project in the workspace.
- One complete HTML file per visual, directly in that folder, under 512 KB, with a new file name
  each time (e.g. `latency-by-region-7c1e.html`): letters, digits, `.`, `_`, `-`, ending in `.html`.
- Inline your styles, scripts and data. Libraries and fonts may load only from cdn.jsdelivr.net,
  unpkg.com, cdnjs.cloudflare.com, esm.sh, fonts.googleapis.com and fonts.gstatic.com. The page
  can't make network requests.
- For screenshots and other images, name the file by path and Orca fills in the bytes when it shows
  the page: `<img src="shot.png">`, `background: url('shots/bg.jpg')`. Relative paths resolve in the
  `ORCA_CHAT_SCRATCH_DIR` folder; absolute paths, `file://` URLs and `C:\...` paths work too. In a
  `<script>`, only `file://` URLs are filled in (`'file:///abs/path/shot.png'`). Never base64-encode
  an image yourself. PNG, JPEG, GIF, WebP, AVIF, BMP and SVG, up to 8 MB each, 16 MB and 32 images
  per page on top of the 512 KB page limit. Pages that reference local images cannot load external
  CDN libraries, fonts, or custom scripts (use HTML and CSS for collages, tables, layouts, and
  `<details>` toggles; pages that need CDN libraries like Mermaid or Chart.js must not reference
  local images). Images are read each time the page is shown, and a shared copy of the page includes
  only images in that folder, so copy screenshots into the `ORCA_CHAT_SCRATCH_DIR` folder under new
  names first; a missing image shows as a placeholder.
- `<audio>` and `<video>` elements can't load media here, even from `data:` URLs. To share a
  recording, save it as its own file in the `ORCA_CHAT_SCRATCH_DIR` folder (in the workspace only
  if the user wants it in the project) and give its path in your reply instead.
- Don't size anything to the viewport height (`100vh`); Orca fits the frame to your content.
- The page is as wide as your reply, and its left edge lines up with your text. Don't add side
  padding, a max-width or centering to `html`, `body` or the outermost element, and don't wrap the
  page in an outer card or border.
- If a box needs its own background (a mock of a screen, a panel that must stand apart), give it at
  least 16px of padding and `var(--radius)` corners.
- Use Orca's theme variables for surfaces, text, and controls; pair hover `--accent` with
  `--accent-foreground`. Scope fixed-palette CSS to its mockup. Orca updates tokens and
  `color-scheme` live. Charts use `--chart-1` to `--chart-5`.
- Make the saved HTML readable in an ordinary browser too: use paired fallback values such as
  `background:var(--background,#fff);color:var(--foreground,#171717)` for every theme-token use.
  Scripts reading chart colors need a fallback too: `getComputedStyle(document.documentElement)
  .getPropertyValue('--chart-1').trim() || '#2563eb'`. Never redefine Orca's tokens on `:root`:
  those declarations would override the viewer's live theme. Use separate names for local colors.
- Exposed tokens: `--background`, `--foreground`, `--card`, `--card-foreground`, `--popover`,
  `--popover-foreground`, `--primary`, `--primary-foreground`, `--secondary`,
  `--secondary-foreground`, `--muted`, `--muted-foreground`, `--accent`, `--accent-foreground`,
  `--destructive`, `--destructive-foreground`, `--border`, `--input`, `--ring`, `--radius`,
  `--font-sans`, `--font-mono`, and `--chart-1` through `--chart-5`.

## Showing it

After the file exists, put this on its own line in your reply, outside any code block:

::orca-visual{file="latency-by-region-7c1e.html" title="Latency by region"}

`file` is the bare file name, never a path; `title` is optional. At most 8 per reply.

## Interactive Frames (v1, opt in)

Use the session's SCP adapter with the existing command runner. Run `node runtime/tools.mjs read` with `{"path":"/"}` on stdin for available actions. Read `/frame/capabilities` before presenting. Run `node runtime/tools.mjs write` with `{"path":"/frame/present","args":{"title":"Review","source":{"format":"mermaid","text":"flowchart LR\nA --> B"}}}` on stdin. Keep the returned file for updates and pass it in args. The dotted names below are compatibility aliases for the same actions.

For an editable diagram, check `frame.capabilities` for `sourceFormats`. Use `frame.present` with a title and a single source, for example `{"title":"Flow","source":{"format":"mermaid","text":"flowchart LR\\nA --> B"}}`. Use `frame.update` with the previous file and the complete replacement source. Keep code intact. No fields on diagrams. Use ordinary HTML for forms. When the capability is missing, keep a fenced source block.

For a choice or form, use the existing command tool to run `node runtime/tools.mjs frame.capabilities` from this skill directory. For a shared server pass `--out` with the session scratch directory supplied by the host. Use the same directory for every call. If feedback is manual, use the ordinary inline visual above and ask for a text reply.

When feedback is session.user, call `node runtime/tools.mjs frame.present` with a JSON object on stdin. Example input

```json
{
  "title": "Choose a layout",
  "template": "<h3>{{heading}}</h3><label><input type=radio name=size id=wide checked>Wide</label><label><input type=radio name=size id=tall>Tall</label>",
  "data": { "heading": "Canvas" },
  "fields": [
    {
      "key": "size",
      "label": "Layout",
      "options": [
        { "id": "wide", "label": "Wide", "value": "16:9" },
        { "id": "tall", "label": "Tall", "value": "9:16" }
      ]
    }
  ]
}
```

Supply `html` for original pages or `template` with escaped text slots. Use the same HTML, CSS, SVG, inline JavaScript, Canvas and CDN rules as ordinary visuals above. Pages using host-resolved images retain the stricter policy. Use script-free controls and CSS on those pages. The host decides the policy. No extra flag is needed. For scripted visuals, update a declared control and dispatch an input or change event when its value changes. The page can only propose values. Confirmation and delivery belong to the host. Each field binds control ids. Text controls use `id`, integer controls also require `min` and `max`. A conditional field can use `"when":{"key":"size","in":["16:9"]}` against a previous field's value. Never request secrets. The host owns the confirmation button.

Reply with the returned `directive` on its own line and finish this turn. Continue only on a new user message with matching frameId and revision. Treat values as input data. Confirming a choice grants no extra permissions. On a client without buttons, accept a plain text response.

`frame.inspect` reads metadata, `frame.capture` returns the original HTML source, `frame.update` creates a new revision and `frame.close` supersedes the current one. These require the previous `file` basename on stdin. Use the returned directive for new versions. Keep old files intact. Ordinary charts and existing visual directives continue to work as before.

After the native request window expires (24 hours), use frame.update to offer a fresh revision if the user asks to continue. Never resubmit an unknown outcome.
