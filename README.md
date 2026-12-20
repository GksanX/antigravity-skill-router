<p align="left">
  <img src="assets/logo.png" alt="Skill Router" width="56" height="56" />
</p>

# Skill Router

Skill Router keeps each Antigravity Project's `.agents/skills.json` and `.agents/plugins.json` in sync so a Project can hide selected personal/shared Skills and globally installed Plugins. Antigravity's runtime supports `plugins.json` as a customization manifest (`entries`/`inherits` plus `exclude` in its JSON configuration model), though the public Plugins docs page does not describe the full manifest. Skill Router's per-Project filtering of globally installed Plugins therefore depends on the installed runtime applying config-level `exclude` to global Plugins; verify after Antigravity upgrades. It never silently edits global `~/.gemini/config/skills.json` or `config.json`.

Skill Router detects each Project's files and dependencies and writes `.agents/skills.json` / `.agents/plugins.json` (`exclude`) so each Project loads only what it needs. Existing user-authored exclusions are preserved even when auto-detection wants the same item off. Global Plugin master switches stay managed by Antigravity **Settings → Customizations → Plugins**.

![Skill Router Panel](assets/preview.png)

## Features

- **Works out of the box (Zero surprise)**: Every personal Skill and globally-enabled Plugin defaults to ON unless a Project manifest already excludes it, and is immediately toggleable per Project even before creating `kits.json`.
- **Smart Kits & Plugin Rules (`kits.json`)**: Group related personal Skills into Kits and add optional auto-detection rules for stack-specific Plugins (such as `cloudflare`, `firebase`, `android`) using declarative rules (`files` up to 3 levels deep, multi-ecosystem `dependencies` across npm/Python/Rust/Go/PHP, `nameKeywords`, `pathKeywords`, `topLevelKeywords`, `notKeywords`, order-independent `withKits`, `always`).
- **Per-Project Plugin filtering (`.agents/plugins.json`)**: Skill Router writes top-level `exclude` entries in `<project>/.agents/plugins.json` so the installed Antigravity runtime can hide a globally installed Plugin inside one Project without changing the global Settings switch. The runtime's JSON configuration model includes `CustomizationSourceConfig.exclude` and plugin discovery filtering; public Plugin docs are incomplete and behavior may vary by Antigravity version, so verify after upgrades.
- **Scope check**: The panel can compare its configured Plugin view with Antigravity's local plugin discovery (`Check with Antigravity`). This is read-only and only runs when you press the button.
- **Interactive Panel** in the sidebar, the side pane `+` menu, or by asking the agent to open Skill Router:
  - Auto-detects light/dark Project, Plugin, Kit, and Skill icons (`favicon.*`, inline SVG `<link rel="icon">`, web app manifests, `package.json`/Tauri/Expo/`.directory`, `SKILL.md` frontmatter) with emoji fallback.
  - Shows active Skill counts, expandable Kits with per-Skill individual toggles, hover info popovers, search filtering, built-in **Project Rule viewer** (`AGENTS.md`, `.agents/rules/*.md`), and built-in **`kits.json` JSON editor** (works in both Global Sidebar and Side Pane!).
  - Always-visible **Reload** button, **in-panel language switcher** (12 languages + Auto, persisted in `prefs.json`), and light/dark theme sync.
- **Flexible Agent Management (`skill_router_manage`)**: Ask the agent in natural language to optimize a Project's Skills/Plugins, batch-toggle items, edit `kits.json` / `skillDirs`, or wrap a standalone global MCP — handled safely through one lazy-loaded MCP tool without manual file editing.
- **Auto sync** when a conversation starts in a Project (`SessionStart` hook).
- **Safe writes, on-demand GitHub updates & clean rollback**: Atomic writes only on change, tracks managed excludes in `state.json`, preserves custom `entries`/`inherits`/`exclude`, validates Project manifests before editing (malformed JSON or symlinked `.agents` files are skipped), adds `.agents/skills.json` and `.agents/plugins.json` to `.git/info/exclude` (including git worktrees), includes an always-accessible **Updates** button (`git pull --ff-only` for Git installs + GitHub manifest check & link for non-Git installs, zero background network calls), and restores stock Antigravity defaults in one click or one CLI command.
- Zero runtime dependencies. Linux, macOS and Windows. Node.js 18 or newer.

## Install

**Prerequisites:** Node.js 18+ on your system `PATH` (Git is optional — needed only for cloning and 1-click updates).

### Linux & macOS

```bash
git clone https://github.com/GksanX/antigravity-skill-router ~/.gemini/config/plugins/skill-router
```

### Windows

**PowerShell:**

