// Skill Router core: route personal Skills and, when supported by the installed
// Antigravity runtime, globally-installed Plugins per Project via project manifests.
// It uses <project>/.agents/skills.json for Skills and <project>/.agents/plugins.json
// for Plugin exclusions.
// Zero runtime dependencies; Node >= 18; Linux, macOS and Windows.
//
// Design boundary (zero conflict with Antigravity Settings):
// - Global Plugin master switches in ~/.gemini/config/config.json and global
//   ~/.gemini/config/skills.json are NEVER modified.
// - Personal Skills default ON (or auto-detected via Kits in kits.json) and are
//   filtered per Project via <project>/.agents/skills.json ("exclude").
// - Globally-enabled Plugins default ON (or auto-detected via optional "plugins"
//   rules in kits.json) and can be hidden per Project through
//   <project>/.agents/plugins.json ("exclude") when the runtime applies
//   config-level excludes. Globally-disabled Plugins stay off.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = (() => {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'plugin.json'), 'utf8')).version;
    return typeof v === 'string' && v ? v : '0.7.0';
  } catch {
    return '0.7.0';
  }
})();
export const SELF_PLUGIN_ID = 'skill-router';
export const SUPPORTED_LOCALES = ['en', 'vi', 'zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ru', 'id'];
const SUPPORTED_LOCALE_SET = new Set(SUPPORTED_LOCALES);
const IS_WIN = process.platform === 'win32';

export const CONFIG_ROOT = process.env.GEMINI_HOME
  ? path.join(process.env.GEMINI_HOME, 'config')
  : path.join(os.homedir(), '.gemini', 'config');
export const PLUGINS_ROOT = path.join(CONFIG_ROOT, 'plugins');
export const PROJECTS_DIR = path.join(CONFIG_ROOT, 'projects');
export const PERSONAL_SKILLS_ROOT = path.join(CONFIG_ROOT, 'skills');
export const GLOBAL_SKILLS_JSON = path.join(CONFIG_ROOT, 'skills.json');
export const GLOBAL_MCP_CONFIG_JSON = path.join(CONFIG_ROOT, 'mcp_config.json');
export const GLOBAL_PLUGINS_JSON = path.join(CONFIG_ROOT, 'plugins.json');
export const SHARED_AGENTS_SKILLS_ROOT = process.env.SKILL_ROUTER_SHARED_SKILLS_DIR
  ? path.resolve(process.env.SKILL_ROUTER_SHARED_SKILLS_DIR)
  : process.env.GEMINI_HOME
    ? path.join(process.env.GEMINI_HOME, '.agents', 'skills')
    : path.join(os.homedir(), '.agents', 'skills');
export const STATE_DIR = path.join(CONFIG_ROOT, 'skill-router');
export const OVERRIDES_JSON = path.join(STATE_DIR, 'overrides.json');
export const USER_KITS_JSON = path.join(STATE_DIR, 'kits.json');
export const STATE_JSON = path.join(STATE_DIR, 'state.json');
export const PREFS_JSON = path.join(STATE_DIR, 'prefs.json');
export const MCP_WRAPPERS_JSON = path.join(STATE_DIR, 'mcp-wrappers.json');

const FRONTEND_SUBDIRS = ['frontend', 'web', 'client', 'app', 'ui'];
const BACKEND_SUBDIRS = ['functions', 'worker', 'workers', 'api', 'server', 'backend', 'src-tauri'];
const WORKSPACE_CONTAINERS = ['packages', 'apps'];
const WEB_CONFIG_FILES = [
  'vite.config.ts', 'vite.config.js', 'vite.config.mjs',
  'next.config.ts', 'next.config.js', 'next.config.mjs',
  'astro.config.mjs', 'astro.config.ts', 'svelte.config.js',
  'nuxt.config.ts', 'nuxt.config.js',
];
const ECOSYSTEM_FILES = [
  'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'composer.json',
  'Gemfile', 'pubspec.yaml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Dockerfile',
];
const UI_DEPS = ['react', 'vue', 'svelte', 'next', 'astro', 'nuxt', 'solid-js', 'tailwindcss', '@tailwindcss/vite'];
const SKIP_SCAN_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'coverage',
  '.venv', 'venv', '__pycache__', 'target', '.next', '.nuxt', '.svelte-kit',
]);
const TOP_LIMIT = 300;
const WORKSPACE_SUBDIR_LIMIT = 20;
const MAX_READ_FILE_BYTES = 256 * 1024;
const ROOT_RULE_FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'];
export const RULE_MAX_BYTES = 24000;

// ---------------------------------------------------------------- fs helpers

function stripJsonc(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let inStr = false;
  while (i < n) {
    const ch = src[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  let clean = '';
  inStr = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j];
    if (inStr) {
      clean += ch;
      if (ch === '\\' && j + 1 < out.length) {
        clean += out[++j];
        continue;
      }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      clean += ch;
      continue;
    }
    if (ch === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === '}' || out[k] === ']') continue;
    }
    clean += ch;
  }
  return clean;
}

export function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return {};
  }
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    try {
      const data = JSON.parse(stripJsonc(raw));
      return data && typeof data === 'object' ? data : {};
    } catch {
      return {};
    }
  }
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isSymlink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
function listDir(dir, limit = Infinity) {
  try {
    const out = [];
    for (const d of fs.readdirSync(dir, {withFileTypes: true})) {
      out.push(d);
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, {encoding: 'utf8', flag: 'wx', mode: 0o600});
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    if (IS_WIN && (err?.code === 'EPERM' || err?.code === 'EACCES' || err?.code === 'EBUSY')) {
      fs.writeFileSync(file, content, 'utf8');
      try { fs.unlinkSync(tmp); } catch { /* best-effort cleanup */ }
      return;
    }
    try { fs.unlinkSync(tmp); } catch { /* best-effort cleanup */ }
    throw err;
  }
}

const unique = (xs) => [...new Set(xs)];
const stringArray = (value) => Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
export function pathKey(p) {
  const r = path.resolve(p);
  return IS_WIN ? r.toLowerCase() : r;
}

function isInsideDir(base, target) {
  const rel = path.relative(pathKey(base), pathKey(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Lowercase, strip diacritics, map Vietnamese đ -> d, normalise separators. */
export function fold(text) {
  return String(text || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// ---------------------------------------------------------------- logos

const LOGO_MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};
const MAX_LOGO_BYTES = 49152;
const MAX_TOTAL_LOGO_BYTES = 512 * 1024;
const PROJECT_ICON_PATHS = [
  'public/favicon.svg', 'public/icon.svg', 'public/logo.svg',
  'public/favicon-32x32.png', 'public/favicon.png', 'public/icon-192.png', 'public/icon.png', 'public/logo.png', 'public/apple-touch-icon.png', 'public/favicon.ico',
  'public/icons/icon.svg', 'public/icons/icon-192.png', 'public/icons/icon-128.png', 'public/icons/icon.png',
  'app/icon.svg', 'app/icon.png', 'app/favicon.ico',
  'src/app/icon.svg', 'src/app/icon.png', 'src/app/favicon.ico',
  'static/favicon.svg', 'static/icon.svg', 'static/favicon.png', 'static/favicon.ico',
  'src/assets/logo.svg', 'src/assets/icon.svg', 'src/assets/icon.png',
  'assets/logo.svg', 'assets/icon.svg', 'assets/icon.png', 'assets/favicon.svg', 'assets/launcher.png', 'assets/launcher.ico',
  'icons/icon.svg', 'icons/icon-128.png', 'icons/icon-48.png', 'icons/icon.png',
  'resources/icon.png', 'src-tauri/icons/32x32.png', 'src-tauri/icons/128x128.png', 'build/icon.png',
  'favicon.svg', 'logo.svg', 'icon.svg', 'favicon.png', 'icon.png', 'logo.png', 'favicon.ico',
];
const PLUGIN_ICON_PATHS = [
  'assets/logo.svg', 'assets/logo.png', 'assets/icon.svg', 'assets/icon.png',
  'logo.svg', 'logo.png', 'icon.svg', 'icon.png', 'favicon.svg', 'favicon.png',
];
const SKILL_ICON_PATHS = [
  'icon.svg', 'icon.png', 'logo.svg', 'logo.png',
  'assets/icon.svg', 'assets/logo.svg', 'assets/icon.png', 'assets/logo.png',
];
const ICON_SCAN_DIRS = ['public', 'assets', 'icons', 'static'];
const ICON_EXT_RANK = {'.svg': 0, '.png': 1, '.webp': 2, '.ico': 3, '.jpg': 4, '.jpeg': 5};

function isSafeDataImageUri(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > MAX_LOGO_BYTES * 2) return false;
  if (!/^data:image\/(svg\+xml|png|webp|jpeg|x-icon|vnd\.microsoft\.icon)[;,]/i.test(s)) return false;
  if (/^data:image\/svg\+xml/i.test(s)) {
    const comma = s.indexOf(',');
    if (comma < 0) return false;
    const header = s.slice(0, comma);
    const payload = s.slice(comma + 1);
    let decoded = payload;
    if (/;base64$/i.test(header)) {
      try { decoded = Buffer.from(payload, 'base64').toString('utf8'); } catch { return false; }
    } else {
      try { decoded = decodeURIComponent(payload); } catch { /* keep raw */ }
    }
    if (/<script\b|javascript:/i.test(decoded)) return false;
  }
  return true;
}

function isEmojiLikeIcon(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s || s.length > 16) return false;
  if (/^[\x20-\x7E]+$/.test(s)) return false;
  if (/^(?:https?:|data:|\/|\.\.?\/)/i.test(s)) return false;
  if (/\.(svg|png|webp|jpg|jpeg|ico|gif|bmp|avif)$/i.test(s) || s.includes('/') || s.includes('\\')) return false;
  return true;
}

function readLogoFile(base, ref) {
  if (typeof ref !== 'string' || !ref.trim()) return null;
  const resolvedBase = path.resolve(base);
  const resolved = path.resolve(resolvedBase, ref.trim());
  if (!isInsideDir(resolvedBase, resolved)) return null;
  if (!isFile(resolved)) return null;
  const mime = LOGO_MIME[path.extname(resolved).toLowerCase()];
  if (!mime) return null;
  try {
    const realBase = fs.realpathSync(resolvedBase);
    const realFile = fs.realpathSync(resolved);
    if (!isInsideDir(realBase, realFile)) return null;
    const st = fs.statSync(realFile);
    if (st.size === 0 || st.size > MAX_LOGO_BYTES) return null;
    return {file: resolved, src: `data:${mime};base64,${fs.readFileSync(realFile).toString('base64')}`};
  } catch {
    return null;
  }
}

/** Find sibling -light/-dark variants next to a resolved local icon file. */
function pairWithThemeSiblings(base, hit) {
  if (!hit) return null;
  const dir = path.dirname(hit.file);
  const ext = path.extname(hit.file);
  const stem = path.basename(hit.file, ext);
  const tryVariants = (names) => {
    for (const n of names) {
      const rel = path.relative(base, path.join(dir, n + ext));
      const found = readLogoFile(base, rel);
      if (found && found.file !== hit.file) return found.src;
    }
    return null;
  };
  let lightSrc = hit.src;
  let darkSrc = null;
  if (/([-_.])dark$/i.test(stem)) {
    darkSrc = hit.src;
    const baseStem = stem.replace(/([-_.])dark$/i, '');
    lightSrc = tryVariants([`${baseStem}-light`, `${baseStem}_light`, `${baseStem}.light`, baseStem]) || hit.src;
  } else if (/([-_.])light$/i.test(stem)) {
    lightSrc = hit.src;
    const baseStem = stem.replace(/([-_.])light$/i, '');
    darkSrc = tryVariants([`${baseStem}-dark`, `${baseStem}_dark`, `${baseStem}.dark`]);
  } else {
    const explicitLight = tryVariants([`${stem}-light`, `${stem}_light`, `${stem}.light`]);
    const explicitDark = tryVariants([`${stem}-dark`, `${stem}_dark`, `${stem}.dark`]);
    if (explicitLight) lightSrc = explicitLight;
    if (explicitDark) darkSrc = explicitDark;
  }
  return {src: lightSrc, darkSrc: darkSrc && darkSrc !== lightSrc ? darkSrc : null};
}

/** Resolve a single logo reference (https URL, data:image URI, or safe local file within base). */
function resolveLogoRef(base, ref, {allowHttps = false} = {}) {
  if (typeof ref !== 'string') return null;
  const s = ref.trim();
  if (!s) return null;
  if (allowHttps && /^https:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return {src: u.href, darkSrc: null, origin: u.origin, darkOrigin: null};
    } catch {
      return null;
    }
  }
  if (isSafeDataImageUri(s)) return {src: s, darkSrc: null, origin: null, darkOrigin: null};
  const hit = readLogoFile(base, s);
  if (!hit) return null;
  const pair = pairWithThemeSiblings(base, hit);
  return {src: pair.src, darkSrc: pair.darkSrc, origin: null, darkOrigin: null};
}

/** Shallow fallback scan inside a directory for an unambiguous icon/logo image file. */
function scanDirForIcon(base, dirRel) {
  const dir = dirRel ? path.join(base, dirRel) : base;
  const entries = listDir(dir)
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .filter((name) => {
      const ext = path.extname(name).toLowerCase();
      if (!(ext in LOGO_MIME)) return false;
      if (!/(?:^|[-_.])(favicon|logo|icon|launcher|brand|mark)(?:[-_.]|\d|$)/i.test(name)) return false;
      if (/(placeholder|og[-_]|banner|cover|screenshot|preview|maskable)/i.test(name)) return false;
      return true;
    })
    .sort((a, b) => {
      const aDark = /[-_.]dark\./i.test(a) ? 1 : 0;
      const bDark = /[-_.]dark\./i.test(b) ? 1 : 0;
      if (aDark !== bDark) return aDark - bDark;
      const ea = ICON_EXT_RANK[path.extname(a).toLowerCase()] ?? 9;
      const eb = ICON_EXT_RANK[path.extname(b).toLowerCase()] ?? 9;
      if (ea !== eb) return ea - eb;
      return a.localeCompare(b);
    });
  for (const name of entries) {
    const hit = readLogoFile(base, dirRel ? path.join(dirRel, name) : name);
    if (hit) return pairWithThemeSiblings(base, hit);
  }
  return null;
}

/** Resolve a Plugin's logo from its manifest (supports plugin.json and alternate manifest locations). */
const PLUGIN_MANIFEST_PATHS = ['plugin.json', '.antigravity-plugin/plugin.json', '.gemini-plugin/plugin.json'];

function readPluginManifestAt(base) {
  for (const rel of PLUGIN_MANIFEST_PATHS) {
    const file = path.join(base, rel);
    if (!isFile(file)) continue;
    const meta = readJson(file);
    if (Object.keys(meta).length) return {meta, manifestPath: file};
  }
  return null;
}

function pluginLogoAt(base) {
  if (!base || !isDir(base)) return null;
  const meta = readPluginManifestAt(base)?.meta || {};

  const pickPair = (lightRef, darkRef) => {
    const l = resolveLogoRef(base, lightRef, {allowHttps: true});
    const d = resolveLogoRef(base, darkRef, {allowHttps: true});
    if (!l && !d) return null;
    const src = l?.src || d?.src || null;
    const darkSrc = d?.src && d.src !== src ? d.src : (l?.darkSrc || null);
    return {
      src,
      darkSrc,
      origin: l?.origin || d?.origin || null,
      darkOrigin: darkSrc && d?.origin ? d.origin : null,
      icon: null,
    };
  };

  // Explicit {light, dark} object or paired logoLight/logoDark fields
  for (const field of [meta.logo, meta.icon, meta.icons]) {
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      if (field.light || field.dark) {
        const pair = pickPair(field.light, field.dark);
        if (pair) return pair;
      }
    }
  }
  if (meta.logoLight || meta.logoDark || meta.iconLight || meta.iconDark) {
    const fallbackLight = typeof meta.logo === 'string'
      ? meta.logo
      : (typeof meta.icon === 'string' && !isEmojiLikeIcon(meta.icon) ? meta.icon : '');
    const pair = pickPair(meta.logoLight || meta.iconLight || fallbackLight, meta.logoDark || meta.iconDark);
    if (pair) return pair;
  }

  const candidates = [];
  if (typeof meta.logo === 'string' && meta.logo.trim()) candidates.push(meta.logo.trim());
  if (typeof meta.icon === 'string' && meta.icon.trim() && !isEmojiLikeIcon(meta.icon)) candidates.push(meta.icon.trim());
  if (meta.icons && typeof meta.icons === 'object' && !Array.isArray(meta.icons)) {
    for (const sz of ['64', '128', '48', '32', '96', '256']) {
      if (typeof meta.icons[sz] === 'string') candidates.push(meta.icons[sz]);
    }
  }
  candidates.push(...PLUGIN_ICON_PATHS);
  for (const ref of candidates) {
    const res = resolveLogoRef(base, ref, {allowHttps: true});
    if (res) return {...res, icon: null};
  }
  for (const dirRel of ['assets', '']) {
    const pair = scanDirForIcon(base, dirRel);
    if (pair) return {src: pair.src, darkSrc: pair.darkSrc, origin: null, darkOrigin: null, icon: null};
  }
  if (isEmojiLikeIcon(meta.icon)) {
    return {src: null, darkSrc: null, origin: null, darkOrigin: null, icon: meta.icon.trim()};
  }
  return null;
}

