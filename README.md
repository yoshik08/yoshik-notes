<p align="center">
  <img src="public/icon-192.png" width="96" alt="notes icon">
</p>

<h1 align="center">notes</h1>

<p align="center">
  <img alt="Runs in the browser" src="https://img.shields.io/badge/platform-browser-f5f5f7?style=for-the-badge&labelColor=1c1c1e">
  <img alt="Made for Apple Pencil" src="https://img.shields.io/badge/made%20for-Apple%20Pencil-f5f5f7?style=for-the-badge&labelColor=1c1c1e">
  <img alt="Works offline" src="https://img.shields.io/badge/offline-yes-f5f5f7?style=for-the-badge&labelColor=1c1c1e">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-f5f5f7?style=for-the-badge&labelColor=1c1c1e">
</p>

<p align="center">
  <a href="https://yoshik.xyz/notes"><b>Open notes</b></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#faq">FAQ</a>
  &nbsp;·&nbsp;
  <a href="#development">Development</a>
  &nbsp;·&nbsp;
  <a href="#api-routes">API</a>
</p>

**notes is handwritten notes on an infinite page, in your browser.** Write by hand on a page that never runs out, then find the note again in a library that shows every page as itself. It's made for Apple Pencil, and works with a mouse and touch too.

<table>
  <tr><td><b>Where</b></td><td><a href="https://yoshik.xyz/notes">yoshik.xyz/notes</a>, in the browser. Made for iPad with Apple Pencil</td></tr>
  <tr><td><b>Sign-in</b></td><td>Google</td></tr>
  <tr><td><b>Ink</b></td><td>Real vector strokes with Pencil pressure, never screenshots</td></tr>
  <tr><td><b>Offline</b></td><td>Edits are kept on your device and sync when the server is back</td></tr>
  <tr><td><b>Safety</b></td><td>Deleted notes stay in Recently deleted for 30 days, and earlier versions can be restored</td></tr>
</table>

## Features

- **An infinite page.** Write anywhere; the page never runs out.
- **Real ink.** Vector strokes with pressure from the Pencil (simulated for mouse and finger), drawn with perfect-freehand.
- **More than ink.** Typed text, shapes, arrows and images.
- **A library of real pages.** Every note shows as itself, not as a title.
- **Version history.** The original of every note and recent versions are kept and can be restored.
- **Offline first.** Notes open instantly from the copy on your device, and edits made offline sync later.

### Apple Pencil

- The first `pointerType === "pen"` event turns on Pencil mode: the pen writes, fingers move the page, two fingers zoom.
- Without a pen, a finger writes (phones, finger-only iPads). Mouse works as usual; space-drag pans.
- Pressure comes from the Pencil; mouse and finger strokes get simulated pressure.

## FAQ

**Do I need an iPad and Apple Pencil?**
No. Without a pen, a finger writes (phones and finger-only iPads), and a mouse works as usual, with space-drag to pan.

**Can I search my handwriting?**
Not yet. Search covers titles and typed text.

**What happens if I lose my connection?**
Each edit is written to an IndexedDB journal on your device first. Offline edits stay there and sync when the server is back.

**I deleted a note by mistake. Can I get it back?**
Yes. Deleted notes go to Recently deleted for 30 days, and you can restore an earlier version of any note.

## How it works

- **URLs:** every URL, assets included, is under `/notes` (see AGENTS.md). Local and production use the same paths.
- **Canvas:** world coordinates, high-DPI, one `requestAnimationFrame` loop, a cached layer for heavy pages. Ink is drawn with perfect-freehand.
- **Saving:** each edit is written to an IndexedDB journal, then sent as element ops (600 ms debounce, at most 3 s). Offline edits stay on the device and sync when the server is back. The last server copy is cached on the device, so notes open instantly.
- **Safety:** deletes go to Recently deleted for 30 days; the original of every note and recent versions are kept and can be restored.
- **Ownership:** derived from the session. Every route checks `ownerId`.

## Stack

- **Frontend:** Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4 + HTML Canvas
- **Backend:** Next.js route handlers over one store module (`lib/notes/store.ts`)
- **Database:** MongoDB Atlas
- **Auth:** NextAuth v4 + Google OAuth (httpOnly cookies)
- **Deploy:** Vercel (`yoshik-notes`), served at `yoshik.xyz/notes` through `yoshik-proxy`

## Development

```bash
npm install
npm run dev        # http://localhost:3000/notes
```

Put the variables below in `.env.local` (there is no `.env.example`). Locally, `NEXTAUTH_URL` is `http://localhost:3000/notes/api/auth`, and that callback has to be allowed on the Google OAuth client.

### Environment variables

| Var | Purpose |
|-----|---------|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth |
| `NEXTAUTH_SECRET` | Session encryption |
| `NEXTAUTH_URL` | `https://yoshik.xyz/notes/api/auth` in prod |

### Commands

```bash
npm run dev                         # dev server
npm run lint                        # eslint
npx tsc --noEmit                    # type check
npm run build && npm run test:e2e   # end-to-end tests (Playwright, in-memory MongoDB, /notes proxy replica)
```

## API routes

All under `/notes/api`.

- `GET /health` (`?deep=1` also checks the database)
- `GET /me`
- `GET /notes` (`?trash=1` for Recently deleted), `POST /notes`
- `GET /notes/:id`, `PATCH /notes/:id` (element `ops`, title, settings, thumbnail, view; full `elements` with optional `baseRevision`), `DELETE /notes/:id` (`?permanent=1` from Recently deleted)
- `POST /notes/:id/restore`, `POST /notes/:id/duplicate`, `GET /notes/:id/thumb`
- `GET /notes/:id/versions`, `GET /notes/:id/versions/:vid`, `POST /notes/:id/versions/:vid/restore`

## Known limitations

- Apple Pencil detection uses `pointerType === "pen"`; browsers don't guarantee device identity.
- Handwriting isn't searchable; search covers titles and typed text.
- Images are resized on the device (2000 px longest side, about 1.2 MB) and stored in the note.
- SVG export wraps text per line, not automatically.
