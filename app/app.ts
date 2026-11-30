import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import {z} from 'zod';
import {LOCALES, resolveLocale, type Dict} from './i18n';

declare const __APP_VERSION__: string | undefined;

type Text = string | Record<string, string>;
type Kit = {
  id: string; kind: 'kit' | 'skill'; name: Text; icon: string; description: Text;
  skills: string[]; missingSkills?: string[];
};
type KitState = {
  on: boolean; auto: boolean; user: boolean | null; empty?: boolean;
  signals: string[]; looksFor: string[]; skills: string[];
};
type PluginState = {
  on: boolean; auto: boolean; user: boolean | null; locked: boolean;
  globallyEnabled: boolean; hasRule: boolean; signals: string[]; looksFor: string[];
};
type Rule = {file: string; path: string; size: number};
type Msg = {code: string; [k: string]: unknown};
type PluginInfo = {
  id: string; name: string; description: string; logo?: string | null;
  enabled: boolean; locked?: boolean; hasRule?: boolean;
};
type Project = {
  id: string; name: string; path: string; logo?: string | null; ignored: boolean; missing: boolean;
  kits: Record<string, KitState>; plugins?: Record<string, PluginState>;
  activeSkillCount: number; totalSkillCount: number;
  found: string[]; rules: Rule[]; warnings: Msg[];
};
type Report = {
  version: string; hasKitsFile?: boolean; totalPersonalSkills: number;
  kits: Kit[]; projects: Project[];
  outside: Record<string, {on: boolean; why: 'personal' | 'missing'}>;
  plugins: PluginInfo[];
  notices: Msg[]; paths: {overrides: string; kits: string; personalSkills: string};
  focus?: string; note?: Msg | null;
};
type OpenedFile = {
  path: string; name: string; editable: boolean; exists: boolean;
  size: number; truncated: boolean; content: string;
};
type UpdateInfo = {
  status: 'up_to_date' | 'update_available' | 'updated' | 'blocked' | 'local_only' | 'no_upstream' | 'non_git' | 'no_git' | 'manual_update' | 'error';
  currentVersion?: string; latestVersion?: string; oldVersion?: string; newVersion?: string;
  branch?: string; behind?: number; ahead?: number; dirty?: boolean;
  commits?: string[]; repoUrl?: string | null; error?: string; canApply?: boolean; needsReload?: boolean;
};
type View = {kind: 'overview'} | {kind: 'outside'} | {kind: 'project'; path: string};

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.5.0';
const app = new App({name: 'Skill Router', version: APP_VERSION}, {});

let report: Report | null = null;
let view: View = {kind: 'overview'};
let busy = false;
let toastTimer = 0;
let undoAction: (() => void) | null = null;
let locale = resolveLocale(navigator.language);
let dict: Dict = LOCALES[locale];
let pluginsOpen = false;
let confirmRestore = false;
let projectQuery = '';
let kitQuery = '';
let modalFile: OpenedFile | null = null;
let modalError = '';
let canOpenAuxPane = false;
let updateInfo: UpdateInfo | null = null;
let updateBusy: 'check' | 'apply' | null = null;
const expandedKits = new Set<string>();

// ---------- i18n ----------

function t(key: string, params: Record<string, unknown> = {}): string {
  const s = dict[key] ?? LOCALES.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
}
function pickText(v: Text | undefined): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return v[locale] ?? v[locale.split('-')[0]] ?? v.en ?? Object.values(v)[0] ?? '';
}
const kitById = (id: string) => report?.kits.find((k) => k.id === id);
const pluginById = (id: string) => report?.plugins.find((p) => p.id === id);
const kitName = (k: Kit | undefined) => (k ? pickText(k.name) : '');
const kitDesc = (k: Kit) => pickText(k.description);
const list = (items: unknown[]) => items.map(String).join(', ');
function itemDisplayName(itemId: string): string {
  if (itemId.startsWith('plugin:')) {
    const pid = itemId.slice('plugin:'.length);
    return pluginById(pid)?.name || pid;
  }
  return kitName(kitById(itemId)) || itemId;
}
function setLocale(tag: string | undefined) {
  locale = resolveLocale(tag);
  dict = LOCALES[locale];
  document.documentElement.lang = locale;
  $('#picker-label').textContent = t('pick_project');
  $('#nav').setAttribute('aria-label', t('projects'));
}

function msgText(m: Msg): string {
  const p: Record<string, unknown> = {...m};
  if (typeof m.kit === 'string') p.kit = kitName(kitById(m.kit)) || m.kit;
  if (Array.isArray(m.names)) p.names = list(m.names);
  if (Array.isArray(m.skills)) p.skills = list(m.skills);
  const prefix = m.code === 'project_missing' ? 'w_' : 'n_';
  return t(prefix + m.code, p);
}

// ---------- helpers ----------

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]!);
const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : `${new Intl.NumberFormat(locale, {maximumFractionDigits: 1}).format(n / 1024)} KB`;
const normSearch = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

