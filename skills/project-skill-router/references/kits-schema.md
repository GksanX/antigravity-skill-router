# kits.json format

File: `~/.gemini/config/skill-router/kits.json`

```json
{
  "kits": [
    {
      "id": "data-science",
      "icon": "📊",
      "name": {"en": "Data science", "vi": "Khoa học dữ liệu"},
      "description": "Notebooks, pandas and plotting.",
      "skills": ["jupyter-notebooks", "pandas-analysis"],
      "detect": {
        "files": ["*.ipynb", "notebooks/*.ipynb"],
        "dependencies": ["pandas"],
        "nameKeywords": ["data"]
      }
    }
  ]
}
```

## Kit fields

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `id` | yes | Letters, digits, `-` or `_`. Unique. |
| `skills` | yes | Personal Skill folder names in `~/.gemini/config/skills/`. |
| `name`, `description` | no | A string, or a map of locale to string (`en`, `vi`, `zh-CN`, `ja`, …). |
| `icon` | no | One emoji. Default 🧩. |
| `detect` | no | Rules below. The Kit turns on automatically when any rule matches. |

Any personal Skill in `~/.gemini/config/skills/` that is not listed in any Kit automatically appears in the panel as an individual toggle (default on).

## `detect` rules

| Rule | Matches when |
| :--- | :--- |
| `always: true` | Always on. |
| `files` | A top-level file or folder matches a glob (`*.ipynb`), or one level down (`notebooks/*.ipynb`, `*/production.json`). Nested `.git` repos are skipped. |
| `dependencies` | A matching dependency is listed in `package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`, `go.mod`, or `composer.json` (root or standard subdirs). Globs allowed (`@remotion/*`, `django*`). |
| `nameKeywords` | The Project folder name contains the keyword. |
| `pathKeywords` | The full Project path contains the keyword. |
| `topLevelKeywords` | A top-level file or folder name contains the keyword. |
| `notKeywords` | Phrases removed before keyword matching, to avoid false hits. |
| `withKits` | Another Kit (listed earlier in the file) is on. |

Keyword matching ignores case and diacritics (`Pháp` matches `phap`).