export function pluginLogo(pluginDir) {
  if (!pluginDir) return null;
  const base = path.resolve(PLUGINS_ROOT, pluginDir);
  if (!isInsideDir(PLUGINS_ROOT, base)) return null;
  return pluginLogoAt(base);
}

/** Extract local/inline icon candidates declared via <link rel="...icon..." href="..."> in index.html. */
function indexHtmlIconEntries(base) {
  const html = readText(path.join(base, 'index.html')).slice(0, 24576);
  if (!html) return [];
  const entries = [];
  for (const m of html.matchAll(/<link\b((?:"[^"]*"|'[^']*'|[^>"']){1,8192})>/gi)) {
    const attrs = m[1];
    const rel = attrs.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const relVal = (rel?.[1] || rel?.[2] || rel?.[3] || '').toLowerCase();
    if (!/\bicon\b/.test(relVal)) continue;
    const href = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const raw = (href?.[1] || href?.[2] || href?.[3] || '').trim();
    if (!raw) continue;
    const media = attrs.match(/\bmedia\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const mediaVal = (media?.[1] || media?.[2] || media?.[3] || '').toLowerCase();
    const scheme = /prefers-color-scheme\s*:\s*dark/.test(mediaVal)
      ? 'dark'
      : /prefers-color-scheme\s*:\s*light/.test(mediaVal)
        ? 'light'
        : 'any';
    const isApple = relVal.includes('apple-touch-icon');
    if (/^data:image\//i.test(raw)) {
      if (isSafeDataImageUri(raw)) entries.push({dataUri: raw, scheme, rank: /^data:image\/svg\+xml/i.test(raw) ? 0 : 1, isApple});
      continue;
    }
    if (/^(?:https?:|\/\/)/i.test(raw)) continue;
    const clean = raw.split(/[?#]/)[0].replace(/^\/+/, '');
    if (!clean) continue;
    const ext = path.extname(clean).toLowerCase();
    entries.push({ref: clean, scheme, rank: (ICON_EXT_RANK[ext] ?? 6) + (isApple ? 4 : 0), isApple});
  }
  return entries.sort((a, b) => a.rank - b.rank);
}

function projectLogoFromHtml(base) {
  const entries = indexHtmlIconEntries(base);
  if (!entries.length) return null;
  const resolveEntry = (entry) => {
    if (entry.dataUri) return {src: entry.dataUri, hit: null};
    for (const dir of [base, path.join(base, 'public'), path.join(base, 'static'), path.join(base, 'assets')]) {
      const hit = readLogoFile(dir, entry.ref);
      if (hit) return {src: hit.src, hit, dir};
    }
    return null;
  };
  let light = null;
  let dark = null;
  let any = null;
  for (const e of entries) {
    if (e.scheme === 'light' && !light) light = resolveEntry(e);
    else if (e.scheme === 'dark' && !dark) dark = resolveEntry(e);
    else if (e.scheme === 'any' && !any) any = resolveEntry(e);
    if (light && dark) break;
  }
  const primary = light || any || dark;
  if (!primary) return null;
  if (dark && dark.src !== primary.src) {
    return {src: primary.src, darkSrc: dark.src};
  }
  if (primary.hit) return pairWithThemeSiblings(primary.dir, primary.hit);
  return {src: primary.src, darkSrc: null};
}

function projectLogoFromManifest(base) {
  const manifestPaths = [
    'public/manifest.webmanifest', 'public/manifest.json', 'public/site.webmanifest',
    'static/manifest.json', 'manifest.webmanifest', 'manifest.json',
  ];
  for (const rel of manifestPaths) {
    const file = path.join(base, rel);
    if (!isFile(file)) continue;
    const data = readJson(file);
    if (!Array.isArray(data.icons) || !data.icons.length) continue;
    const dir = path.dirname(file);
    const ranked = data.icons
      .filter((i) => i && typeof i.src === 'string' && i.src.trim() && !/^(?:https?:|\/\/)/i.test(i.src.trim()))
      .map((i) => {
        const clean = i.src.trim().split(/[?#]/)[0].replace(/^\/+/, '');
        const ext = path.extname(clean).toLowerCase();
        const szMatch = String(i.sizes || '').match(/(\d+)x\d+/);
        const sz = szMatch ? Number(szMatch[1]) : 999;
        const sizeScore = sz >= 32 && sz <= 192 ? 0 : sz < 32 ? 1 : 2;
        return {clean, rank: (ICON_EXT_RANK[ext] ?? 6) * 10 + sizeScore};
      })
      .sort((a, b) => a.rank - b.rank);
    for (const item of ranked) {
      for (const d of [dir, base, path.join(base, 'public')]) {
        const hit = readLogoFile(d, item.clean);
        if (hit) return pairWithThemeSiblings(d, hit);
      }
    }
  }
  return null;
}

function projectLogoFromConfig(base) {
  // package.json (VS Code extensions, Electron builder, custom apps)
  const pkg = readJson(path.join(base, 'package.json'));
  for (const ref of [pkg.icon, pkg.build?.icon]) {
    if (typeof ref === 'string') {
      const hit = readLogoFile(base, ref);
      if (hit) return pairWithThemeSiblings(base, hit);
    }
  }
  // Tauri config
  const tauri = readJson(path.join(base, 'src-tauri', 'tauri.conf.json'));
  const tauriIcons = tauri.bundle?.icon ?? tauri.tauri?.bundle?.icon;
  if (Array.isArray(tauriIcons)) {
    const sorted = tauriIcons
      .filter((x) => typeof x === 'string')
      .sort((a, b) => (ICON_EXT_RANK[path.extname(a).toLowerCase()] ?? 9) - (ICON_EXT_RANK[path.extname(b).toLowerCase()] ?? 9));
    for (const ref of sorted) {
      const hit = readLogoFile(path.join(base, 'src-tauri'), ref);
      if (hit) return pairWithThemeSiblings(path.join(base, 'src-tauri'), hit);
    }
  }
  // Expo / React Native app.json
  const appJson = readJson(path.join(base, 'app.json'));
  if (typeof appJson.expo?.icon === 'string') {
    const hit = readLogoFile(base, appJson.expo.icon);
    if (hit) return pairWithThemeSiblings(base, hit);
  }
  // Linux KDE/Dolphin .directory folder icon (bounded inside project root)
  const dotDir = readText(path.join(base, '.directory')).slice(0, 2048);
  const kdeIcon = dotDir.match(/^\s*Icon\s*=\s*(.+)$/m)?.[1]?.trim();
  if (kdeIcon) {
    const hit = readLogoFile(base, kdeIcon);
    if (hit) return pairWithThemeSiblings(base, hit);
  }
  // Windows desktop.ini folder icon (bounded inside project root)
  const desktopIni = readText(path.join(base, 'desktop.ini')).slice(0, 2048);
  const winIcon = desktopIni.match(/^\s*IconResource\s*=\s*([^,\r\n]+)/im)?.[1]?.trim();
  if (winIcon) {
    const hit = readLogoFile(base, winIcon);
    if (hit) return pairWithThemeSiblings(base, hit);
  }
  return null;
}

/** Detect an app icon / favicon inside a Project (returns {src, darkSrc} inline data URIs, <= 48 KB each). */
export function projectLogoPair(root) {
  if (!isDir(root)) return null;
  const bases = [path.resolve(root), ...subdirs(root, FRONTEND_SUBDIRS).map((d) => path.resolve(d))];
  // 1. index.html <link rel="...icon..."> (supports media="(prefers-color-scheme: dark)" & inline data:image URIs)
  for (const base of bases) {
    const pair = projectLogoFromHtml(base);
    if (pair) return pair;
  }
  // 2. Web App Manifest / PWA / Extension manifest icons
  for (const base of bases) {
    const pair = projectLogoFromManifest(base);
    if (pair) return pair;
  }
  // 3. Framework / Desktop / OS folder icon configs
  for (const base of bases) {
    const pair = projectLogoFromConfig(base);
    if (pair) return pair;
  }
  // 4. Conventional icon file paths
  for (const base of bases) {
    for (const rel of PROJECT_ICON_PATHS) {
      const hit = readLogoFile(base, rel);
      if (hit) return pairWithThemeSiblings(base, hit);
    }
  }
  // 5. Shallow scan of public/, assets/, icons/, static/ for custom-named icons (e.g. app-icon.svg, launcher.png)
  for (const base of bases) {
    for (const dirRel of ICON_SCAN_DIRS) {
      const pair = scanDirForIcon(base, dirRel);
      if (pair) return pair;
    }
  }
  return null;
}

/** Detect an app icon / favicon inside a Project (primary inline data URI, <= 48 KB). */
export function projectLogo(root) {
  return projectLogoPair(root)?.src ?? null;
}

/** Unique https origins referenced by installed Plugin logos (for MCP App CSP). */
export function pluginLogoOrigins() {
  const origins = new Set();
  for (const entry of discoverPluginEntries()) {
    const info = pluginLogoAt(entry.dir);
    if (info?.origin) origins.add(info.origin);
    if (info?.darkOrigin) origins.add(info.darkOrigin);
  }
  return [...origins].sort();
}

// ---------------------------------------------------------------- signals

const isNestedRepo = (dir) => fs.existsSync(path.join(dir, '.git'));
const subdirs = (root, names) => names.map((n) => path.join(root, n)).filter((d) => isDir(d) && !isNestedRepo(d));

function workspaceSubdirs(root) {
  const out = [];
  for (const container of WORKSPACE_CONTAINERS) {
    const dir = path.join(root, container);
    if (!isDir(dir) || isNestedRepo(dir)) continue;
    for (const entry of listDir(dir, WORKSPACE_SUBDIR_LIMIT)) {
      if (!entry.isDirectory()) continue;
      const sub = path.join(dir, entry.name);
      if (!isNestedRepo(sub)) out.push(sub);
    }
  }
  return out;
}

function stripTomlComment(raw) {
  let quote = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) {
      if (c === '\\' && quote === '"') { i++; continue; }
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#') {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function addPyDep(deps, raw) {
  const m = String(raw || '').trim().match(/^([a-zA-Z0-9][a-zA-Z0-9._-]*)/);
  if (!m) return;
  const name = m[1].toLowerCase();
  deps.add(name);
  if (name.includes('_')) deps.add(name.replace(/_/g, '-'));
}

function parsePyproject(text, deps) {
  let section = '';
  let inList = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripTomlComment(raw);
    if (!line) continue;
    const sec = line.match(/^\[([^\]]+)\]$/);
    if (sec) {
      section = sec[1].trim();
      inList = false;
      continue;
    }
    if (section === 'tool.poetry.dependencies' || section === 'tool.poetry.dev-dependencies' || /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section)) {
      const k = line.match(/^([a-zA-Z0-9._-]+)\s*=/);
      if (k && k[1].toLowerCase() !== 'python') addPyDep(deps, k[1]);
      continue;
    }
    let listStart = false;
    if (section === 'project' && /^dependencies\s*=\s*\[/.test(line)) { inList = true; listStart = true; }
    else if ((section === 'project.optional-dependencies' || section === 'dependency-groups') && /=\s*\[/.test(line)) { inList = true; listStart = true; }
    if (inList) {
      const listPart = listStart ? line.slice(line.indexOf('[') + 1) : line;
      const withoutInlineTables = listPart.replace(/\{[^}]*\}/g, '');
      for (const m of withoutInlineTables.matchAll(/["']([^"']+)["']/g)) addPyDep(deps, m[1]);
      const unquoted = line.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '');
      if (unquoted.includes(']')) inList = false;
    }
  }
}

function parseCargoToml(text, deps) {
  let inDeps = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripTomlComment(raw);
    if (!line) continue;
    const sec = line.match(/^\[([^\]]+)\]$/);
    if (sec) {
      const s = sec[1].trim();
      const dotted = s.match(/^(?:(?:dev-|build-|workspace\.)?dependencies|target\.[^.]+\.(?:dev-|build-)?dependencies)\.([a-zA-Z0-9_-]+)$/);
      if (dotted) {
        deps.add(dotted[1]);
        inDeps = false;
        continue;
      }
      inDeps = s === 'dependencies' || s === 'dev-dependencies' || s === 'build-dependencies' || s === 'workspace.dependencies' || /\.(?:dev-|build-)?dependencies$/.test(s);
      continue;
    }
    if (!inDeps) continue;
    const k = line.match(/^([a-zA-Z0-9_-]+)\s*=/);
    if (k) deps.add(k[1]);
  }
}

function parseGoMod(text, deps) {
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    if (/^require\s*\($/.test(line)) { inBlock = true; continue; }
    if (inBlock && line === ')') { inBlock = false; continue; }
    const m = inBlock ? line.match(/^([^\s]+)\s+v/) : line.match(/^require\s+([^\s]+)\s+v/);
    if (m) deps.add(m[1]);
  }
}

function collectDeps(root) {
  const deps = new Set();
  const scanDirs = unique([
    root,
    ...subdirs(root, [...FRONTEND_SUBDIRS, ...BACKEND_SUBDIRS]),
    ...workspaceSubdirs(root),
  ]);
  for (const dir of scanDirs) {
    const pkg = readJson(path.join(dir, 'package.json'));
    for (const sec of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      if (pkg[sec] && typeof pkg[sec] === 'object') Object.keys(pkg[sec]).forEach((k) => deps.add(k));
    }
    const comp = readJson(path.join(dir, 'composer.json'));
    for (const sec of ['require', 'require-dev']) {
      if (comp[sec] && typeof comp[sec] === 'object') Object.keys(comp[sec]).forEach((k) => deps.add(k));
    }
    const req = readText(path.join(dir, 'requirements.txt'));
    if (req) {
      for (const raw of req.split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, '').trim();
        if (line && !line.startsWith('-')) addPyDep(deps, line);
      }
    }
    const pyproj = readText(path.join(dir, 'pyproject.toml'));
    if (pyproj) parsePyproject(pyproj, deps);
    const cargo = readText(path.join(dir, 'Cargo.toml'));
    if (cargo) parseCargoToml(cargo, deps);
    const gomod = readText(path.join(dir, 'go.mod'));
    if (gomod) parseGoMod(gomod, deps);
  }
  return deps;
}

/** Collect stack signals once per Project; shared by every Kit and Plugin detector. */
export function scanSignals(root) {
  const deps = collectDeps(root);
  const frontDirs = [root, ...subdirs(root, FRONTEND_SUBDIRS)];
  const ecoDirs = unique([...frontDirs, ...subdirs(root, BACKEND_SUBDIRS)]);
  const webCfg = unique(frontDirs.flatMap((d) => WEB_CONFIG_FILES.filter((f) => isFile(path.join(d, f)))));
  const ecoFiles = unique(ecoDirs.flatMap((d) => ECOSYSTEM_FILES.filter((f) => isFile(path.join(d, f)))));
  const ui = UI_DEPS.filter((d) => deps.has(d));
  const hasIndex = frontDirs.some((d) => isFile(path.join(d, 'index.html')));
  const top = listDir(root, TOP_LIMIT);
  const found = unique([...ecoFiles, ...webCfg, ...ui.slice(0, 3), ...(hasIndex ? ['index.html'] : [])]);
  return {
    root, deps, frontDirs, webCfg, ui, hasIndex,
    topNames: top.map((d) => d.name),
    topDirs: top.filter((d) => d.isDirectory()).map((d) => d.name),
    found,
  };
}

// ---------------------------------------------------------------- personal skills, kits & plugins

function unwrapYamlScalar(raw) {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function consumeLogoBudget(budget, uri) {
  if (!uri) return null;
  if (!uri.startsWith('data:')) return uri;
  if (!budget.seen) budget.seen = new Set();
  if (budget.seen.has(uri)) return uri;
  if (budget.used + uri.length <= MAX_TOTAL_LOGO_BYTES) {
    budget.used += uri.length;
    budget.seen.add(uri);
    return uri;
  }
  return null;
}

/** Detect an icon/logo for a personal Skill from SKILL.md frontmatter or conventional files inside its folder. */
export function skillLogoPair(skillDirName, fmMeta = null, skillDir = null) {
  const base = skillDir ? path.resolve(skillDir) : path.resolve(PERSONAL_SKILLS_ROOT, skillDirName);
  if (!isDir(base)) return null;
  const meta = fmMeta ?? readSkillMeta(skillDirName, {withLogo: false, skillDir: base});
  if (meta.logoLight || meta.logoDark) {
    const l = resolveLogoRef(base, meta.logoLight || meta.logoRef || '', {allowHttps: false});
    const d = resolveLogoRef(base, meta.logoDark || '', {allowHttps: false});
    if (l || d) {
      const src = l?.src || d?.src || null;
      const darkSrc = d?.src && d.src !== src ? d.src : (l?.darkSrc || null);
      return {src, darkSrc};
    }
  }
  const refs = [];
  if (meta.logoRef) refs.push(meta.logoRef);
  refs.push(...SKILL_ICON_PATHS);
  for (const ref of refs) {
    const res = resolveLogoRef(base, ref, {allowHttps: false});
    if (res) return {src: res.src, darkSrc: res.darkSrc};
  }
  for (const dirRel of ['', 'assets']) {
    const pair = scanDirForIcon(base, dirRel);
    if (pair) return pair;
  }
  return null;
}

/** Extract concise name, description, and optional icon/logo refs from a SKILL.md YAML frontmatter block. */
function readSkillMeta(skillDirName, {withLogo = false, skillDir = null} = {}) {
  const baseDir = skillDir ? path.resolve(skillDir) : path.join(PERSONAL_SKILLS_ROOT, skillDirName);
  const file = path.join(baseDir, 'SKILL.md');
  const text = readText(file).replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const baseMeta = {name: skillDirName, description: '', icon: null, logoRef: null, logoLight: null, logoDark: null, logo: null, logoDarkUri: null};
  if (m) {
    const fm = m[1];
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    if (nameMatch) baseMeta.name = unwrapYamlScalar(nameMatch[1]) || skillDirName;
    let desc = '';
    const blockMatch = fm.match(/^description:\s*[>|]-?\s*\r?\n((?:[ \t]+[^\r\n]*\r?\n?)+)/m);
    if (blockMatch) {
      desc = blockMatch[1].replace(/^[ \t]+/gm, '').replace(/\s+/g, ' ').trim();
    } else {
      const lineMatch = fm.match(/^description:\s*(.+)$/m);
      if (lineMatch) desc = unwrapYamlScalar(lineMatch[1]);
    }
    if (desc.length > 150) desc = desc.slice(0, 147).trimEnd() + '…';
    baseMeta.description = desc;

    const emojiMatch = fm.match(/^emoji:\s*(.+)$/m);
    const iconMatch = fm.match(/^icon:\s*(.+)$/m);
    const logoMatch = fm.match(/^logo:\s*(.+)$/m);
    const logoLightMatch = fm.match(/^logo[-_]?light:\s*(.+)$/im);
    const logoDarkMatch = fm.match(/^logo[-_]?dark:\s*(.+)$/im);

    const rawEmoji = emojiMatch ? unwrapYamlScalar(emojiMatch[1]) : '';
    const rawIcon = iconMatch ? unwrapYamlScalar(iconMatch[1]) : '';
    const rawLogo = logoMatch ? unwrapYamlScalar(logoMatch[1]) : '';
    if (isEmojiLikeIcon(rawEmoji)) baseMeta.icon = rawEmoji;
    else if (isEmojiLikeIcon(rawIcon)) baseMeta.icon = rawIcon;
    if (rawLogo) baseMeta.logoRef = rawLogo;
    else if (rawIcon && !isEmojiLikeIcon(rawIcon)) baseMeta.logoRef = rawIcon;
    if (logoLightMatch) baseMeta.logoLight = unwrapYamlScalar(logoLightMatch[1]);
    if (logoDarkMatch) baseMeta.logoDark = unwrapYamlScalar(logoDarkMatch[1]);
  }
  if (withLogo) {
    const pair = skillLogoPair(skillDirName, baseMeta, baseDir);
    if (pair) {
      baseMeta.logo = pair.src;
      baseMeta.logoDarkUri = pair.darkSrc;
    }
  }
  return baseMeta;
}

function expandUserPath(rawPath, baseDir = os.homedir()) {
  const s = String(rawPath || '').trim();
  if (!s) return null;
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    return path.join(os.homedir(), s.slice(2));
  }
  if (path.isAbsolute(s)) return path.resolve(s);
  return path.resolve(baseDir, s);
}

// Antigravity manifest filters are literals. Only Router's own detect rules use globs.
function matchesManifestItem(dir, pattern) {
  if (typeof pattern !== 'string' || !pattern) return false;
  return pattern.includes('/') ? dir.split(path.sep).join('/').endsWith(pattern) : path.basename(dir) === pattern;
}

function scanSkillsDir(dir) {
  return listDir(dir).filter((d) => isFile(path.join(dir, d.name, 'SKILL.md'))).map((d) => d.name).sort();
}

function entryNames(root, includeOnly) {
  if (includeOnly !== undefined && !Array.isArray(includeOnly)) return [];
  if (!Array.isArray(includeOnly) || !includeOnly.length) {
    return listDir(root).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name).sort();
  }
  return unique(stringArray(includeOnly)).filter((rel) => {
    if (!rel || rel.includes('..') || rel.includes('\\') || path.win32.isAbsolute(rel) || /^[a-z]:/i.test(rel)) return false;
    if (rel.split('/').some((part) => !part || part === '.')) return false;
    try {
      return isInsideDir(fs.realpathSync(root), fs.realpathSync(path.join(root, rel)));
    } catch { return false; }
  });
}

