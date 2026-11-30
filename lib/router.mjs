// Skill Router core: route personal Skills (~/.gemini/config/skills/) and
// globally-enabled Antigravity Plugins (~/.gemini/config/plugins/) per Project
// via native <project>/.agents/skills.json and <project>/.agents/plugins.json.
// Zero runtime dependencies; Node >= 18; Linux, macOS and Windows.
//
// Design boundary (zero conflict with Antigravity Settings):
// - Global Plugin master switches in ~/.gemini/config/config.json and global
//   ~/.gemini/config/skills.json are NEVER modified.
// - Personal Skills default ON (or auto-detected via Kits in kits.json) and are
//   filtered per Project via <project>/.agents/skills.json ("exclude").
// - Globally-enabled Plugins default ON (or auto-detected via optional "plugins"
//   rules in kits.json) and can be hidden per Project via native
//   <project>/.agents/plugins.json ("exclude"). Globally-disabled Plugins stay off.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const VERSION = '0.5.0';
export const SELF_PLUGIN_ID = 'skill-router';
const IS_WIN = process.platform === 'win32';

export const CONFIG_ROOT = process.env.GEMINI_HOME
  ? path.join(process.env.GEMINI_HOME, 'config')
  : path.join(os.homedir(), '.gemini', 'config');
export const PLUGINS_ROOT = path.join(CONFIG_ROOT, 'plugins');
export const PROJECTS_DIR = path.join(CONFIG_ROOT, 'projects');
export const PERSONAL_SKILLS_ROOT = path.join(CONFIG_ROOT, 'skills');
export const STATE_DIR = path.join(CONFIG_ROOT, 'skill-router');
export const OVERRIDES_JSON = path.join(STATE_DIR, 'overrides.json');
export const USER_KITS_JSON = path.join(STATE_DIR, 'kits.json');
export const STATE_JSON = path.join(STATE_DIR, 'state.json');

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

// ---------------------------------------------------------------- fs helpers

export function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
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
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

