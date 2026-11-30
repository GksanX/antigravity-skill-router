---
name: project-skill-router
description: >-
  Use when the user adds a new Project, changes a Project's stack, asks which
  personal Skills a Project loads and why, wants to turn a personal Skill or Kit
  on or off for a Project, or wants to group their personal Skills into a Kit
  with detection rules ("assign Skills per Project", "route Skills", "create a Kit").
---

# Project Skill Router

Skill Router keeps each Antigravity Project's `.agents/skills.json` in sync so a Project loads only the personal Skills (`~/.gemini/config/skills/`) it needs. It never touches global `~/.gemini/config/skills.json` or `config.json`, so Marketplace Plugins stay 100% managed by Antigravity Settings -> Customizations -> Plugins with zero conflicts.

## Show or change Kits

- Open the panel with the `skill_router` tool (pass `project` to focus one Project). The user can switch Kits or individual personal Skills, expand any Kit to see its Skills, reset manual pins, pause/resume routing per Project, or restore Antigravity defaults across all Projects. Each change saves at once (no restart needed) and applies from the next new conversation.
- Do not edit `<project>/.agents/skills.json` by hand. The router rewrites managed excludes (while preserving any custom `entries`, `inherits`, or user `exclude` rules).

## Command line

The CLI is [bin/cli.mjs](../../bin/cli.mjs) in this Plugin. Run it with Node 18 or newer:

```bash
node <plugin>/bin/cli.mjs <project-path> --dry-run        # preview one Project
node <plugin>/bin/cli.mjs --all                           # sync every registered Project
node <plugin>/bin/cli.mjs --reset --all --clear-overrides # cleanly revert all Projects to Antigravity defaults
node <plugin>/bin/cli.mjs --report                        # JSON report the panel uses
```

`<plugin>` is the folder that contains this Plugin's `plugin.json`.

## Create or edit a personal Kit

Personal Kits live in `~/.gemini/config/skill-router/kits.json` (or `$GEMINI_HOME/config/skill-router/kits.json`). Plugin updates never touch it. Any personal Skill not listed in `kits.json` is still toggleable on its own in the panel (default on).

1. Read [references/kits-schema.md](references/kits-schema.md) for the format.
2. List the user's personal Skills: folders with a `SKILL.md` in `~/.gemini/config/skills/`.
3. Add or edit the Kit, keeping existing Kits. Use Skill folder names in `skills`.
4. Run `node <plugin>/bin/cli.mjs --all --dry-run`, show the user which Projects change, then run it without `--dry-run`.

## Scope and limits

- Changes apply to new conversations only (no Antigravity restart needed).
- Conversations outside a Project ("Not in Project") do not read `.agents/skills.json`, so all personal Skills load there.
- Marketplace Plugins (Skills + MCP + Rules + Hooks) are managed in Settings -> Customizations -> Plugins; Skill Router only displays their status.
- To opt a Project out, click **Pause routing** in the panel (which also reverts existing excludes) or create `<project>/.agents/.skills-router-ignore`.