function pluginEntry(dir, source = 'global_config') {
  const manifest = readPluginManifestAt(dir);
  return manifest && {id: path.basename(dir), dir, ...manifest, source};
}

// Track the current branch only. Sibling inherits may select different parts of the same file.
function collectGlobalEntries(configFile, kind, ancestors = new Set()) {
  const items = [], roots = [];
  const key = pathKey(configFile);
  if (ancestors.size > 5 || ancestors.has(key) || !isFile(configFile)) return {items, roots};
  const cfg = readJson(configFile);
  const branch = new Set(ancestors).add(key);
  const resolveEntry = (e) => expandUserPath(typeof e === 'string' ? e : e?.path, path.dirname(configFile));
  const matches = (dir, patterns) => Array.isArray(patterns) && patterns.some((p) => matchesManifestItem(dir, p));
  for (const inh of Array.isArray(cfg.inherits) ? cfg.inherits : []) {
    const target = resolveEntry(inh);
    if (!target) continue;
    const sub = collectGlobalEntries(target, kind, branch);
    roots.push(...sub.roots);
    for (const item of sub.items) {
      if (inh.include_only?.length && !matches(item.dir, inh.include_only)) continue;
      if (!matches(item.dir, inh.exclude)) items.push(item);
    }
  }
  for (const entry of Array.isArray(cfg.entries) ? cfg.entries : []) {
    const root = resolveEntry(entry);
    if (!root || !isDir(root)) continue;
    roots.push(root);
    for (const rel of entryNames(root, entry.include_only)) {
      const dir = path.join(root, rel);
      if (matches(dir, entry.exclude)) continue;
      if (kind === 'plugin') {
        const plugin = pluginEntry(dir);
        if (plugin) items.push(plugin);
      } else if (isFile(path.join(dir, 'SKILL.md'))) {
        items.push({name: path.basename(dir), dir, root});
      }
    }
  }
  return {items: items.filter((item) => !matches(item.dir, cfg.exclude)), roots};
}

function discoverPluginEntries() {
  const byId = new Map();
  for (const name of entryNames(PLUGINS_ROOT)) {
    const item = pluginEntry(path.join(PLUGINS_ROOT, name), 'installed');
    if (item) byId.set(item.id, item);
  }
  for (const item of collectGlobalEntries(GLOBAL_PLUGINS_JSON, 'plugin').items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()];
}

function readKitsSkillDirs() {
  if (!isFile(USER_KITS_JSON)) return [];
  const data = readJson(USER_KITS_JSON);
  if (!Array.isArray(data.skillDirs)) return [];
  return data.skillDirs.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());
}

/**
 * Discover all personal & shared Skills across:
 * 1. ~/.gemini/config/skills/ (Antigravity global default)
 * 2. ~/.gemini/config/skills.json (Antigravity global entries/inherits, read-only)
 * 3. ~/.agents/skills/ (cross-agent shared directory)
 * 4. Optional "skillDirs" in ~/.gemini/config/skill-router/kits.json
 */
