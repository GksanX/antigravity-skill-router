# Security Policy

Skill Router runs a `SessionStart` hook, an MCP server, and an on-demand Git updater, and writes `.agents/skills.json`, `.agents/plugins.json`, and `.git/info/exclude` inside registered Projects.

## Reporting a vulnerability

Please **do not** open a public Issue for security vulnerabilities.

Report privately via [GitHub Security Advisories](https://github.com/GksanX/antigravity-skill-router/security/advisories/new) with:

- Affected version and OS.
- Minimal reproduction steps or proof of concept.
- Potential impact (for example: path traversal, command injection, or unintended writes outside registered Projects).

Reports will be acknowledged and triaged as quickly as possible.
