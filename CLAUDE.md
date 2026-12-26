# Legity League

Personal project: a sleep league for friends. Supabase + an Expo/React Native app for iOS and Android. There is no web app (removed December 2026).

## Conventions
- **Icons:** use `lucide-react-native` for every icon. No emoji or text glyphs (✓ › ▾) as icons.
- **Native UI (`mobile/`):** state changes (focus, open, pressed, selected) must never change a box's border width, padding or
  size, or the content shifts. Change colours/opacity only, and draw rings with `FocusRing`.
- **Releasing the native app:** `docs/mobile-release.md` (EAS builds, TestFlight, OTA updates). New collaborator setup (EAS access, build commands, local testing) is in its "Getting a new maintainer building" section.
- **The app is `mobile/` only** (iOS + Android). The Apple Shortcut sync is no longer used: the native app reads Health itself and calls
  the same ingest RPCs. `docs/shortcut.md` is legacy; don't extend it.
- **`site/`** is a few static files on GitHub Pages: the page that invite links (`/#/join/CODE`) and Discord's league links open, which
  hands over to the app through `legityleague://`, and the privacy policy the app stores link to. Keep those URLs working, and don't
  add app features there.
- **UI copy:** a screen should explain itself through its layout and labels, not paragraphs. Don't describe what a
  button, toggle or card obviously does ("Sync in the background" needs no caption), don't mention implementation details or legacy
  tools (Shortcut, keys, tokens) outside the screen that owns them, and don't show data nobody acts on (last-sync timestamps). Keep one job
  per card and put each explanation on the card it belongs to. Rarely used or technical things (API keys, logs, usage setup) go
  one level deeper under an "Advanced" row. Add a line of help only for something genuinely surprising or irreversible.
- **Schema changes** go in new files in `supabase/migrations/` (naming below), applied with `supabase db push`. Regenerate types with
  `supabase gen types typescript --linked --schema public > packages/core/src/database.types.ts`.
- **Membership, invites and tokens** change only through RPCs (see `20261011120004_rpc_functions.sql`), never direct table writes.
- `mobile/eas.json` holds only public values (Supabase URL + anon key) and is committed on purpose.
- Pushing to `main` doesn't change anyone's app: that takes an over-the-air update or a build (`docs/mobile-release.md`). It redeploys
  `site/` to Pages when something in there changed.
- **Layout (npm workspaces, one root `package-lock.json`):** `mobile/` (Expo/React Native, iOS + Android), `packages/core/`
  (`@legity/core`: pure TypeScript shared by the app and the Edge Function: scoring, league rules, dates, formatting, generated DB
  types) and `packages/data/` (`@legity/data`: Supabase queries and auth/group providers). Install once with `npm install` at the
  root. Put anything that isn't tied to React Native in `core` and import it as `@legity/core/<file>`.

## Working together (two people, two Claude accounts)
- **Pushing:** both of us can push straight to `main` (no PR needed). The next app update ships whatever is on `main`, and friends
  are using it, so run `npm run typecheck` at the repo root first (type-checks core, data and mobile) and never push something that doesn't pass.
  Small, focused commits; `git pull --rebase` before pushing. A branch + PR is still fine for anything big or risky.
- **CI:** `.github/workflows/ci.yml` type-checks and tests every branch, PR and push to `main`. Run `npm run typecheck` at the repo root
  locally first.
- **Local dev talks to the live Supabase project** (same public URL and anon key as `mobile/eas.json`). There
  is no staging database, so test with your own account and never bulk-edit or delete rows by hand.
- **Database changes (Liam only for now):** only Liam can apply migrations (`supabase db push`) and regenerate
  `packages/core/src/database.types.ts`. If you don't have Supabase access (no CLI login or MCP), do **not** try to change
  the database, run `supabase` commands, or edit `database.types.ts` by hand. Instead write the change as a new
  file in `supabase/migrations/` (see naming; never edit an applied migration), say
  so in your message, and ask Liam to apply it. Push the code that depends on a migration only after it's applied, because
  the app would otherwise query columns that don't exist yet.
- **Migration names:** `<timestamp>_<author>_<what>.sql`, e.g. `20261013143015_harrison_add_streak_column.sql`. The author is
  `liam` or `harrison`, the timestamp is the real current time (`date +%Y%m%d%H%M%S`, never hand-numbered like `...090001`),
  and the description is short snake_case. The timestamp is the migration's version and must be later than every
  migration already applied, or `supabase db push` refuses it. Files from before this rule keep their names (renaming an
  applied one would break the history).
- **Don't commit** secrets, personal health exports or anything under `tools/score-fit` data folders (the repo is
  public). The anon key and Supabase URL in `mobile/eas.json` are the only keys that belong in git.
- **Where things live:** scoring formulas `packages/core/src/score/` (notes in `docs/scoring.md`), UI theme tokens
  `mobile/src/lib/theme.tsx`.
- **Records, podiums, Discord:** rules in `docs/records.md`, setup runbook in `docs/discord.md`. The engines live in
  `packages/core/src/league/` and `packages/core/src/discord/` as pure TypeScript with tests (`npm test` at the repo root). The Edge
  Function shares them through generated copies: after changing anything those engines import, run
  `node scripts/sync-shared.mjs` (CI fails on drift). `tools/migration-check` applies every migration to an in-memory
  Postgres and runs permission checks: run it before asking Liam to `db push`.
- **Garden** (seeds, plants, coins, evolutions, overgrown): rules in `docs/garden.md`, pure logic in `packages/core/src/garden/`
  (tested, plus a parity test against the garden migration), art in `mobile/src/garden/`.
- New tables and columns from the 2026-10-12 migrations are read through `untyped` in `packages/data/src/client.ts` until
  `database.types.ts` is regenerated; then switch those call sites back to `supabase` and delete it.