export function discoverSkillCatalog({extraDirs = null} = {}) {
  const skills = new Map();
  const roots = [];
  const seenRoots = new Set();

  const registerRoot = (rootPath, source, globallyLoaded) => {
    const abs = path.resolve(rootPath);
    const key = pathKey(abs);
    if (seenRoots.has(key)) return false;
    seenRoots.add(key);
    roots.push({path: abs, source, globallyLoaded});
    return true;
  };

  // 1. Primary Antigravity global skills directory.
  registerRoot(PERSONAL_SKILLS_ROOT, 'personal', true);
  for (const name of scanSkillsDir(PERSONAL_SKILLS_ROOT)) {
    if (!skills.has(name)) {
      skills.set(name, {
        name,
        dir: path.join(PERSONAL_SKILLS_ROOT, name),
        root: PERSONAL_SKILLS_ROOT,
        source: 'personal',
        globallyLoaded: true,
      });
    }
  }

  // 2. Directories declared in ~/.gemini/config/skills.json (already loaded globally by Antigravity).
  const globalCfg = collectGlobalEntries(GLOBAL_SKILLS_JSON, 'skill');
  for (const rootPath of globalCfg.roots) {
    registerRoot(rootPath, 'global_config', true);
  }
  for (const item of globalCfg.items) {
    if (!skills.has(item.name)) {
      skills.set(item.name, {
        name: item.name,
        dir: item.dir,
        root: item.root,
        source: 'global_config',
        globallyLoaded: true,
      });
    }
  }

  // 3. Cross-agent user-global ~/.agents/skills/ (auto-discovered globally by Antigravity v2.36+ / CLI v1.5.16+,
  //    with ~/.gemini/config/skills/ taking precedence on name collisions).
  if (isDir(SHARED_AGENTS_SKILLS_ROOT) && registerRoot(SHARED_AGENTS_SKILLS_ROOT, 'shared', true)) {
    for (const name of scanSkillsDir(SHARED_AGENTS_SKILLS_ROOT)) {
      if (!skills.has(name)) {
        skills.set(name, {
          name,
          dir: path.join(SHARED_AGENTS_SKILLS_ROOT, name),
          root: SHARED_AGENTS_SKILLS_ROOT,
          source: 'shared',
          globallyLoaded: true,
        });
      }
    }
  }

  // 4. Optional custom skillDirs from kits.json.
  const customDirs = extraDirs ?? readKitsSkillDirs();
  for (const raw of customDirs) {
    const abs = expandUserPath(raw, STATE_DIR);
    if (!abs || !isDir(abs)) continue;
    if (!registerRoot(abs, 'custom', false)) continue;
    for (const name of scanSkillsDir(abs)) {
      if (!skills.has(name)) {
        skills.set(name, {
          name,
          dir: path.join(abs, name),
          root: abs,
          source: 'custom',
          globallyLoaded: false,
        });
      }
    }
  }

  return {skills, roots};
}

/** Personal & shared Skill directory names across all discovered skill roots. */
export function personalSkills() {
  return new Set([...discoverSkillCatalog().skills.keys()].sort());
}

/** User Kits & optional Plugin rules from kits.json plus solo entries for ungrouped personal Skills. */
export function loadKits({withLogos = false} = {}) {
  const errors = [];
  const hasKitsFile = isFile(USER_KITS_JSON);
  let user = [];
  let skillDirs = [];
  const pluginRules = Object.create(null);
  if (hasKitsFile) {
    try {
      const data = JSON.parse(fs.readFileSync(USER_KITS_JSON, 'utf8').replace(/^\uFEFF/, ''));
      validateKits(data);
      user = data.kits ?? [];
      skillDirs = (data.skillDirs ?? []).map((s) => s.trim()).filter(Boolean);
      for (const raw of data.plugins ?? []) pluginRules[raw.id.trim()] = raw.detect;
    } catch (e) {
      errors.push(String(e.message || e));
    }
  }
  const catalog = discoverSkillCatalog({extraDirs: skillDirs});
  const personal = new Set([...catalog.skills.keys()].sort());
  const kits = [];
  const ids = new Set();
  const grouped = new Set();
  const dupSet = new Set();
  for (const raw of user) {
    if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(raw.id)) continue;
    if (ids.has(raw.id)) continue;
    // Legacy kits.json entries pointing at a Plugin pool are ignored (per-Project Plugin rules live in "plugins").
    if (typeof raw.plugin === 'string' && raw.plugin.trim()) continue;
    const configured = Array.isArray(raw.skills)
      ? unique(raw.skills.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))
      : [];
    const installed = configured.filter((s) => personal.has(s));
    const missingSkills = configured.filter((s) => !personal.has(s));
    for (const s of configured) {
      if (grouped.has(s)) dupSet.add(s);
      grouped.add(s);
    }
    ids.add(raw.id);
    let kitLogo = null;
    let kitLogoDark = null;
    if (withLogos) {
      if (typeof raw.logo === 'string' && raw.logo.trim()) {
        const resolved = resolveLogoRef(STATE_DIR, raw.logo.trim(), {allowHttps: false});
        if (resolved) {
          kitLogo = resolved.src;
          kitLogoDark = resolved.darkSrc;
        }
      }
      if (typeof raw.logoDark === 'string' && raw.logoDark.trim()) {
        const resolved = resolveLogoRef(STATE_DIR, raw.logoDark.trim(), {allowHttps: false});
        if (resolved?.src) {
          if (!kitLogo) kitLogo = resolved.src;
          else if (resolved.src !== kitLogo) kitLogoDark = resolved.src;
        }
      }
    }
    kits.push({
      id: raw.id,
      kind: 'kit',
      name: raw.name ?? raw.id,
      icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon : '🧩',
      logo: kitLogo,
      logoDark: kitLogoDark,
      description: raw.description ?? '',
      skills: installed,
      missingSkills,
      detect: raw.detect && typeof raw.detect === 'object' ? raw.detect : {},
    });
  }
  const skillMeta = {};
  // Surface any personal Skill not in a Kit as an individual toggle (default ON, zero surprise).
  for (const skill of personal) {
    if (grouped.has(skill)) continue;
    const meta = readSkillMeta(skill, {withLogo: withLogos, skillDir: catalog.skills.get(skill)?.dir});
    skillMeta[skill] = meta;
    kits.push({
      id: `skill:${skill}`,
      kind: 'skill',
      name: meta.name,
      icon: meta.icon || '📄',
      logo: meta.logo || null,
      logoDark: meta.logoDarkUri || null,
      description: meta.description,
      skills: [skill],
      missingSkills: [],
      detect: {always: true},
    });
  }
  return {kits, pluginRules, errors, hasKitsFile, personal, catalog, duplicateSkills: [...dupSet].sort(), skillMeta};
}

const MCP_WRAPPER_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <rect width="24" height="24" rx="6" fill="#2563EB"/>
  <path d="M9 7v3.5M15 7v3.5M7.5 10.5h9v1.25a4.5 4.5 0 0 1-9 0V10.5ZM12 16.25V19" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

function loadMcpWrappers() {
  const raw = readJson(MCP_WRAPPERS_JSON);
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object' || typeof v.serverName !== 'string' || !v.serverName.trim()) continue;
    out[k] = {
      serverName: v.serverName.trim(),
      wrappedAt: typeof v.wrappedAt === 'string' ? v.wrappedAt : '',
      originallyDisabled: v.originallyDisabled === true,
    };
  }
  return out;
}

function saveMcpWrappers(map) {
  const keys = Object.keys(map);
  if (!keys.length) {
    if (isFile(MCP_WRAPPERS_JSON)) {
      try { fs.unlinkSync(MCP_WRAPPERS_JSON); } catch { /* ignore */ }
    }
    return;
  }
  const text = JSON.stringify(map, null, 2) + '\n';
  if (text !== readText(MCP_WRAPPERS_JSON)) atomicWrite(MCP_WRAPPERS_JSON, text);
}

function sanitizeMcpTarget(entry) {
  if (!entry || typeof entry !== 'object') return {transport: 'unknown', target: ''};
  const rawUrl = typeof entry.serverUrl === 'string' && entry.serverUrl.trim()
    ? entry.serverUrl.trim()
    : typeof entry.url === 'string' && entry.url.trim()
      ? entry.url.trim()
      : '';
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      return {transport: 'http', target: `${u.origin}${u.pathname === '/' ? '' : u.pathname}`};
    } catch {
      return {transport: 'http', target: 'remote'};
    }
  }
  if (typeof entry.command === 'string' && entry.command.trim()) {
    return {transport: 'stdio', target: path.basename(entry.command.trim())};
  }
  return {transport: 'unknown', target: ''};
}

/** Read-only list of standalone global MCP servers in ~/.gemini/config/mcp_config.json (secrets stripped). */
export function listGlobalMcps() {
  if (!isFile(GLOBAL_MCP_CONFIG_JSON)) return [];
  const cfg = readJson(GLOBAL_MCP_CONFIG_JSON);
  const servers = cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)
    ? cfg.mcpServers
    : {};
  return Object.entries(servers)
    .filter(([name, entry]) => typeof name === 'string' && name.trim() && entry && typeof entry === 'object' && !Array.isArray(entry))
    .map(([name, entry]) => {
      const {transport, target} = sanitizeMcpTarget(entry);
      return {name, transport, target, disabled: entry.disabled === true};
    })
    .sort((a, b) => Number(a.disabled) - Number(b.disabled) || a.name.localeCompare(b.name));
}

function pickWrapperPluginId(serverName) {
  const base = String(serverName || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'mcp-server';
  const settings = readJson(path.join(CONFIG_ROOT, 'config.json'));
  const reserved = new Set([...Object.keys(settings.plugins ?? {}), ...discoverPluginEntries().map((p) => p.id), ...Object.keys(loadMcpWrappers())]);
  const candidates = [];
  if (base !== SELF_PLUGIN_ID) candidates.push(base);
  candidates.push(`mcp-${base}`);
  for (let i = 2; i < 100; i++) candidates.push(`mcp-${base}-${i}`);
  for (const cand of candidates) {
    if (cand === SELF_PLUGIN_ID) continue;
    const dir = path.join(PLUGINS_ROOT, cand);
    if (!fs.existsSync(dir) && !isSymlink(dir) && !reserved.has(cand)) return cand;
  }
  throw new Error(`Could not allocate a Plugin directory name for MCP "${serverName}".`);
}

/**
 * Convert a standalone global MCP server from ~/.gemini/config/mcp_config.json into a
 * native Antigravity mini-plugin under ~/.gemini/config/plugins/<id>/ so Skill Router can
 * toggle it per Project via .agents/plugins.json without copying secrets into workspaces.
 */
export function wrapGlobalMcp(serverName) {
  const name = String(serverName || '').trim();
  if (!name) throw new Error('MCP server name is required.');
  if (!isFile(GLOBAL_MCP_CONFIG_JSON)) {
    throw new Error(`Global MCP config not found: ${GLOBAL_MCP_CONFIG_JSON}`);
  }
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(GLOBAL_MCP_CONFIG_JSON, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`Cannot parse ${GLOBAL_MCP_CONFIG_JSON}: ${e?.message || e}`);
  }
  const servers = cfg?.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)
    ? cfg.mcpServers
    : null;
  if (!servers || !Object.prototype.hasOwnProperty.call(servers, name) || !servers[name] || typeof servers[name] !== 'object') {
    throw new Error(`Global MCP server not found: ${name}`);
  }

  const pluginId = pickWrapperPluginId(name);
  const pluginDir = path.resolve(PLUGINS_ROOT, pluginId);
  if (!isInsideDir(PLUGINS_ROOT, pluginDir)) {
    throw new Error('Invalid target Plugin path.');
  }

  const serverEntry = {...servers[name]};
  const originalDisabled = serverEntry.disabled === true;
  delete serverEntry.disabled;

  const pluginManifest = {
    name: pluginId,
    displayName: `${name} (MCP)`,
    version: '1.0.0',
    description: `Per-Project toggleable MCP server (${name}) wrapped by Skill Router.`,
    logo: 'assets/logo.svg',
    ...(originalDisabled ? {disabled: true} : {}),
  };
  const pluginMcpConfig = {mcpServers: {[name]: serverEntry}};

  atomicWrite(path.join(pluginDir, 'assets', 'logo.svg'), MCP_WRAPPER_LOGO_SVG);
  atomicWrite(path.join(pluginDir, 'plugin.json'), JSON.stringify(pluginManifest, null, 2) + '\n');
  atomicWrite(path.join(pluginDir, 'mcp_config.json'), JSON.stringify(pluginMcpConfig, null, 2) + '\n');

  const nextServers = {...servers};
  delete nextServers[name];
  const nextGlobal = {...cfg, mcpServers: nextServers};
  atomicWrite(GLOBAL_MCP_CONFIG_JSON, JSON.stringify(nextGlobal, null, 2) + '\n');

  const wrappers = loadMcpWrappers();
  wrappers[pluginId] = {
    serverName: name,
    wrappedAt: new Date().toISOString(),
    originallyDisabled: originalDisabled,
  };
  saveMcpWrappers(wrappers);

  return {pluginId, serverName: name, pluginDir, needsReload: true};
}

/**
 * Reverse wrapGlobalMcp(): move a Skill-Router-wrapped mini-plugin back into
 * ~/.gemini/config/mcp_config.json, delete the wrapper plugin, and clear stale overrides.
 */