function sortedProjects(): Project[] {
  return [...(report?.projects ?? [])].sort((a, b) => a.name.localeCompare(b.name, locale));
}
function onKits(p: Project): Kit[] {
  return (report?.kits ?? []).filter((k) => p.kits[k.id]?.on);
}
function pinnedCount(p: Project): number {
  const kitPins = Object.values(p.kits).filter((k) => k.user !== null).length;
  const pluginPins = Object.values(p.plugins ?? {}).filter((pl) => pl.user !== null).length;
  return kitPins + pluginPins;
}
function projectIcon(p: Project): string {
  if (p.missing) return '⚠️';
  if (p.ignored) return '⏸️';
  const on = onKits(p);
  const specific = on.find((k) => k.kind === 'kit' && !p.kits[k.id]?.signals.includes('always'));
  return (specific ?? on.find((k) => k.kind === 'kit'))?.icon ?? '📁';
}
function signalText(s: string): string {
  const m = /^(path|folder|file name|kit): (.*)$/.exec(s);
  if (!m) return s;
  if (m[1] === 'kit') return kitName(kitById(m[2])) || m[2];
  const key = {path: 'sig_path', folder: 'sig_folder', 'file name': 'sig_file'}[m[1]]!;
  return t(key, {kw: m[2]});
}
function reasonText(s: {empty?: boolean; auto: boolean; signals: string[]; looksFor: string[]}): string {
  if (s.empty) return t('kit_empty_hint');
  if (s.auto || s.signals.length) {
    if (s.signals.includes('always')) return t('reason_always');
    if (s.signals.length) return t('reason_on', {signals: list(s.signals.slice(0, 3).map(signalText))});
  }
  return s.looksFor.length ? t('reason_off', {looks: list(s.looksFor.slice(0, 4).map(signalText))}) : t('reason_off_plain');
}

function matchesKit(k: Kit, query: string): boolean {
  if (!query) return true;
  const q = normSearch(query);
  return normSearch([kitName(k), kitDesc(k), k.id, ...k.skills, ...(k.missingSkills ?? [])].join(' ')).includes(q);
}

// ---------- rendering ----------

function renderIcon(logo: string | null | undefined, fallback: string, cls: string): string {
  if (logo) return `<img class="${cls}" src="${esc(logo)}" alt="" decoding="async" data-fallback="${esc(fallback)}">`;
  return esc(fallback);
}

function renderNav() {
  const items = sortedProjects()
    .map((p) => {
      const current = view.kind === 'project' && view.path === p.path;
      const badge = p.missing || p.ignored
        ? '<span class="nav-meta muted">⊘</span>'
        : p.warnings.length
          ? `<span class="nav-meta warn" title="${esc(t('needs_attention'))}">!</span>`
          : p.totalSkillCount
            ? `<span class="nav-meta" title="${esc(t('using_skills', {on: p.activeSkillCount, total: p.totalSkillCount}))}">${p.activeSkillCount}</span>`
            : '';
      return `<li><button class="nav" data-go="project" data-path="${esc(p.path)}"${current ? ' aria-current="page"' : ''} title="${esc(p.name)}">
        <span class="nav-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'nav-logo')}</span><span class="nav-name">${esc(p.name)}</span>${badge}</button></li>`;
    })
    .join('');
  $('#nav').innerHTML = `
    <div class="brand"><strong>Skill Router</strong><span class="muted small">${esc(t('subtitle'))}</span></div>
    <button class="nav" data-go="overview"${view.kind === 'overview' ? ' aria-current="page"' : ''}>🏠 <span class="nav-name">${esc(t('overview'))}</span></button>
    <h2 class="nav-head">${esc(t('projects'))}</h2>
    <ul class="nav-list">${items}</ul>
    <h2 class="nav-head">${esc(t('other'))}</h2>
    <button class="nav" data-go="outside"${view.kind === 'outside' ? ' aria-current="page"' : ''}>💬 <span class="nav-name">${esc(t('outside'))}</span></button>`;

  const sel = $<HTMLSelectElement>('#picker');
  sel.innerHTML =
    `<option value="overview">🏠 ${esc(t('overview'))}</option>` +
    sortedProjects().map((p) => `<option value="p:${esc(p.path)}">${projectIcon(p)} ${esc(p.name)}</option>`).join('') +
    `<option value="outside">💬 ${esc(t('outside'))}</option>`;
  sel.value = view.kind === 'project' ? `p:${view.path}` : view.kind;
}

function pluginSwitchRow(pl: PluginInfo, ps: PluginState): string {
  const itemKey = `plugin:${pl.id}`;
  const id = `sw-pl-${pl.id}`;
  const mine = ps.user !== null;
  const disabled = busy || ps.locked || !ps.globallyEnabled;

  let badge: string;
  if (ps.locked) {
    badge = `<span class="badge">${esc(t('badge_required'))}</span>`;
  } else if (!ps.globallyEnabled) {
    badge = `<span class="badge">${esc(t('badge_global_off'))}</span>`;
  } else if (mine) {
    badge = `<span class="badge mine">${esc(t('badge_manual'))}</span><button type="button" class="link" data-act="reset" data-kit="${esc(itemKey)}">${esc(t(ps.hasRule ? 'reset_auto' : 'reset_default'))}</button>`;
  } else {
    badge = `<span class="badge">${esc(t(ps.hasRule ? 'badge_auto' : 'badge_default'))}</span>`;
  }

  let reason: string;
  if (!ps.globallyEnabled) {
    reason = t('plugin_global_off_hint');
  } else if (ps.locked) {
    reason = t('reason_always');
  } else if (ps.hasRule) {
    reason = `${reasonText(ps)}${mine ? ` ${t('if_auto', {state: t(ps.auto ? 'state_on' : 'state_off')})}` : ''}`;
  } else {
    reason = t('plugin_default_reason');
  }

  return `<li class="kit ${ps.on ? 'kit-on' : 'kit-off'}">
    <span class="kit-icon" aria-hidden="true">${renderIcon(pl.logo, '🔌', 'kit-logo')}</span>
    <div class="kit-body">
      <div class="kit-title"><label for="${esc(id)}"><strong>${esc(pl.name)}</strong></label>${badge}</div>
      ${pl.description ? `<div class="kit-desc">${esc(pl.description)}</div>` : ''}
      <div class="kit-reason ${ps.on ? 'on' : ''}" id="${esc(id)}-d"><span class="dot" aria-hidden="true"></span><span>${esc(reason)}</span></div>
    </div>
    <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(itemKey)}"
      ${ps.on ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-describedby="${esc(id)}-d">
  </li>`;
}