```powershell
git clone https://github.com/GksanX/antigravity-skill-router "$HOME\.gemini\config\plugins\skill-router"
```

**Command Prompt (CMD):**

```cmd
git clone https://github.com/GksanX/antigravity-skill-router "%USERPROFILE%\.gemini\config\plugins\skill-router"
```

### Without Git (ZIP)

Download and extract the latest release into `~/.gemini/config/plugins/skill-router` (or `%USERPROFILE%\.gemini\config\plugins\skill-router` on Windows) so `plugin.json` sits directly inside that folder. The panel still checks GitHub for newer releases and links to GitHub Releases.

### After installing

1. Reload Plugins in Antigravity (**Settings → Customizations → Plugins**) or restart Antigravity, and verify **Skill Router** is enabled.
2. Open **Skill Router** from the sidebar and press **Sync all**.

> **Platform notes**
> - **macOS / Linux (`nvm`, `fnm`, `volta`)**: GUI apps launched from Finder/Dock/app launcher may not inherit interactive shell `PATH`. Install Node.js via Homebrew/system package (or symlink `node` into `/usr/local/bin` or `/opt/homebrew/bin`) if the panel or hook fails to start.
> - **Windows**: Install Node.js LTS and Git for Windows with PATH enabled, then restart Antigravity. Always quote paths containing `$HOME` / `%USERPROFILE%` in case your username has spaces.
> - **Custom config dir**: If `GEMINI_HOME` is set, clone into `$GEMINI_HOME/config/plugins/skill-router` instead.

## Personal Kits & Plugin Rules (`kits.json`)

Click **⚙ kits.json** in the panel (or edit `~/.gemini/config/skill-router/kits.json`) to group personal Skills into auto-detected Kits and add optional auto-detect rules for Plugins. See [examples/kits.example.json](examples/kits.example.json) and the [format reference](skills/project-skill-router/references/kits-schema.md), or ask the agent: “Create a Kit for my data science Skills”.

## How it works

1. Skill Router reads your registered Antigravity Projects, your personal & shared Skills (`~/.gemini/config/skills/`, read-only `~/.gemini/config/skills.json` `entries`/`inherits`, `~/.agents/skills/`, plus optional `skillDirs` in `kits.json`), your installed Plugins (`~/.gemini/config/plugins/`), and optional rules in `~/.gemini/config/skill-router/kits.json`.
2. For each Project, it writes `<project>/.agents/skills.json` (with `exclude` for global Skills including `~/.agents/skills/`, plus managed `entries` for custom `kits.json` `skillDirs` when active) and `<project>/.agents/plugins.json` when any globally-enabled Plugin is hidden — or removes the file if nothing is needed.
3. Manual pins live in `~/.gemini/config/skill-router/overrides.json`, and managed exclude tracking lives in `~/.gemini/config/skill-router/state.json`.
4. Global `~/.gemini/config/skills.json` and `~/.gemini/config/config.json` are **never modified**.

## Limits

- Changes apply from the next new conversation (no Antigravity restart needed).
- Conversations outside a Project ("Not in Project") do not read per-Project `.agents/skills.json` or `.agents/plugins.json`, so global Skills and globally-enabled Plugins load there; Skills only in `skillDirs` do not. There is no separate outside-Project toggle.
- Antigravity's runtime has `plugins.json` manifests and config-level `exclude` handling, but public Plugin docs are incomplete on per-Project filtering of global Plugins. Verify behavior after runtime upgrades.
- Pause routing on any Project from the panel (or create an empty `<project>/.agents/.skills-router-ignore`).

## Command line

Linux / macOS (on Windows PowerShell, replace `~/.gemini/config/plugins/skill-router/bin/cli.mjs` with `"$HOME\.gemini\config\plugins\skill-router\bin\cli.mjs"`):

```bash
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --all --dry-run
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --all
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --report
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --wrap-mcp chrome-devtools
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --unwrap-mcp chrome-devtools
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --check-update
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --update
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

Click **Restore Antigravity defaults** in Overview, or run `--reset --all` from the CLI to remove Skill Router's managed excludes from every Project's `.agents/skills.json` and `.agents/plugins.json` (any custom `entries`, `inherits`, or `exclude` rules you wrote are preserved):

```bash
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --reset --all --clear-overrides
```

Then disable or remove the Plugin folder (`~/.gemini/config/plugins/skill-router`) and optionally `~/.gemini/config/skill-router/`. Your personal Skills in `~/.gemini/config/skills/` and Plugins in `~/.gemini/config/plugins/` are never moved or deleted.

## Contributing & Security

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and [SECURITY.md](SECURITY.md) to report security issues privately.

## License

MIT
