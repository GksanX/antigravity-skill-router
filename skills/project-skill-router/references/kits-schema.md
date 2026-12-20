# kits.json format

File: `~/.gemini/config/skill-router/kits.json`

```json
{
  "skillDirs": ["~/team-skills"],
  "kits": [
    {
      "id": "data-science",
      "icon": "📊",
      "name": {"en": "Data science", "vi": "Khoa học dữ liệu"},
      "description": "Notebooks, pandas and plotting.",
      "skills": ["jupyter-notebooks", "pandas-analysis"],
      "detect": {
        "files": ["*.ipynb", "notebooks/*.ipynb"],
        "dependencies": ["pandas", "scikit-learn"],
        "nameKeywords": ["data"]
      }
    }
  ],
  "plugins": [
    {
      "id": "cloudflare",
      "detect": {
        "files": ["wrangler.toml", "wrangler.jsonc"],
        "dependencies": ["wrangler", "@cloudflare/*"]
      }
    }
  ]
}
```

## Kit fields (`kits[]`)

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `id` | yes | Letters, digits, `-` or `_`. Unique. |
| `skills` | yes | Personal Skill folder names in `~/.gemini/config/skills/`. Missing Skill names are flagged in the panel and never written to `exclude`. |
| `name`, `description` | no | A string, or a map of locale to string (`en`, `vi`, `zh-CN`, `ja`, …). |
| `icon` | no | One emoji. Default 🧩. |
| `logo`, `logoDark` | no | Optional local image path (relative to `~/.gemini/config/skill-router/`, <=48 KB) or safe `data:image/...` URI. Sibling `-light`/`-dark` files are paired automatically. |
| `detect` | no | Rules below. The Kit turns on automatically when any rule matches. |

Any personal Skill in `~/.gemini/config/skills/`, `~/.gemini/config/skills.json` (`entries`/`inherits`), `~/.agents/skills/`, or `skillDirs` that is not listed in any Kit automatically appears in the panel as an individual toggle (default on).

## Extra shared Skill directories (`skillDirs[]`, optional)

An optional array of extra directories containing `<skill-name>/SKILL.md` folders (supports `~/` and absolute paths). Skill Router already discovers `~/.gemini/config/skills/`, `~/.gemini/config/skills.json` (`entries`/`inherits`, read-only), and `~/.agents/skills/` automatically. The shared `~/.agents/skills/` root is global on supported versions and uses project exclusions. Only non-global directories from `skillDirs` are injected into `<project>/.agents/skills.json` `entries` only for Projects that use them, and cleanly removed on Reset.

## Plugin rules (`plugins[]`, optional)

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `id` | yes | Plugin directory name under `~/.gemini/config/plugins/` (e.g. `cloudflare`, `firebase`). |
| `detect` | yes | Same rule schema below. Applies only when the Plugin is enabled globally in Settings -> Customizations -> Plugins. Skill Router writes a non-matching Plugin to `<project>/.agents/plugins.json` `exclude`. The runtime supports `plugins.json` manifests and config-level `exclude`, but public Antigravity Plugin docs are incomplete; verify after runtime upgrades. |

Any globally-enabled Plugin not listed in `plugins[]` defaults to ON and can still be toggled off or on per Project in the panel.

## `detect` rules

| Rule | Matches when |
| :--- | :--- |
| `always: true` | Always on. |
| `files` | A relative path glob up to 3 segments deep (`*.ipynb`, `*/production.json`, `packages/*/vite.config.*`). Nested `.git` repos and build/vendor folders (`node_modules`, `dist`, `.venv`, `target`) are skipped. |
| `dependencies` | A matching dependency (case-insensitive, globs allowed such as `@remotion/*` or `django*`) is listed in `package.json`, `pyproject.toml` (PEP 621 incl. extras, Poetry, uv dependency-groups), `requirements.txt`, `Cargo.toml` (including `[dependencies.<crate>]`), `go.mod`, or `composer.json` across root, standard frontend/backend subdirs, and `packages/*` / `apps/*`. |
| `nameKeywords` | The Project folder name contains the keyword. |
| `pathKeywords` | The full Project path contains the keyword. |
| `topLevelKeywords` | A top-level file or folder name contains the keyword. |
| `notKeywords` | Phrases removed before keyword matching, to avoid false hits. |
| `withKits` | Another Kit (in any order in `kits.json`) is active for the Project. |

Keyword matching ignores case and diacritics (`Pháp` matches `phap`). Empty keywords are ignored.