function pluginsBlock(project: Project | null = null): string {
  const plugins = report?.plugins ?? [];
  if (project && !project.missing && !project.ignored) {
    const activeCount = plugins.filter((pl) => project.plugins?.[pl.id]?.on).length;
    const rows = plugins
      .map((pl) => {
        const ps = project.plugins?.[pl.id] ?? {
          on: pl.enabled, auto: pl.enabled, user: null, locked: Boolean(pl.locked),
          globallyEnabled: pl.enabled, hasRule: Boolean(pl.hasRule), signals: [], looksFor: [],
        };
        return pluginSwitchRow(pl, ps);
      })
      .join('');
    return `<details class="card always"${pluginsOpen ? ' open' : ''}>
      <summary><strong>${esc(t('always_on'))}</strong> <span class="badge">${esc(t('plugins_count', {on: activeCount, total: plugins.length}))}</span> <span class="muted">${esc(t('plugins_project_sub'))}</span></summary>
      <p class="muted small">${esc(t('plugins_project_hint'))}</p>
      <ul class="list always-switches">
        <li class="kit kit-on">
          <span class="kit-icon" aria-hidden="true">✨</span>
          <div class="kit-body">
            <div class="kit-title"><strong>${esc(t('builtin_tools'))}</strong><span class="badge">${esc(t('badge_required'))}</span></div>
            <div class="kit-desc">${esc(t('builtin_tools_desc'))}</div>
          </div>
          <span class="state on">${esc(t('st_on'))}</span>
        </li>
        ${rows}
      </ul>
    </details>`;
  }

  const enabledCount = plugins.filter((p) => p.enabled).length;
  const rows = plugins
    .map(
      (p) => `<li class="${p.enabled ? '' : 'plugin-off'}">
        <span class="always-head">
          ${renderIcon(p.logo, '🔌', 'always-logo')}
          <strong>${esc(p.name)}</strong>
          <span class="state ${p.enabled ? 'on' : ''}">${esc(t(p.enabled ? 'st_on' : 'st_off'))}</span>
        </span>
        <span class="muted">${esc(p.description)}</span>
      </li>`,
    )
    .join('');
  return `<details class="card always"${pluginsOpen ? ' open' : ''}>
    <summary><strong>${esc(t('always_on'))}</strong> <span class="badge">${esc(t('plugins_count', {on: enabledCount, total: plugins.length}))}</span> <span class="muted">${esc(t('always_on_sub'))}</span></summary>
    <p class="muted small">${esc(t('always_on_hint'))}</p>
    <ul class="always-list">
      <li><span class="always-head"><span class="always-emoji" aria-hidden="true">✨</span><strong>${esc(t('builtin_tools'))}</strong><span class="state on">${esc(t('st_on'))}</span></span><span class="muted">${esc(t('builtin_tools_desc'))}</span></li>
      ${rows}
    </ul></details>`;
}

function renderProjectCards(): string {
  const all = sortedProjects();
  if (!all.length) return `<div class="card empty-state">${esc(t('empty_projects'))}</div>`;
  const q = normSearch(projectQuery.trim());
  const filtered = q ? all.filter((p) => normSearch(`${p.name} ${p.path}`).includes(q)) : all;
  if (!filtered.length) return `<div class="card empty-state">${esc(t('no_matches'))}</div>`;
  const cards = filtered
    .map((p) => {
      const on = onKits(p);
      const pinned = pinnedCount(p);
      const visibleChips = on.slice(0, 4);
      const extraChips = on.length - visibleChips.length;
      const chips = p.missing
        ? `<span class="muted small">${esc(t('missing_card'))}</span>`
        : p.ignored
          ? `<span class="muted small">${esc(t('ignored_card'))}</span>`
          : visibleChips.map((k) => `<span class="chip"><span>${esc(k.icon)}</span><span>${esc(kitName(k))}</span></span>`).join('') +
              (extraChips > 0 ? `<span class="chip chip-more">+${extraChips}</span>` : '') ||
            `<span class="muted small">${esc(t('base_only'))}</span>`;
      const meta = p.missing || p.ignored
        ? ''
        : p.warnings.length
          ? `<span class="warn-dot">${esc(t('needs_attention'))}</span>`
          : p.totalSkillCount
            ? `<span class="pcard-count muted small" title="${esc(t('using_skills', {on: p.activeSkillCount, total: p.totalSkillCount}))}">${p.activeSkillCount}/${p.totalSkillCount}</span>`
            : '';
      return `<button class="card pcard${p.missing || p.ignored ? ' pcard-muted' : ''}" data-go="project" data-path="${esc(p.path)}">
        <span class="pcard-head"><span class="pcard-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'pcard-logo')}</span><strong>${esc(p.name)}</strong>${meta}</span>
        <span class="chips">${chips}</span>
        ${pinned ? `<span class="muted small">${esc(t('pinned_count', {n: pinned}))}</span>` : ''}</button>`;
    })
    .join('');
  return `<div class="grid">${cards}</div>`;
}

function restoreFooter(): string {
  if (!report!.projects.some((p) => !p.missing)) return '';
  const actions = confirmRestore
    ? `<span class="small">${esc(t('restore_confirm'))}</span>
       <button class="btn danger" id="btn-confirm-restore" data-act="confirm-restore" ${busy ? 'disabled' : ''}>${esc(t('confirm'))}</button>
       <button class="btn subtle" data-act="cancel-restore" ${busy ? 'disabled' : ''}>${esc(t('cancel'))}</button>`
    : `<button class="btn subtle" id="btn-restore" data-act="ask-restore" ${busy ? 'disabled' : ''}>${esc(t('restore_defaults'))}</button>`;
  return `<div class="card restore-card">
    <div class="restore-copy">
      <strong class="small">${esc(t('restore_defaults'))}</strong>
      <span class="muted small">${esc(t('restore_hint'))}</span>
    </div>
    <div class="restore-actions">${actions}</div>
  </div>`;
}

