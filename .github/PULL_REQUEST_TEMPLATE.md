## Summary

<!-- Short description of what changed and why. -->

Fixes #<!-- issue number if applicable -->

## Checklist

- [ ] Keeps zero runtime dependencies and never writes global `~/.gemini/config/skills.json` or `config.json`
- [ ] `npm run build` run if `app/` changed (`dist/app.html` is up to date)
- [ ] `npm run typecheck` and `npm test` pass locally
- [ ] `npm run validate` passes (if `agy` CLI is installed)
- [ ] Tests added/updated for behavior changes
