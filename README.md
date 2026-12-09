# Find your Seat: "Modern Garden Romance"

A mobile-first wedding seat finder. Guests scan a QR code at the reception, type their name, and see their table with an interactive seat plan.

It's plain HTML, CSS and JavaScript, with no framework, no backend and no tracking. Guests' phones only make outside requests to Google Fonts (and `qr.html` to its QR library). The editor's **Export PDF** tab also downloads, only when you open it, the PDF tools (jsPDF, svg2pdf.js, JSZip, from jsDelivr, pinned with integrity checks) and the theme's fonts as TTF files (from the Fontsource CDN).

## Files

| File | What it is |
| --- | --- |
| `config.js` | **Edit this** (or use the editor's Event Details tab): couple, date, venue, editor PIN, active theme, contact links, toggles |
| `event.js` | Writes the couple's names, date and venue into every page, title and favicon |
| `themes.json` | **Edit this** (or use the editor): theme presets with colours, fonts, decoration, effect |
| `theme.js` | Applies the active theme everywhere and keeps text readable |
| `guests.json` | **Edit this** (or use the editor): the guest list |
| `layout.json` | **Edit this** (or use the editor): the venue map, with tables, stage, dance floor and labels |
| `admin.html` / `admin.css` / `admin.js` | The visual seat-plan editor at `/admin.html` |
| `pdf.js` / `admin-pdf.js` | Print-ready PDFs (section 8) and the editor's Export PDF tab |
| `index.html` / `styles.css` / `app.js` | The guest page, its styling and behaviour |
| `plan.js` | Draws the seat plan from `layout.json` (shared by the guest page and the editor) |
| `qr.html` | Printable 4 × 6 in QR table card |
| `assets/eucalyptus.svg`, `assets/sprig.svg`, `assets/deco/*.svg` | Corner decorations: eucalyptus, roses, baby's breath, geometric (tinted by the theme) |
| `assets/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | Monogram icons |
| `assets/og-image.png` | Link-preview image for Messenger/Facebook |
| `assets/og-template.html` | Template that generates the preview image and icons |

---

## 1. Edit the couple, date and venue

The easiest way is the editor: open `/admin.html` (section 3A). It opens on the **Event Details** tab.

- **The couple:** Partner 1 and Partner 2 names, and what goes between them (`&`, `and` or `+`). The drop-down shows each choice with your names, e.g. "Juan & Sofia" or "Juan and Sofia".
- **Monogram initials** fill in by themselves from the names ("J & S"). Type over them for something else, like "S & J" or "JS". A **Use J & S** link next to the box switches back to the automatic ones.
- **Date & place:** pick the date in the calendar. **How the date is shown** lists your date three ways: *December 20, 2026*, *20.12.2026*, or in Filipino with the weekday, *Linggo, Disyembre 20, 2026*. Ceremony time and venue name are optional; they show on a small line under the date, e.g. "3:30 PM · Fernwood Gardens". City / location shows after the date.
- **Extras (optional):** a wedding hashtag (the **Use #JuanAndSofiaForever** link fills in a suggestion; a missing `#` is added for you) and a short welcome message under the header. The hashtag shows after a guest finds their table and on the QR card. Leave either empty to hide it.
- The **Header preview** on the right is the guest page header at real phone size (360 px), with the browser-tab title and favicon under it. It changes as you type. Very long names shrink to fit one line, and wrap onto two lines only if they would get too small. A note under the preview tells you when that happens.
- Everything autosaves in this browser and shows in the live preview. Ctrl+Z undoes a change. When you're done, click **Export event files**, or the main **Export** button, which includes them when something changed. You get:
  - `config.js`: your details are in its `event` block, and everything else stays as it was.
  - `index.html`: only the browser-tab title and the link-preview text and addresses change. Messenger and Facebook can't run JavaScript, so these have to be written into the file.
  - `favicon.svg`: the monogram icon. It goes in the `assets` folder.

  Replace those files in the project and redeploy. To show the new names in the link-preview *picture* too, see section 6.

Or edit `config.js` by hand:

```js
event: {
  partner1: "Juan",
  partner2: "Sofia",
  separator: "&",          // "&", "and" or "+"
  initials: "",            // "" = automatic from the names ("J & S")
  date: "2026-12-20",      // YYYY-MM-DD
  dateFormat: "long",      // "long" | "numeric" | "filipino"
  time: "",                // "15:30" (optional)
  venue: "",               // venue name (optional)
  location: "Tagaytay",
  hashtag: "",             // e.g. "#JuanAndSofiaForever" (optional)
  welcome: ""              // welcome message under the header (optional)
},
siteUrl: "https://your-project.pages.dev/",   // used by the QR card and the link preview
adminPin: "2026",            // PIN for /admin.html ("" = no PIN screen)
theme: "sage-garden",        // the active theme from themes.json (section 2)
```

Nothing else in the project has the names or the date typed in. The guest page header, the browser tab, the favicon, the QR card and the link-preview template all read this block (through `event.js`). The one exception is the title and link-preview tags in `index.html`, which the editor's Export writes for you. If you edit `config.js` by hand, also update those tags: open the editor once and click **Export event files**.

> An older `config.js` with `names`, `initials`, `date` and `venue` at the top still works. The editor turns it into an `event` block on the next export. The old `tableCount`, `theme: { ... }` colours and `darkTheme` settings are gone: tables come from `layout.json` (section 3) and colours from `themes.json` (section 2).

The contact buttons in the "Want One?" card are under `contact`: `messengerUrl` and `email`. Set either one to `""` to hide its button.

Toggles:

- `darkMode: true` follows the phone's light/dark setting. Set it to `false` to always use the light theme.
- `confetti: false` turns off the celebration effect. The theme picks its style: petals, confetti or sparkles.
- `haptics: false` turns off the small vibration on success (Android only).

## 2. Choose or create the theme

Everything visual comes from one **theme**: colours, fonts, the corner decoration, the celebration effect and corner roundness. That covers the guest page, the seat plan, the QR card and the link-preview image. Changing the theme restyles all of them, with no code changes.

### Quick switch for previews

Add `?theme=<id>` to the address to try a theme without changing anything:

- `https://<your-site>/?theme=dusty-blue`
- `https://<your-site>/?theme=navy-gold`

It is temporary and only affects whoever opens that link. That makes it handy for sending the couple three or four links to choose from. On other pages use `#theme=<id>`, e.g. `qr.html#theme=navy-gold`.

### Presets (in `themes.json`)

| id | Look | Decoration | Effect |
| --- | --- | --- | --- |
| `sage-garden` (default) | Sage + champagne | Eucalyptus | Petals |
| `dusty-blue` | Dusty blue + silver | Eucalyptus | Petals |
| `navy-gold` | Navy + gold, formal | Geometric | Sparkles |
| `blush-rose` | Blush pink + rose gold | Roses | Petals |
| `terracotta-boho` | Terracotta + cream + dried grass | Baby's breath | Petals |
| `emerald-luxe` | Emerald + gold | Geometric | Sparkles |
| `lavender-dream` | Lavender + lilac + silver | Baby's breath | Sparkles |
| `burgundy-wine` | Burgundy + blush + gold | Roses | Petals |
| `classic-bw` | Minimal black & white | None | Confetti |
| `champagne-neutral` | Beige + taupe + ivory | Eucalyptus | Confetti |

To switch for real, set the id in `config.js`:

```js
theme: "dusty-blue",
```

### Customise in the editor (`/admin.html` → **Theme** tab)

**Presets:**
- A grid of cards, each a tiny mock-up of the guest page in that theme's colours and fonts.
- Click one, or use the arrow keys, and the **Live preview** on the right changes instantly.
- The ✓ marks the active theme.

**Customize:**
- **Generate from one colour:** pick the couple's motif colour (e.g. royal blue) and press **Build palette**. The editor works out:
  - a soft tinted background
  - light and deep shades
  - a dark text colour
  - a complementary accent and ring colour
- **Colours:** colour pickers, with exact hex fields, for primary, accent, background and text. **More colours** opens the rest: cards, deep shade, light shade, secondary text, the guest's table and the highlight ring.
- **Fonts:** six curated pairs:
  - classic romance
  - modern elegance
  - timeless
  - modern minimal
  - romantic
  - boho editorial
- **Decoration:** eucalyptus, roses, baby's breath, geometric or none.
- **Celebration effect:** petals, confetti, sparkles or none. Changing it switches the preview to the "Found" screen so you can see it.
- **Corner roundness:** a slider from square (0) to very round (32).
- **Monogram or logo:** upload a PNG or SVG to replace the script initials everywhere. It is stored inside `themes.json` as base64, so keep it small (under 100 KB).

**Contrast check:**
- A green line means all text meets WCAG AA.
- A red line appears if a text/background pair fails, e.g. pale text on a pale background.
- Small text and button labels are also corrected automatically on the site: they get darker or lighter until they pass. So guests can always read the page, but the red line tells you the colour you picked isn't what they'll see.
- Muted grey text and thin rings that were nudged slightly are listed underneath, in grey.

**Preview controls:**
- Above the phone: **Guest page / Found / Seat plan / QR card**.
- **Phone / Desktop** switches the frame.

**Saving and exporting:**
- Editing a preset makes a custom copy, e.g. "Dusty Blue (custom)", so the presets stay as they were.
- **Save as new theme** stores it under the name you type, e.g. "Juan & Sofia Blue" (id `juan-sofia-blue`), and adds it to the preset grid.
- **Export theme files** downloads:
  - `themes.json`, with your theme added
  - `config.js`, with `theme:` switched to your theme and all your other settings unchanged
- Replace both files in the project and redeploy.
- The main **Export** button also includes these two files whenever the theme has changed.
- The editor itself keeps the published theme while you edit, so a bad colour can't make the editor hard to use.

### Edit `themes.json` by hand

Each theme looks like this:

```json
{
  "id": "dusty-blue",
  "name": "Dusty Blue",
  "colors": { "background": "#F6F8FB", "card": "#FFFFFF", "primary": "#5B7A9D", "primaryDark": "#3E5A7A", "light": "#DCE6F0",
              "accent": "#C0C7D1", "text": "#1E2A38", "muted": "#7B8794", "tableHighlight": "#3E5A7A", "ring": "#D4AF37" },
  "fonts": { "display": "Cormorant Garamond", "script": "Great Vibes", "body": "Jost" },
  "decoration": "eucalyptus",
  "effect": "petals",
  "radius": 20
}
```

| Colour | Used for |
| --- | --- |
| `background` / `card` | Page background / cards and sheets |
| `primary` | Motif colour: botanicals, VIP tables, chairs |
| `primaryDark` | Stage, focus outlines |
| `light` | Chips, lines, dance floor |
| `accent` | Dividers, monogram ring, details |
| `text` / `muted` | Main text and buttons / secondary text |
| `tableHighlight` | The guest's own table on the seat plan |
| `ring` | The gold ring around the result and the guest's table, plus the map pin |

- **Fonts** can be any Google Fonts family names. The six pairs in the editor are tuned for weights and italics.
- **Optional extras:**
  - `"logo"`: a `data:image/...;base64,` image
  - `"dark"`: `{ background, surface, text, muted, accent }`, to hand-pick dark-mode colours. Otherwise dark mode is worked out from the theme.
- **How it works:**
  - `theme.js` turns the theme into CSS variables.
  - It picks readable text for every filled surface (button labels, table numbers, stage label) by checking the contrast ratio.
  - It loads the fonts and points the decoration at `assets/eucalyptus.svg` / `assets/deco/*.svg`. These are single-colour SVGs, tinted with the theme colour.
  - Nothing in `styles.css` is tied to one palette: the values there are only fallbacks.

## 3. How to edit your seat plan and guest list

Two files hold everything:

- `layout.json` is the venue map.
- `guests.json` says which table each guest sits at.

A guest's `"table"` must match the **ID** of a table in `layout.json`, for example `"3"` or `"VIP A"`.

You can edit them in two ways:

- **A. The visual editor** at `/admin.html`. No coding needed, and it is recommended.
- **B. By hand** in a text editor.

Either way, the guest page only changes once the new files are deployed.

### A. With the visual editor (`/admin.html`)

> ⚠️ **The PIN is not real security.** It only keeps curious guests from wandering into the editor. Anyone can read `config.js` and see it. The editor also can't change anything on the live site by itself, because it only downloads files to *your* computer. Don't put anything secret in this project.

**Step 1: Open it.**
- Run the site locally (section 4) and go to `http://localhost:3000/admin.html`. You can also open `https://<your-site>/admin.html` on the deployed site.
- You'll see a white card with the monogram, the words **Seat Plan Editor**, and a **PIN** box. Type the `adminPin` from `config.js` and press **Unlock**.
- The PIN is remembered until you close the tab.

**Step 2: Find your way around.**
- **Top bar:** the monogram and "Seat Plan Editor" on the left. A small status line in the middle, e.g. *"Draft autosaved at 5:25 PM"*. **Import**, **Reset** and a dark **Export** button on the right.
- **Below that:** five tabs: **Event Details** (section 1, open first), **Layout**, **Guests**, **Theme** (section 2) and **Export PDF** (section 8). The Guests tab shows the guest count.
- **Right-hand column:** a phone-shaped **Live preview** of the real guest page. Type a name in it to try your changes. The buttons above it switch between the guest page, the "Found" result, the seat plan and the QR card, in a phone or desktop frame.
- **On screens narrower than about 1100px** the preview becomes another tab, **Preview**.

**Step 3: Arrange the venue (Layout tab).**
- **Toolbar:**
  - A row of pill buttons: **+ Round table**, **+ Long table**, **+ VIP**, **+ Stage**, **+ Dance floor**, **+ Label**, **+ Aisle**.
  - Under them: undo ↶ / redo ↷, a **Snap to grid** checkbox, zoom **−** / **%** / **+**, and a **fit-to-screen** button.
- **In the middle:** the seat plan on a light grid.
  - Each table shows a small "4/10" under it: guests assigned / seats.
  - It turns **red** when a table has more guests than seats.
- **Adding:** click a **+** button. The new object appears in the middle of the view and is selected (dashed gold box).
  - New round and long tables get the next number (11, 12, …).
  - New VIP tables get the next letter (VIP C, …).
- **Moving:** drag any object. With **Snap to grid** on, it lands on the 10px grid.
- **Resizing:** drag the small square handle at the bottom-right of the selected object.
- **Editing details:** the panel on the right (the *inspector*) shows the selected object's details.
  - Fields: **Label**, **ID**, **X / Y**, **Radius** or **Width / Height**, and **Seats**.
  - It also shows "*4 of 10 seats taken*" and lists the guests at that table.
  - **Duplicate** and **Delete** buttons are at the bottom.
  - For numbered tables, the ID follows the label. Rename table "7" to "8" and its guests move with it.
  - With nothing selected, the inspector shows the canvas size, the grid size and a clickable list of every object.
- **Keyboard:** click the plan first, then:
  - **Arrow keys** nudge the selected object (**Shift** + arrow moves 10px).
  - **Delete** removes it.
  - **Ctrl+D** duplicates it.
  - **Esc** deselects.
  - **Ctrl+Z / Ctrl+Shift+Z** undo and redo.
- **Auto-arrange:** the bar at the bottom says **AUTO-ARRANGE TABLES**, with three buttons. They only move round and long tables. Stage, dance floor, VIP tables and labels stay where they are.
  - **Two columns zigzag:** the classic layout, half on the left, half on the right, alternating in and out.
  - **Grid:** even rows and columns.
  - **U-shape:** down the left, across the bottom, up the right.
  - Ctrl+Z puts things back.

**Step 4: Seat your guests (Guests tab).**
- **At the top:** a search box ("Search name or table"), a **Sort** menu (Name A–Z / Table / Order added), **+ Add guest** and **Import CSV**.
- **Under that:** a row of chips, one per table, e.g. **Table 3 · 4/10**.
  - Gold means the table is exactly full.
  - Red means it is over capacity.
- **Warnings:** pink notes appear when something needs attention:
  - a table is over capacity
  - a guest's table isn't on the plan
  - a guest has no table
  - the same name appears twice (those rows are highlighted and tagged **Duplicate**)
- **The table itself:** *Name* (editable text), *Table* (a dropdown listing every table on the plan with its current count) and an **×** to delete the row.
- **Add guest** puts an empty row at the top with the cursor in it.
- **Import CSV:** paste rows straight from Excel or Google Sheets, or choose a `.csv` file.
  - Use two columns, `name` and `table`. A header row is optional.
  - The dialog says how many guests it found before you click **Import**.
  - Choose **Add to list** or **Replace list**.

**Step 5: Save and publish.**
- **Autosave:** everything you do saves automatically in *this browser* (the status line confirms it).
  - Closing the tab is safe. Next time, a banner says *"Restored your unsaved draft…"*.
  - The draft lives only on this computer, in this browser.
- **Export** downloads three files:
  - `layout.json`
  - `guests.json`
  - `guests-backup-YYYY-MM-DD.csv`, a spreadsheet-friendly backup.
  - Also `themes.json` and `config.js`, if you changed the theme.
  - If your browser asks, allow multiple downloads.
- **To publish:**
  1. Copy the exported `layout.json` and `guests.json` (and `themes.json` / `config.js` if they were exported) into the project folder, replacing the old ones.
  2. Redeploy (section 5).
- **Import** loads `layout.json`, `guests.json`, `themes.json` or a CSV back into the editor. You can select several files at once.
- **Reset** (click it twice to confirm) throws away the draft and reloads the published files. Ctrl+Z still brings the draft back.

### B. By hand (text editor)

**`guests.json`** is a list of `{ "name": ..., "table": ... }`:

```json
[
  { "name": "Alyssa Ramos", "table": "3" },
  { "name": "Juan Miguel Dela Cruz", "table": "VIP A" }
]
```

- `table` must be the `id` of a table in `layout.json` (the label also works). Unknown tables still show the table name to the guest, but nothing is highlighted on the map.
- Every entry needs a comma after it except the last. If the page says the guest list couldn't load, paste the file into <https://jsonlint.com> to find the mistake.
- Search ignores case and accents, matches any part of a name ("ra" finds "Alyssa Ramos"), and tolerates small typos ("Jasmin Torez" finds "Jasmine Torres").

**`layout.json`** is a canvas size plus a list of objects:

```json
{
  "canvas": { "width": 360, "height": 580 },
  "objects": [
    { "id": "stage", "type": "stage", "label": "STAGE", "x": 90, "y": 16, "w": 160, "h": 42 },
    { "id": "VIP A", "type": "rect", "label": "VIP A", "x": 20, "y": 84, "w": 50, "h": 120, "seats": 10 },
    { "id": "1", "type": "round", "label": "1", "x": 52, "y": 248, "r": 21, "seats": 10 },
    { "id": "entrance", "type": "label", "label": "ENTRANCE", "x": 180, "y": 560 }
  ]
}
```

| `type` | What it draws | Position | Size | Guests can sit here |
| --- | --- | --- | --- | --- |
| `round` | Round table with chairs | `x`,`y` = **centre** | `r` (radius) | ✓ (`seats`) |
| `long` | Long banquet table | `x`,`y` = top-left | `w`,`h` | ✓ (`seats`) |
| `rect` | VIP / sweetheart table | `x`,`y` = top-left | `w`,`h` | ✓ (`seats`) |
| `stage` | Stage with garland | `x`,`y` = top-left | `w`,`h` | |
| `dancefloor` | Dance floor | `x`,`y` = top-left | `w`,`h` | |
| `aisle` | Petal-strewn aisle (vertical line) | `x` = centre line, `y` = top | `h` (length) | |
| `label` | Small caps text, e.g. ENTRANCE | `x`,`y` = **centre** | `size` (optional) | |

- Coordinates are in plan units: (0,0) is the top-left of the canvas and `y` grows downward. The default canvas is 360 wide, roughly a phone screen.
- `id` must be unique. Guests point at it.
- `label` is what's printed. Numeric labels show as "Table 3" to guests.
- `seats` sets how many chairs are drawn, and the capacity the editor checks against.
- All colours come from the active theme (section 2).

## 4. Test locally

The page loads `guests.json` and `layout.json` with `fetch`, so it needs a local server. Double-clicking `index.html` won't work.

```bash
cd wedding-seat-finder
npx serve
```

Open the address it prints (usually <http://localhost:3000>). The editor is at <http://localhost:3000/admin.html>.

- **On your phone:** use the same Wi-Fi and open `http://<your-computer's-IP>:3000`. If Windows asks, allow Node.js through the firewall.
- **Phone view on a computer:** press F12, then Ctrl+Shift+M, and pick a 375px or 430px phone.
- **Dark mode / reduced motion:** in DevTools, open ⋮, then More tools, then **Rendering**. Set "Emulate CSS prefers-color-scheme" and "prefers-reduced-motion" there.
- **See the "How to Use" popup again:** run `localStorage.clear()` in the console, or use a private window. This also clears any editor draft, so export first.

## 5. Deploy to Cloudflare Pages

**Drag and drop (easiest)**
1. In the Cloudflare dashboard, go to **Workers & Pages**, then **Create**, then **Pages**, then **Upload assets**.
2. Name the project. `juan-sofia` becomes `https://juan-sofia.pages.dev`.
3. Drag in the whole `wedding-seat-finder` folder and click **Deploy**.
4. To update the guest list or layout later, replace the JSON files in the folder, open the project, choose **Create new deployment**, and upload the folder again.

**From GitHub:** push the folder to a repo. In Cloudflare, go to **Workers & Pages**, then **Create**, then **Pages**, then **Connect to Git**. Set the framework preset to **None**, leave the build command empty, and set the output directory to `/`. Every push redeploys.

**Command line:** `npx wrangler pages deploy . --project-name=juan-sofia`

> Cloudflare serves `/admin.html` as `/admin`. Both addresses work.

### Live editing with Supabase (no redeploy)

When `supabase` is set in `config.js`, the guest list, seat plan, event details and theme are read from one row in a Supabase database (`public.site_content`). The JSON files are only a fallback.

- `/admin.html` asks for an email and password instead of the PIN. Its **Publish** button saves straight to the live site; guests see the change the next time they open or refresh the page. **Download** still gives you the files as a backup.
- Only accounts listed in `private.site_admins` can publish. Everyone else, signed in or not, can only read. To add an editor, create the user in the Supabase dashboard (**Authentication → Users → Add user**), then run in the SQL editor:
  `insert into private.site_admins (user_id) select id from auth.users where email = 'their@email.com';`
- **Versions** lists earlier publishes (the last 200 are kept in `public.site_content_history`, readable by editors only). **Load** puts one in the editor; click **Publish** to make it live again.
- Not covered by Publish: the link-preview text and image in `index.html`, `siteUrl`, the contact card and the toggles in `config.js`. Those still need a redeploy.
- To switch back to the files, set `url: ""` in `config.js` and redeploy.

### After the first deploy

1. Set `siteUrl` in `config.js` to your real address.
2. Open `/admin.html` and click **Export event files**. Put the new `index.html` in the project. Its link-preview tags now use your `siteUrl` (link previews need full URLs) and your names.
3. If you changed the names, initials or theme, regenerate the preview image and icons (next section).
4. Redeploy. Then paste the link into <https://developers.facebook.com/tools/debug/> and click **Scrape Again** to refresh the Messenger preview.

## 6. Regenerate the link preview and icons

`assets/og-template.html` draws the preview from `config.js` and the active theme, with its colours, fonts, decoration and logo. Add `#theme=<id>` to render another theme.

1. Run `npx serve` and open `http://localhost:3000/assets/og-template.html` in Chrome.
2. Press F12, then Ctrl+Shift+M. Set the size to **1200 × 630**.
3. Open the DevTools ⋮ menu and choose **Capture screenshot**. Save the file as `assets/og-image.png`.
4. For the app icon, open `og-template.html#icon` (or `#icon&theme=<id>`), set the size to **180 × 180**, and capture `assets/apple-touch-icon.png`. Capture again at **32 × 32** for `assets/favicon-32.png`.
5. `assets/favicon.svg` comes from the editor's export (section 1), and the live site draws the same monogram icon by itself, so there's nothing to change by hand.

## 7. Print the QR table cards

Open `https://<your-site>/qr.html`:

- The QR code points to `siteUrl`. You can change it in the field at the top.
- The card uses the active theme. The QR code is drawn in the theme's text colour, darkened if needed so every phone can scan it (at least 7:1 on white). It always prints on the light palette.
- Names, monogram, date · location and the hashtag come from the `event` block in `config.js`. Click the names or the date on the card to tweak them for one print.
- **Print → Save as PDF** gives you a PDF of the card. This is the project's only PDF export, so it always matches your event details.
- **Print** gives a 4 × 6 in card. In the print dialog, set **Margins: None** and **Scale: 100%**.
- **Download QR (PNG)** saves just the code, for your own Canva or print layouts.
- Test-scan a printed card with a couple of phones before printing a batch.

## 8. Print-ready PDFs (Export PDF tab)

In `/admin.html`, open **Export PDF**. Everything is made in your browser from the current draft, with nothing uploaded. The PDFs use the theme's colours, fonts, decoration and monogram (or logo), so they match the website.

| Document | For | Options |
| --- | --- | --- |
| **Seating Chart Poster** | An easel at the entrance. The venue map drawn as vectors (sharp at any size), with the guest count under each table. Monogram, names, date and venue at the top, and "Scan the QR to find your seat" with the QR code at the bottom. | A4, A3, A2, 18 × 24 in, 24 × 36 in; portrait or landscape |
| **Guest List by Table** | The coordinator and ushers. One block per table ("TABLE 3 · 8/10 seats") with a numbered list of names. VIP tables come first, then 1, 2, 3… (10 after 9). A table is never split across pages. Over-full tables show in red, and guests without a table are listed at the end. | A4, US Letter or A3; portrait (2 columns) or landscape (3 columns) |
| **Alphabetical Guest List** | The welcome table. Name → table from A to Z, with letter dividers and dotted leaders, in 2 columns. | Same paper as the list above |
| **Table Number Cards** | One card per table: monogram, big table number, the guests' names (optional), the couple's names and date. Crop marks for cutting. | 4 × 6 in, 5 × 7 in or A6; 2 or 4 per sheet on A4, US Letter or A3 |
| **QR Stand Card** | The same 4 × 6 in card as `qr.html`, as a PDF. | — |

- **For all documents:** theme colours or **print-friendly black & white** (saves ink), margins, seat counts ("8/10 seats" or "8 guests"), and the QR code on the poster.
- **Preview:** the right-hand column shows page 1 of the selected document, with its page count and paper size. Click **Preview** on a document, or change one of its options, to see it.
- **Download:** **Download … (PDF)** saves the document in the preview. **Export selected** saves every ticked document; two or more come as one .zip. Files are named like `Juan-Sofia-Guest-List-by-Table-2026-12-20.pdf` (first names and the wedding date).
- **Long names** shrink a little to fit, or wrap onto a second line. They never run into the next column. Multi-page lists have the couple's names and "Page 2 of 5" at the bottom of every page.
- **4 cards per sheet** only fits on A3. Four cards of any of the sizes plus room to cut is bigger than A4 or Letter. If you choose 4 on A4, you get 2 per page and a note explains why.
- **Printing:** print at **100% / Actual size**, not "Fit to page", so cards come out at their real size. For posters, send the PDF to a print shop; it's vector, so it stays sharp at 24 × 36 in.
- **Print instead:** if the PDF download doesn't work (for example, no internet for the PDF tools), **Print instead** opens your browser's print dialog with the same pages. Choose "Save as PDF" there to get a PDF anyway.
- **Fonts:** the theme's fonts are embedded in the PDF, so the text doesn't change to Helvetica. If a font can't be downloaded, the preview says so and uses a standard PDF font for it.

## Accessibility & motion

- WCAG AA text contrast in light and dark mode for every preset, and for any custom colours: text on buttons and tables is picked by contrast ratio. Visible focus rings.
- Full keyboard support:
  - **Arrows** move through suggestions, **Enter** picks one, **Esc** closes.
  - **Tab** reaches the seat-plan tables, and **Enter** lists who sits there.
  - On the map, **+/−/0** zoom and **arrows** pan.
- Dialogs trap focus and return it to where you were when they close.
- The result is announced to screen readers.
- `prefers-reduced-motion` turns off the swaying leaves, confetti, pulse and other animations.
- The editor works by keyboard too: the object list in the inspector selects anything on the plan, the tabs and theme presets switch with the arrow keys.