function updateCard(): string {
  const ver = report?.version || APP_VERSION;
  let statusClass = 'muted';
  let statusLine = t('update_idle');
  if (updateInfo) {
    const u = updateInfo;
    if (u.status === 'up_to_date') {
      statusClass = 'upd-ok';
      statusLine = t('upd_up_to_date', {version: u.currentVersion || ver});
    } else if (u.status === 'update_available') {
      statusClass = 'upd-ok';
      statusLine = t('upd_available', {latest: u.latestVersion || ver, n: u.behind ?? 1});
    } else if (u.status === 'updated') {
      statusClass = 'upd-ok';
      statusLine = t('upd_updated', {old: u.oldVersion || ver, next: u.newVersion || ver});
    } else if (u.status === 'blocked') {
      statusClass = 'upd-warn';
      statusLine = t('upd_blocked', {n: u.behind ?? 1});
    } else if (u.status === 'local_only') {
      statusLine = t('upd_local_only');
    } else if (u.status === 'no_upstream') {
      statusLine = t('upd_no_upstream', {branch: u.branch || 'HEAD'});
    } else if (u.status === 'non_git') {
      statusLine = t('upd_non_git');
    } else if (u.status === 'no_git') {
      statusClass = 'upd-warn';
      statusLine = t('upd_no_git');
    } else if (u.status === 'manual_update') {
      statusClass = 'upd-ok';
      statusLine = t('upd_manual', {latest: u.latestVersion || ver});
    } else {
      statusClass = 'upd-warn';
      statusLine = t('upd_error', {error: u.error || t('error')});
    }
  }
  const commits = updateInfo?.commits?.length
    ? `<ul class="commit-list">${updateInfo.commits.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`
    : '';
  const applyBtn = updateInfo?.canApply
    ? `<button type="button" class="btn primary" id="btn-apply-update" data-act="apply-update" ${updateBusy || busy ? 'disabled' : ''}>${esc(t(updateBusy === 'apply' ? 'updating_now' : 'update_now'))}</button>`
    : '';
  return `<div class="card restore-card" id="update-card">
    <div class="restore-copy">
      <strong class="small">${esc(t('update_title', {version: ver}))}</strong>
      <span class="small ${statusClass}">${esc(statusLine)}</span>
      ${commits}
    </div>
    <div class="restore-actions">
      ${applyBtn}
      <button type="button" class="btn subtle" id="btn-check-update" data-act="check-update" ${updateBusy || busy ? 'disabled' : ''}>${esc(t(updateBusy === 'check' ? 'checking_update' : 'check_update'))}</button>
    </div>
  </div>`;
}

function renderOverview(): string {
  const kitGroupCount = report!.kits.filter((k) => k.kind === 'kit').length;
  const notices = (report?.notices ?? []).map((n) => `<div class="alert" role="status"><span>⚠ ${esc(msgText(n))}</span></div>`).join('');
  const emptyNote = !report!.kits.length
    ? `<div class="alert info">${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</div>`
    : '';
  const stats = kitGroupCount
    ? t('stats_summary_kits', {projects: report!.projects.length, kits: kitGroupCount, skills: report!.totalPersonalSkills})
    : t('stats_summary', {projects: report!.projects.length, skills: report!.totalPersonalSkills});
  const filterBox = report!.projects.length > 6
    ? `<input type="search" id="project-filter" class="filter-input" value="${esc(projectQuery)}" placeholder="${esc(t('filter_projects'))}" aria-label="${esc(t('filter_projects'))}">`
    : '';
  const kitsBtn = `<button class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">⚙ ${esc(t('open_kits_file'))}</button>`;
  return `<header class="head">
      <div><h1>${esc(t('overview'))}</h1><p class="muted">${esc(t('overview_intro'))}</p></div>
      <div class="head-actions">${kitsBtn}<button class="btn" data-act="rescan-all" ${busy ? 'disabled' : ''}>${esc(t('rescan_all'))}</button></div>
    </header>
    <div class="hint-bar">
      <div class="hint-meta"><span class="stats-pill">${esc(stats)}</span><span class="muted">${esc(t('switch_hint'))}</span></div>
      ${filterBox}
    </div>
    ${notices}${emptyNote}
    <div id="overview-grid">${renderProjectCards()}</div>
    ${pluginsBlock(null)}
    ${updateCard()}
    ${restoreFooter()}`;
}

function renderSkillChips(k: Kit): string {
  const missing = k.missingSkills ?? [];
  if (!k.skills.length && !missing.length) return '';
  return `<div class="skill-chips">${k.skills.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join('')}${missing
    .map((s) => `<span class="skill-chip missing" title="${esc(t('missing_skill_count', {n: missing.length}))}">! ${esc(s)}</span>`)
    .join('')}</div>`;
}

