// Skill Router core: detect each Antigravity Project's stack, merge with the
// user's manual choices, and write skills.json files so every Project loads only
// the Skills it needs. Zero dependencies; Node >= 18; Linux, macOS and Windows.
//
// How routing works (matches Antigravity's customization loader):
// - A Project's .agents/skills.json cannot point outside the Project, so plugin
//   Skill pools are declared once in the user's global ~/.gemini/config/skills.json
//   (include_only = union of what any Project needs).
// - Each Project's .agents/skills.json then uses top-level "exclude" to hide the
//   managed Skills it does not need. Personal Skills in ~/.gemini/config/skills
//   load globally and are hidden the same way.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BUILTIN_KITS} from './builtin-kits.mjs';

export const VERSION = '0.1.0';
const IS_WIN = process.platform === 'win32';

export const CONFIG_ROOT = process.env.GEMINI_HOME
  ? path.join(process.env.GEMINI_HOME, 'config')
  : path.join(os.homedir(), '.gemini', 'config');
export const PLUGINS_ROOT = path.join(CONFIG_ROOT, 'plugins');
export const PROJECTS_DIR = path.join(CONFIG_ROOT, 'projects');
export const GLOBAL_SKILLS_JSON = path.join(CONFIG_ROOT, 'skills.json');
export const PERSONAL_SKILLS_ROOT = path.join(CONFIG_ROOT, 'skills');
export const STATE_DIR = path.join(CONFIG_ROOT, 'skill-router');
export const OVERRIDES_JSON = path.join(STATE_DIR, 'overrides.json');
export const USER_KITS_JSON = path.join(STATE_DIR, 'kits.json');

const FRONTEND_SUBDIRS = ['frontend', 'web', 'client', 'app', 'ui'];
const BACKEND_SUBDIRS = ['functions', 'worker', 'workers', 'api'];
const WEB_CONFIG_FILES = [
  'vite.config.ts', 'vite.config.js', 'vite.config.mjs',
  'next.config.ts', 'next.config.js', 'next.config.mjs',
  'astro.config.mjs', 'astro.config.ts', 'svelte.config.js',
  'nuxt.config.ts', 'nuxt.config.js',
];
const UI_DEPS = ['react', 'vue', 'svelte', 'next', 'astro', 'nuxt', 'solid-js', 'tailwindcss', '@tailwindcss/vite'];
const TOP_LIMIT = 300;

// ---------------------------------------------------------------- fs helpers

