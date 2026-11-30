# Skill Router

An [Antigravity](https://antigravity.google) Plugin that routes your **personal Skills** (`~/.gemini/config/skills/`) per Project — without touching global Plugin settings.

Every personal Skill you install adds description text to the agent's context in every conversation. Skill Router detects each Project's files and dependencies and writes `<project>/.agents/skills.json` (`exclude`) so each Project loads only the personal Skills it needs. Marketplace Plugins stay 100% managed by Antigravity **Settings → Customizations → Plugins**, with zero conflict.

## Features

- **Works out of the box**: Every personal Skill in `~/.gemini/config/skills/` is immediately toggleable per Project, even before creating `kits.json`.
- **Smart Kits (`kits.json`)**: Group related personal Skills into Kits with declarative auto-detection rules (`files` up to 3 levels deep, multi-ecosystem `dependencies` across npm/Python/Rust/Go/PHP, `nameKeywords`, `pathKeywords`, `topLevelKeywords`, `notKeywords`, order-independent `withKits`, `always`).
- **Manual pins & per-Project controls**: Flip any switch on or off per Project, inspect individual Skills inside any Kit, reset manual pins, or pause/resume routing on any Project (no Antigravity restart needed — applies from the next new conversation).
- **Interactive Panel** in the sidebar, the side pane `+` menu, or by asking the agent to open Skill Router. Auto-detects Project app icons/favicons, shows active Skill counts, supports search filtering, light/dark themes, and 12 languages (English, Tiếng Việt, 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Bahasa Indonesia).
- **Honest Plugin status**: Displays your installed Antigravity Plugins (with their real logos and ON/OFF state) as a read-only reference — never conflicting with Settings.
- **Auto sync** when a conversation starts in a Project (`SessionStart` hook).
- **Safe writes & clean rollback**: Atomic writes only on change, tracks managed excludes in `state.json` (cleaning up deleted Skills while preserving custom `entries`/`inherits`/`exclude`), adds `.agents/skills.json` to `.git/info/exclude` (including git worktrees), and restores stock Antigravity defaults in one click or one CLI command.
- Zero runtime dependencies. Linux, macOS and Windows. Node.js 18 or newer.

## Install

```bash
git clone https://github.com/GksanX/skill-router ~/.gemini/config/plugins/skill-router
```

On Windows (PowerShell): `git clone https://github.com/GksanX/skill-router "$HOME\.gemini\config\plugins\skill-router"`.

Open **Skill Router** from the sidebar and press **Rescan all**.

## Personal Kits (`kits.json`)

Create `~/.gemini/config/skill-router/kits.json` to group personal Skills into auto-detected Kits. See [examples/kits.example.json](examples/kits.example.json) and the [format reference](skills/project-skill-router/references/kits-schema.md), or ask the agent: “Create a Kit for my data science Skills”.

## How it works

1. Skill Router reads your registered Antigravity Projects, your personal Skills in `~/.gemini/config/skills/`, and optional Kits in `~/.gemini/config/skill-router/kits.json`.
2. For each Project, it writes `<project>/.agents/skills.json` with an `exclude` list hiding only the personal Skills that Project does not need (or removes `.agents/skills.json` if nothing is excluded).
3. Your manual pins live in `~/.gemini/config/skill-router/overrides.json`, and managed exclude tracking lives in `~/.gemini/config/skill-router/state.json`.
4. Global `~/.gemini/config/skills.json` and `~/.gemini/config/config.json` are **never modified**.

## Limits

- Changes apply from the next new conversation (no Antigravity restart needed).
- Conversations outside a Project ("Not in Project") do not read `.agents/skills.json`, so all personal Skills load there.
- Marketplace Plugins (Skills + MCP + Rules + Hooks) are global in Antigravity and stay managed in Settings → Customizations → Plugins.
- Pause routing on any Project from the panel (or create an empty `<project>/.agents/.skills-router-ignore`).

## Command line

```bash
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --all --dry-run
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --all
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --report
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --reset --all --clear-overrides
```

## Develop

```bash
npm install
npm run build      # bundles app/ into dist/app.html
npm run typecheck  # tsc --noEmit
npm test
npm run validate   # agy plugin validate . --strict
```

## Uninstall & Restore Defaults

Click **Restore Antigravity defaults** in Overview, or run `--reset --all` from the CLI to remove Skill Router's managed excludes from every Project (any custom `entries`, `inherits`, or `exclude` rules you wrote are preserved):

```bash
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --reset --all --clear-overrides
```

Then disable or remove the Plugin folder (`~/.gemini/config/plugins/skill-router`) and optionally `~/.gemini/config/skill-router/`. Your personal Skills in `~/.gemini/config/skills/` are never moved or deleted.

## License

MIT
