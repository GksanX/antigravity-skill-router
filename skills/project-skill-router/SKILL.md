---
name: project-skill-router
description: >-
  Use when the user adds a new Project, changes a Project's stack, asks which
  personal Skills or Plugins a Project loads and why, wants to turn a personal
  Skill, Kit, or Plugin on or off for a Project, or wants to group personal
  Skills into a Kit or add Plugin detection rules ("assign Skills per Project",
  "route Skills", "route Plugins", "create a Kit").
---

# Project Skill Router

Skill Router keeps each Antigravity Project's `.agents/skills.json` and `.agents/plugins.json` in sync so a Project loads only the personal Skills (`~/.gemini/config/skills/`) and globally-enabled Plugins (`~/.gemini/config/plugins/`) it needs. It never touches global `~/.gemini/config/skills.json` or `config.json`, so Marketplace Plugins' global master switches stay 100% managed by Antigravity Settings -> Customizations -> Plugins with zero conflicts.

## Show or change Kits and Plugins

- Open the panel with the `skill_router` tool (pass `project` to focus one Project). The user can switch Kits, individual personal Skills (including toggling individual Skills inside an expanded Kit), and globally-enabled Plugins per Project, inspect Project Rule files or edit `kits.json` directly inside the panel, reset manual pins, pause/resume routing per Project, switch UI language, check for GitHub updates, or restore Antigravity defaults across all Projects. Each change saves at once (no restart needed) and applies from the next new conversation.
- Do not edit `<project>/.agents/skills.json` or `<project>/.agents/plugins.json` by hand. The router rewrites managed excludes (while preserving any custom `entries`, `inherits`, or user `exclude` rules).

## Command line

The CLI is [bin/cli.mjs](../../bin/cli.mjs) in this Plugin. Run it with Node 18 or newer:

```bash
node <plugin>/bin/cli.mjs <project-path> --dry-run        # preview one Project
node <plugin>/bin/cli.mjs --all                           # sync every registered Project
node <plugin>/bin/cli.mjs --check-update                  # check if a newer version is available
node <plugin>/bin/cli.mjs --update                        # fast-forward Git install (git pull --ff-only)
node <plugin>/bin/cli.mjs --reset --all --clear-overrides # cleanly revert all Projects to Antigravity defaults
node <plugin>/bin/cli.mjs --report                        # JSON report the panel uses
```

`<plugin>` is the folder that contains this Plugin's `plugin.json`.

## Create or edit a Kit or Plugin detection rule

Personal Kits and optional Plugin rules live in `~/.gemini/config/skill-router/kits.json` (or `$GEMINI_HOME/config/skill-router/kits.json`). Plugin updates never touch it. Any personal Skill not listed in `kits.json`, and any globally-enabled Plugin without a `"plugins"` rule, defaults to ON and is still toggleable per Project in the panel.

1. Read [references/kits-schema.md](references/kits-schema.md) for the format.
2. List personal Skills (folders with a `SKILL.md` in `~/.gemini/config/skills/`) or installed Plugins (folders with a `plugin.json` in `~/.gemini/config/plugins/`).
3. Add or edit entries in `kits` or `plugins`, keeping existing entries.
4. Run `node <plugin>/bin/cli.mjs --all --dry-run`, show the user which Projects change, then run it without `--dry-run`.

## Scope and limits

- Changes apply to new conversations only (no Antigravity restart needed).
- Conversations outside a Project ("Not in Project") do not read `.agents/skills.json` or `.agents/plugins.json`, so all personal Skills and globally-enabled Plugins load there.
- Plugins disabled globally in Settings -> Customizations -> Plugins stay off everywhere; enable them in Settings first to toggle or auto-route them per Project.
- To opt a Project out, click **Pause routing** in the panel (which also reverts existing excludes) or create `<project>/.agents/.skills-router-ignore`.