export function unwrapGlobalMcp(pluginId) {
  const id = String(pluginId || '').trim();
  if (!id) throw new Error('Plugin ID is required.');
  const wrappers = loadMcpWrappers();
  const rec = wrappers[id];
  if (!rec) {
    throw new Error(`Plugin "${id}" was not wrapped by Skill Router and cannot be unwrapped automatically.`);
  }
  const pluginDir = path.resolve(PLUGINS_ROOT, id);
  if (!isInsideDir(PLUGINS_ROOT, pluginDir) || isSymlink(pluginDir) || !isDir(pluginDir)) {
    throw new Error(`Wrapped Plugin directory not found: ${pluginDir}`);
  }
  const pluginMcpPath = path.join(pluginDir, 'mcp_config.json');
  if (isSymlink(pluginDir) || isSymlink(pluginMcpPath) || !isFile(pluginMcpPath) || readPluginManifestAt(pluginDir)?.meta.name !== id ||
      listDir(pluginDir).some((item) => !['assets', 'plugin.json', 'mcp_config.json'].includes(item.name) || item.isSymbolicLink() || (item.name === 'plugin.json' && !item.isFile())) ||
      !isInsideDir(pluginDir, fs.realpathSync(pluginDir)) || isSymlink(path.join(pluginDir, 'assets')) ||
      listDir(path.join(pluginDir, 'assets')).some((item) => item.name !== 'logo.svg' || !item.isFile())) {
    throw new Error('This wrapper has extra files or was replaced. Restore it manually to preserve your changes.');
  }
  const pluginMcp = readJson(pluginMcpPath);
  if (Object.keys(pluginMcp.mcpServers ?? {}).length !== 1) throw new Error('Expected one server in the MCP wrapper. No changes made.');
  const serverEntry = pluginMcp?.mcpServers?.[rec.serverName];
  if (!serverEntry || typeof serverEntry !== 'object' || Array.isArray(serverEntry)) {
    throw new Error(`MCP server "${rec.serverName}" not found in ${pluginMcpPath}`);
  }

  // Never overwrite a damaged global file or drop another server while restoring this one.
  let globalCfg = {};
  if (fs.existsSync(GLOBAL_MCP_CONFIG_JSON)) {
    try { globalCfg = JSON.parse(fs.readFileSync(GLOBAL_MCP_CONFIG_JSON, 'utf8').replace(/^\uFEFF/, '')); }
    catch { throw new Error('Cannot read global mcp_config.json. No MCP settings were changed.'); }
    if (!globalCfg || typeof globalCfg !== 'object' || Array.isArray(globalCfg) ||
        ('mcpServers' in globalCfg && (!globalCfg.mcpServers || typeof globalCfg.mcpServers !== 'object' || Array.isArray(globalCfg.mcpServers)))) {
      throw new Error('Invalid global mcp_config.json. No MCP settings were changed.');
    }
  }
  const servers = globalCfg.mcpServers && typeof globalCfg.mcpServers === 'object' && !Array.isArray(globalCfg.mcpServers)
    ? {...globalCfg.mcpServers}
    : {};
  if (Object.prototype.hasOwnProperty.call(servers, rec.serverName)) {
    throw new Error(`Global mcp_config.json already defines "${rec.serverName}". Remove or rename it first.`);
  }
  const restoredEntry = {...serverEntry};
  if (rec.originallyDisabled || listInstalledPlugins().find((p) => p.id === id)?.enabled === false) restoredEntry.disabled = true;
  servers[rec.serverName] = restoredEntry;
  atomicWrite(GLOBAL_MCP_CONFIG_JSON, JSON.stringify({...globalCfg, mcpServers: servers}, null, 2) + '\n');

  fs.rmSync(pluginDir, {recursive: true, force: true});
  delete wrappers[id];
  saveMcpWrappers(wrappers);

  // Clean up any manual plugin:<id> overrides and stale .agents/plugins.json excludes.
  const ov = loadOverrides();
  const ovKey = `plugin:${id}`;
  let ovChanged = false;
  for (const [projKey, map] of Object.entries(ov)) {
    if (ovKey in map) {
      delete map[ovKey];
      if (!Object.keys(map).length) delete ov[projKey];
      ovChanged = true;
    }
  }
  if (ovChanged) saveOverrides(ov);
  const registered = discoverProjects().map((p) => p.path);
  if (registered.length) runSync(registered);

  return {pluginId: id, serverName: rec.serverName, needsReload: true};
}

/** Installed user/Marketplace Plugins under ~/.gemini/config/plugins/ and global plugins.json with global enabled state. */
export function listInstalledPlugins({withLogos = false, logoBudget = {used: 0}, pluginRules = {}, includeWorkspace = false} = {}) {
  const cfg = readJson(path.join(CONFIG_ROOT, 'config.json'));
  const states = cfg.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : cfg;
  const wrappers = loadMcpWrappers();
  const out = [];
  // Only global plugins participate in .agents/plugins.json exclusion.
  const paths = new Set();
  for (const entry of discoverPluginEntries()) {
    paths.add(pathKey(fs.realpathSync(entry.dir)));
    const {id, dir, meta} = entry;
    const st = states[id];
    let enabled = true;
    if (st && typeof st === 'object' && typeof st.enabled === 'boolean') enabled = st.enabled;
    else if (meta.disabled === true) enabled = false;
    let logo = null;
    let logoDark = null;
    let icon = null;
    if (withLogos) {
      const info = pluginLogoAt(dir);
      if (info) {
        logo = consumeLogoBudget(logoBudget, info.src);
        logoDark = logo ? consumeLogoBudget(logoBudget, info.darkSrc) : null;
        icon = info.icon || null;
      }
    }
    const wrapperRec = entry.source === 'installed' && wrappers[id];
    const mcpWrapped = Boolean(wrapperRec && isFile(path.join(dir, 'mcp_config.json')));
    out.push({
      id,
      dir,
      name: [meta.displayName, meta.name].find((v) => typeof v === 'string' && v.trim()) || id,
      description: typeof meta.description === 'string' ? meta.description : '',
      logo,
      logoDark,
      icon,
      enabled,
      locked: id === SELF_PLUGIN_ID || (meta.name === SELF_PLUGIN_ID && fs.realpathSync(dir) === fs.realpathSync(PLUGIN_ROOT)),
      hasRule: Boolean(pluginRules[id]),
      mcpWrapped,
      wrappedServerName: mcpWrapped ? wrapperRec.serverName : null,
    });
  }
  // Do not show an external manifest entry as an installed plugin. The runtime exposes
  // workspace installs separately, not as another global installation.
  if (!includeWorkspace) return out;
  for (const reg of discoverProjects({includeMissing: false})) {
    const dir = path.join(reg.path, '.agents', 'plugins');
    if (!isDir(dir) || isSymlink(dir) || !isInsideDir(reg.path, fs.realpathSync(dir))) continue;
    for (const name of entryNames(dir)) {
      const base = path.join(dir, name);
      let real;
      try { real = isInsideDir(fs.realpathSync(reg.path), fs.realpathSync(base)) ? pathKey(fs.realpathSync(base)) : null; } catch { continue; }
      if (!real || paths.has(real)) continue;
      const item = pluginEntry(base, 'workspace');
      if (!item) continue;
      paths.add(real);
      out.push({id: item.id, dir: base, projectPath: reg.path, source: 'workspace', name: item.meta.displayName || item.meta.name || item.id,
        description: item.meta.description || '', logo: null, logoDark: null, icon: null, enabled: true,
        locked: item.meta.name === SELF_PLUGIN_ID && fs.realpathSync(reg.path) === fs.realpathSync(PLUGIN_ROOT),
        hasRule: false, mcpWrapped: false, wrappedServerName: null});
    }
  }
  return out.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

function globToRegex(glob, ci = IS_WIN) {
  const esc = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, ci ? 'i' : '');
}

/** Match a 1-, 2-, or 3-segment relative glob inside a Project, skipping nested .git repos & build dirs. */
function matchFileGlob(sig, pattern) {
  const parts = String(pattern || '').replaceAll('\\', '/').split('/').filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  if (parts.length === 1) {
    const re = globToRegex(parts[0]);
    return sig.topNames.find((n) => re.test(n)) || null;
  }
  const shouldVisit = (name, segPattern, fullPath) => {
    if (isNestedRepo(fullPath)) return false;
    if (SKIP_SCAN_DIRS.has(name) && segPattern !== name) return false;
    return true;
  };
  const re0 = globToRegex(parts[0]);
  const level1 = sig.topDirs.filter((n) => re0.test(n) && shouldVisit(n, parts[0], path.join(sig.root, n)));
  if (parts.length === 2) {
    const re1 = globToRegex(parts[1]);
    for (const d1 of level1) {
      const hit = listDir(path.join(sig.root, d1), TOP_LIMIT).find((e) => re1.test(e.name));
      if (hit) return `${d1}/${hit.name}`;
    }
    return null;
  }
  const re1 = globToRegex(parts[1]);
  const re2 = globToRegex(parts[2]);
  for (const d1 of level1) {
    const dir1 = path.join(sig.root, d1);
    const level2 = listDir(dir1, TOP_LIMIT).filter(
      (e) => e.isDirectory() && re1.test(e.name) && shouldVisit(e.name, parts[1], path.join(dir1, e.name)),
    );
    for (const d2 of level2) {
      const hit = listDir(path.join(dir1, d2.name), TOP_LIMIT).find((e) => re2.test(e.name));
      if (hit) return `${d1}/${d2.name}/${hit.name}`;
    }
  }
  return null;
}

/** Evaluate direct (non-withKits) declarative `detect` rules. */
function detectDirect(detect, sig) {
  const d = detect || {};
  const looksFor = [];
  if (d.always === true) return {on: true, signals: ['always'], looksFor, withKits: []};
  const signals = [];

  for (const pattern of stringArray(d.files)) {
    if (typeof pattern !== 'string' || !pattern.trim()) continue;
    looksFor.push(pattern);
    const hit = matchFileGlob(sig, pattern);
    if (hit) signals.push(hit);
  }
  for (const dep of stringArray(d.dependencies)) {
    if (typeof dep !== 'string' || !dep.trim()) continue;
    looksFor.push(dep);
    const re = globToRegex(dep, true);
    const hit = [...sig.deps].find((n) => re.test(n));
    if (hit) signals.push(hit);
  }
  const not = stringArray(d.notKeywords).map(fold).filter(Boolean);
  const scrub = (t) => not.reduce((acc, w) => acc.split(w).join(' '), fold(t));
  const baseName = scrub(path.basename(sig.root));
  const projectPath = scrub(sig.root);
  const scrubbedTopNames = sig.topNames.map(scrub);
  for (const kw of stringArray(d.nameKeywords)) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`folder: ${kw}`);
    if (baseName.includes(fkw)) signals.push(`folder: ${kw}`);
  }
  for (const kw of stringArray(d.pathKeywords)) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`path: ${kw}`);
    if (projectPath.includes(fkw)) signals.push(`path: ${kw}`);
  }
  for (const kw of stringArray(d.topLevelKeywords)) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`file name: ${kw}`);
    if (scrubbedTopNames.some((n) => n.includes(fkw))) signals.push(`file name: ${kw}`);
  }
  const withKits = unique(stringArray(d.withKits).filter((other) => other.trim()));
  for (const other of withKits) looksFor.push(`kit: ${other}`);
  return {on: signals.length > 0, signals: unique(signals), looksFor: unique(looksFor), withKits};
}

/** Resolve `withKits` dependencies via a monotone fixed-point pass (order- and cycle-safe). */
function resolveWithKits(kits, base, pins = null) {
  const on = {};
  const signals = {};
  for (const kit of kits) {
    const b = base[kit.id];
    signals[kit.id] = [...b.signals];
    const hasSkills = kit.skills.length > 0;
    const pin = pins && kit.id in pins ? pins[kit.id] : null;
    if (!hasSkills) on[kit.id] = false;
    else if (pin === true) on[kit.id] = true;
    else if (pin === false) on[kit.id] = false;
    else on[kit.id] = b.on;
  }
  for (let pass = 0; pass < kits.length; pass++) {
    let changed = false;
    for (const kit of kits) {
      if (!kit.skills.length) continue;
      const pin = pins && kit.id in pins ? pins[kit.id] : null;
      const matched = base[kit.id].withKits.filter((other) => on[other]);
      for (const other of matched) {
        const tag = `kit: ${other}`;
        if (!signals[kit.id].includes(tag)) signals[kit.id].push(tag);
      }
      if (!on[kit.id] && pin !== false && matched.length > 0) {
        on[kit.id] = true;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return {on, signals};
}

/** Auto-detect every Kit for one Project. Returns {kitId: {skills, signals, looksFor}}. */
export function detectKits(root, kits, sig = scanSignals(root)) {
  const base = {};
  for (const kit of kits) base[kit.id] = detectDirect(kit.detect, sig);
  const auto = resolveWithKits(kits, base, null);
  const out = {};
  for (const kit of kits) {
    const skills = auto.on[kit.id] ? [...kit.skills] : [];
    out[kit.id] = {skills, signals: auto.signals[kit.id], looksFor: base[kit.id].looksFor};
  }
  return out;
}

// ---------------------------------------------------------------- overrides & state ledger

export function loadOverrides() {
  const raw = readJson(OVERRIDES_JSON);
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const clean = {};
    for (const [kit, val] of Object.entries(v)) if (typeof val === 'boolean') clean[kit] = val;
    if (Object.keys(clean).length) out[pathKey(k)] = clean;
  }
  return out;
}

function saveOverrides(data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  if (text !== readText(OVERRIDES_JSON)) atomicWrite(OVERRIDES_JSON, text);
}

/** Pin a Kit, solo/grouped Skill (`skill:<name>`), or Plugin (`plugin:<id>`) on/off for one Project, or null to return to auto/default. */
export function setOverride(projectPath, itemId, value, {clearKeys = []} = {}) {
  return setOverrides(projectPath, [{itemId, value, clearKeys}]);
}

/** Save a validated batch in order with one atomic replacement of the pin file. */
export function setOverrides(projectPath, changes) {
  const data = loadOverrides();
  const key = pathKey(projectPath);
  const entry = {...(data[key] || {})};
  for (const {itemId, value, clearKeys = []} of changes) {
    for (const ck of clearKeys) delete entry[ck];
    if (value == null) delete entry[itemId];
    else entry[itemId] = Boolean(value);
  }
  if (Object.keys(entry).length) data[key] = entry;
  else delete data[key];
  saveOverrides(data);
  return data;
}

/** Clear all manual overrides for specific Projects (or all Projects when targetPaths is null). */
export function clearOverrides(targetPaths = null) {
  const data = loadOverrides();
  if (targetPaths === null) {
    if (Object.keys(data).length) saveOverrides({});
    return {};
  }
  let changed = false;
  for (const p of targetPaths) {
    const key = pathKey(p);
    if (key in data) {
      delete data[key];
      changed = true;
    }
  }
  if (changed) saveOverrides(data);
  return data;
}

function loadManagedState() {
  const raw = readJson(STATE_JSON);
  const parseMap = (obj) => {
    const out = {};
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj)) {
        if (!Array.isArray(v)) continue;
        const list = unique(v.filter((s) => typeof s === 'string' && s.trim())).sort();
        if (list.length) out[pathKey(k)] = list;
      }
    }
    return out;
  };
  return {
    projects: parseMap(raw.projects),
    projectPlugins: parseMap(raw.projectPlugins),
    projectSkillEntries: parseMap(raw.projectSkillEntries),
  };
}

