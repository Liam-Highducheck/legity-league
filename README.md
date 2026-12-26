# Legity League

A competitive sleep league for friends. An Expo/React Native app for iPhone and Android that reads sleep from Apple Health or
Health Connect, with a Supabase backend.

- `mobile/`: the app (see `mobile/README.md` to run it, `docs/mobile-release.md` to ship it)
- `packages/`: code shared by the app and the Discord function
- `supabase/`: migrations (schema, RLS and RPCs) and Edge Functions
- `site/`: the small static page behind invite and Discord links, and the privacy policy

## Contributing

Work on a branch and open a pull request; CI type-checks and tests it. Database migrations are applied by Liam (`supabase db push`),
so include any needed SQL in `supabase/migrations/` (named `<timestamp>_<author>_<what>.sql`, see CLAUDE.md) and say so in the PR.
Local dev uses the live Supabase project, so use your own account. See `CLAUDE.md` for the full rules (also read by Claude Code).