const unique = (xs) => [...new Set(xs)];
export function pathKey(p) {
  const r = path.resolve(p);
  return IS_WIN ? r.toLowerCase() : r;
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
const MAX_TOTAL_LOGO_BYTES = 384 * 1024;
const PROJECT_ICON_PATHS = [
  'public/favicon.svg', 'public/icon.svg', 'public/logo.svg',
  'public/favicon.png', 'public/icon.png', 'public/apple-touch-icon.png', 'public/favicon.ico',
  'app/icon.svg', 'app/icon.png', 'app/favicon.ico', 'src/app/favicon.ico',
  'static/favicon.svg', 'static/icon.svg', 'static/favicon.png', 'static/favicon.ico',
  'src/assets/logo.svg', 'src/assets/icon.svg', 'src/assets/icon.png',
  'assets/logo.svg', 'assets/icon.svg', 'assets/icon.png', 'assets/favicon.svg',
  'resources/icon.png', 'src-tauri/icons/32x32.png', 'src-tauri/icons/128x128.png', 'build/icon.png',
  'favicon.svg', 'logo.svg', 'icon.svg', 'favicon.png', 'icon.png', 'favicon.ico',
];

function readLogoDataUri(base, ref) {
  const resolved = path.resolve(base, ref);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
  if (!isFile(resolved)) return null;
  const mime = LOGO_MIME[path.extname(resolved).toLowerCase()];
  if (!mime) return null;
  try {
    const st = fs.statSync(resolved);
    if (st.size === 0 || st.size > MAX_LOGO_BYTES) return null;
    return `data:${mime};base64,${fs.readFileSync(resolved).toString('base64')}`;
  } catch {
    return null;
  }
}

/** Resolve a Plugin's logo from plugin.json (inline data URI for local files, or https URL). */
export function pluginLogo(pluginDir) {
  if (!pluginDir) return null;
  const base = path.resolve(PLUGINS_ROOT, pluginDir);
  if (!isDir(base)) return null;
  const meta = readJson(path.join(base, 'plugin.json'));
  const candidates = [];
  if (typeof meta.logo === 'string' && meta.logo.trim()) candidates.push(meta.logo.trim());
  candidates.push('assets/logo.svg', 'logo.svg', 'icon.png');
  for (const ref of candidates) {
    if (/^https:\/\//i.test(ref)) {
      try {
        const u = new URL(ref);
        return {src: u.href, origin: u.origin};
      } catch {
        continue;
      }
    }
    const src = readLogoDataUri(base, ref);
    if (src) return {src, origin: null};
  }
  return null;
}

/** Extract local icon href candidates declared via <link rel="...icon..." href="..."> in index.html. */
function indexHtmlIconRefs(base) {
  const html = readText(path.join(base, 'index.html')).slice(0, 16384);
  if (!html) return [];
  const refs = [];
  for (const m of html.matchAll(/<link\b([^>]{1,400})>/gi)) {
    const attrs = m[1];
    const rel = attrs.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!rel || !/\bicon\b/i.test(rel[1] || rel[2] || rel[3] || '')) continue;
    const href = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const raw = (href?.[1] || href?.[2] || href?.[3] || '').trim();
    if (!raw || /^(?:https?:|data:|\/\/)/i.test(raw)) continue;
    const clean = raw.split(/[?#]/)[0].replace(/^\/+/, '');
    if (clean) refs.push(clean);
  }
  return unique(refs);
}

/** Detect an app icon / favicon inside a Project (inline data URI, <= 48 KB). */
export function projectLogo(root) {
  if (!isDir(root)) return null;
  const bases = [path.resolve(root), ...subdirs(root, FRONTEND_SUBDIRS).map((d) => path.resolve(d))];
  for (const base of bases) {
    for (const rel of PROJECT_ICON_PATHS) {
      const src = readLogoDataUri(base, rel);
      if (src) return src;
    }
  }
  for (const base of bases) {
    for (const ref of indexHtmlIconRefs(base)) {
      for (const dir of [base, path.join(base, 'public'), path.join(base, 'static')]) {
        const src = readLogoDataUri(dir, ref);
        if (src) return src;
      }
    }
  }
  return null;
}

/** Unique https origins referenced by installed Plugin logos (for MCP App CSP). */
export function pluginLogoOrigins() {
  const origins = new Set();
  for (const d of listDir(PLUGINS_ROOT)) {
    if (!d.isDirectory() && !d.isSymbolicLink()) continue;
    const info = pluginLogo(d.name);
    if (info?.origin) origins.add(info.origin);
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
    if (section === 'project' && /^dependencies\s*=\s*\[/.test(line)) inList = true;
    else if ((section === 'project.optional-dependencies' || section === 'dependency-groups') && /=\s*\[/.test(line)) inList = true;
    if (inList) {
      for (const m of line.matchAll(/["']([^"']+)["']/g)) addPyDep(deps, m[1]);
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
      inDeps = s === 'dependencies' || s === 'dev-dependencies' || s === 'build-dependencies' || s === 'workspace.dependencies' || /\.dependencies$/.test(s);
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

/** Extract concise name & description from a SKILL.md YAML frontmatter block. */
function readSkillMeta(skillDirName) {
  const file = path.join(PERSONAL_SKILLS_ROOT, skillDirName, 'SKILL.md');
  const text = readText(file).replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {name: skillDirName, description: ''};
  const fm = m[1];
  const nameMatch = fm.match(/^name:\s*(.+)$/m);
  let desc = '';
  const blockMatch = fm.match(/^description:\s*[>|]-?\s*\r?\n((?:[ \t]+[^\r\n]*\r?\n?)+)/m);
  if (blockMatch) {
    desc = blockMatch[1].replace(/^[ \t]+/gm, '').replace(/\s+/g, ' ').trim();
  } else {
    const lineMatch = fm.match(/^description:\s*(.+)$/m);
    if (lineMatch) desc = unwrapYamlScalar(lineMatch[1]);
  }
  if (desc.length > 150) desc = desc.slice(0, 147).trimEnd() + '…';
  return {name: nameMatch ? unwrapYamlScalar(nameMatch[1]) || skillDirName : skillDirName, description: desc};
}

/** Personal Skill directory names under ~/.gemini/config/skills/. */
export function personalSkills() {
  return new Set(
    listDir(PERSONAL_SKILLS_ROOT)
      .filter((d) => isFile(path.join(PERSONAL_SKILLS_ROOT, d.name, 'SKILL.md')))
      .map((d) => d.name)
      .sort(),
  );
}

/** User Kits & optional Plugin rules from kits.json plus solo entries for ungrouped personal Skills. */
export function loadKits() {
  const errors = [];
  const hasKitsFile = isFile(USER_KITS_JSON);
  let user = [];
  const pluginRules = {};
  if (hasKitsFile) {
    try {
      const data = JSON.parse(fs.readFileSync(USER_KITS_JSON, 'utf8').replace(/^\uFEFF/, ''));
      if (!data || typeof data !== 'object' || (data.kits !== undefined && !Array.isArray(data.kits))) {
        errors.push('expected a JSON object with a "kits" array');
      } else {
        user = Array.isArray(data.kits) ? data.kits : [];
        if (Array.isArray(data.plugins)) {
          for (const raw of data.plugins) {
            if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) continue;
            if (raw.detect && typeof raw.detect === 'object') {
              pluginRules[raw.id.trim()] = raw.detect;
            }
          }
        }
      }
    } catch (e) {
      errors.push(String(e.message || e));
    }
  }
  const personal = personalSkills();
  const kits = [];
  const ids = new Set();
  const grouped = new Set();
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
    configured.forEach((s) => grouped.add(s));
    ids.add(raw.id);
    kits.push({
      id: raw.id,
      kind: 'kit',
      name: raw.name ?? raw.id,
      icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon : '🧩',
      description: raw.description ?? '',
      skills: installed,
      missingSkills,
      detect: raw.detect && typeof raw.detect === 'object' ? raw.detect : {},
    });
  }
  // Surface any personal Skill not in a Kit as an individual toggle (default ON, zero surprise).
  for (const skill of personal) {
    if (grouped.has(skill)) continue;
    const meta = readSkillMeta(skill);
    kits.push({
      id: `skill:${skill}`,
      kind: 'skill',
      name: meta.name,
      icon: '📄',
      description: meta.description,
      skills: [skill],
      missingSkills: [],
      detect: {always: true},
    });
  }
  return {kits, pluginRules, errors, hasKitsFile, personal};
}

/** Installed user/Marketplace Plugins under ~/.gemini/config/plugins/ with global enabled state. */
export function listInstalledPlugins({withLogos = false, logoBudget = {used: 0}, pluginRules = {}} = {}) {
  const cfg = readJson(path.join(CONFIG_ROOT, 'config.json'));
  const states = cfg.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : cfg;
  const out = [];
  for (const d of listDir(PLUGINS_ROOT)) {
    if (!d.isDirectory() && !d.isSymbolicLink()) continue;
    const meta = readJson(path.join(PLUGINS_ROOT, d.name, 'plugin.json'));
    if (!Object.keys(meta).length) continue;
    const st = states[d.name];
    let enabled = true;
    if (st && typeof st === 'object' && typeof st.enabled === 'boolean') enabled = st.enabled;
    else if (meta.disabled === true) enabled = false;
    let logo = null;
    if (withLogos) {
      logo = pluginLogo(d.name)?.src || null;
      if (logo && logo.startsWith('data:')) {
        if (logoBudget.used + logo.length <= MAX_TOTAL_LOGO_BYTES) logoBudget.used += logo.length;
        else logo = null;
      }
    }
    out.push({
      id: d.name,
      name: meta.displayName || meta.name || d.name,
      description: meta.description || '',
      logo,
      enabled,
      locked: d.name === SELF_PLUGIN_ID,
      hasRule: Boolean(pluginRules[d.name]),
    });
  }
  return out.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

function globToRegex(glob, ci = IS_WIN) {
  const esc = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, ci ? 'i' : '');
}

/** Match a 1-, 2-, or 3-segment relative glob inside a Project, skipping nested .git repos & build dirs. */
function matchFileGlob(sig, pattern) {
  const parts = String(pattern || '').split('/').filter(Boolean);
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
  if (d.always) return {on: true, signals: ['always'], looksFor, withKits: []};
  const signals = [];

  for (const pattern of d.files || []) {
    if (typeof pattern !== 'string' || !pattern.trim()) continue;
    looksFor.push(pattern);
    const hit = matchFileGlob(sig, pattern);
    if (hit) signals.push(hit);
  }
  for (const dep of d.dependencies || []) {
    if (typeof dep !== 'string' || !dep.trim()) continue;
    looksFor.push(dep);
    const re = globToRegex(dep, true);
    const hit = [...sig.deps].find((n) => re.test(n));
    if (hit) signals.push(hit);
  }
  const not = (d.notKeywords || []).map(fold).filter(Boolean);
  const scrub = (t) => not.reduce((acc, w) => acc.split(w).join(' '), fold(t));
  const baseName = scrub(path.basename(sig.root));
  const projectPath = scrub(sig.root);
  const topText = scrub(sig.topNames.join(' '));
  for (const kw of d.nameKeywords || []) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`folder: ${kw}`);
    if (baseName.includes(fkw)) signals.push(`folder: ${kw}`);
  }
  for (const kw of d.pathKeywords || []) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`path: ${kw}`);
    if (projectPath.includes(fkw)) signals.push(`path: ${kw}`);
  }
  for (const kw of d.topLevelKeywords || []) {
    const fkw = fold(kw);
    if (!fkw) continue;
    looksFor.push(`file name: ${kw}`);
    if (topText.includes(fkw)) signals.push(`file name: ${kw}`);
  }
  const withKits = unique((d.withKits || []).filter((other) => typeof other === 'string' && other.trim()));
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

/** Pin a Kit, solo Skill, or Plugin (`plugin:<id>`) on/off for one Project, or null to return to auto/default. */
export function setOverride(projectPath, itemId, value) {
  const data = loadOverrides();
  const key = pathKey(projectPath);
  const entry = {...(data[key] || {})};
  if (value === null || value === undefined) delete entry[itemId];
  else entry[itemId] = Boolean(value);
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
  return {projects: parseMap(raw.projects), projectPlugins: parseMap(raw.projectPlugins)};
}

function saveManagedState(state) {
  const hasSkills = Object.keys(state.projects).length > 0;
  const hasPlugins = Object.keys(state.projectPlugins).length > 0;
  if (!hasSkills && !hasPlugins) {
    if (isFile(STATE_JSON)) {
      try { fs.unlinkSync(STATE_JSON); } catch { /* ignore */ }
    }
    return;
  }
  const payload = {projects: state.projects};
  if (hasPlugins) payload.projectPlugins = state.projectPlugins;
  const text = JSON.stringify(payload, null, 2) + '\n';
  if (text !== readText(STATE_JSON)) atomicWrite(STATE_JSON, text);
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
    const auto = pure.on[kit.id];
    const user = kit.id in pins ? pins[kit.id] : null;
    const on = !empty && eff.on[kit.id];
    const skills = on ? [...kit.skills] : [];
    out[kit.id] = {
      skills,
      auto,
      user,
      on,
      empty,
      signals: eff.signals[kit.id],
      looksFor: base[kit.id].looksFor,
    };
  }
  return out;
}

/** Compute per-Project effective state for every installed Antigravity Plugin. */
export function effectivePlugins(root, plugins, pluginRules = {}, overrides = loadOverrides(), effKits = {}, sig = scanSignals(root)) {
  const pins = overrides[pathKey(root)] || {};
  const out = {};
  for (const p of plugins) {
    if (!p.enabled) {
      out[p.id] = {on: false, auto: false, user: null, locked: p.locked, globallyEnabled: false, hasRule: Boolean(pluginRules[p.id]), signals: [], looksFor: []};
      continue;
    }
    if (p.locked) {
      out[p.id] = {on: true, auto: true, user: null, locked: true, globallyEnabled: true, hasRule: false, signals: ['always'], looksFor: []};
      continue;
    }
    const rule = pluginRules[p.id];
    const hasRule = Boolean(rule);
    const pinKey = `plugin:${p.id}`;
    const user = pinKey in pins ? pins[pinKey] : null;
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

function projectRuleFiles(root) {
  const rules = [];
  for (const f of ROOT_RULE_FILES) {
    const p = path.join(root, f);
    if (isFile(p)) rules.push({file: f, path: p, size: fs.statSync(p).size});
  }
  const rulesDir = path.join(root, '.agents', 'rules');
  for (const d of listDir(rulesDir).filter((x) => x.name.endsWith('.md')).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(rulesDir, d.name);
    if (isFile(p)) rules.push({file: `.agents/rules/${d.name}`, path: p, size: fs.statSync(p).size});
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
        if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep)) {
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

/** Validate and save ~/.gemini/config/skill-router/kits.json atomically. */
export function saveKitsFile(rawContent) {
  const text = String(rawContent ?? '');
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`Invalid JSON: ${e?.message || e}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('kits.json must be a JSON object.');
  }
  if (parsed.kits !== undefined && !Array.isArray(parsed.kits)) {
    throw new Error('"kits" must be an array.');
  }
  if (parsed.plugins !== undefined && !Array.isArray(parsed.plugins)) {
    throw new Error('"plugins" must be an array.');
  }
  const normalized = text.endsWith('\n') ? text : text + '\n';
  atomicWrite(USER_KITS_JSON, normalized);
  return {path: USER_KITS_JSON};
}

// ---------------------------------------------------------------- writers

/** Resolve the actual git directory for info/exclude (handles normal repos and git worktrees). */
function resolveGitDir(root) {
  const dotGit = path.join(root, '.git');
  if (isDir(dotGit)) return dotGit;
  if (!isFile(dotGit)) return null;
  const m = readText(dotGit).match(/^gitdir:\s*(.+)$/m);
  if (!m) return null;
  const gitDir = path.resolve(root, m[1].trim());
  if (!isDir(gitDir)) return null;
  const commonFile = path.join(gitDir, 'commondir');
  if (isFile(commonFile)) {
    const rel = readText(commonFile).trim();
    if (rel) {
      const commonDir = path.resolve(gitDir, rel);
      if (isDir(commonDir)) return commonDir;
    }
  }
  return gitDir;
}

function ensureGitExclude(root, entry, dryRun) {
  const gitDir = resolveGitDir(root);
  if (!gitDir) return false;
  const excl = path.join(gitDir, 'info', 'exclude');
  const existing = readText(excl);
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry) || lines.includes('.agents/')) return false;
  if (dryRun) return true;
  fs.mkdirSync(path.dirname(excl), {recursive: true});
  fs.appendFileSync(excl, (existing && !existing.endsWith('\n') ? '\n' : '') + `${entry}\n`);
  return true;
}

function removeGitExclude(root, entry, dryRun) {
  const gitDir = resolveGitDir(root);
  if (!gitDir) return false;
  const excl = path.join(gitDir, 'info', 'exclude');
  if (!isFile(excl)) return false;
  const existing = readText(excl);
  const lines = existing.split(/\r?\n/);
  const filtered = lines.filter((l) => l.trim() !== entry);
  if (filtered.length === lines.length) return false;
  if (!dryRun) atomicWrite(excl, filtered.join('\n'));
  return true;
}

function syncManifest(root, filename, needed, managedItems, stateMap, dryRun) {
  const key = pathKey(root);
  const agentsDir = path.join(root, '.agents');
  const file = path.join(agentsDir, filename);
  const gitEntry = `.agents/${filename}`;
  const raw = readText(file);
  const cfg = readJson(file);
  const prevManaged = new Set(stateMap[key] || []);
  const owned = new Set([...managedItems, ...prevManaged]);
  const customEntries = (cfg.entries || []).filter((e) => e && typeof e === 'object');
  const customExcludes = (cfg.exclude || []).filter((s) => typeof s === 'string' && !owned.has(s));
  const need = new Set(needed);
  const managedExcludes = [...managedItems].filter((s) => !need.has(s)).sort();
  const excludes = unique([...managedExcludes, ...customExcludes]);

  if (!dryRun) {
    if (managedExcludes.length) stateMap[key] = managedExcludes;
    else delete stateMap[key];
  }

  if (!customEntries.length && !cfg.inherits && !excludes.length) {
    if (isFile(file)) {
      if (!dryRun) {
        fs.unlinkSync(file);
        try { fs.rmdirSync(agentsDir); } catch { /* not empty */ }
      }
      removeGitExclude(root, gitEntry, dryRun);
      return {status: 'REMOVED', items: [...need]};
    }
    return {status: 'CLEAN_NONE', items: [...need]};
  }
  const next = {};
  if (cfg.inherits) next.inherits = cfg.inherits;
  if (customEntries.length) next.entries = customEntries;
  if (excludes.length) next.exclude = excludes;
  const text = JSON.stringify(next, null, 2) + '\n';
  const changed = text !== raw;
  if (changed && !dryRun) atomicWrite(file, text);
  const gitChanged = ensureGitExclude(root, gitEntry, dryRun);
  return {status: changed ? 'UPDATED' : gitChanged ? 'GIT_EXCL_ONLY' : 'UNCHANGED', items: [...need]};
}

function mergeStatus(a, b) {
  const rank = {UPDATED: 4, REMOVED: 3, GIT_EXCL_ONLY: 2, UNCHANGED: 1, CLEAN_NONE: 0};
  return (rank[a] ?? 0) >= (rank[b] ?? 0) ? a : b;
}

function syncProject(root, neededSkills, managedSkills, neededPlugins, managedPlugins, state, dryRun, {respectIgnore = true} = {}) {
  const home = path.resolve(os.homedir());
  if (!isDir(root) || pathKey(root) === pathKey(home) || path.parse(root).root === root) {
    return {path: root, status: 'SKIP_INVALID', skills: [], excludedPlugins: []};
  }
  if (respectIgnore && isIgnored(root)) return {path: root, status: 'SKIP_IGNORED', skills: [], excludedPlugins: []};
  const sRes = syncManifest(root, 'skills.json', neededSkills, managedSkills, state.projects, dryRun);
  const pRes = syncManifest(root, 'plugins.json', neededPlugins, managedPlugins, state.projectPlugins, dryRun);
  const excludedPlugins = [...managedPlugins].filter((id) => !new Set(neededPlugins).has(id)).sort();
  return {path: root, status: mergeStatus(sRes.status, pRes.status), skills: sRes.items, excludedPlugins};
}

/**
 * Sync the requested Project directories (writes only <project>/.agents/skills.json
 * and, when any globally-enabled Plugin is hidden, <project>/.agents/plugins.json).
 * Never modifies global ~/.gemini/config/skills.json or config.json.
 */
export function runSync(targetPaths, {dryRun = false} = {}) {
  const {kits, pluginRules} = loadKits();
  const plugins = listInstalledPlugins({pluginRules});
  const overrides = loadOverrides();
  const state = loadManagedState();
  const managedSkills = new Set(kits.flatMap((k) => k.skills));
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
    projects.push(syncProject(abs, neededSkills, managedSkills, neededPlugins, managedPlugins, state, dryRun));
  }
  if (!dryRun) saveManagedState(state);
  return {projects};
}

/**
 * Cleanly revert Skill Router's managed excludes (both skills.json and plugins.json)
 * so Antigravity returns to its exact default behavior. Preserves custom entries/inherits/excludes.
 */
export function runReset(targetPaths, {dryRun = false, clearOverrides: shouldClear = false} = {}) {
  const {kits, pluginRules} = loadKits();
  const plugins = listInstalledPlugins({pluginRules});
  const state = loadManagedState();
  const managedSkills = new Set(kits.flatMap((k) => k.skills));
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
    const res = syncProject(abs, allSkills, managedSkills, allPlugins, managedPlugins, state, dryRun, {respectIgnore: false});
    if (res.status === 'REMOVED' || res.status === 'CLEAN_NONE') {
      removeGitExclude(abs, '.agents/skills.json', dryRun);
      removeGitExclude(abs, '.agents/plugins.json', dryRun);
    }
    projects.push(res);
  }
  if (!dryRun) {
    saveManagedState(state);
    if (shouldClear) clearOverrides(targetPaths);
  }
  return {projects};
}

/** Pause (reset excludes + write ignore marker) or resume (remove marker + sync) a Project. */
export function setProjectIgnored(projectPath, ignored) {
  const abs = path.resolve(projectPath);
  if (!isDir(abs)) throw new Error(`Project directory not found: ${projectPath}`);
  const agentsDir = path.join(abs, '.agents');
  const marker = path.join(agentsDir, '.skills-router-ignore');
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

/** Read-only snapshot for the panel. Messages are codes; the UI localises them. */
export function buildReport() {
  const {kits, pluginRules, errors, hasKitsFile, personal} = loadKits();
  const overrides = loadOverrides();
  const registered = discoverProjects({includeMissing: true});
  const totalPersonalSkills = personal.size;
  const logoBudget = {used: 0};
  const plugins = listInstalledPlugins({withLogos: true, logoBudget, pluginRules});
  const projects = [];

  for (const reg of registered) {
    const item = {
      id: reg.id,
      name: reg.name,
      path: reg.path,
      logo: null,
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
    const logo = projectLogo(reg.path);
    if (logo && logoBudget.used + logo.length <= MAX_TOTAL_LOGO_BYTES) {
      item.logo = logo;
      logoBudget.used += logo.length;
    }
    item.ignored = isIgnored(reg.path);
    if (item.ignored) {
      item.activeSkillCount = totalPersonalSkills;
      for (const p of plugins) {
        item.plugins[p.id] = {on: p.enabled, auto: p.enabled, user: null, locked: p.locked, globallyEnabled: p.enabled, hasRule: false, signals: [], looksFor: []};
      }
    } else {
      const sig = scanSignals(reg.path);
      item.found = sig.found;
      item.kits = effectiveKits(reg.path, kits, overrides, sig);
      item.plugins = effectivePlugins(reg.path, plugins, pluginRules, overrides, item.kits, sig);
      item.activeSkillCount = unique(Object.values(item.kits).flatMap((v) => v.skills)).length;
    }
    item.rules = projectRuleFiles(reg.path);
    projects.push(item);
  }

  const outside = {};
  for (const kit of kits) {
    const on = kit.skills.length > 0;
    outside[kit.id] = {on, why: on ? 'personal' : 'missing'};
  }

  const notices = [];
  if (errors.length) notices.push({code: 'kits_file_error', path: USER_KITS_JSON, error: errors[0]});
  const missingSkills = unique(kits.flatMap((k) => k.missingSkills || []));
  if (missingSkills.length) notices.push({code: 'kits_missing_skills', skills: missingSkills, path: USER_KITS_JSON});
  const missing = projects.filter((p) => p.missing).map((p) => p.name);
  if (missing.length) notices.push({code: 'projects_missing', names: missing});

  return {
    version: VERSION,
    hasKitsFile,
    totalPersonalSkills,
    kits: kits.map((k) => ({
      id: k.id,
      kind: k.kind,
      name: k.name,
      icon: k.icon,
      description: k.description,
      skills: k.skills,
      missingSkills: k.missingSkills || [],
    })),
    projects,
    outside,
    plugins,
    notices,
    paths: {overrides: OVERRIDES_JSON, kits: USER_KITS_JSON, personalSkills: PERSONAL_SKILLS_ROOT},
  };
}

export function isRegistered(projectPath) {
  const key = pathKey(projectPath);
  return discoverProjects({includeMissing: true}).some((p) => pathKey(p.path) === key);
}