function saveManagedState(state) {
  const hasSkills = Object.keys(state.projects).length > 0;
  const hasPlugins = Object.keys(state.projectPlugins).length > 0;
  const hasSkillEntries = Object.keys(state.projectSkillEntries || {}).length > 0;
  if (!hasSkills && !hasPlugins && !hasSkillEntries) {
    if (isFile(STATE_JSON)) {
      try { fs.unlinkSync(STATE_JSON); } catch { /* ignore */ }
    }
    return;
  }
  const payload = {projects: state.projects};
  if (hasPlugins) payload.projectPlugins = state.projectPlugins;
  if (hasSkillEntries) payload.projectSkillEntries = state.projectSkillEntries;
  const text = JSON.stringify(payload, null, 2) + '\n';
  if (text !== readText(STATE_JSON)) atomicWrite(STATE_JSON, text);
}

/** Load persisted UI preferences (currently only optional locale override). */
export function loadPrefs() {
  const raw = readJson(PREFS_JSON);
  const locale = typeof raw.locale === 'string' && SUPPORTED_LOCALE_SET.has(raw.locale) ? raw.locale : null;
  return {locale};
}

/** Save or clear UI locale preference ("auto" or null follows the host locale). */
export function setLocalePref(locale) {
  if (locale === null || locale === undefined || locale === '' || locale === 'auto') {
    if (isFile(PREFS_JSON)) {
      try { fs.unlinkSync(PREFS_JSON); } catch { /* ignore */ }
    }
    return {locale: null};
  }
  const tag = String(locale);
  if (!SUPPORTED_LOCALE_SET.has(tag)) throw new Error(`Unsupported locale: ${tag}`);
  const text = JSON.stringify({locale: tag}, null, 2) + '\n';
  if (text !== readText(PREFS_JSON)) atomicWrite(PREFS_JSON, text);
  return {locale: tag};
}

function pluginRepoUrl() {
  const meta = readJson(path.join(PLUGIN_ROOT, 'plugin.json'));
  const raw = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}

/** Merge auto detection with the user's pins (withKits reacts to effective state). */
export function effectiveKits(root, kits, overrides = loadOverrides(), sig = scanSignals(root)) {
  const base = {};
  for (const kit of kits) base[kit.id] = detectDirect(kit.detect, sig);
  const pins = overrides[pathKey(root)] || {};
  const pure = resolveWithKits(kits, base, null);
  const eff = resolveWithKits(kits, base, pins);
  const out = {};
  for (const kit of kits) {
    const empty = kit.skills.length === 0;
    const user = kit.id in pins ? pins[kit.id] : null;
    // Unpinned kits remember pure auto; pinned kits compute auto/signals with only THIS Kit's pin cleared
    // so `reasonText` and `if_auto` ("Auto would turn it on/off") always agree with clicking "Back to auto".
    let auto = pure.on[kit.id];
    let signals = eff.signals[kit.id];
    if (user !== null) {
      const withoutSelf = {...pins};
      delete withoutSelf[kit.id];
      const unpinned = resolveWithKits(kits, base, withoutSelf);
      auto = unpinned.on[kit.id];
      signals = unpinned.signals[kit.id];
    }
    const on = !empty && eff.on[kit.id];
    const skillStates = {};
    for (const s of kit.skills) {
      if (kit.kind === 'kit') {
        const pinKey = `skill:${s}`;
        const sUser = pinKey in pins ? pins[pinKey] : null;
        skillStates[s] = {on: sUser !== null ? sUser : on, user: sUser};
      } else {
        skillStates[s] = {on, user};
      }
    }
    const skills = kit.skills.filter((s) => skillStates[s].on);
    out[kit.id] = {
      skills,
      skillStates,
      auto,
      user,
      on,
      empty,
      signals,
      looksFor: base[kit.id].looksFor,
    };
  }
  // If a Skill is duplicated across two Kits and active via another Kit (not pinned off), reflect real active status.
  const activeAnywhere = new Set(Object.values(out).flatMap((v) => v.skills));
  for (const kit of kits) {
    if (kit.kind !== 'kit') continue;
    const entry = out[kit.id];
    let changed = false;
    for (const s of kit.skills) {
      const st = entry.skillStates[s];
      if (!st.on && st.user !== false && activeAnywhere.has(s)) {
        st.on = true;
        changed = true;
      }
    }
    if (changed) entry.skills = kit.skills.filter((s) => entry.skillStates[s].on);
  }
  return out;
}

/** Compute per-Project effective state for every installed Antigravity Plugin. */
export function effectivePlugins(root, plugins, pluginRules = {}, overrides = loadOverrides(), effKits = {}, sig = scanSignals(root)) {
  const pins = overrides[pathKey(root)] || {};
  const out = {};
  for (const p of plugins) {
    const user = pins[`plugin:${p.id}`] ?? null;
    if (!p.enabled) {
      out[p.id] = {on: false, auto: false, user, locked: p.locked, globallyEnabled: false, hasRule: Boolean(pluginRules[p.id]), signals: [], looksFor: []};
      continue;
    }
    if (p.locked) {
      out[p.id] = {on: true, auto: true, user: null, locked: true, globallyEnabled: true, hasRule: false, signals: ['always'], looksFor: []};
      continue;
    }
    const rule = pluginRules[p.id];
    const hasRule = Boolean(rule);
    if (!hasRule) {
      const auto = true;
      out[p.id] = {on: user !== null ? user : auto, auto, user, locked: false, globallyEnabled: true, hasRule: false, signals: ['always'], looksFor: []};
      continue;
    }
    const base = detectDirect(rule, sig);
    const signals = [...base.signals];
    for (const other of base.withKits) {
      if (effKits[other]?.on) signals.push(`kit: ${other}`);
    }
    const auto = base.on || base.withKits.some((other) => effKits[other]?.on);
    const on = user !== null ? user : auto;
    out[p.id] = {on, auto, user, locked: false, globallyEnabled: true, hasRule: true, signals: unique(signals), looksFor: base.looksFor};
  }
  return out;
}

// ---------------------------------------------------------------- projects & rules

/** Registered Antigravity Projects: [{id, name, path, missing}]. Sidecar projects are skipped. */
export function discoverProjects({includeMissing = false} = {}) {
  const found = [];
  const seen = new Set();
  const uris = (obj, acc = []) => {
    if (Array.isArray(obj)) obj.forEach((v) => uris(v, acc));
    else if (obj && typeof obj === 'object') {
      for (const v of Object.values(obj)) {
        if (typeof v === 'string' && v.startsWith('file://')) acc.push(v);
        else uris(v, acc);
      }
    }
    return acc;
  };
  const files = listDir(PROJECTS_DIR).filter((d) => d.name.endsWith('.json')).map((d) => d.name).sort();
  for (const f of files) {
    const data = readJson(path.join(PROJECTS_DIR, f));
    if (data.sidecar) continue;
    for (const uri of uris(data.projectResources || {})) {
      let p;
      try { p = fileURLToPath(uri); } catch { continue; }
      const key = pathKey(p);
      if (seen.has(key)) continue;
      const exists = isDir(p);
      if (!exists && !includeMissing) continue;
      seen.add(key);
      found.push({id: data.id || f.replace(/\.json$/, ''), name: data.name || path.basename(p), path: path.resolve(p), missing: !exists});
    }
  }
  return found;
}

/** Remove stale Antigravity project registry files whose folders are all gone. */
export function pruneMissingProjects({dryRun = false} = {}) {
  const removed = [];
  const files = listDir(PROJECTS_DIR).filter((d) => d.name.endsWith('.json')).map((d) => d.name).sort();
  for (const file of files) {
    const full = path.join(PROJECTS_DIR, file);
    const data = readJson(full);
    if (data.sidecar) continue;
    const paths = [];
    const collect = (obj) => {
      if (Array.isArray(obj)) return obj.forEach(collect);
      if (!obj || typeof obj !== 'object') return;
      for (const value of Object.values(obj)) {
        if (typeof value === 'string' && value.startsWith('file://')) {
          try { paths.push(fileURLToPath(value)); } catch { /* ignore malformed URI */ }
        } else collect(value);
      }
    };
    collect(data.projectResources || {});
    // A disconnected drive, unreadable directory or dangling link is not evidence of deletion.
    if (!paths.length || paths.some((p) => {
      try { fs.lstatSync(p); return true; }
      catch (e) { return e.code !== 'ENOENT' || !isDir(path.dirname(p)); }
    })) continue;
    const item = {
      file: full,
      id: data.id || file.replace(/\.json$/, ''),
      name: data.name || file.replace(/\.json$/, ''),
      paths: paths.map((p) => path.resolve(p)),
    };
    if (!dryRun) {
      try { fs.unlinkSync(full); } catch { continue; }
    }
    removed.push(item);
  }
  if (!dryRun && removed.length) {
    const retained = new Set(discoverProjects({includeMissing: true}).map((p) => pathKey(p.path)));
    const removedPaths = removed.flatMap((item) => item.paths).filter((p) => !retained.has(pathKey(p)));
    clearOverrides(removedPaths);
    const state = loadManagedState();
    for (const p of removedPaths) {
      const key = pathKey(p);
      delete state.projects[key];
      delete state.projectPlugins[key];
      delete state.projectSkillEntries[key];
    }
    saveManagedState(state);
  }
  return {dryRun, removed};
}

function projectRuleFiles(root) {
  const rules = [];
  for (const f of ROOT_RULE_FILES) {
    const p = path.join(root, f);
    if (isFile(p)) {
      const size = fs.statSync(p).size;
      rules.push({file: f, path: p, size, overLimit: size > RULE_MAX_BYTES});
    }
  }
  const rulesDir = path.join(root, '.agents', 'rules');
  for (const d of listDir(rulesDir).filter((x) => x.name.endsWith('.md')).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(rulesDir, d.name);
    if (isFile(p)) {
      const size = fs.statSync(p).size;
      rules.push({file: `.agents/rules/${d.name}`, path: p, size, overLimit: size > RULE_MAX_BYTES});
    }
  }
  return rules;
}

export const isIgnored = (root) => fs.existsSync(path.join(root, '.agents', '.skills-router-ignore'));

const STARTER_KITS_JSON = JSON.stringify(
  {
    kits: [
      {
        id: 'example-kit',
        icon: '🧩',
        name: 'Example Kit',
        description: 'Group related personal Skills with auto-detect rules.',
        skills: [],
        detect: {files: [], dependencies: []},
      },
    ],
    plugins: [],
  },
  null,
  2,
) + '\n';

/** Read an allowlisted file for the in-panel viewer (kits.json or a Rule file inside a registered Project). */
export function readAllowedFile(filePath) {
  const abs = path.resolve(String(filePath || ''));
  if (pathKey(abs) === pathKey(USER_KITS_JSON)) {
    const exists = isFile(abs);
    const content = exists ? readText(abs) : STARTER_KITS_JSON;
    return {
      path: abs,
      name: 'kits.json',
      editable: true,
      exists,
      size: Buffer.byteLength(content, 'utf8'),
      truncated: false,
      content,
    };
  }
  for (const proj of discoverProjects({includeMissing: false})) {
    for (const rule of projectRuleFiles(proj.path)) {
      if (pathKey(rule.path) !== pathKey(abs)) continue;
      // Verify symlink target stays inside the registered Project root.
      try {
        const realRoot = fs.realpathSync(proj.path);
        const realFile = fs.realpathSync(rule.path);
        if (!isInsideDir(realRoot, realFile)) {
          throw new Error('Path resolves outside registered Project');
        }
      } catch (e) {
        throw new Error(String(e?.message || e));
      }
      const st = fs.statSync(rule.path);
      const truncated = st.size > MAX_READ_FILE_BYTES;
      let content;
      if (truncated) {
        const fd = fs.openSync(rule.path, 'r');
        try {
          const buf = Buffer.alloc(MAX_READ_FILE_BYTES);
          const n = fs.readSync(fd, buf, 0, MAX_READ_FILE_BYTES, 0);
          content = buf.subarray(0, n).toString('utf8');
        } finally {
          fs.closeSync(fd);
        }
      } else {
        content = readText(rule.path);
      }
      return {
        path: rule.path,
        name: `${proj.name} / ${rule.file}`,
        editable: false,
        exists: true,
        size: st.size,
        truncated,
        content,
      };
    }
  }
  throw new Error('Only kits.json and Project Rule files can be opened here.');
}

const DETECT_ARRAY_FIELDS = ['files', 'dependencies', 'nameKeywords', 'pathKeywords', 'topLevelKeywords', 'notKeywords', 'withKits'];
function validateDetectShape(detect, label) {
  if (detect === undefined) return;
  if (typeof detect !== 'object' || Array.isArray(detect)) {
    throw new Error(`${label}.detect must be a JSON object.`);
  }
  if (detect.always !== undefined && typeof detect.always !== 'boolean') {
    throw new Error(`${label}.detect.always must be a boolean.`);
  }
  for (const field of DETECT_ARRAY_FIELDS) {
    if (detect[field] === undefined) continue;
    if (!Array.isArray(detect[field]) || detect[field].some((v) => typeof v !== 'string')) {
      throw new Error(`${label}.detect.${field} must be an array of strings.`);
    }
  }
}

