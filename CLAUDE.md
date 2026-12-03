Default to using Bun instead of Node.js.

- Use `bun <file>`
- Use `bun test`
- Use `bun build <file.html|file.ts|file.css>`
- Use `bun install`
- Use `bun run <script>`
- Use `bunx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## What this is

MV3 Chrome extension. On x.com it scans rendered user cells, collects accounts
whose display name (or @handle) matches your word/emoji rules, lets you review
them, then blocks the chosen ones via X's own `blocks/create` API — paced apart
to stay within X's rate limits. See `README.md` for the user-facing guide.

## Layout

```
src/content.ts   Content script on x.com. Auto-scans the DOM on an interval,
                 collects matches (via extract.ts), and drains a paced block
                 queue (SECONDS_PER_BLOCK + jitter; stops/cools down on
                 401/403/429). Message-driven from the popup: "collect" scans,
                 "review" opens the overlay;
                 "autoScroll"/"stopAutoScroll" drive autoscroll.ts.
src/extract.ts   Pure DOM extraction for a "User-Name" cell (no chrome) —
                 unit-testable. userCells() lists cells to scan ("User-Name" +
                 followers/following "UserCell" rows); extractUser() pulls
                 { handle, name }; richText()
                 restores Twemoji <img> emoji. Keys only off stable, semantic
                 signals, never X's build-hashed CSS classes.
src/matcher.ts   Pure match logic (no DOM/chrome) — unit-testable. matchReason()
                 = case-insensitive substring; parseWords() parses the textarea.
src/autoscroll.ts Auto-scroll run + its floating status pill (Shadow DOM) on
                 x.com. Scrolls a jittered step (pacing.scrollDelayMs), scans
                 after each, stops on user input, Stop, or end of list. Opt-in:
                 the popup button shows only when Config.autoScroll is on
                 (Options → Advanced, with a warning).
src/blocker.ts   Wraps X blocks/create.json (same-origin authed fetch; ct0 CSRF).
src/pacing.ts    Pure timing logic (no DOM/chrome) — unit-testable. blockDelayMs()
                 = paced delay between blocks + up to PACING_JITTER random jitter;
                 capReached()/capRetryMs() handle hourly/daily cooldowns.
src/storage.ts   chrome.storage. Config (words, autoCollect) in `sync`;
                 collected list, block log, last error in `local`. Source of
                 truth for the Config / CollectedUser / LogEntry types.
src/i18n.ts      Translation strings + t()/setLang() helpers. Unit-tested.
src/lang.ts      BCP-47 code → language name helpers for the language filters
                 (lang comes from X's `lang` attr on the matched tweet).
src/csv.ts       Tiny RFC-4180 CSV (de)serializer (no DOM/chrome) — unit-testable.
src/backup.ts    Full backup file (no DOM/chrome) — unit-testable. The user ticks
                 which parts go in (config, collected, block log, ignored);
                 restore merges the ticked parts into current data, never removes.
src/nav.ts       Keeps the sidebar "(N)" count badges in sync; shared by pages.
src/background.ts Service worker: paints a status dot onto the toolbar icon
                 (green blocking / yellow paused / blue queued). Kept alive
                 during a run by a "block-run" port from content.ts.
src/review.ts    Full-page "review & block" overlay injected into x.com, in a
                 Shadow DOM. Selecting + Block hands handles to content.ts's queue.
src/popup.*      Toolbar popup: edit rules, Collect matches, open review, links
                 to the standalone pages. Sends messages to the content script.
src/options.*    Full options page (open_in_tab): rules + settings editor.
src/collected.*  Standalone extension page: search/paginate/clear collected list.
src/blocks.*     Standalone extension page: search/paginate/clear block log.
src/*.test.ts    bun tests (matcher, extract, csv, pacing, i18n, backup).
build.ts         Bundle each entry (content, popup, blocks, collected, options,
                 background) → IIFE in dist/; copy manifest/html/css/icons.
                 `bun run build [--watch]`; `bun run build:dev` uses the
                 blue icons/dev/ icon, to tell it apart from the store build.
manifest.json    MV3, perms: storage; hosts: x.com, twitter.com. Popup =
                 popup.html; options.html (open_in_tab); background service
                 worker; content.js injected at document_idle.
```

Flow: popup → `chrome.tabs.sendMessage` → content.ts collects/opens review →
review overlay enqueues handles → content.ts drains them one at a time through
blocker.ts → storage `local` updates → popup/collected/blocks pages re-render via
`chrome.storage.onChanged`. `dist/` is gitignored (build output, not committed) —
rebuild after editing `src/` to load the change.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

## Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
