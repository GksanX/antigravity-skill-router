---
name: project-skill-router
description: >-
  Use when the user adds a new Project, changes a Project's stack, asks which
  personal/shared Skills, Plugins, or MCP servers a Project loads and why, wants
  the agent to optimize or toggle Skills, Kits, Plugins, or standalone global
  MCPs per Project, or wants to group Skills into a Kit, add shared skillDirs,
  or add Plugin detection rules ("assign Skills per Project", "route Skills",
  "route Plugins", "route MCP", "optimize project skills", "create a Kit").
---

# Project Skill Router

Skill Router keeps each Antigravity Project's `.agents/skills.json` and `.agents/plugins.json` in sync. `.agents/skills.json` routes personal/shared Skills. `.agents/plugins.json` uses the runtime's JSON customization manifest (`exclude`) for per-Project Plugin filtering; the public Plugins docs do not describe the full manifest, so verify this behavior after Antigravity upgrades. It never silently edits global `~/.gemini/config/skills.json` or `config.json`.

## Agent-managed workflow (preferred when user asks you to act)

Two MCP tools are exposed to the agent:

- **`skill_router`** — open the panel and inspect all registered Projects, personal/shared Skills, Kits, installed Plugins, and standalone global MCPs (`~/.gemini/config/mcp_config.json`).
- **`skill_router_manage`** — make validated changes directly on the user's behalf without editing files by hand:
  - `action: "set"` — batch-toggle one or more items (`items: [{id, value: "on"|"off"|"auto"}]`, using `<kitId>`, `skill:<name>`, or `plugin:<id>`) for a registered `project`, then sync immediately.
  - `action: "reset_pins"` — clear manual pins for a `project` and re-sync.
  - `action: "pause"` / `"resume"` — pause or resume routing for a `project`.
  - `action: "sync"` — re-sync one `project` or all registered Projects.
  - `action: "read_kits"` / `"save_kits"` — read, validate, and save `~/.gemini/config/skill-router/kits.json` (including `skillDirs`, `kits`, and `plugins` rules), then re-sync all Projects.
  - `action: "wrap_mcp"` / `"unwrap_mcp"` — convert a standalone global MCP server in `~/.gemini/config/mcp_config.json` into a native Antigravity mini-plugin (so it can be toggled per Project via `.agents/plugins.json` without copying secrets into workspaces), or restore it back.

### Guardrails for autonomous management

1. **Inspect first:** Call `skill_router` (and `read_kits` if modifying rules) before mutating anything so you use exact Project paths, Skill/Kit/Plugin IDs, and preserve existing user rules.
2. **Never silently disable unprompted:** Only turn off Skills/Plugins when the user asks you to configure, clean up, or optimize a Project (or explicitly delegates routing to you).
3. **Confirm ambiguous or structural actions:** For simple direct requests ("turn off `chrome-devtools` in this project"), act immediately via `skill_router_manage`. For broad optimizations (e.g., "optimize skills for this project") or global MCP wrapping (`wrap_mcp`), briefly summarize the exact proposed toggles/changes so the user stays in control.
4. **Never edit `<project>/.agents/skills.json` or `.agents/plugins.json` by hand.** Always go through `skill_router_manage` or the CLI so managed state (`state.json`) stays accurate.

## Show or change via Panel UI

- Open the panel with `skill_router` (pass `project` to focus one Project). The user can switch Kits, individual personal/shared Skills, and globally-enabled Plugins per Project, convert standalone global MCPs into toggleable Plugins, inspect Project Rule files or edit `kits.json` directly inside the panel, reset manual pins, pause/resume routing, switch UI language, check for GitHub updates, or restore Antigravity defaults. Each change saves at once and applies from the next new conversation.

## Command line

The CLI is [bin/cli.mjs](../../bin/cli.mjs) in this Plugin. Run it with Node 18 or newer:

```bash
node <plugin>/bin/cli.mjs <project-path> --dry-run        # preview one Project
node <plugin>/bin/cli.mjs --all                           # sync every registered Project
node <plugin>/bin/cli.mjs --wrap-mcp <server-name>        # wrap a global MCP into a toggleable Plugin
node <plugin>/bin/cli.mjs --unwrap-mcp <plugin-id>        # restore a wrapped MCP Plugin to global mcp_config.json
node <plugin>/bin/cli.mjs --check-update                  # check if a newer version is available
node <plugin>/bin/cli.mjs --update                        # fast-forward Git install (git pull --ff-only)
node <plugin>/bin/cli.mjs --reset --all --clear-overrides # cleanly revert all Projects to Antigravity defaults
node <plugin>/bin/cli.mjs --report                        # JSON report the panel uses
```

`<plugin>` is the folder that contains this Plugin's `plugin.json`.

## Create or edit a Kit, shared `skillDirs`, or Plugin detection rule

Ungrouped personal skills default to on. To restrict an optional skill to manual selection, use a named kit with `detect: {}`. Review existing pins and exclusions, then dry-run with a neutral folder and a matching project before syncing. A plugin without a detection rule defaults to on if globally enabled.

Personal Kits, optional extra `skillDirs`, and optional Plugin rules live in `~/.gemini/config/skill-router/kits.json` (or `$GEMINI_HOME/config/skill-router/kits.json`). Plugin updates never touch it.

1. Read [references/kits-schema.md](references/kits-schema.md) for the format.
2. Call `skill_router` and `skill_router_manage(action: "read_kits")` to see installed Skills, Plugins, and existing rules.
3. Update `kits`, `plugins`, or `skillDirs` (preserving existing entries) and save via `skill_router_manage(action: "save_kits", content: ...)`.

## Scope and limits

- Per-Project toggle changes apply to new conversations only (no Antigravity restart needed, and zero prompt-cache invalidation in the active session).
- Existing exclusions in `.agents/skills.json` or `.agents/plugins.json` are preserved as user-owned; malformed or symlinked manifests are skipped rather than overwritten. The panel's **Check with Antigravity** action is read-only and compares configuration with local plugin discovery.
- `wrap_mcp` / `unwrap_mcp` creates or removes a native Plugin directory under `~/.gemini/config/plugins/` — remind the user to reload Plugins in **Settings -> Customizations -> Plugins** once (ideally between sessions so an active long conversation keeps its prompt cache).
- Conversations outside a Project ("Not in Project") do not read per-Project `.agents/skills.json` or `.agents/plugins.json`, so global Skills and globally-enabled Plugins load there; Skills only in `skillDirs` do not. There is no separate outside-Project toggle. Global MCP conversion/restore is only exposed from Overview/Outside and affects all Projects.
- Plugins disabled globally in Settings -> Customizations -> Plugins stay off everywhere. Per-Project Plugin filtering uses `.agents/plugins.json` `exclude`; this depends on the installed Antigravity runtime applying config-level excludes to global Plugins, so verify after upgrades.
- To opt a Project out, click **Pause routing** in the panel, call `skill_router_manage(action: "pause", project: ...)`, or create `<project>/.agents/.skills-router-ignore`.