function validateKits(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('kits.json must be a JSON object.');
  }
  if (parsed.kits !== undefined && !Array.isArray(parsed.kits)) {
    throw new Error('"kits" must be an array.');
  }
  if (parsed.plugins !== undefined && !Array.isArray(parsed.plugins)) {
    throw new Error('"plugins" must be an array.');
  }
  if (Array.isArray(parsed.kits)) {
    parsed.kits.forEach((kit, i) => {
      if (!kit || typeof kit !== 'object' || Array.isArray(kit)) throw new Error(`kits[${i}] must be an object.`);
      if (typeof kit.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(kit.id)) {
        throw new Error(`kits[${i}].id must match letters, digits, - or _.`);
      }
      if (kit.skills !== undefined && (!Array.isArray(kit.skills) || kit.skills.some((s) => typeof s !== 'string'))) {
        throw new Error(`kits[${i}].skills must be an array of strings.`);
      }
      validateDetectShape(kit.detect, `kits[${i}]`);
    });
  }
  if (Array.isArray(parsed.plugins)) {
    parsed.plugins.forEach((plugin, i) => {
      if (!plugin || typeof plugin !== 'object' || Array.isArray(plugin)) throw new Error(`plugins[${i}] must be an object.`);
      if (typeof plugin.id !== 'string' || !plugin.id.trim()) throw new Error(`plugins[${i}].id must be a non-empty string.`);
      validateDetectShape(plugin.detect, `plugins[${i}]`);
    });
  }
  if (parsed.skillDirs !== undefined && (!Array.isArray(parsed.skillDirs) || parsed.skillDirs.some((s) => typeof s !== 'string'))) {
    throw new Error('"skillDirs" must be an array of directory paths.');
  }
  for (const section of ['kits', 'plugins']) {
    const seen = new Set();
    for (const row of parsed[section] ?? []) {
      const id = row.id.trim();
      if (seen.has(id)) throw new Error(`Duplicate ${section} ID: ${id}`);
      seen.add(id);
      if (section === 'plugins' && !row.detect) throw new Error(`Plugin ${id} requires a detect object.`);
    }
  }
}

/** Validate and save ~/.gemini/config/skill-router/kits.json atomically. */
export function saveKitsFile(rawContent) {
  const text = String(rawContent ?? '');
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`Invalid JSON: ${e?.message || e}`);
  }
  validateKits(parsed);
  const normalized = text.endsWith('\n') ? text : text + '\n';
  atomicWrite(USER_KITS_JSON, normalized);
  return {path: USER_KITS_JSON};
}

// ---------------------------------------------------------------- writers

function isRealGitDir(dir) {
  if (!dir || isSymlink(dir) || !isDir(dir)) return false;
  return isFile(path.join(dir, 'HEAD')) || isFile(path.join(dir, 'info', 'exclude'));
}

/** Resolve the actual git directory for info/exclude (handles normal repos and git worktrees). */
function resolveGitDir(root) {
  const dotGit = path.join(root, '.git');
  if (isSymlink(dotGit)) return null;
  if (isDir(dotGit)) return dotGit;
  if (!isFile(dotGit)) return null;
  const m = readText(dotGit).match(/^gitdir:\s*(.+)$/m);
  if (!m) return null;
  const gitDir = path.resolve(root, m[1].trim());
  if (isSymlink(gitDir) || !isDir(gitDir)) return null;
  const commonFile = path.join(gitDir, 'commondir');
  if (!isSymlink(commonFile) && isFile(commonFile)) {
    const rel = readText(commonFile).trim();
    if (rel) {
      const commonDir = path.resolve(gitDir, rel);
      if (isRealGitDir(commonDir)) return commonDir;
      return null;
    }
  }
  return isRealGitDir(gitDir) ? gitDir : null;
}

function safeGitExcludePath(root) {
  const gitDir = resolveGitDir(root);
  if (!gitDir) return null;
  const infoDir = path.join(gitDir, 'info');
  const excl = path.join(infoDir, 'exclude');
  if (isSymlink(infoDir) || isSymlink(excl)) return null;
  return excl;
}

function ensureGitExclude(root, entry, dryRun) {
  const excl = safeGitExcludePath(root);
  if (!excl) return false;
  const existing = readText(excl);
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry) || lines.includes('.agents/')) return false;
  if (dryRun) return true;
  fs.mkdirSync(path.dirname(excl), {recursive: true});
  if (isSymlink(path.dirname(excl)) || isSymlink(excl)) return false;
  fs.appendFileSync(excl, (existing && !existing.endsWith('\n') ? '\n' : '') + `${entry}\n`);
  return true;
}

function removeGitExclude(root, entry, dryRun) {
  const excl = safeGitExcludePath(root);
  if (!excl || !isFile(excl)) return false;
  const existing = readText(excl);
  const lines = existing.split(/\r?\n/);
  const filtered = lines.filter((l) => l.trim() !== entry);
  if (filtered.length === lines.length) return false;
  if (!dryRun) atomicWrite(excl, filtered.join('\n'));
  return true;
}

function buildSharedSkillEntryPlan(catalog, neededSkills) {
  if (!catalog) return [];
  const need = new Set(neededSkills);
  const byRoot = new Map();
  for (const info of catalog.skills.values()) {
    if (info.globallyLoaded) continue;
    const key = pathKey(info.root);
    if (!byRoot.has(key)) byRoot.set(key, {path: info.root, skills: []});
    byRoot.get(key).skills.push(info.name);
  }
  const plan = [];
  for (const group of byRoot.values()) {
    const active = group.skills.filter((s) => need.has(s));
    const exclude = group.skills.filter((s) => !need.has(s)).sort();
    plan.push({path: group.path, activeCount: active.length, exclude});
  }
  return plan;
}

// Validate both files before the first write. readJson's empty-object fallback is unsafe for edits.
export function inspectProject(root) {
  const dir = path.join(root, '.agents');
  const invalid = (status, file) => ({status, file});
  if (!isDir(root) || pathKey(root) === pathKey(os.homedir()) || path.parse(root).root === root) {
    return invalid('SKIP_INVALID', root);
  }
  const files = {};
  for (const name of ['', 'skills.json', 'plugins.json', '.skills-router-ignore']) {
    const file = path.join(dir, name);
    const label = name ? `.agents/${name}` : '.agents';
    try {
      const st = fs.lstatSync(file, {throwIfNoEntry: false});
      if (st && (st.isSymbolicLink() || (name ? !st.isFile() : !st.isDirectory()))) return invalid('SKIP_UNSAFE', label);
      if (!name || name === '.skills-router-ignore') continue;
      const raw = st ? fs.readFileSync(file, 'utf8') : '';
      const cfg = st ? JSON.parse(stripJsonc(raw.replace(/^\uFEFF/, ''))) : {};
      const validExclude = cfg?.exclude === undefined || typeof cfg?.exclude === 'string' ||
        (Array.isArray(cfg?.exclude) && cfg.exclude.every((v) => typeof v === 'string'));
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || !validExclude ||
          (cfg.entries !== undefined && !Array.isArray(cfg.entries))) return invalid('SKIP_MANIFEST', label);
      files[name] = {raw, cfg, exclude: typeof cfg.exclude === 'string' ? [cfg.exclude] : cfg.exclude ?? [], normalized: typeof cfg.exclude === 'string'};
    } catch { return invalid('SKIP_MANIFEST', label); }
  }
  return {files};
}

function customExclusions(manifest, owned = []) {
  const managed = new Set(owned);
  return manifest.exclude.filter((s) => !managed.has(s));
}

// The same ownership check drives the preview, saved pins and panel.
function projectExclusions(root, files, state, catalog, plugins, paused = false) {
  const key = pathKey(root);
  const skills = customExclusions(files['skills.json'], paused ? [] : state.projects[key]);
  const pluginIds = customExclusions(files['plugins.json'], paused ? [] : state.projectPlugins[key]);
  return {
    skills: new Set([...catalog.skills.values()].filter((s) => skills.some((x) => matchesManifestItem(s.dir, x))).map((s) => s.name)),
    plugins: new Set(plugins.filter((p) => pluginIds.some((x) => matchesManifestItem(p.dir, x))).map((p) => p.id)),
  };
}

/** Validate the whole project before persisting any manual pin, including a reset. */
export function saveProjectPins(root, changes) {
  const checked = inspectProject(root);
  if (checked.status) throw new Error(`Cannot save Project settings. Check ${checked.file}.`);
  if (isIgnored(root)) {
    if (changes !== null) throw new Error('Resume routing before changing Project settings.');
    clearOverrides([root]);
    return {projects: [{path: root, status: 'SKIP_IGNORED', skills: [], excludedPlugins: []}]};
  }
  const {catalog, errors} = loadKits();
  if (errors.length) throw new Error(`Check kits.json. ${errors[0]}`);
  const blocked = projectExclusions(root, checked.files, loadManagedState(), catalog, listInstalledPlugins());
  for (const {itemId, value} of changes ?? []) {
    if (value === true && ((itemId.startsWith('plugin:') && blocked.plugins.has(itemId.slice(7))) ||
        (itemId.startsWith('skill:') && blocked.skills.has(itemId.slice(6))))) {
      throw new Error(`${itemId} is excluded by the Project configuration. Its exclusion has been preserved.`);
    }
  }
  const previous = loadOverrides()[pathKey(root)] ?? {};
  if (changes === null) clearOverrides([root]);
  else setOverrides(root, changes);
  try {
    const summary = runSync([root]);
    const [result] = summary.projects;
    if (result.status.startsWith('SKIP_')) throw new Error(`Project sync skipped (${result.file || result.status}).`);
    return summary;
  } catch (e) {
    const current = loadOverrides();
    if (Object.keys(previous).length) current[pathKey(root)] = previous;
    else delete current[pathKey(root)];
    saveOverrides(current);
    throw e;
  }
}

function syncManifest(root, filename, needed, managedItems, stateMap, dryRun, {manifest, addGitExclude = true, sharedEntriesPlan = [], entryStateMap = null}) {
  const key = pathKey(root);
  const agentsDir = path.join(root, '.agents');
  const file = path.join(agentsDir, filename);
  const gitEntry = `.agents/${filename}`;
  const {raw, cfg} = manifest;
  const prevManaged = new Set(stateMap[key] || []);
  const prevManagedEntryKeys = new Set(
    (entryStateMap?.[key] || []).map((p) => pathKey(expandUserPath(p, root) || p)),
  );
  const rawEntries = cfg.entries ?? [];
  const customEntries = rawEntries.filter((e) => {
    if (typeof e === 'string') return true;
    if (!e || typeof e !== 'object') return true;
    if (typeof e.path !== 'string' || !e.path.trim()) return true;
    const resolved = expandUserPath(e.path, root);
    return !resolved || !prevManagedEntryKeys.has(pathKey(resolved));
  });
  const customEntryKeys = new Set(
    customEntries
      .map((e) => {
        if (typeof e === 'string' && e.trim()) return expandUserPath(e, root);
        if (e && typeof e === 'object' && typeof e.path === 'string' && e.path.trim()) return expandUserPath(e.path, root);
        return null;
      })
      .filter(Boolean)
      .map((p) => pathKey(p)),
  );

  const managedEntries = [];
  const extraManagedExcludes = [];
  for (const plan of sharedEntriesPlan) {
    const planKey = pathKey(plan.path);
    if (customEntryKeys.has(planKey)) {
      // User already declared this shared dir manually in project entries; avoid duplicating it
      // and route disabled skills via top-level exclude.
      extraManagedExcludes.push(...plan.exclude);
    } else if (plan.activeCount > 0) {
      const entry = {path: plan.path};
      if (plan.exclude.length) entry.exclude = plan.exclude;
      managedEntries.push(entry);
    }
  }

  // Never adopt a pre-existing exclusion even when auto-detection independently wants it off.
  const customExcludes = new Set(customExclusions(manifest, prevManaged));
  const need = new Set(needed);
  const managedExcludes = unique([
    ...[...managedItems].filter((s) => !need.has(s)),
    ...extraManagedExcludes,
  ]).filter((s) => !customExcludes.has(s)).sort();
  const excludes = [...managedExcludes, ...customExcludes];

  if (!dryRun) {
    if (managedExcludes.length) stateMap[key] = managedExcludes;
    else delete stateMap[key];
    if (entryStateMap) {
      if (managedEntries.length) entryStateMap[key] = managedEntries.map((e) => e.path);
      else delete entryStateMap[key];
    }
  }

  // Preserve all user-defined top-level fields (including `"inherits": false`, `$schema`, etc.).
  const preserved = {};
  for (const [k, v] of Object.entries(cfg)) {
    if (k === 'exclude' || k === 'entries') continue;
    if (v !== undefined) preserved[k] = v;
  }
  const allEntries = [...customEntries, ...managedEntries];
  if (allEntries.length) preserved.entries = allEntries;

  const hasManaged = managedEntries.length || managedExcludes.length;
  const hadManaged = prevManaged.size || prevManagedEntryKeys.size;
  // Avoid reformatting or deleting a manifest owned entirely by the user.
  if (raw && !hasManaged && !hadManaged && typeof cfg.exclude !== 'string') {
    return {status: 'UNCHANGED', items: [...need]};
  }
  if (Object.keys(preserved).length === 0 && !excludes.length) {
    if (isFile(file)) {
      if (!dryRun) {
        fs.unlinkSync(file);
        try { fs.rmdirSync(agentsDir); } catch { /* not empty */ }
      }
      removeGitExclude(root, gitEntry, dryRun);
      return {status: 'REMOVED', items: [...need]};
    }
    if (!addGitExclude) removeGitExclude(root, gitEntry, dryRun);
    return {status: 'CLEAN_NONE', items: [...need]};
  }
  const next = {...preserved};
  if (excludes.length) next.exclude = excludes;
  const text = JSON.stringify(next, null, 2) + '\n';
  const changed = text !== raw && (manifest.normalized || JSON.stringify(cfg) !== JSON.stringify(next));
  if (changed && !dryRun) atomicWrite(file, text);
  const gitChanged = addGitExclude && hasManaged ? ensureGitExclude(root, gitEntry, dryRun) : false;
  return {status: changed ? 'UPDATED' : gitChanged ? 'GIT_EXCL_ONLY' : 'UNCHANGED', items: [...need]};
}

