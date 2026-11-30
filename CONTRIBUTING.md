# Contributing

Contributions are welcome, reviewed selectively to keep Skill Router small, safe, and zero-dependency.

## Before writing code

- **Small fixes** (bugs, docs, translations, tests): open a pull request directly.
- **New features or behavior changes**: open an Issue first to agree on scope before implementing.

## Design invariants

All pull requests must preserve these guarantees:

1. **Never touch global Antigravity config**: do not modify `~/.gemini/config/skills.json` or `~/.gemini/config/config.json`.
2. **Zero runtime dependencies**: `package.json` keeps only `devDependencies` (for building and typechecking).
3. **Cross-platform (Linux, macOS, Windows)** on Node.js 18+.
4. **No background network calls**: network access happens only on explicit user action (such as checking updates).
5. **Committed bundle stays in sync**: if you edit `app/`, run `npm run build` and include the updated `dist/app.html` (never hand-edit `dist/app.html`).

## Local checks

```bash
npm install
npm run build
npm run typecheck
npm test
npm run validate   # if Antigravity CLI (agy) is installed
```

## Pull request standards

- Keep PRs small and focused on one change.
- Add or update tests for behavior changes.
- Verify your changes locally. Unverified or low-effort AI-generated PRs will be closed.