function kitRow(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  const mine = s.user !== null;
  const solo = k.kind === 'skill';
  const empty = Boolean(s.empty);
  const missing = k.missingSkills ?? [];
  const totalInKit = k.skills.length + missing.length;
  const expanded = expandedKits.has(k.id);
  const skillPill = !solo && totalInKit
    ? `<button type="button" class="skill-pill" id="pill-${esc(k.id)}" data-act="toggle-skills" data-kit="${esc(k.id)}" aria-expanded="${expanded}" title="${esc([...k.skills, ...missing].join(', '))}">${esc(t('skill_count', {n: k.skills.length}))}${missing.length ? ` · ${esc(t('missing_skill_count', {n: missing.length}))}` : ''} <span aria-hidden="true">${expanded ? '▴' : '▾'}</span></button>`
    : '';
  const badge = empty
    ? `<span class="badge warn">${esc(t('missing_skill_count', {n: missing.length || 1}))}</span>`
    : mine
      ? `<span class="badge mine">${esc(t('badge_manual'))}</span><button type="button" class="link" data-act="reset" data-kit="${esc(k.id)}">${esc(t(solo ? 'reset_default' : 'reset_auto'))}</button>`
      : `<span class="badge">${esc(t(solo ? 'badge_default' : 'badge_auto'))}</span>`;
  const reason = empty
    ? t('kit_empty_hint')
    : solo
      ? t('reason_default')
      : `${reasonText(s)}${mine ? ` ${t('if_auto', {state: t(s.auto ? 'state_on' : 'state_off')})}` : ''}`;
  const id = `sw-${k.id}`;
  const desc = kitDesc(k);
  return `<li class="kit ${s.on ? 'kit-on' : 'kit-off'}">
    <span class="kit-icon" aria-hidden="true">${esc(k.icon)}</span>
    <div class="kit-body">
      <div class="kit-title"><label for="${esc(id)}"><strong>${esc(kitName(k))}</strong></label>${skillPill}${badge}</div>
      ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
      <div class="kit-reason ${empty ? 'warn' : s.on ? 'on' : ''}" id="${esc(id)}-d"><span class="dot" aria-hidden="true"></span><span>${esc(reason)}</span></div>
      ${expanded ? renderSkillChips(k) : ''}
    </div>
    <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(k.id)}"
      ${s.on ? 'checked' : ''} ${busy || empty ? 'disabled' : ''} aria-describedby="${esc(id)}-d">
  </li>`;
}

function renderKitGroups(p: Project): string {
  if (!report!.kits.length) {
    return `<div class="alert info">${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</div>`;
  }
  const q = kitQuery.trim();
  const visible = q ? report!.kits.filter((k) => matchesKit(k, q)) : report!.kits;
  if (!visible.length) return `<div class="card empty-state">${esc(t('no_matches'))}</div>`;
  const groupedKits = visible.filter((k) => k.kind === 'kit');
  const soloSkills = visible.filter((k) => k.kind === 'skill');
  if (groupedKits.length && soloSkills.length) {
    return `<div class="kit-group">
        <h3 class="group-head">${esc(t('personal_kits'))} <span class="muted">(${groupedKits.length})</span></h3>
        <ul class="card list">${groupedKits.map((k) => kitRow(p, k)).join('')}</ul>
      </div>
      <div class="kit-group">
        <h3 class="group-head">${esc(t('individual_skills'))} <span class="muted">(${soloSkills.length})</span></h3>
        <ul class="card list">${soloSkills.map((k) => kitRow(p, k)).join('')}</ul>
      </div>`;
  }
  return `<ul class="card list">${visible.map((k) => kitRow(p, k)).join('')}</ul>`;
}

function renderProject(p: Project): string {
  const groupedKits = report!.kits.filter((k) => k.kind === 'kit');
  const kitsOn = groupedKits.filter((k) => p.kits[k.id]?.on).length;
  const pinned = pinnedCount(p);
  const usage = p.missing || !p.totalSkillCount
    ? ''
    : p.ignored
      ? `${t('using_skills', {on: p.totalSkillCount, total: p.totalSkillCount})} · `
      : groupedKits.length
        ? `${t('using_kits_skills', {kitsOn, kitsTotal: groupedKits.length, skillsOn: p.activeSkillCount, skillsTotal: p.totalSkillCount})} · `
        : `${t('using_skills', {on: p.activeSkillCount, total: p.totalSkillCount})} · `;

  const warn = p.warnings.length
    ? p.warnings.map((w) => `<div class="alert" role="status"><span>⚠ ${esc(msgText(w))}</span></div>`).join('')
    : '';
  const found = p.found.length
    ? `<p class="muted small found">${esc(t('found_in_project'))} ${p.found.map((f) => `<code>${esc(f)}</code>`).join(' ')}</p>`
    : '';
  const rules = p.rules.length
    ? `<section><h2>${esc(t('project_rules'))}</h2><ul class="card list">${p.rules
        .map((r) => `<li class="row"><code>${esc(r.file)}</code><span class="muted small">${fmtSize(r.size)}</span>
          <button type="button" class="link" data-act="open" data-path="${esc(r.path)}">${esc(t('open_file'))}</button></li>`)
        .join('')}</ul></section>`
    : '';

  const headerActions: string[] = [];
  if (!p.missing && pinned > 0 && !p.ignored) {
    headerActions.push(`<button class="btn subtle" data-act="reset-pins" ${busy ? 'disabled' : ''}>${esc(t('reset_all_pins', {n: pinned}))}</button>`);
  }
  if (!p.missing) {
    headerActions.push(
      p.ignored
        ? `<button class="btn" data-act="resume" ${busy ? 'disabled' : ''}>${esc(t('resume_routing'))}</button>`
        : `<button class="btn subtle" data-act="pause" ${busy ? 'disabled' : ''}>${esc(t('pause_routing'))}</button>`,
    );
    if (!p.ignored) {
      headerActions.push(`<button class="btn" data-act="rescan" ${busy ? 'disabled' : ''}>${esc(t('rescan_project'))}</button>`);
    }
  }

  let body: string;
  if (p.missing) body = `<div class="alert"><span>${esc(t('missing_body'))}</span></div>`;
  else if (p.ignored) {
    body = `<div class="alert info"><span>${esc(t('ignored_body'))}</span></div>`;
  } else {
    const filterBox = report!.kits.length > 6
      ? `<input type="search" id="kit-filter" class="filter-input" value="${esc(kitQuery)}" placeholder="${esc(t('filter_kits'))}" aria-label="${esc(t('filter_kits'))}">`
      : '';
    const kitsBtn = `<button type="button" class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">⚙ ${esc(t('open_kits_file'))}</button>`;
    body = `<section class="kits-sec">
        <div class="sec-bar">
          <div class="sec-head"><h2>${esc(t('kits_for_project'))}</h2><p class="muted small sec-hint">ℹ ${esc(t('switch_hint'))}</p></div>
          <div class="sec-tools">${filterBox}${kitsBtn}</div>
        </div>
        <div id="kits-body">${renderKitGroups(p)}</div>
      </section>`;
  }

  return `<header class="head">
      <div class="title-row"><span class="big-icon" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'big-logo')}</span>
      <div><h1>${esc(p.name)}</h1>
      <p class="muted small">${esc(usage)}<span class="path">${esc(p.path)}</span></p></div></div>
      <div class="head-actions">${headerActions.join('')}</div>
    </header>
    ${warn}${found}${body}${rules}${pluginsBlock(p)}`;
}

