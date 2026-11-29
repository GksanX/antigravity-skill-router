---
name: project-skill-router
description: >-
  Use when the user adds a new Project, changes a Project's stack, asks which
  Skills a Project loads and why, wants to turn a Skill Kit on or off for a
  Project, or wants to group their personal Skills into a Kit with detection
  rules ("assign Skills per Project", "route Skills", "create a Kit").
---

# Project Skill Router

Skill Router keeps each Antigravity Project's `.agents/skills.json` in sync so a Project loads only the Skill Kits it needs. It syncs automatically when a conversation starts in a Project; use this Skill for everything else.

## Show or change Kits

- Open the panel with the `skill_router` tool (pass `project` to focus one Project). The user switches Kits there; each switch saves at once and applies from the next new conversation.
- Do not edit `<project>/.agents/skills.json` by hand. The router rewrites it.

## Command line

The CLI is [bin/cli.mjs](../../bin/cli.mjs) in this Plugin. Run it with Node 18 or newer:

```bash
node <plugin>/bin/cli.mjs <project-path> --dry-run   # preview one Project
node <plugin>/bin/cli.mjs --all                      # sync every registered Project
node <plugin>/bin/cli.mjs --report                   # JSON report the panel uses
```

`<plugin>` is the folder that contains this Plugin's `plugin.json`.

## Create or edit a personal Kit

Personal Kits live in `~/.gemini/config/skill-router/kits.json` (or `$GEMINI_HOME/config/skill-router/kits.json`). Plugin updates never touch it.

1. Read [references/kits-schema.md](references/kits-schema.md) for the format.
2. List the user's personal Skills: folders with a `SKILL.md` in `~/.gemini/config/skills/`.
3. Add or edit the Kit, keeping existing Kits. Use Skill folder names in `skills`.
4. Run `node <plugin>/bin/cli.mjs --all --dry-run`, show the user which Projects change, then run it without `--dry-run`.

## Limits to tell the user about

- Changes apply to new conversations only.
- Conversations outside a Project load every Kit that at least one Project needs, plus all personal Skills.
- A Marketplace Plugin that is turned ON in Customizations loads everywhere. Its Kit only routes per Project while the Plugin itself is turned off.
- To opt a Project out, create an empty `<project>/.agents/.skills-router-ignore`.
