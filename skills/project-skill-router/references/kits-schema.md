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
| `id` | yes | Letters, digits, `-` or `_`. Unique. Using a built-in id (`cloudflare`, `firebase`, `chrome-devtools`, `modern-web-guidance`) only overrides that Kit's `name`, `icon` and `description`. |
| `skills` | yes | Skill folder names. Without `plugin`, they are personal Skills in `~/.gemini/config/skills/`. |
| `plugin` | no | Folder name of an installed Plugin in `~/.gemini/config/plugins/`. The Kit then routes that Plugin's Skills. Keep the Plugin turned off in Customizations. |
| `name`, `description` | no | A string, or a map of locale to string (`en`, `vi`, `zh-CN`, `ja`, …). |
| `icon` | no | One emoji. Default 🧩. |
| `defaultOn` | no | Skills to load when the user switches the Kit on but nothing was detected. Default: all of `skills`. |
| `detect` | no | Rules below. The Kit turns on automatically when any rule matches. |

## `detect` rules

| Rule | Matches when |
| :--- | :--- |
| `always: true` | Always on. |
| `files` | A top-level file or folder matches a glob (`*.ipynb`), or one level down (`notebooks/*.ipynb`, `*/production.json`). |
| `dependencies` | `package.json` (root or `frontend`, `web`, `client`, `app`, `ui`, `functions`, `worker`, `workers`, `api`) lists a matching dependency. Globs allowed (`@remotion/*`). |
| `nameKeywords` | The Project folder name contains the keyword. |
| `pathKeywords` | The full Project path contains the keyword. |
| `topLevelKeywords` | A top-level file or folder name contains the keyword. |
| `notKeywords` | Phrases removed before keyword matching, to avoid false hits. |
| `withKits` | Another Kit (listed earlier in the file, or built-in) is on. |

Keyword matching ignores case and diacritics (`Pháp` matches `phap`).