export function readJson(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(raw);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const listDir = (p, limit = Infinity) => {
  try {
    const out = [];
    for (const d of fs.readdirSync(p, {withFileTypes: true})) {
      out.push(d);
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
};

/** Write through a temp file + rename so readers never see half-written JSON. */
export function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp-${process.pid}`);
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

const unique = (arr) => [...new Set(arr)];
const pathKey = (p) => {
  const r = path.resolve(p);
  return IS_WIN ? r.toLowerCase() : r;
};

/** Lowercase and strip diacritics (Vietnamese and other Latin scripts). */
export function fold(text) {
  return String(text).replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** Find an executable on PATH or in local node_modules/.bin (honours PATHEXT on Windows). */
export function which(cmd, extraDirs = []) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  const dirs = [
    ...extraDirs.map((d) => path.join(d, 'node_modules', '.bin')),
    ...(process.env.PATH || '').split(path.delimiter),
  ];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, cmd + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

const LOGO_MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};
const MAX_LOGO_BYTES = 65536;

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
    const resolved = path.resolve(base, ref);
    if (resolved !== base && !resolved.startsWith(base + path.sep)) continue;
    if (!isFile(resolved)) continue;
    const mime = LOGO_MIME[path.extname(resolved).toLowerCase()];
    if (!mime) continue;
    try {
      const st = fs.statSync(resolved);
      if (st.size === 0 || st.size > MAX_LOGO_BYTES) continue;
      return {src: `data:${mime};base64,${fs.readFileSync(resolved).toString('base64')}`, origin: null};
    } catch {
      continue;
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

function collectDeps(root) {
  const deps = new Set();
  for (const dir of [root, ...subdirs(root, [...FRONTEND_SUBDIRS, ...BACKEND_SUBDIRS])]) {
    const pkg = readJson(path.join(dir, 'package.json'));
    for (const sec of ['dependencies', 'devDependencies', 'peerDependencies']) {
      if (pkg[sec] && typeof pkg[sec] === 'object') Object.keys(pkg[sec]).forEach((k) => deps.add(k));
    }
  }
  return deps;
}

/** Collect stack signals once per Project; shared by every Kit detector. */
export function scanSignals(root) {
  const deps = collectDeps(root);
  const frontDirs = [root, ...subdirs(root, FRONTEND_SUBDIRS)];
  const backDirs = [root, ...subdirs(root, BACKEND_SUBDIRS)];
  const wranglerTexts = [];
  for (const d of backDirs) {
    for (const f of ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json']) {
      if (isFile(path.join(d, f))) wranglerTexts.push(readText(path.join(d, f)));
    }
  }
  const webCfg = unique(frontDirs.flatMap((d) => WEB_CONFIG_FILES.filter((f) => isFile(path.join(d, f)))));
  const ui = UI_DEPS.filter((d) => deps.has(d));
  const fbFiles = ['firebase.json', '.firebaserc', 'firestore.rules'].filter((f) => isFile(path.join(root, f)));
  const hasIndex = frontDirs.some((d) => isFile(path.join(d, 'index.html')));
  let extManifest = false;
  for (const d of [root, ...subdirs(root, ['public', 'extension', 'src'])]) {
    if ('manifest_version' in readJson(path.join(d, 'manifest.json'))) { extManifest = true; break; }
  }
  const top = listDir(root, TOP_LIMIT);
  const found = [];
  if (wranglerTexts.length) found.push('wrangler.toml');
  found.push(...fbFiles, ...webCfg, ...ui.slice(0, 3));
  if (hasIndex) found.push('index.html');
  return {
    root, deps, frontDirs,
    hasWrangler: wranglerTexts.length > 0,
    wranglerText: wranglerTexts.join('\n').toLowerCase(),
    fbCfg: readJson(path.join(root, 'firebase.json')),
    fbFiles, webCfg, ui, hasIndex, extManifest,
    topNames: top.map((d) => d.name),
    topDirs: top.filter((d) => d.isDirectory()).map((d) => d.name),
    found: unique(found),
  };
}

// ---------------------------------------------------------------- kits

/** Skills available in a plugin's skills/ folder (directory names). */
export function poolSkills(pluginDir) {
  const base = path.join(PLUGINS_ROOT, pluginDir, 'skills');
  return new Set(listDir(base).filter((d) => isFile(path.join(base, d.name, 'SKILL.md'))).map((d) => d.name));
}

export function personalSkills() {
  return new Set(listDir(PERSONAL_SKILLS_ROOT).filter((d) => isFile(path.join(PERSONAL_SKILLS_ROOT, d.name, 'SKILL.md'))).map((d) => d.name));
}

/** Built-in plugin Kits plus the user's own Kits from kits.json. */
export function loadKits() {
  const errors = [];
  let user = [];
  if (isFile(USER_KITS_JSON)) {
    try {
      const data = JSON.parse(fs.readFileSync(USER_KITS_JSON, 'utf8').replace(/^\uFEFF/, ''));
      user = Array.isArray(data.kits) ? data.kits : [];
    } catch (e) {
      errors.push(String(e.message || e));
    }
  }
  const kits = BUILTIN_KITS.map((k) => ({...k, builtin: true}));
  const ids = new Set(kits.map((k) => k.id));
  for (const raw of user) {
    if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(raw.id)) continue;
    const kit = {
      id: raw.id,
      name: raw.name ?? raw.id,
      icon: typeof raw.icon === 'string' ? raw.icon : '🧩',
      description: raw.description ?? '',
      plugin: typeof raw.plugin === 'string' ? raw.plugin : undefined,
      skills: Array.isArray(raw.skills) ? raw.skills.filter((s) => typeof s === 'string') : [],
      defaultOn: Array.isArray(raw.defaultOn) ? raw.defaultOn : undefined,
      detect: raw.detect && typeof raw.detect === 'object' ? raw.detect : {},
      builtin: false,
    };
    if (ids.has(kit.id)) {
      // A user Kit with a built-in id customises that Kit's name/icon/description only.
      const i = kits.findIndex((k) => k.id === kit.id);
      kits[i] = {...kits[i], name: raw.name ?? kits[i].name, icon: raw.icon ?? kits[i].icon,
        description: raw.description ?? kits[i].description};
      continue;
    }
    ids.add(kit.id);
    kits.push(kit);
  }
  return {kits, errors};
}

function globToRegex(glob) {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, IS_WIN ? 'i' : '');
}

/** Evaluate a user Kit's declarative `detect` rules. Returns {on, signals, looksFor}. */
function detectGeneric(kit, sig, decided) {
  const d = kit.detect || {};
  const looksFor = [];
  if (d.always) return {on: true, signals: ['always'], looksFor};
  const signals = [];

  for (const pattern of d.files || []) {
    looksFor.push(pattern);
    const parts = String(pattern).split('/');
    if (parts.length === 1) {
      const re = globToRegex(parts[0]);
      const hit = sig.topNames.find((n) => re.test(n));
      if (hit) signals.push(hit);
    } else if (parts.length === 2) {
      const reDir = globToRegex(parts[0]);
      const reFile = globToRegex(parts[1]);
      for (const dir of sig.topDirs.filter((n) => reDir.test(n) && !isNestedRepo(path.join(sig.root, n)))) {
        const hit = listDir(path.join(sig.root, dir), TOP_LIMIT).find((e) => reFile.test(e.name));
        if (hit) { signals.push(`${dir}/${hit.name}`); break; }
      }
    }
  }
  for (const dep of d.dependencies || []) {
    looksFor.push(dep);
    const re = globToRegex(dep);
    const hit = [...sig.deps].find((n) => re.test(n));
    if (hit) signals.push(hit);
  }
  const not = (d.notKeywords || []).map(fold).filter(Boolean);
  const scrub = (t) => not.reduce((acc, w) => acc.split(w).join(' '), fold(t));
  const projectPath = scrub(sig.root);
  const topText = scrub(sig.topNames.join(' '));
  for (const kw of d.nameKeywords || []) {
    looksFor.push(`folder: ${kw}`);
    if (scrub(path.basename(sig.root)).includes(fold(kw))) signals.push(`folder: ${kw}`);
  }
  for (const kw of d.pathKeywords || []) {
    looksFor.push(`path: ${kw}`);
    if (projectPath.includes(fold(kw))) signals.push(`path: ${kw}`);
  }
  for (const kw of d.topLevelKeywords || []) {
    looksFor.push(`file name: ${kw}`);
    if (topText.includes(fold(kw))) signals.push(`file name: ${kw}`);
  }
  for (const other of d.withKits || []) {
    looksFor.push(`kit: ${other}`);
    if (decided[other]?.length) signals.push(`kit: ${other}`);
  }
  return {on: signals.length > 0, signals: unique(signals), looksFor: unique(looksFor)};
}

/** Auto-detect every Kit for one Project. Returns {kitId: {skills, signals, looksFor}}. */
export function detectKits(root, kits, sig = scanSignals(root)) {
  const out = {};
  const decided = {};
  // Built-ins first, then user Kits in file order so `withKits` can reference earlier ones.
  for (const kit of kits) {
    let res;
    if (kit.builtin && kit.pick) {
      const avail = poolSkills(kit.plugin);
      const r = kit.pick(sig, avail);
      res = {skills: r.skills.filter((s) => avail.has(s)), signals: r.signals, looksFor: kit.looksFor || []};
    } else {
      const g = detectGeneric(kit, sig, decided);
      const avail = kit.plugin ? poolSkills(kit.plugin) : null;
      const skills = g.on ? kit.skills.filter((s) => (avail ? avail.has(s) : true)) : [];
      res = {skills, signals: g.signals, looksFor: g.looksFor};
    }
    decided[kit.id] = res.skills;
    out[kit.id] = res;
  }
  return out;
}

// ---------------------------------------------------------------- overrides

export function loadOverrides() {
  const data = readJson(OVERRIDES_JSON);
  const out = {};
  for (const [k, v] of Object.entries(data.projects || {})) {
    if (!v || typeof v !== 'object') continue;
    const pins = {};
    for (const [id, val] of Object.entries(v)) if (typeof val === 'boolean') pins[id] = val;
    if (Object.keys(pins).length) out[k] = pins;
  }
  return out;
}

/** Pin a Kit ON/OFF for one Project, or clear the pin with value === null. */
export function setOverride(root, kitId, value) {
  const all = loadOverrides();
  const key = pathKey(root);
  const pins = all[key] || {};
  if (value === null) delete pins[kitId];
  else pins[kitId] = Boolean(value);
  if (Object.keys(pins).length) all[key] = pins;
  else delete all[key];
  const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
  const raw = JSON.stringify({projects: sorted}, null, 2) + '\n';
  if (readText(OVERRIDES_JSON) !== raw) atomicWrite(OVERRIDES_JSON, raw);
}

/** Merge auto detection with the user's pins. */
export function effectiveKits(root, kits, overrides = loadOverrides(), sig) {
  const detected = detectKits(root, kits, sig);
  const pins = overrides[pathKey(root)] || {};
  const out = {};
  for (const kit of kits) {
    const d = detected[kit.id];
    const auto = d.skills.length > 0;
    const user = kit.id in pins ? pins[kit.id] : null;
    let skills = d.skills;
    if (user === true && !auto) {
      const base = kit.defaultOn || kit.skills || [];
      // Personal Skills are listed even when their drive is unmounted, so the
      // Project's exclude list stays correct once it comes back.
      skills = kit.plugin ? base.filter((s) => poolSkills(kit.plugin).has(s)) : [...base];
    } else if (user === false) {
      skills = [];
    }
    out[kit.id] = {skills, auto, user, on: skills.length > 0, signals: d.signals, looksFor: d.looksFor};
  }
  return out;
}

// ---------------------------------------------------------------- projects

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

const isIgnored = (root) => fs.existsSync(path.join(root, '.agents', '.skills-router-ignore'));

// ---------------------------------------------------------------- writers

const managedPoolPath = (pluginDir) => `plugins/${pluginDir}/skills`;

function isManagedEntry(entry, pluginDirs) {
  if (!entry || typeof entry.path !== 'string') return false;
  let p = entry.path.startsWith('~') ? path.join(os.homedir(), entry.path.slice(1)) : entry.path;
  if (!path.isAbsolute(p)) p = path.join(CONFIG_ROOT, p);
  const key = pathKey(p);
  return pluginDirs.some((d) => pathKey(path.join(PLUGINS_ROOT, d, 'skills')) === key);
}

function previousPoolPicks(pluginDirs) {
  const out = {};
  for (const e of readJson(GLOBAL_SKILLS_JSON).entries || []) {
    if (!isManagedEntry(e, pluginDirs)) continue;
    const dir = pluginDirs.find((d) => isManagedEntry({path: e.path}, [d]));
    if (dir) out[dir] = (e.include_only || []).filter((s) => typeof s === 'string');
  }
  return out;
}

function syncGlobal(poolUnion, pluginDirs, dryRun) {
  const raw = readText(GLOBAL_SKILLS_JSON);
  const cfg = readJson(GLOBAL_SKILLS_JSON);
  const custom = (cfg.entries || []).filter((e) => e && typeof e === 'object' && !isManagedEntry(e, pluginDirs));
  const managed = [];
  const flat = [];
  for (const dir of pluginDirs) {
    const picks = poolUnion[dir] || [];
    if (picks.length) {
      managed.push({path: managedPoolPath(dir), include_only: picks});
      flat.push(...picks);
    }
  }
  const entries = [...managed, ...custom];
  if (!entries.length && !cfg.inherits && !cfg.exclude) {
    if (isFile(GLOBAL_SKILLS_JSON)) {
      if (!dryRun) fs.unlinkSync(GLOBAL_SKILLS_JSON);
      return {status: 'REMOVED', skills: []};
    }
    return {status: 'CLEAN_NONE', skills: []};
  }
  const next = {};
  if (cfg.inherits) next.inherits = cfg.inherits;
  if (entries.length) next.entries = entries;
  if (cfg.exclude) next.exclude = cfg.exclude;
  const text = JSON.stringify(next, null, 2) + '\n';
  const changed = text !== raw;
  if (changed && !dryRun) atomicWrite(GLOBAL_SKILLS_JSON, text);
  return {status: changed ? 'UPDATED' : 'UNCHANGED', skills: flat};
}

function ensureGitExclude(root, dryRun) {
  const gitDir = path.join(root, '.git');
  if (!isDir(gitDir)) return false;
  const excl = path.join(gitDir, 'info', 'exclude');
  const existing = readText(excl);
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes('.agents/skills.json') || lines.includes('.agents/')) return false;
  if (dryRun) return true;
  fs.mkdirSync(path.dirname(excl), {recursive: true});
  fs.appendFileSync(excl, (existing && !existing.endsWith('\n') ? '\n' : '') + '.agents/skills.json\n');
  return true;
}

function syncProject(root, needed, globalManaged, knownManaged, personalManaged, dryRun) {
  const home = path.resolve(os.homedir());
  if (!isDir(root) || pathKey(root) === pathKey(home) || path.parse(root).root === root) {
    return {path: root, status: 'SKIP_INVALID', skills: []};
  }
  if (isIgnored(root)) return {path: root, status: 'SKIP_IGNORED', skills: []};
  const agentsDir = path.join(root, '.agents');
  const file = path.join(agentsDir, 'skills.json');
  const raw = readText(file);
  const cfg = readJson(file);
  const customEntries = (cfg.entries || []).filter((e) => e && typeof e === 'object');
  const customExcludes = (cfg.exclude || []).filter((s) => typeof s === 'string' && !knownManaged.has(s));
  const need = new Set(needed);
  const managedExcludes = [...globalManaged, ...personalManaged].filter((s) => !need.has(s));
  const excludes = unique([...managedExcludes, ...customExcludes]);

  if (!customEntries.length && !cfg.inherits && !excludes.length) {
    if (isFile(file)) {
      if (!dryRun) {
        fs.unlinkSync(file);
        try { fs.rmdirSync(agentsDir); } catch { /* not empty */ }
      }
      return {path: root, status: 'REMOVED', skills: [...need]};
    }
    return {path: root, status: 'CLEAN_NONE', skills: [...need]};
  }
  const next = {};
  if (cfg.inherits) next.inherits = cfg.inherits;
  if (customEntries.length) next.entries = customEntries;
  if (excludes.length) next.exclude = excludes;
  const text = JSON.stringify(next, null, 2) + '\n';
  const changed = text !== raw;
  if (changed && !dryRun) atomicWrite(file, text);
  const gitChanged = ensureGitExclude(root, dryRun);
  return {path: root, status: changed ? 'UPDATED' : gitChanged ? 'GIT_EXCL_ONLY' : 'UNCHANGED', skills: [...need]};
}

/**
 * Recompute the global pool union and rewrite skills.json for `targets`.
 * - If the global union changes, every reachable Project is rewritten too, so no
 *   other Project silently starts loading a newly added Skill.
 * - If a registered Project is unreachable (unmounted drive), Skills already in
 *   the global union are kept so that Project does not lose them.
 */
export function runSync(targets, {dryRun = false} = {}) {
  const {kits} = loadKits();
  const pluginDirs = unique(kits.filter((k) => k.plugin).map((k) => k.plugin));
  const all = discoverProjects({includeMissing: true});
  const reachable = all.filter((p) => !p.missing).map((p) => p.path);
  const anyMissing = all.some((p) => p.missing);
  targets = targets.map((t) => path.resolve(t));

  const roots = new Map();
  for (const p of [...reachable, ...targets]) if (isDir(p)) roots.set(pathKey(p), path.resolve(p));

  const overrides = loadOverrides();
  const neededBy = new Map();
  const poolUnion = Object.fromEntries(pluginDirs.map((d) => [d, []]));
  for (const [key, root] of roots) {
    if (isIgnored(root)) { neededBy.set(key, []); continue; }
    const eff = effectiveKits(root, kits, overrides);
    neededBy.set(key, Object.values(eff).flatMap((e) => e.skills));
    for (const kit of kits) {
      if (!kit.plugin) continue;
      for (const s of eff[kit.id].skills) if (!poolUnion[kit.plugin].includes(s)) poolUnion[kit.plugin].push(s);
    }
  }
  if (anyMissing) {
    for (const [dir, picks] of Object.entries(previousPoolPicks(pluginDirs))) {
      for (const s of picks) if (poolUnion[dir] && !poolUnion[dir].includes(s)) poolUnion[dir].push(s);
    }
  }

  const global = syncGlobal(poolUnion, pluginDirs, dryRun);
  // Every personal Kit Skill name, installed or not: a Skill on an unmounted drive
  // must still be excluded so it stays hidden when the drive comes back.
  const personalManaged = unique(kits.filter((k) => !k.plugin).flatMap((k) => k.skills));
  const knownManaged = new Set([...pluginDirs.flatMap((d) => [...poolSkills(d)]), ...personalManaged]);

  if (global.status === 'UPDATED' || global.status === 'REMOVED') {
    const have = new Set(targets.map(pathKey));
    for (const p of reachable) if (!have.has(pathKey(p))) targets.push(p);
  }
  const projects = targets.map((t) =>
    syncProject(t, neededBy.get(pathKey(t)) || [], global.skills, knownManaged, personalManaged, dryRun));
  return {global: {path: GLOBAL_SKILLS_JSON, ...global}, projects};
}

// ---------------------------------------------------------------- report

function enabledPlugins() {
  const cfg = readJson(path.join(CONFIG_ROOT, 'config.json'));
  const states = cfg.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : cfg;
  const out = [];
  for (const d of listDir(PLUGINS_ROOT)) {
    if (!d.isDirectory() && !d.isSymbolicLink()) continue;
    const meta = readJson(path.join(PLUGINS_ROOT, d.name, 'plugin.json'));
    if (!Object.keys(meta).length) continue;
    const st = states[d.name];
    if (st && typeof st === 'object' && st.enabled === false) continue;
    if (!st && meta.disabled === true) continue;
    out.push({
      id: d.name,
      name: meta.displayName || meta.name || d.name,
      description: meta.description || '',
      logo: pluginLogo(d.name)?.src || null,
    });
  }
  return out;
}

/** Read-only snapshot for the panel. Messages are codes; the UI localises them. */
export function buildReport() {
  const {kits, errors} = loadKits();
  const overrides = loadOverrides();
  const personal = personalSkills();
  const globalUnion = new Set((readJson(GLOBAL_SKILLS_JSON).entries || []).flatMap((e) => e?.include_only || []));
  const projects = [];

  for (const reg of discoverProjects({includeMissing: true})) {
    const item = {id: reg.id, name: reg.name, path: reg.path, missing: reg.missing, ignored: false,
      kits: {}, found: [], rules: [], warnings: []};
    if (reg.missing) {
      item.warnings.push({code: 'project_missing'});
      projects.push(item);
      continue;
    }
    item.ignored = isIgnored(reg.path);
    if (!item.ignored) {
      const sig = scanSignals(reg.path);
      item.found = sig.found;
      item.kits = effectiveKits(reg.path, kits, overrides, sig);
      const binDirs = unique([reg.path, ...sig.frontDirs, ...subdirs(reg.path, BACKEND_SUBDIRS)]);
      for (const kit of kits) {
        if (kit.cli && item.kits[kit.id].on && !kit.cli.some((c) => which(c, binDirs))) {
          item.warnings.push({code: 'cli_missing', kit: kit.id, cli: kit.cli[0]});
        }
      }
    }
    for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
      const p = path.join(reg.path, f);
      if (isFile(p)) item.rules.push({file: f, path: p, size: fs.statSync(p).size});
    }
    const rulesDir = path.join(reg.path, '.agents', 'rules');
    for (const d of listDir(rulesDir).filter((x) => x.name.endsWith('.md')).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(rulesDir, d.name);
      item.rules.push({file: `.agents/rules/${d.name}`, path: p, size: fs.statSync(p).size});
    }
    projects.push(item);
  }

  const outside = {};
  for (const kit of kits) {
    if (kit.plugin) {
      const on = [...poolSkills(kit.plugin)].some((s) => globalUnion.has(s));
      outside[kit.id] = {on, why: on ? 'needed' : 'unused'};
    } else {
      outside[kit.id] = {on: kit.skills.some((s) => personal.has(s)), why: 'personal'};
    }
  }

  const notices = [];
  if (errors.length) notices.push({code: 'kits_file_error', path: USER_KITS_JSON, error: errors[0]});
  const cfg = readJson(path.join(CONFIG_ROOT, 'config.json'));
  const states = cfg.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : cfg;
  for (const kit of kits) {
    if (kit.plugin && states[kit.plugin]?.enabled === true) notices.push({code: 'plugin_enabled', kit: kit.id});
    if (kit.plugin && !isDir(path.join(PLUGINS_ROOT, kit.plugin))) notices.push({code: 'plugin_not_installed', kit: kit.id});
  }
  const missing = projects.filter((p) => p.missing).map((p) => p.name);
  if (missing.length) notices.push({code: 'projects_missing', names: missing});
  const assigned = new Set(kits.filter((k) => !k.plugin).flatMap((k) => k.skills));
  const unassigned = [...personal].filter((s) => !assigned.has(s)).sort();
  if (unassigned.length) notices.push({code: 'unassigned_skills', skills: unassigned});

  return {
    version: VERSION,
    kits: kits.map((k) => ({id: k.id, name: k.name, icon: k.icon, logo: k.plugin ? pluginLogo(k.plugin)?.src || null : null,
      description: k.description, plugin: k.plugin || null, builtin: k.builtin, skills: k.plugin ? [...poolSkills(k.plugin)] : k.skills})),
    projects,
    outside,
    alwaysOn: enabledPlugins(),
    notices,
    paths: {overrides: OVERRIDES_JSON, kits: USER_KITS_JSON, globalSkills: GLOBAL_SKILLS_JSON},
  };
}

export function isRegistered(p) {
  const key = pathKey(p);
  return discoverProjects().some((x) => pathKey(x.path) === key);
}