function renderOutside(): string {
  const rows = report!.kits
    .map((k) => {
      const s = report!.outside[k.id];
      const solo = k.kind === 'skill';
      const expanded = expandedKits.has(k.id);
      const pill = !solo && (k.skills.length || k.missingSkills?.length)
        ? `<button type="button" class="skill-pill" id="pill-${esc(k.id)}" data-act="toggle-skills" data-kit="${esc(k.id)}" aria-expanded="${expanded}">${esc(t('skill_count', {n: k.skills.length}))} <span aria-hidden="true">${expanded ? '▴' : '▾'}</span></button>`
        : '';
      return `<li class="kit ${s?.on ? 'kit-on' : 'kit-off'}"><span class="kit-icon" aria-hidden="true">${esc(k.icon)}</span>
        <div class="kit-body">
          <div class="kit-title"><strong>${esc(kitName(k))}</strong>${pill}</div>
          <div class="muted small">${esc(t(`why_${s?.why ?? 'missing'}`))}</div>
          ${expanded ? renderSkillChips(k) : ''}
        </div>
        <span class="state ${s?.on ? 'on' : ''}">${esc(t(s?.on ? 'st_on' : 'st_off'))}</span></li>`;
    })
    .join('');
  return `<header class="head"><div class="title-row"><span class="big-icon" aria-hidden="true">💬</span>
      <div><h1>${esc(t('outside'))}</h1><p class="muted">${esc(t('outside_sub'))}</p></div></div></header>
    <div class="alert info"><span>${esc(t('outside_info'))}</span></div>
    ${rows ? `<section><h2>${esc(t('loaded_now'))}</h2><ul class="card list">${rows}</ul></section>` : ''}
    ${pluginsBlock(null)}`;
}

