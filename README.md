# Skill Router

An [Antigravity](https://antigravity.google) Plugin that loads only the Skills each Project needs.

Every Skill you install adds text to the agent's context in every conversation. Skill Router detects each Project's stack and writes that Project's `.agents/skills.json`, so a web app gets Cloudflare and Chrome DevTools Skills while a writing Project does not. A panel shows what each Project loads and lets you switch Kits on or off.

## Features

- **Kits**: Skills are grouped into Kits. Built-in Kits cover the Cloudflare, Firebase, Chrome DevTools and Modern Web Guidance Plugins. Add your own Kits for personal Skills or other Plugins.
- **Auto detection** from files and dependencies (`wrangler.toml`, `firebase.json`, `vite.config.*`, `react`, …), with the reason shown for every Kit.
- **Manual pins** per Project that the auto sync never overrides.
- **Panel** in the sidebar, the side pane `+` menu, or by asking the agent to open Skill Router. Light and dark themes; English, Tiếng Việt, 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский and Bahasa Indonesia.
- **Auto sync** when a conversation starts in a Project (`SessionStart` hook).
- **Safe writes**: atomic, only when content changes, and `.agents/skills.json` is added to `.git/info/exclude`.
- Zero runtime dependencies. Linux, macOS and Windows. Node.js 18 or newer.

## Install

```bash
git clone https://github.com/GksanX/skill-router ~/.gemini/config/plugins/skill-router
```

On Windows (PowerShell): `git clone https://github.com/GksanX/skill-router "$HOME\.gemini\config\plugins\skill-router"`.

Antigravity picks the Plugin up without a restart. Then:

1. Install the Marketplace Plugins you want routed (Cloudflare, Firebase, Chrome DevTools, Modern Web Guidance) and **turn them off** in Customizations. A Plugin that is on loads everywhere; Skill Router turns its Skills on per Project instead.
2. Open **Skill Router** from the sidebar and press **Rescan all**.

## Personal Kits

Create `~/.gemini/config/skill-router/kits.json`. See [examples/kits.example.json](examples/kits.example.json) and the [format reference](skills/project-skill-router/references/kits-schema.md). You can also ask the agent: “Create a Kit for my data science Skills”.

## How it works

Antigravity does not let a Project's `.agents/skills.json` point outside the Project. So Skill Router:

1. Writes the union of Plugin Skills that any Project needs into your global `~/.gemini/config/skills.json`.
2. Writes each Project's `.agents/skills.json` with an `exclude` list that hides the Kits that Project does not need, including your personal Skills.

Your manual choices are stored in `~/.gemini/config/skill-router/overrides.json`.

## Limits

- Changes apply to new conversations.
- Conversations outside a Project load every Kit that at least one Project needs, plus all personal Skills.
- If a Project folder is unreachable (for example, an unmounted drive), its Skills are kept in the global list until it is back.
- Opt a Project out with an empty `<project>/.agents/.skills-router-ignore`.

## Command line

```bash
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --all --dry-run
node ~/.gemini/config/plugins/skill-router/bin/cli.mjs --report
```

## Develop

```bash
npm install
npm run build      # bundles app/ into dist/app.html
npm test
npm run validate   # agy plugin validate . --strict
```

## Uninstall

Remove the Plugin folder, then delete `~/.gemini/config/skill-router/`. To undo routing, delete each Project's `.agents/skills.json` and the managed entries in `~/.gemini/config/skills.json`.

## License

MIT