function mergeStatus(a, b) {
  const rank = {SKIP_UNSAFE: 5, UPDATED: 4, REMOVED: 3, GIT_EXCL_ONLY: 2, UNCHANGED: 1, CLEAN_NONE: 0};
  return (rank[a] ?? 0) >= (rank[b] ?? 0) ? a : b;
}

function syncProject(root, neededSkills, managedSkills, neededPlugins, managedPlugins, state, dryRun, {respectIgnore = true, addGitExclude = true, sharedEntriesPlan = []} = {}) {
  const checked = inspectProject(root);
  if (checked.status) return {path: root, ...checked, skills: [], excludedPlugins: []};
  if (respectIgnore && isIgnored(root)) return {path: root, status: 'SKIP_IGNORED', skills: [], excludedPlugins: []};
  const sRes = syncManifest(root, 'skills.json', neededSkills, managedSkills, state.projects, dryRun, {
    manifest: checked.files['skills.json'], addGitExclude,
    sharedEntriesPlan,
    entryStateMap: state.projectSkillEntries,
  });
  const pRes = syncManifest(root, 'plugins.json', neededPlugins, managedPlugins, state.projectPlugins, dryRun, {addGitExclude, manifest: checked.files['plugins.json']});
  const needed = new Set(neededPlugins);
  const excludedPlugins = [...managedPlugins].filter((id) => !needed.has(id)).sort();
  return {path: root, status: mergeStatus(sRes.status, pRes.status), skills: sRes.items, excludedPlugins};
}

/**
 * Sync the requested Project directories (writes only <project>/.agents/skills.json
 * and, when any globally-enabled Plugin is hidden, <project>/.agents/plugins.json).
 * Never modifies global ~/.gemini/config/skills.json or config.json.
 */
export function runSync(targetPaths, {dryRun = false} = {}) {
  const {kits, pluginRules, catalog, errors} = loadKits();
  if (errors.length) return {projects: targetPaths.map((p) => ({
    path: path.resolve(p), status: 'SKIP_CONFIG', file: 'kits.json', skills: [], excludedPlugins: [],
  }))};
  const plugins = listInstalledPlugins({pluginRules});
  const overrides = loadOverrides();
  const state = loadManagedState();
  const managedGlobalSkills = new Set(
    kits.flatMap((k) => k.skills).filter((s) => catalog.skills.get(s)?.globallyLoaded !== false),
  );
  const managedPlugins = new Set(plugins.filter((p) => p.enabled && !p.locked).map((p) => p.id));
  const projects = [];
  const seen = new Set();

  for (const p of targetPaths) {
    const abs = path.resolve(p);
    const key = pathKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isDir(abs)) {
      projects.push({path: abs, status: 'SKIP_INVALID', skills: [], excludedPlugins: []});
      continue;
    }
    if (isIgnored(abs)) {
      projects.push({path: abs, status: 'SKIP_IGNORED', skills: [], excludedPlugins: []});
      continue;
    }
    const sig = scanSignals(abs);
    const effK = effectiveKits(abs, kits, overrides, sig);
    const effP = effectivePlugins(abs, plugins, pluginRules, overrides, effK, sig);
    const neededSkills = unique(Object.values(effK).flatMap((v) => v.skills));
    const neededPlugins = [...managedPlugins].filter((id) => effP[id]?.on);
    const sharedEntriesPlan = buildSharedSkillEntryPlan(catalog, neededSkills);
    projects.push(syncProject(abs, neededSkills, managedGlobalSkills, neededPlugins, managedPlugins, state, dryRun, {sharedEntriesPlan}));
  }
  if (!dryRun) saveManagedState(state);
  return {projects};
}

/**
 * Cleanly revert Skill Router's managed excludes and shared entries (both skills.json and plugins.json)
 * so Antigravity returns to its exact default behavior. Preserves custom entries/inherits/excludes.
 */
export function runReset(targetPaths, {dryRun = false, clearOverrides: shouldClear = false, clearAllOverrides = false} = {}) {
  const {kits, pluginRules, catalog} = loadKits();
  const plugins = listInstalledPlugins({pluginRules});
  const state = loadManagedState();
  const managedSkills = new Set(kits.flatMap((k) => k.skills));
  const managedGlobalSkills = new Set(
    [...managedSkills].filter((s) => catalog.skills.get(s)?.globallyLoaded !== false),
  );
  const managedPlugins = new Set(plugins.filter((p) => p.enabled && !p.locked).map((p) => p.id));
  const allSkills = [...managedSkills];
  const allPlugins = [...managedPlugins];
  const projects = [];
  const seen = new Set();

  for (const p of targetPaths) {
    const abs = path.resolve(p);
    const key = pathKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isDir(abs)) {
      projects.push({path: abs, status: 'SKIP_INVALID', skills: [], excludedPlugins: []});
      continue;
    }
    const res = syncProject(abs, allSkills, managedGlobalSkills, allPlugins, managedPlugins, state, dryRun, {
      respectIgnore: false,
      addGitExclude: false,
      sharedEntriesPlan: [],
    });
    projects.push(res);
  }
  if (!dryRun) {
    saveManagedState(state);
    if (shouldClear || clearAllOverrides) clearOverrides(projects.filter((p) => !p.status.startsWith('SKIP_')).map((p) => p.path));
  }
  return {projects};
}

/** Pause (reset excludes + write ignore marker) or resume (remove marker + sync) a Project. */
export function setProjectIgnored(projectPath, ignored) {
  const abs = path.resolve(projectPath);
  if (!isDir(abs)) throw new Error(`Project directory not found: ${projectPath}`);
  const agentsDir = path.join(abs, '.agents');
  const marker = path.join(agentsDir, '.skills-router-ignore');
  const checked = inspectProject(abs);
  if (checked.status) throw new Error(`Cannot change routing for ${projectPath} (${checked.file}).`);
  if (!ignored && loadKits().errors.length) throw new Error('Check kits.json before resuming routing.');
  if (ignored) {
    runReset([abs]);
    fs.mkdirSync(agentsDir, {recursive: true});
    if (!isFile(marker)) fs.writeFileSync(marker, '');
    return {path: abs, ignored: true};
  }
  if (isFile(marker)) {
    fs.unlinkSync(marker);
    try { fs.rmdirSync(agentsDir); } catch { /* not empty */ }
  }
  runSync([abs]);
  return {path: abs, ignored: false};
}

// ---------------------------------------------------------------- report

/** Read-only snapshot for the panel (or lightweight text-only snapshot when withLogos=false). */
export function buildReport({withLogos = true} = {}) {
  const {kits, pluginRules, errors, hasKitsFile, personal, catalog, duplicateSkills, skillMeta} = loadKits({withLogos});
  const overrides = loadOverrides();
  const managedState = loadManagedState();
  const registered = discoverProjects({includeMissing: true});
  const totalPersonalSkills = personal.size;
  const logoBudget = {used: 0};
  const plugins = listInstalledPlugins({withLogos, logoBudget, pluginRules, includeWorkspace: true});
  const projects = [];

  for (const reg of registered) {
    const item = {
      id: reg.id,
      name: reg.name,
      path: reg.path,
      logo: null,
      logoDark: null,
      ignored: false,
      missing: reg.missing,
      kits: {},
      plugins: {},
      activeSkillCount: 0,
      totalSkillCount: totalPersonalSkills,
      found: [],
      rules: [],
      warnings: [],
    };
    if (reg.missing) {
      item.warnings.push({code: 'project_missing'});
      projects.push(item);
      continue;
    }
    if (withLogos) {
      const logoPair = projectLogoPair(reg.path);
      if (logoPair) {
        item.logo = consumeLogoBudget(logoBudget, logoPair.src);
        item.logoDark = item.logo ? consumeLogoBudget(logoBudget, logoPair.darkSrc) : null;
      }
    }
    const checked = inspectProject(reg.path);
    item.ignored = isIgnored(reg.path);
    if (checked.status || errors.length) {
      item.blocked = checked.file || 'kits.json';
      item.warnings.push({code: 'scope_blocked', file: item.blocked});
      projects.push(item);
      continue;
    }
    const globalPlugins = plugins.filter((p) => p.source !== 'workspace');
    const blocked = projectExclusions(reg.path, checked.files, managedState, catalog, globalPlugins, item.ignored);
    if (item.ignored) {
      item.activeSkillCount = [...catalog.skills.values()].filter((s) => s.globallyLoaded && !blocked.skills.has(s.name)).length;
      for (const p of globalPlugins) {
        item.plugins[p.id] = {on: p.enabled, auto: p.enabled, user: null, locked: p.locked, globallyEnabled: p.enabled, hasRule: false, signals: [], looksFor: []};
      }
      for (const id of blocked.plugins) Object.assign(item.plugins[id], {on: false, customExcluded: true});
      // Detect manual .skills-router-ignore created while managed excludes still linger on disk.
      const pKey = pathKey(reg.path);
      const hasManagedSkills =
        ((managedState.projects[pKey]?.length ?? 0) > 0 || (managedState.projectSkillEntries?.[pKey]?.length ?? 0) > 0)
        && isFile(path.join(reg.path, '.agents', 'skills.json'));
      const hasManagedPlugins = (managedState.projectPlugins[pKey]?.length ?? 0) > 0 && isFile(path.join(reg.path, '.agents', 'plugins.json'));
      if (hasManagedSkills || hasManagedPlugins) {
        item.warnings.push({code: 'ignored_has_excludes'});
      }
    } else {
      const sig = scanSignals(reg.path);
      item.found = sig.found;
      item.kits = effectiveKits(reg.path, kits, overrides, sig);
      item.plugins = effectivePlugins(reg.path, globalPlugins, pluginRules, overrides, item.kits, sig);
      for (const p of plugins.filter((p) => p.source === 'workspace')) {
        item.plugins[p.id] = {on: true, auto: true, user: null, locked: p.locked, globallyEnabled: false, workspaceOnly: true, hasRule: false, signals: [], looksFor: []};
      }
      for (const kit of kits) {
        const ks = item.kits[kit.id];
        for (const id of kit.skills) {
          if (blocked.skills.has(id)) Object.assign(ks.skillStates[id], {on: false, customExcluded: true});
        }
        ks.skills = ks.skills.filter((id) => !blocked.skills.has(id));
        if (kit.skills.length && kit.skills.every((id) => blocked.skills.has(id))) {
          ks.customExcluded = true;
          ks.on = false;
        }
      }
      item.activeSkillCount = unique(Object.values(item.kits).flatMap((v) => v.skills)).length;
    }
    for (const id of blocked.plugins) Object.assign(item.plugins[id], {on: false, customExcluded: true});
    item.rules = projectRuleFiles(reg.path);
    projects.push(item);
  }

  const outside = {};
  for (const kit of kits) {
    const globallyLoaded = kit.skills.filter((s) => catalog.skills.get(s)?.globallyLoaded !== false);
    const on = globallyLoaded.length > 0;
    outside[kit.id] = {on, skills: globallyLoaded, why: on ? 'personal' : kit.skills.length ? 'project_only' : 'missing'};
  }

  const notices = [];
  if (errors.length) notices.push({code: 'kits_file_error', path: USER_KITS_JSON, error: errors[0]});
  const missingSkills = unique(kits.flatMap((k) => k.missingSkills || []));
  if (missingSkills.length) notices.push({code: 'kits_missing_skills', skills: missingSkills, path: USER_KITS_JSON});
  if (duplicateSkills.length) notices.push({code: 'kits_duplicate_skills', skills: duplicateSkills, path: USER_KITS_JSON});
  const missing = projects.filter((p) => p.missing).map((p) => p.name);
  if (missing.length) notices.push({code: 'projects_missing', names: missing});

  const skillDescriptions = {};
  const skillIcons = {};
  for (const s of personal) {
    const meta = skillMeta[s] ?? readSkillMeta(s, {withLogo: withLogos, skillDir: catalog.skills.get(s)?.dir});
    if (meta.description) skillDescriptions[s] = meta.description;
    if (withLogos) {
      const sLogo = consumeLogoBudget(logoBudget, meta.logo);
      const sLogoDark = sLogo ? consumeLogoBudget(logoBudget, meta.logoDarkUri) : null;
      if (meta.icon || sLogo) {
        skillIcons[s] = {icon: meta.icon || null, logo: sLogo, logoDark: sLogoDark};
      }
    }
  }

  return {
    version: VERSION,
    locale: loadPrefs().locale,
    repoUrl: pluginRepoUrl(),
    hasKitsFile,
    totalPersonalSkills,
    skillDescriptions,
    skillIcons,
    kits: kits.map((k) => {
      const kLogo = consumeLogoBudget(logoBudget, k.logo);
      return {
        id: k.id,
        kind: k.kind,
        name: k.name,
        icon: k.icon,
        logo: kLogo,
        logoDark: kLogo ? consumeLogoBudget(logoBudget, k.logoDark) : null,
        description: k.description,
        skills: k.skills,
        missingSkills: k.missingSkills || [],
      };
    }),
    projects,
    outside,
    plugins: plugins.map(({dir, ...plugin}) => plugin),
    globalMcps: listGlobalMcps(),
    notices,
    paths: {
      overrides: OVERRIDES_JSON,
      kits: USER_KITS_JSON,
      personalSkills: PERSONAL_SKILLS_ROOT,
      skillDirs: catalog.roots.map((r) => r.path),
      globalMcpConfig: GLOBAL_MCP_CONFIG_JSON,
    },
  };
}

export function isRegistered(projectPath) {
  const key = pathKey(projectPath);
  return discoverProjects({includeMissing: true}).some((p) => pathKey(p.path) === key);
}