function renderModal() {
  const root = $('#modal-root');
  if (!modalFile) {
    root.hidden = true;
    root.innerHTML = '';
    return;
  }
  const f = modalFile;
  const ideBtn = canOpenAuxPane
    ? `<button type="button" class="btn subtle" data-act="open-ide" data-path="${esc(f.path)}">${esc(t('open_in_ide'))}</button>`
    : '';
  const body = f.editable
    ? `${modalError ? `<div class="alert danger" role="alert"><span>⚠ ${esc(modalError)}</span></div>` : ''}
       <textarea id="file-editor" class="file-editor" spellcheck="false" aria-label="${esc(f.name)}">${esc(f.content)}</textarea>`
    : `${f.truncated ? `<div class="alert info"><span>ℹ ${esc(t('file_truncated'))}</span></div>` : ''}
       <pre class="file-pre">${esc(f.content)}</pre>`;
  const foot = f.editable
    ? `<div class="modal-foot">
         <button type="button" class="btn subtle" data-act="close-modal" ${busy ? 'disabled' : ''}>${esc(t('cancel'))}</button>
         <button type="button" class="btn primary" id="btn-save-kits" data-act="save-kits" ${busy ? 'disabled' : ''}>${esc(t('save_apply'))}</button>
       </div>`
    : '';
  root.hidden = false;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
    <div class="modal-head">
      <div class="modal-title">
        <strong id="modal-heading">${esc(f.name)} <span class="muted small">(${esc(fmtSize(f.size))})</span></strong>
        <span class="muted small path">${esc(f.path)}</span>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn subtle" data-act="copy-path" data-path="${esc(f.path)}">${esc(t('copy_path'))}</button>
        ${ideBtn}
        <button type="button" class="btn subtle" id="btn-close-modal" data-act="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
    </div>
    <div class="modal-body">${body}</div>
    ${foot}
  </div>`;
}

function render({resetScroll = false} = {}) {
  if (!report) return;
  const main = $('#main');
  const prevScroll = main.scrollTop;
  const active = document.activeElement as HTMLElement | null;
  const activeId = active?.id || '';
  const selStart = active instanceof HTMLInputElement ? active.selectionStart : null;
  const selEnd = active instanceof HTMLInputElement ? active.selectionEnd : null;

  renderNav();
  let html: string;
  if (view.kind === 'project') {
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    html = p ? renderProject(p) : renderOverview();
  } else if (view.kind === 'outside') {
    html = renderOutside();
  } else {
    html = renderOverview();
  }
  main.innerHTML = html;
  main.scrollTop = resetScroll ? 0 : prevScroll;

  if (!resetScroll && activeId && !modalFile) {
    const restored = document.getElementById(activeId);
    if (restored) {
      restored.focus({preventScroll: true});
      if (restored instanceof HTMLInputElement && selStart !== null && selEnd !== null) {
        try { restored.setSelectionRange(selStart, selEnd); } catch { /* ignore */ }
      }
    }
  }
}

function renderLoadError() {
  $('#main').innerHTML = `<div class="alert"><span>⚠ ${esc(t('load_failed'))}</span>
    <button class="btn" data-act="retry">${esc(t('retry'))}</button></div>`;
}

function toast(msg: string, undo: (() => void) | null = null) {
  undoAction = undo;
  $('#toast-text').textContent = msg;
  const btn = $<HTMLButtonElement>('#toast-undo');
  btn.textContent = t('undo');
  btn.hidden = !undo;
  const el = $('#toast');
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 4500);
}

// ---------- server calls ----------

async function callRaw<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  try {
    const res = await app.callServerTool({name, arguments: args});
    if (res.isError) {
      const text = (res.content ?? []).map((c) => ('text' in c ? c.text : '')).join(' ');
      toast(text || t('error'));
      return null;
    }
    return (res.structuredContent as T) ?? null;
  } catch (e) {
    toast(`${t('error')}: ${(e as Error).message}`);
    return null;
  }
}

const call = (name: string, args: Record<string, unknown>) => callRaw<Report>(name, args);

async function setKit(path: string, itemId: string, value: 'on' | 'off' | 'auto', silent = false) {
  if (busy) return;
  const isPlugin = itemId.startsWith('plugin:');
  const proj = report?.projects.find((x) => x.path === path);
  const prevUser = isPlugin
    ? proj?.plugins?.[itemId.slice('plugin:'.length)]?.user
    : proj?.kits[itemId]?.user;
  const prevValue: 'on' | 'off' | 'auto' = prevUser == null ? 'auto' : prevUser ? 'on' : 'off';
  const kitObj = isPlugin ? undefined : kitById(itemId);
  const pluginObj = isPlugin ? pluginById(itemId.slice('plugin:'.length)) : undefined;
  busy = true;
  render();
  let ok = false;
  try {
    const next = await call('app_set_kit', {project: path, kit: itemId, value});
    if (next) { report = next; ok = true; }
  } finally {
    busy = false;
    render();
  }
  if (silent || !ok) return;
  const name = itemDisplayName(itemId);
  const usesDefault = isPlugin ? !pluginObj?.hasRule : kitObj?.kind === 'skill';
  const key = value === 'auto'
    ? (usesDefault ? 'toast_default' : 'toast_auto')
    : value === 'on' ? 'toast_on' : 'toast_off';
  toast(t(key, {kit: name}), () => void setKit(path, itemId, prevValue, true));
}

async function resetPins(path: string) {
  if (busy) return;
  busy = true;
  render();
  try {
    const next = await call('app_reset_pins', {project: path});
    if (next) {
      report = next;
      toast(t('toast_pins_reset'));
    }
  } finally {
    busy = false;
    render();
  }
}

async function setIgnored(path: string, ignored: boolean) {
  if (busy) return;
  busy = true;
  render();
  try {
    const next = await call('app_set_ignored', {project: path, ignored});
    if (next) {
      report = next;
      toast(t(ignored ? 'toast_paused' : 'toast_resumed'), () => void setIgnored(path, !ignored));
    }
  } finally {
    busy = false;
    render();
  }
}

async function rescan(path?: string) {
  if (busy) return;
  busy = true;
  render();
  try {
    const next = await call('app_rescan', path ? {project: path} : {});
    if (next) {
      report = next;
      const n = next.note;
      toast(n?.code === 'rescanned' ? t('rescanned', {count: n.count, changed: n.changed}) : t('saved'));
    }
  } finally {
    busy = false;
    render();
  }
}

async function restoreDefaults() {
  if (busy) return;
  busy = true;
  confirmRestore = false;
  render();
  try {
    const next = await call('app_reset_all', {clearOverrides: true});
    if (next) {
      report = next;
      const n = next.note;
      toast(n?.code === 'restored' ? t('toast_restored', {count: n.count, changed: n.changed}) : t('saved'));
    }
  } finally {
    busy = false;
    render();
  }
}

async function loadInitial() {
  $('#main').innerHTML = `<p class="loading">${esc(t('loading'))}</p>`;
  const r = await call('app_get_report', {});
  if (r) receive(r);
  else if (!report) renderLoadError();
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function fileUri(p: string): string {
  const norm = p.replace(/\\/g, '/');
  return 'file://' + (norm.startsWith('/') ? '' : '/') + encodeURI(norm);
}

async function openInIdeTab(path: string) {
  try {
    const res = await app.request(
      {method: 'com.google.antigravity/toggle-aux-pane', params: {tabType: 'fileView', uri: fileUri(path)}},
      z.object({isError: z.boolean().optional()}).passthrough(),
    );
    if (res?.isError) throw new Error('no pane');
  } catch {
    const copied = await copyText(path);
    toast(copied ? t('open_fallback') : path);
  }
}

async function openFile(path: string) {
  if (busy) return;
  const data = await callRaw<{file?: OpenedFile}>('app_read_file', {path});
  if (!data?.file) return;
  modalFile = data.file;
  modalError = '';
  renderModal();
  const focusTarget = document.getElementById(modalFile.editable ? 'file-editor' : 'btn-close-modal');
  focusTarget?.focus({preventScroll: true});
}

async function saveKitsFromModal() {
  if (busy || !modalFile?.editable) return;
  const editor = document.getElementById('file-editor') as HTMLTextAreaElement | null;
  if (!editor) return;
  const content = editor.value;
  try {
    const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Top-level JSON must be an object.');
    }
  } catch (e) {
    modalFile = {...modalFile, content};
    modalError = (e as Error).message;
    renderModal();
    document.getElementById('file-editor')?.focus({preventScroll: true});
    return;
  }
  busy = true;
  modalError = '';
  renderModal();
  try {
    const next = await call('app_save_kits', {content});
    if (next) {
      report = next;
      modalFile = null;
      renderModal();
      render();
      const n = next.note;
      toast(n?.code === 'kits_saved' ? t('toast_kits_saved', {count: n.count, changed: n.changed}) : t('saved'));
    }
  } finally {
    busy = false;
    if (modalFile) renderModal();
  }
}

async function checkUpdates() {
  if (updateBusy || busy) return;
  updateBusy = 'check';
  render();
  try {
    const res = await callRaw<{update?: UpdateInfo}>('app_check_update', {});
    if (res?.update) updateInfo = res.update;
  } finally {
    updateBusy = null;
    render();
  }
}

async function runApplyUpdate() {
  if (updateBusy || busy) return;
  updateBusy = 'apply';
  render();
  try {
    const res = await callRaw<{update?: UpdateInfo}>('app_apply_update', {});
    if (res?.update) {
      updateInfo = res.update;
      if (res.update.status === 'updated') {
        toast(t('upd_updated', {old: res.update.oldVersion || APP_VERSION, next: res.update.newVersion || APP_VERSION}));
      }
    }
  } finally {
    updateBusy = null;
    render();
  }
}

function closeModal() {
  if (!modalFile) return;
  modalFile = null;
  modalError = '';
  renderModal();
}

// ---------- events ----------

function navigateTo(next: View) {
  if (next.kind !== view.kind || (next.kind === 'project' && view.kind === 'project' && next.path !== view.path)) {
    kitQuery = '';
    confirmRestore = false;
  }
  view = next;
  render({resetScroll: true});
  $('#main').focus({preventScroll: true});
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target.id === 'modal-root') return closeModal();
  const el = target.closest<HTMLElement>('[data-go],[data-act]');
  if (!el) return;
  const go = el.dataset.go;
  if (go === 'overview') return navigateTo({kind: 'overview'});
  if (go === 'outside') return navigateTo({kind: 'outside'});
  if (go === 'project' && el.dataset.path) return navigateTo({kind: 'project', path: el.dataset.path});

  const act = el.dataset.act;
  const current = view.kind === 'project' ? view.path : undefined;
  if (act === 'reset' && current && el.dataset.kit) void setKit(current, el.dataset.kit, 'auto');
  else if (act === 'reset-pins' && current) void resetPins(current);
  else if (act === 'pause' && current) void setIgnored(current, true);
  else if (act === 'resume' && current) void setIgnored(current, false);
  else if (act === 'rescan' && current) void rescan(current);
  else if (act === 'rescan-all') void rescan();
  else if (act === 'check-update') void checkUpdates();
  else if (act === 'apply-update') void runApplyUpdate();
  else if (act === 'open' && el.dataset.path) void openFile(el.dataset.path);
  else if (act === 'open-ide' && el.dataset.path) void openInIdeTab(el.dataset.path);
  else if (act === 'copy-path' && el.dataset.path) {
    void copyText(el.dataset.path).then((ok) => toast(ok ? t('path_copied') : el.dataset.path!));
  }
  else if (act === 'close-modal') closeModal();
  else if (act === 'save-kits') void saveKitsFromModal();
  else if (act === 'retry') void loadInitial();
  else if (act === 'ask-restore') { confirmRestore = true; render(); }
  else if (act === 'cancel-restore') { confirmRestore = false; render(); }
  else if (act === 'confirm-restore') void restoreDefaults();
  else if (act === 'toggle-skills' && el.dataset.kit) {
    if (expandedKits.has(el.dataset.kit)) expandedKits.delete(el.dataset.kit);
    else expandedKits.add(el.dataset.kit);
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalFile) {
    e.preventDefault();
    closeModal();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.matches('#picker')) {
    const v = el.value;
    navigateTo(v.startsWith('p:') ? {kind: 'project', path: v.slice(2)} : {kind: v as 'overview' | 'outside'});
    return;
  }
  if (el.matches('.switch[data-kit]') && view.kind === 'project') {
    void setKit(view.path, el.dataset.kit!, el.checked ? 'on' : 'off');
  }
});

// Partial DOM update on search input so Vietnamese/CJK IME composition is never interrupted.
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.matches('#project-filter') && report) {
    projectQuery = el.value;
    const grid = document.getElementById('overview-grid');
    if (grid) grid.innerHTML = renderProjectCards();
  } else if (el.matches('#kit-filter') && report && view.kind === 'project') {
    kitQuery = el.value;
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const body = document.getElementById('kits-body');
    if (p && body) body.innerHTML = renderKitGroups(p);
  }
});

// Preserve the Antigravity Plugins accordion state across re-renders.
document.addEventListener(
  'toggle',
  (e) => {
    const el = e.target;
    if (el instanceof HTMLDetailsElement && el.classList.contains('always')) {
      pluginsOpen = el.open;
    }
  },
  true,
);

$('#toast-undo').addEventListener('click', () => {
  const fn = undoAction;
  undoAction = null;
  $('#toast').hidden = true;
  fn?.();
});

// Swap broken Plugin/Project logos back to their emoji fallback without inline handlers.
document.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.fallback) return;
    const span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = img.dataset.fallback;
    img.replaceWith(span);
  },
  true,
);

// ---------- host wiring ----------

function applyContext(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale) {
    setLocale(ctx.locale);
    render();
    if (modalFile) renderModal();
  }
}

function receive(data: unknown) {
  const r = data as Report | undefined;
  if (!r || !Array.isArray(r.projects)) return;
  report = r;
  if (r.focus) {
    const hit = r.projects.find((p) => p.path === r.focus);
    if (hit) view = {kind: 'project', path: hit.path};
  }
  render();
}

setLocale(navigator.language);
$('#main').innerHTML = `<p class="loading">${esc(t('loading'))}</p>`;
app.ontoolresult = (res) => receive(res.structuredContent);
app.onhostcontextchanged = (ctx) => applyContext(ctx);

await app.connect();
canOpenAuxPane = Boolean(app.getHostCapabilities()?.message);
applyContext(app.getHostContext());
if (!report) await loadInitial();
