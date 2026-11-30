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
type SkillIconInfo = {icon?: string | null; logo?: string | null; logoDark?: string | null};
type Kit = {
  id: string; kind: 'kit' | 'skill'; name: Text; icon: string;
  logo?: string | null; logoDark?: string | null; description: Text;
  skills: string[]; missingSkills?: string[];
};
type SkillPinState = {on: boolean; user: boolean | null};
type KitState = {
  on: boolean; auto: boolean; user: boolean | null; empty?: boolean;
  signals: string[]; looksFor: string[]; skills: string[];
  skillStates?: Record<string, SkillPinState>;
};
type PluginState = {
  on: boolean; auto: boolean; user: boolean | null; locked: boolean;
  globallyEnabled: boolean; hasRule: boolean; signals: string[]; looksFor: string[];
};
type Rule = {file: string; path: string; size: number};
type Msg = {code: string; [k: string]: unknown};
type PluginInfo = {
  id: string; name: string; description: string;
  logo?: string | null; logoDark?: string | null; icon?: string | null;
  enabled: boolean; locked?: boolean; hasRule?: boolean;
  mcpWrapped?: boolean; wrappedServerName?: string | null;
};
type GlobalMcpInfo = {
  name: string; transport: 'stdio' | 'http' | 'unknown'; target: string; disabled: boolean;
};
type Project = {
  id: string; name: string; path: string; logo?: string | null; logoDark?: string | null;
  ignored: boolean; missing: boolean;
  kits: Record<string, KitState>; plugins?: Record<string, PluginState>;
  activeSkillCount: number; totalSkillCount: number;
  found: string[]; rules: Rule[]; warnings: Msg[];
};
type Report = {
  version: string; locale?: string | null; repoUrl?: string | null;
  hasKitsFile?: boolean; totalPersonalSkills: number;
  skillDescriptions?: Record<string, string>;
  skillIcons?: Record<string, SkillIconInfo>;
  kits: Kit[]; projects: Project[];
  outside: Record<string, {on: boolean; why: 'personal' | 'missing'}>;
  plugins: PluginInfo[];
  globalMcps?: GlobalMcpInfo[];
  notices: Msg[]; paths: {overrides: string; kits: string; personalSkills: string; skillDirs?: string[]; globalMcpConfig?: string};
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

const LOCALE_LABELS: Array<[string, string]> = [
  ['en', 'English'],
  ['vi', 'Tiếng Việt'],
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['pt-BR', 'Português (BR)'],
  ['ru', 'Русский'],
  ['id', 'Bahasa Indonesia'],
];

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.7.0';
const app = new App({name: 'Skill Router', version: APP_VERSION}, {});

let report: Report | null = null;
let view: View = {kind: 'overview'};
let busy = false;
let toastTimer = 0;
let undoAction: (() => void) | null = null;
let hostLocale: string | undefined = navigator.language;
let userLocale: string | null = null;
let locale = resolveLocale(hostLocale);
let dict: Dict = LOCALES[locale];
let pluginsOpen = false;
let confirmRestore = false;
let projectQuery = '';
let kitQuery = '';
let modalFile: OpenedFile | null = null;
let modalError = '';
let updateModalOpen = false;
let canOpenAuxPane = false;
let canOpenLinks = false;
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
  const hit = kitById(itemId);
  if (hit) return kitName(hit) || itemId;
  if (itemId.startsWith('skill:')) return itemId.slice('skill:'.length);
  return itemId;
}
function localeOptionsHtml(): string {
  return (
    `<option value="auto">🌐 ${esc(t('lang_auto'))}</option>` +
    LOCALE_LABELS.map(([code, label]) => `<option value="${code}">${esc(label)}</option>`).join('')
  );
}
function syncChromeControls() {
  $('#picker-label').textContent = t('pick_project');
  $('#nav').setAttribute('aria-label', t('projects'));
  const hasUpd = updateInfo?.status === 'update_available' || updateInfo?.status === 'manual_update';
  const reloadBar = document.getElementById('btn-reload-bar') as HTMLButtonElement | null;
  if (reloadBar) {
    reloadBar.disabled = busy || Boolean(updateBusy);
    reloadBar.title = t('reload_title');
    reloadBar.setAttribute('aria-label', t('reload_title'));
  }
  const updBar = document.getElementById('btn-update-bar') as HTMLButtonElement | null;
  if (updBar) {
    updBar.disabled = busy;
    updBar.title = t('updates');
    updBar.setAttribute('aria-label', t('updates'));
    updBar.classList.toggle('has-upd', Boolean(hasUpd));
  }
  const langBar = document.getElementById('lang-picker-bar') as HTMLSelectElement | null;
  if (langBar) {
    langBar.setAttribute('aria-label', t('language'));
    langBar.innerHTML = localeOptionsHtml();
    langBar.value = userLocale ?? 'auto';
  }
}
function applyEffectiveLocale() {
  locale = resolveLocale(userLocale ?? hostLocale ?? navigator.language);
  dict = LOCALES[locale];
  document.documentElement.lang = locale;
  syncChromeControls();
}

function msgText(m: Msg): string {
  const p: Record<string, unknown> = {...m};
  if (typeof m.kit === 'string') p.kit = kitName(kitById(m.kit)) || m.kit;
  if (Array.isArray(m.names)) p.names = list(m.names);
  if (Array.isArray(m.skills)) p.skills = list(m.skills);
  const prefix = m.code === 'project_missing' || m.code === 'ignored_has_excludes' ? 'w_' : 'n_';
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
  return (report?.kits ?? []).filter((k) => (p.kits[k.id]?.skills.length ?? 0) > 0);
}
function pinnedCount(p: Project): number {
  const kitPins = Object.values(p.kits).filter((k) => k.user !== null).length;
  const childSkillPins = new Set<string>();
  for (const k of report?.kits ?? []) {
    if (k.kind !== 'kit') continue;
    const states = p.kits[k.id]?.skillStates ?? {};
    for (const [s, st] of Object.entries(states)) if (st.user !== null) childSkillPins.add(s);
  }
  const pluginPins = Object.values(p.plugins ?? {}).filter((pl) => pl.user !== null).length;
  return kitPins + childSkillPins.size + pluginPins;
}
function projectIcon(p: Project): string {
  if (p.missing) return '⚠️';
  if (p.ignored) return '⏸️';
  const on = onKits(p);
  const specific = on.find((k) => k.kind === 'kit' && !p.kits[k.id]?.signals.includes('always'));
  return specific?.icon ?? '📁';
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

function renderIcon(logo: string | null | undefined, fallback: string, cls: string, logoDark?: string | null): string {
  if (logo && logoDark && logoDark !== logo) {
    return `<span class="logo-pair"><img class="${cls} logo-light" src="${esc(logo)}" alt="" decoding="async" data-fallback="${esc(fallback)}"><img class="${cls} logo-dark" src="${esc(logoDark)}" alt="" decoding="async" data-fallback="${esc(fallback)}"></span>`;
  }
  if (logo) return `<img class="${cls} logo-single" src="${esc(logo)}" alt="" decoding="async" data-fallback="${esc(fallback)}">`;
  return esc(fallback);
}

function renderSkillMiniIcon(skillName: string): string {
  const info = report?.skillIcons?.[skillName];
  if (!info) return '';
  if (info.logo) return renderIcon(info.logo, info.icon || '', 'chip-logo', info.logoDark);
  return info.icon ? `<span aria-hidden="true">${esc(info.icon)}</span>` : '';
}

function renderNav() {
  const prevNavScroll = document.querySelector('#nav .nav-scroll')?.scrollTop ?? 0;
  const ver = report?.version || APP_VERSION;
  const hasUpd = updateInfo?.status === 'update_available' || updateInfo?.status === 'manual_update';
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
        <span class="nav-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'nav-logo', p.logoDark)}</span><span class="nav-name">${esc(p.name)}</span>${badge}</button></li>`;
    })
    .join('');
  $('#nav').innerHTML = `
    <div class="brand">
      <div class="brand-top"><strong>Skill Router</strong><span class="ver-pill">v${esc(ver)}</span></div>
      <span class="muted small">${esc(t('subtitle'))}</span>
    </div>
    <div class="nav-scroll">
      <button class="nav" data-go="overview"${view.kind === 'overview' ? ' aria-current="page"' : ''}><span class="nav-ico" aria-hidden="true">🏠</span><span class="nav-name">${esc(t('overview'))}</span></button>
      <h2 class="nav-head">${esc(t('projects'))}</h2>
      <ul class="nav-list">${items}</ul>
      <h2 class="nav-head">${esc(t('other'))}</h2>
      <button class="nav" data-go="outside"${view.kind === 'outside' ? ' aria-current="page"' : ''}><span class="nav-ico" aria-hidden="true">💬</span><span class="nav-name">${esc(t('outside'))}</span></button>
    </div>
    <div class="nav-foot">
      <div class="nav-actions">
        <button type="button" class="nav-btn" id="btn-reload-nav" data-act="reload" title="${esc(t('reload_title'))}" ${busy || updateBusy ? 'disabled' : ''}>${esc(t('reload'))}</button>
        <button type="button" class="nav-btn${hasUpd ? ' has-upd' : ''}" id="btn-update-nav" data-act="open-update" title="${esc(t('updates'))}" ${busy ? 'disabled' : ''}>⬇ ${esc(t('updates'))}</button>
      </div>
      <select id="lang-picker-nav" class="lang-select" aria-label="${esc(t('language'))}">${localeOptionsHtml()}</select>
    </div>`;
  const navScroll = document.querySelector('#nav .nav-scroll');
  if (navScroll) navScroll.scrollTop = prevNavScroll;
  const langNav = document.getElementById('lang-picker-nav') as HTMLSelectElement | null;
  if (langNav) langNav.value = userLocale ?? 'auto';

  const sel = $<HTMLSelectElement>('#picker');
  sel.innerHTML =
    `<option value="overview">🏠 ${esc(t('overview'))}</option>` +
    sortedProjects().map((p) => `<option value="p:${esc(p.path)}">${esc(projectIcon(p))} ${esc(p.name)}</option>`).join('') +
    `<option value="outside">💬 ${esc(t('outside'))}</option>`;
  sel.value = view.kind === 'project' ? `p:${view.path}` : view.kind;
  syncChromeControls();
}

function pluginReasonText(ps: PluginState): string {
  const mine = ps.user !== null;
  if (!ps.globallyEnabled) return t('plugin_global_off_hint');
  if (ps.locked) return t('reason_always');
  if (ps.hasRule) return `${reasonText(ps)}${mine ? ` ${t('if_auto', {state: t(ps.auto ? 'state_on' : 'state_off')})}` : ''}`;
  return t('plugin_default_reason');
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

  return `<li class="card kit-card ${ps.on ? 'kit-on' : 'kit-off'}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark)}</span>
        <label for="${esc(id)}"><strong>${esc(pl.name)}</strong></label>
      </div>
      <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(itemKey)}"
        ${ps.on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
    </div>
    ${pl.description ? `<div class="kit-desc">${esc(pl.description)}</div>` : ''}
    <div class="kit-card-foot">
      <span class="status-dot ${ps.on ? 'on' : ''}" aria-hidden="true"></span>
      ${badge}
      ${pl.mcpWrapped ? `<span class="badge">${esc(t('mcp_wrapped_badge'))}</span><button type="button" class="link" data-act="unwrap-mcp" data-plugin="${esc(pl.id)}" ${busy ? 'disabled' : ''}>${esc(t('mcp_unwrap_btn'))}</button>` : ''}
      <button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="plugin" data-pop-id="${esc(pl.id)}" aria-label="${esc(t('details'))}">i</button>
    </div>
  </li>`;
}

function globalMcpsSection(): string {
  const mcps = report?.globalMcps ?? [];
  if (!mcps.length) return '';
  const rows = mcps
    .map(
      (m) => `<li class="${m.disabled ? 'plugin-off' : ''}">
        <span class="always-head">
          <span class="always-emoji" aria-hidden="true">🔗</span>
          <strong>${esc(m.name)}</strong>
          <span class="badge">${esc(m.transport)}</span>
          <span class="state ${m.disabled ? '' : 'on'}">${esc(t(m.disabled ? 'st_off' : 'st_on'))}</span>
        </span>
        <div class="mcp-global-foot">
          <span class="mcp-target">${esc(m.target || m.transport)}</span>
          <button type="button" class="btn subtle" data-act="wrap-mcp" data-mcp="${esc(m.name)}" ${busy ? 'disabled' : ''}>${esc(t('mcp_wrap_btn'))}</button>
        </div>
      </li>`,
    )
    .join('');
  return `<div class="mcp-global-sec">
    <div class="mcp-global-head"><strong>${esc(t('global_mcp_heading'))}</strong> <span class="badge">${mcps.length}</span></div>
    <p class="muted small">${esc(t('global_mcp_hint'))}</p>
    <ul class="always-list">${rows}</ul>
  </div>`;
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
      <ul class="kit-grid always-switches">
        <li class="card kit-card kit-on">
          <div class="kit-card-top">
            <div class="kit-card-head">
              <span class="kit-icon" aria-hidden="true">✨</span>
              <strong>${esc(t('builtin_tools'))}</strong>
            </div>
            <span class="state on">${esc(t('st_on'))}</span>
          </div>
          <div class="kit-desc">${esc(t('builtin_tools_desc'))}</div>
          <div class="kit-card-foot">
            <span class="status-dot on" aria-hidden="true"></span>
            <span class="badge">${esc(t('badge_required'))}</span>
            <button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="builtin" data-pop-id="builtin" aria-label="${esc(t('details'))}">i</button>
          </div>
        </li>
        ${rows}
      </ul>
      ${globalMcpsSection()}
    </details>`;
  }

  const enabledCount = plugins.filter((p) => p.enabled).length;
  const rows = plugins
    .map(
      (p) => `<li class="${p.enabled ? '' : 'plugin-off'}">
        <span class="always-head">
          ${renderIcon(p.logo, p.icon || '🔌', 'always-logo', p.logoDark)}
          <strong>${esc(p.name)}</strong>
          ${p.mcpWrapped ? `<span class="badge">${esc(t('mcp_wrapped_badge'))}</span>` : ''}
          <span class="state ${p.enabled ? 'on' : ''}">${esc(t(p.enabled ? 'st_on' : 'st_off'))}</span>
          <button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="plugin-global" data-pop-id="${esc(p.id)}" aria-label="${esc(t('details'))}">i</button>
        </span>
        <span class="muted kit-desc">${esc(p.description)}</span>
        ${p.mcpWrapped ? `<div class="mcp-global-foot"><button type="button" class="link" data-act="unwrap-mcp" data-plugin="${esc(p.id)}" ${busy ? 'disabled' : ''}>${esc(t('mcp_unwrap_btn'))}</button></div>` : ''}
      </li>`,
    )
    .join('');
  return `<details class="card always"${pluginsOpen ? ' open' : ''}>
    <summary><strong>${esc(t('always_on'))}</strong> <span class="badge">${esc(t('plugins_count', {on: enabledCount, total: plugins.length}))}</span> <span class="muted">${esc(t('always_on_sub'))}</span></summary>
    <p class="muted small">${esc(t('always_on_hint'))}</p>
    <ul class="always-list">
      <li><span class="always-head"><span class="always-emoji" aria-hidden="true">✨</span><strong>${esc(t('builtin_tools'))}</strong><span class="state on">${esc(t('st_on'))}</span><button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="builtin" data-pop-id="builtin" aria-label="${esc(t('details'))}">i</button></span><span class="muted kit-desc">${esc(t('builtin_tools_desc'))}</span></li>
      ${rows}
    </ul>${globalMcpsSection()}</details>`;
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
          : visibleChips.map((k) => `<span class="chip"><span>${renderIcon(k.logo, k.icon, 'chip-logo', k.logoDark)}</span><span>${esc(kitName(k))}</span></span>`).join('') +
              (extraChips > 0 ? `<span class="chip chip-more">+${extraChips}</span>` : '') ||
            `<span class="muted small">${esc(t('base_only'))}</span>`;
      const meta = p.missing || p.ignored
        ? ''
        : p.warnings.length
          ? `<span class="warn-dot">${esc(t('needs_attention'))}</span>`
          : p.totalSkillCount
            ? `<span class="pcard-count muted small">${p.activeSkillCount}/${p.totalSkillCount}</span>`
            : '';
      return `<div class="card pcard${p.missing || p.ignored ? ' pcard-muted' : ''}" role="button" tabindex="0" data-go="project" data-path="${esc(p.path)}">
        <span class="pcard-head"><span class="pcard-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'pcard-logo', p.logoDark)}</span><strong>${esc(p.name)}</strong>${meta}<button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="project" data-pop-id="${esc(p.path)}" aria-label="${esc(t('details'))}">i</button></span>
        <span class="chips">${chips}</span>
        ${pinned ? `<span class="muted small">${esc(t('pinned_count', {n: pinned}))}</span>` : ''}</div>`;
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

function updateStatusParts() {
  const ver = report?.version || APP_VERSION;
  const repoUrl = updateInfo?.repoUrl || report?.repoUrl || null;
  let statusClass = 'muted';
  let statusLine = updateBusy === 'check' ? t('checking_update') : t('update_idle');
  if (updateInfo && updateBusy !== 'check') {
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
    ? `<button type="button" class="btn primary" id="btn-apply-update-modal" data-act="apply-update" ${updateBusy || busy ? 'disabled' : ''}>${esc(t(updateBusy === 'apply' ? 'updating_now' : 'update_now'))}</button>`
    : '';
  const releaseUrl = repoUrl
    ? (updateInfo?.status === 'manual_update' || updateInfo?.status === 'non_git'
        ? `${repoUrl.replace(/\/+$/, '')}/releases`
        : repoUrl)
    : null;
  const ghBtn = releaseUrl
    ? `<button type="button" class="btn subtle" data-act="open-github" data-url="${esc(releaseUrl)}">${esc(t('open_github'))}</button>`
    : '';
  const checkBtn = `<button type="button" class="btn subtle" id="btn-check-update-modal" data-act="check-update" ${updateBusy || busy ? 'disabled' : ''}>${esc(t(updateBusy === 'check' ? 'checking_update' : 'check_update'))}</button>`;
  return {ver, statusClass, statusLine, commits, applyBtn, ghBtn, checkBtn};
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
  const filterBox = report!.projects.length > 6 || projectQuery.length > 0
    ? `<input type="search" id="project-filter" class="filter-input" value="${esc(projectQuery)}" placeholder="${esc(t('filter_projects'))}" aria-label="${esc(t('filter_projects'))}">`
    : '';
  const kitsBtn = `<button class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">⚙ ${esc(t('open_kits_file'))}</button>`;
  return `<header class="head">
      <div><h1>${esc(t('overview'))}</h1><p class="muted">${esc(t('overview_intro'))}</p></div>
      <div class="head-actions">${kitsBtn}<button class="btn" data-act="rescan-all" ${busy ? 'disabled' : ''}>${esc(t('rescan_all'))}</button></div>
    </header>
    <div class="hint-bar">
      <div class="hint-meta"><span class="stats-pill">${esc(stats)}</span></div>
      ${filterBox}
    </div>
    ${notices}${emptyNote}
    <div id="overview-grid">${renderProjectCards()}</div>
    ${pluginsBlock(null)}
    ${restoreFooter()}`;
}

function renderSkillChips(k: Kit, p?: Project): string {
  const missing = k.missingSkills ?? [];
  if (!k.skills.length && !missing.length) return '';
  if (p && k.kind === 'kit') {
    const ks = p.kits[k.id];
    const buttons = k.skills
      .map((s) => {
        const st = ks?.skillStates?.[s] ?? {on: Boolean(ks?.on), user: null};
        const pinned = st.user !== null;
        return `<button type="button" class="skill-toggle ${st.on ? 'is-on' : 'is-off'}${pinned ? ' is-pin' : ''}"
          id="sk-${esc(k.id)}-${esc(s)}" data-act="toggle-skill" data-kit="${esc(k.id)}" data-skill="${esc(s)}"
          data-pop-kind="skill-chip" data-pop-id="${esc(`${k.id}:${s}`)}"
          aria-pressed="${st.on}" ${busy ? 'disabled' : ''}>
          <span class="dot" aria-hidden="true"></span>${renderSkillMiniIcon(s)}<span>${esc(s)}</span>${pinned ? '<span class="skill-pin-mark" aria-hidden="true">✋</span>' : ''}
        </button>`;
      })
      .join('');
    const missHtml = missing.map((s) => `<span class="skill-chip missing">! ${esc(s)}</span>`).join('');
    return `<div class="skill-toggle-wrap">
      ${k.skills.length ? `<span class="skill-toggle-hint">${esc(t('skill_toggle_hint'))}</span>` : ''}
      <div class="skill-chips">${buttons}${missHtml}</div>
    </div>`;
  }
  return `<div class="skill-chips">${k.skills.map((s) => `<span class="skill-chip">${renderSkillMiniIcon(s)}${esc(s)}</span>`).join('')}${missing
    .map((s) => `<span class="skill-chip missing">! ${esc(s)}</span>`)
    .join('')}</div>`;
}

function kitReasonText(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  const mine = s.user !== null;
  const solo = k.kind === 'skill';
  if (s.empty) return t('kit_empty_hint');
  if (solo) return t('reason_default');
  return `${reasonText(s)}${mine ? ` ${t('if_auto', {state: t(s.auto ? 'state_on' : 'state_off')})}` : ''}`;
}

function kitRow(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  const mine = s.user !== null;
  const solo = k.kind === 'skill';
  const empty = Boolean(s.empty);
  const missing = k.missingSkills ?? [];
  const totalInKit = k.skills.length + missing.length;
  const activeInKit = s.skills.length;
  const childPinned = !solo ? Object.values(s.skillStates ?? {}).filter((st) => st.user !== null).length : 0;
  const partial = !solo && (childPinned > 0 || (activeInKit > 0 && activeInKit < k.skills.length));
  const expanded = expandedKits.has(k.id);
  const countLabel = partial ? `${activeInKit}/${k.skills.length}` : String(k.skills.length);
  const skillPill = !solo && totalInKit
    ? `<button type="button" class="skill-pill${partial ? ' partial' : ''}" id="pill-${esc(k.id)}" data-act="toggle-skills" data-kit="${esc(k.id)}" aria-expanded="${expanded}">${esc(t('skill_count', {n: countLabel}))}${missing.length ? ` · ${esc(t('missing_skill_count', {n: missing.length}))}` : ''} <span aria-hidden="true">${expanded ? '▴' : '▾'}</span></button>`
    : '';
  const badge = empty
    ? (missing.length
        ? `<span class="badge warn">${esc(t('missing_skill_count', {n: missing.length}))}</span>`
        : `<span class="badge">${esc(t('skill_count', {n: 0}))}</span>`)
    : mine || childPinned > 0
      ? `<span class="badge mine">${esc(t('badge_manual'))}</span><button type="button" class="link" data-act="reset" data-kit="${esc(k.id)}">${esc(t(solo ? 'reset_default' : 'reset_auto'))}</button>`
      : `<span class="badge">${esc(t(solo ? 'badge_default' : 'badge_auto'))}</span>`;
  const id = `sw-${k.id}`;
  const desc = kitDesc(k);
  const anyActive = activeInKit > 0;
  const dotCls = empty ? 'warn' : anyActive ? 'on' : '';
  return `<li class="card kit-card ${anyActive ? 'kit-on' : 'kit-off'}${expanded ? ' kit-expanded' : ''}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span>
        <label for="${esc(id)}"><strong>${esc(kitName(k))}</strong></label>
      </div>
      <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(k.id)}"
        ${s.on ? 'checked' : ''} ${busy || empty ? 'disabled' : ''}>
    </div>
    ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
    <div class="kit-card-foot">
      <span class="status-dot ${dotCls}" aria-hidden="true"></span>
      ${badge}
      ${skillPill}
      <button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="kit" data-pop-id="${esc(k.id)}" aria-label="${esc(t('details'))}">i</button>
    </div>
    ${expanded ? `<div class="kit-drawer">${renderSkillChips(k, p)}</div>` : ''}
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
        <ul class="kit-grid">${groupedKits.map((k) => kitRow(p, k)).join('')}</ul>
      </div>
      <div class="kit-group">
        <h3 class="group-head">${esc(t('individual_skills'))} <span class="muted">(${soloSkills.length})</span></h3>
        <ul class="kit-grid">${soloSkills.map((k) => kitRow(p, k)).join('')}</ul>
      </div>`;
  }
  return `<ul class="kit-grid">${visible.map((k) => kitRow(p, k)).join('')}</ul>`;
}

function renderProject(p: Project): string {
  const groupedKits = report!.kits.filter((k) => k.kind === 'kit');
  const kitsOn = groupedKits.filter((k) => (p.kits[k.id]?.skills.length ?? 0) > 0).length;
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
    ? `<section><h2>${esc(t('project_rules'))}</h2><ul class="rules-grid">${p.rules
        .map((r) => `<li class="card rule-card"><code title="${esc(r.file)}">${esc(r.file)}</code><span class="muted small">${fmtSize(r.size)}</span>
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
    const filterBox = report!.kits.length > 6 || kitQuery.length > 0
      ? `<input type="search" id="kit-filter" class="filter-input" value="${esc(kitQuery)}" placeholder="${esc(t('filter_kits'))}" aria-label="${esc(t('filter_kits'))}">`
      : '';
    const kitsBtn = `<button type="button" class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">⚙ ${esc(t('open_kits_file'))}</button>`;
    body = `<section class="kits-sec">
        <div class="sec-bar">
          <div class="sec-head"><h2>${esc(t('kits_for_project'))}</h2><p class="muted small sec-hint">${esc(t('switch_hint'))}</p></div>
          <div class="sec-tools">${filterBox}${kitsBtn}</div>
        </div>
        <div id="kits-body">${renderKitGroups(p)}</div>
      </section>`;
  }

  return `<header class="head">
      <div class="title-row"><span class="big-icon" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'big-logo', p.logoDark)}</span>
      <div><h1>${esc(p.name)}</h1>
      <p class="muted small">${esc(usage)}<span class="path">${esc(p.path)}</span></p></div></div>
      <div class="head-actions">${headerActions.join('')}</div>
    </header>
    ${warn}${found}${body}${rules}${pluginsBlock(p)}`;
}

function renderOutsideCard(k: Kit): string {
  const s = report!.outside[k.id];
  const solo = k.kind === 'skill';
  const missing = k.missingSkills ?? [];
  const expanded = expandedKits.has(k.id);
  const pill = !solo && (k.skills.length || missing.length)
    ? `<button type="button" class="skill-pill" id="pill-${esc(k.id)}" data-act="toggle-skills" data-kit="${esc(k.id)}" aria-expanded="${expanded}">${esc(t('skill_count', {n: k.skills.length}))}${missing.length ? ` · ${esc(t('missing_skill_count', {n: missing.length}))}` : ''} <span aria-hidden="true">${expanded ? '▴' : '▾'}</span></button>`
    : '';
  const desc = kitDesc(k);
  const dotCls = !s?.on && missing.length ? 'warn' : s?.on ? 'on' : '';
  return `<li class="card kit-card ${s?.on ? 'kit-on' : 'kit-off'}${expanded ? ' kit-expanded' : ''}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span>
        <strong>${esc(kitName(k))}</strong>
      </div>
      <span class="state ${s?.on ? 'on' : ''}">${esc(t(s?.on ? 'st_on' : 'st_off'))}</span>
    </div>
    ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
    <div class="kit-card-foot">
      <span class="status-dot ${dotCls}" aria-hidden="true"></span>
      ${pill}
      <button type="button" class="info-btn" data-act="toggle-pop" data-pop-kind="outside" data-pop-id="${esc(k.id)}" aria-label="${esc(t('details'))}">i</button>
    </div>
    ${expanded ? `<div class="kit-drawer">${renderSkillChips(k)}</div>` : ''}
  </li>`;
}

function renderOutside(): string {
  const groupedKits = report!.kits.filter((k) => k.kind === 'kit');
  const soloSkills = report!.kits.filter((k) => k.kind === 'skill');
  let body = '';
  if (groupedKits.length && soloSkills.length) {
    body = `<section class="kits-sec"><h2>${esc(t('loaded_now'))}</h2>
      <div class="kit-group"><h3 class="group-head">${esc(t('personal_kits'))} <span class="muted">(${groupedKits.length})</span></h3>
        <ul class="kit-grid">${groupedKits.map(renderOutsideCard).join('')}</ul></div>
      <div class="kit-group"><h3 class="group-head">${esc(t('individual_skills'))} <span class="muted">(${soloSkills.length})</span></h3>
        <ul class="kit-grid">${soloSkills.map(renderOutsideCard).join('')}</ul></div></section>`;
  } else if (report!.kits.length) {
    body = `<section><h2>${esc(t('loaded_now'))}</h2><ul class="kit-grid">${report!.kits.map(renderOutsideCard).join('')}</ul></section>`;
  }
  return `<header class="head"><div class="title-row"><span class="big-icon" aria-hidden="true">💬</span>
      <div><h1>${esc(t('outside'))}</h1><p class="muted">${esc(t('outside_sub'))}</p></div></div></header>
    <div class="alert info"><span>${esc(t('outside_info'))}</span></div>
    ${body}
    ${pluginsBlock(null)}`;
}

function renderModal() {
  const root = $('#modal-root');
  if (updateModalOpen) {
    const {ver, statusClass, statusLine, commits, applyBtn, ghBtn, checkBtn} = updateStatusParts();
    root.hidden = false;
    root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
      <div class="modal-head">
        <div class="modal-title">
          <strong id="modal-heading">${esc(t('update_title', {version: ver}))}</strong>
          <span class="muted small">${esc(t('updates'))}</span>
        </div>
        <div class="modal-actions">
          ${ghBtn}
          <button type="button" class="btn subtle" id="btn-close-modal" data-act="close-modal" aria-label="${esc(t('close'))}">✕</button>
        </div>
      </div>
      <div class="modal-body">
        <p class="${statusClass}" style="margin:0">${esc(statusLine)}</p>
        ${commits}
      </div>
      <div class="modal-foot">
        ${checkBtn}
        ${applyBtn}
        <button type="button" class="btn subtle" data-act="close-modal">${esc(t('close'))}</button>
      </div>
    </div>`;
    return;
  }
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

function render({resetScroll = false, focusId = ''} = {}) {
  if (!report) return;
  closePopover();
  const main = $('#main');
  const prevScroll = main.scrollTop;
  const active = document.activeElement as HTMLElement | null;
  const activeId = focusId || active?.id || '';
  const selStart = active instanceof HTMLInputElement ? active.selectionStart : null;
  const selEnd = active instanceof HTMLInputElement ? active.selectionEnd : null;

  if (view.kind === 'project') {
    const projectPath = view.path;
    if (!report.projects.some((x) => x.path === projectPath)) {
      view = {kind: 'overview'};
      kitQuery = '';
      confirmRestore = false;
    }
  }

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

  if (!resetScroll && activeId && !modalFile && !updateModalOpen) {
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
  if (busy || updateBusy) return;
  closePopover();
  const returnFocusId = (document.activeElement as HTMLElement | null)?.id || '';
  const isPlugin = itemId.startsWith('plugin:');
  const isGroupedSkill = itemId.startsWith('skill:') && !kitById(itemId);
  const proj = report?.projects.find((x) => x.path === path);
  let prevUser: boolean | null | undefined;
  let clearedChildren = false;
  if (isPlugin) {
    prevUser = proj?.plugins?.[itemId.slice('plugin:'.length)]?.user;
  } else if (isGroupedSkill) {
    const sid = itemId.slice('skill:'.length);
    for (const ks of Object.values(proj?.kits ?? {})) {
      if (ks.skillStates && sid in ks.skillStates) {
        prevUser = ks.skillStates[sid].user;
        break;
      }
    }
  } else {
    prevUser = proj?.kits[itemId]?.user;
    const states = proj?.kits[itemId]?.skillStates;
    clearedChildren = Boolean(states && Object.values(states).some((st) => st.user !== null));
  }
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
    render({focusId: returnFocusId});
  }
  if (silent || !ok) return;
  const name = itemDisplayName(itemId);
  const usesDefault = isPlugin ? !pluginObj?.hasRule : kitObj?.kind === 'skill';
  const key = value === 'auto'
    ? (usesDefault ? 'toast_default' : 'toast_auto')
    : value === 'on' ? 'toast_on' : 'toast_off';
  const undoFn = !clearedChildren && prevValue !== value ? () => void setKit(path, itemId, prevValue, true) : null;
  toast(t(key, {kit: name}), undoFn);
}

async function resetPins(path: string) {
  if (busy || updateBusy) return;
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
  if (busy || updateBusy) return;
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
  if (busy || updateBusy) return;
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
  if (busy || updateBusy) return;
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

async function reloadData() {
  if (busy || updateBusy) return;
  busy = true;
  confirmRestore = false;
  render();
  try {
    const next = await call('app_get_report', {});
    if (next) {
      report = next;
      if (next.locale !== undefined) userLocale = next.locale ?? null;
      applyEffectiveLocale();
      toast(t('toast_reloaded'));
    }
  } finally {
    busy = false;
    render();
    if (modalFile || updateModalOpen) renderModal();
  }
}

async function switchLocale(val: string) {
  const prev = userLocale;
  const next = val === 'auto' ? null : val;
  userLocale = next;
  applyEffectiveLocale();
  render();
  if (modalFile || updateModalOpen) renderModal();
  const res = await callRaw<{locale?: string | null}>('app_set_locale', {locale: next ?? 'auto'});
  if (res) {
    if (report && userLocale === next) report.locale = res.locale ?? null;
  } else if (userLocale === next) {
    userLocale = prev;
    applyEffectiveLocale();
    render();
    if (modalFile || updateModalOpen) renderModal();
  }
}

async function openExternalUrl(url: string) {
  if (!/^https:\/\//i.test(url)) return;
  if (canOpenLinks) {
    try {
      const res = await app.openLink({url});
      if (!res?.isError) return;
    } catch { /* fall through to copy */ }
  }
  const ok = await copyText(url);
  toast(ok ? t('url_copied') : url);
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
  return 'file://' + (norm.startsWith('/') ? '' : '/') + encodeURI(norm).replace(/#/g, '%23').replace(/\?/g, '%3F');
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
  if (busy || updateBusy) return;
  busy = true;
  try {
    const data = await callRaw<{file?: OpenedFile}>('app_read_file', {path});
    if (!data?.file) return;
    closePopover();
    updateModalOpen = false;
    modalFile = data.file;
    modalError = '';
    renderModal();
    const focusTarget = document.getElementById(modalFile.editable ? 'file-editor' : 'btn-close-modal');
    focusTarget?.focus({preventScroll: true});
  } finally {
    busy = false;
  }
}

async function saveKitsFromModal() {
  if (busy || updateBusy || !modalFile?.editable) return;
  const editor = document.getElementById('file-editor') as HTMLTextAreaElement | null;
  if (!editor) return;
  const content = editor.value;
  modalFile = {...modalFile, content};
  try {
    const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Top-level JSON must be an object.');
    }
  } catch (e) {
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

async function wrapMcp(name: string) {
  if (busy) return;
  busy = true;
  render();
  try {
    const next = await call('app_wrap_mcp', {name});
    if (next) {
      report = next;
      pluginsOpen = true;
      const n = next.note;
      toast(t('toast_mcp_wrapped', {name: String(n?.name || name), plugin: String(n?.plugin || name)}));
    }
  } finally {
    busy = false;
    render();
  }
}

async function unwrapMcp(pluginId: string) {
  if (busy) return;
  busy = true;
  render();
  try {
    const next = await call('app_unwrap_mcp', {pluginId});
    if (next) {
      report = next;
      pluginsOpen = true;
      const n = next.note;
      toast(t('toast_mcp_unwrapped', {name: String(n?.name || pluginId)}));
    }
  } finally {
    busy = false;
    render();
  }
}

async function checkUpdates() {
  if (updateBusy || busy) return;
  updateBusy = 'check';
  render();
  if (updateModalOpen) renderModal();
  try {
    const res = await callRaw<{update?: UpdateInfo}>('app_check_update', {});
    if (res?.update) updateInfo = res.update;
  } finally {
    updateBusy = null;
    render();
    if (updateModalOpen) renderModal();
  }
}

async function runApplyUpdate() {
  if (updateBusy || busy) return;
  updateBusy = 'apply';
  render();
  if (updateModalOpen) renderModal();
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
    if (updateModalOpen) renderModal();
  }
}

function openUpdateModal() {
  closePopover();
  modalFile = null;
  modalError = '';
  updateModalOpen = true;
  if (!updateInfo && !updateBusy) void checkUpdates();
  else renderModal();
  document.getElementById('btn-close-modal')?.focus({preventScroll: true});
}

function closeModal() {
  if (!modalFile && !updateModalOpen) return;
  modalFile = null;
  modalError = '';
  updateModalOpen = false;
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

// ---------- hover / focus info popover ----------

let popShowTimer = 0;
let popHideTimer = 0;
let popKey = '';
let popPinned = false;

function buildPopoverHtml(kind: string, id: string): string {
  if (!report) return '';
  if (kind === 'kit' && view.kind === 'project') {
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const k = kitById(id);
    const s = p?.kits[id];
    if (!p || !k || !s) return '';
    const desc = kitDesc(k);
    const reason = kitReasonText(p, k);
    const anyActive = s.skills.length > 0;
    const dotCls = s.empty ? 'warn' : anyActive ? 'on' : '';
    const showChips = k.kind === 'kit' && !expandedKits.has(id);
    const missing = k.missingSkills ?? [];
    const chips = showChips && (k.skills.length || missing.length)
      ? `<div class="skill-chips">${k.skills.map((sn) => {
          const st = s.skillStates?.[sn] ?? {on: s.on, user: null};
          return `<span class="pop-chip ${st.on ? 'is-on' : 'is-off'}"><span class="dot" aria-hidden="true"></span><span>${esc(sn)}</span>${st.user !== null ? '<span class="skill-pin-mark" aria-hidden="true">✋</span>' : ''}</span>`;
        }).join('')}${missing.map((sn) => `<span class="skill-chip missing">! ${esc(sn)}</span>`).join('')}</div>`
      : '';
    const skillLabel = s.skills.length !== k.skills.length && k.skills.length > 0
      ? `${s.skills.length}/${k.skills.length}`
      : String(k.skills.length);
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span><strong>${esc(kitName(k))}</strong>
        <span class="state ${anyActive ? 'on' : ''}">${esc(t(anyActive ? 'st_on' : 'st_off'))}</span></div>
      ${desc ? `<p class="pop-desc">${esc(desc)}</p>` : ''}
      <div class="pop-reason"><span class="status-dot ${dotCls}" aria-hidden="true"></span><span>${esc(reason)}</span></div>
      ${chips ? `<div class="pop-sec"><span class="pop-sec-label">${esc(t('skill_count', {n: skillLabel}))}</span>${chips}</div>` : ''}`;
  }
  if (kind === 'skill-chip' && view.kind === 'project') {
    const sep = id.indexOf(':');
    if (sep < 0) return '';
    const kitId = id.slice(0, sep);
    const skillName = id.slice(sep + 1);
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const ks = p?.kits[kitId];
    const kitOn = Boolean(ks?.on);
    const st = ks?.skillStates?.[skillName] ?? {on: kitOn, user: null};
    const desc = report.skillDescriptions?.[skillName] ?? '';
    const statusKey = st.user !== null
      ? (st.on ? 'skill_pin_on' : 'skill_pin_off')
      : (st.on ? 'skill_on_kit' : 'skill_off_kit');
    const skillIco = renderSkillMiniIcon(skillName);
    return `<div class="pop-head">${skillIco}<code>${esc(skillName)}</code>
        <span class="state ${st.on ? 'on' : ''}">${esc(t(st.on ? 'st_on' : 'st_off'))}</span></div>
      ${desc ? `<p class="pop-desc">${esc(desc)}</p>` : ''}
      <div class="pop-reason"><span class="status-dot ${st.on ? 'on' : ''}" aria-hidden="true"></span><span>${esc(t(statusKey))}</span></div>`;
  }
  if (kind === 'plugin' && view.kind === 'project') {
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const pl = pluginById(id);
    if (!p || !pl) return '';
    const ps = p.plugins?.[pl.id] ?? {
      on: pl.enabled, auto: pl.enabled, user: null, locked: Boolean(pl.locked),
      globallyEnabled: pl.enabled, hasRule: Boolean(pl.hasRule), signals: [], looksFor: [],
    };
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark)}</span><strong>${esc(pl.name)}</strong>
        <span class="state ${ps.on ? 'on' : ''}">${esc(t(ps.on ? 'st_on' : 'st_off'))}</span></div>
      ${pl.description ? `<p class="pop-desc">${esc(pl.description)}</p>` : ''}
      <div class="pop-reason"><span class="status-dot ${ps.on ? 'on' : ''}" aria-hidden="true"></span><span>${esc(pluginReasonText(ps))}</span></div>`;
  }
  if (kind === 'plugin-global') {
    const pl = pluginById(id);
    if (!pl) return '';
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark)}</span><strong>${esc(pl.name)}</strong>
        <span class="state ${pl.enabled ? 'on' : ''}">${esc(t(pl.enabled ? 'st_on' : 'st_off'))}</span></div>
      ${pl.description ? `<p class="pop-desc">${esc(pl.description)}</p>` : ''}`;
  }
  if (kind === 'builtin') {
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">✨</span><strong>${esc(t('builtin_tools'))}</strong>
        <span class="state on">${esc(t('st_on'))}</span></div>
      <p class="pop-desc">${esc(t('builtin_tools_desc'))}</p>
      <div class="pop-reason"><span class="status-dot on" aria-hidden="true"></span><span>${esc(t('reason_always'))}</span></div>`;
  }
  if (kind === 'outside') {
    const k = kitById(id);
    const s = report.outside[id];
    if (!k || !s) return '';
    const desc = kitDesc(k);
    const chips = k.kind === 'kit' && !expandedKits.has(id) ? renderSkillChips(k) : '';
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span><strong>${esc(kitName(k))}</strong>
        <span class="state ${s.on ? 'on' : ''}">${esc(t(s.on ? 'st_on' : 'st_off'))}</span></div>
      ${desc ? `<p class="pop-desc">${esc(desc)}</p>` : ''}
      <div class="pop-reason"><span class="status-dot ${s.on ? 'on' : ''}" aria-hidden="true"></span><span>${esc(t(`why_${s.why}`))}</span></div>
      ${chips ? `<div class="pop-sec"><span class="pop-sec-label">${esc(t('skill_count', {n: k.skills.length}))}</span>${chips}</div>` : ''}`;
  }
  if (kind === 'project') {
    const p = report.projects.find((x) => x.path === id);
    if (!p) return '';
    const on = onKits(p);
    const usage = p.missing || !p.totalSkillCount
      ? ''
      : t('using_skills', {on: p.ignored ? p.totalSkillCount : p.activeSkillCount, total: p.totalSkillCount});
    const foundHtml = p.found.length
      ? `<div class="pop-sec"><span class="pop-sec-label">${esc(t('found_in_project'))}</span>
          <div class="skill-chips">${p.found.map((f) => `<span class="skill-chip">${esc(f)}</span>`).join('')}</div></div>`
      : '';
    const kitsHtml = on.length && !p.missing && !p.ignored
      ? `<div class="pop-sec"><div class="chips">${on.map((k) => `<span class="chip"><span>${renderIcon(k.logo, k.icon, 'chip-logo', k.logoDark)}</span><span>${esc(kitName(k))}</span></span>`).join('')}</div></div>`
      : '';
    return `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'kit-logo', p.logoDark)}</span><strong>${esc(p.name)}</strong>
        ${usage ? `<span class="state on">${esc(usage)}</span>` : ''}</div>
      <div class="pop-path">${esc(p.path)}</div>
      ${kitsHtml}${foundHtml}`;
  }
  return '';
}

function positionPopover(anchor: HTMLElement) {
  const pop = $('#popover');
  const rect = anchor.getBoundingClientRect();
  const margin = 12;
  const gap = 8;
  pop.style.left = `${margin}px`;
  pop.style.top = `${margin}px`;
  const popRect = pop.getBoundingClientRect();
  let left = rect.left;
  if (left + popRect.width > window.innerWidth - margin) {
    left = Math.max(margin, rect.right - popRect.width);
  }
  if (left + popRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - popRect.width - margin);
  }
  let top = rect.bottom + gap;
  if (top + popRect.height > window.innerHeight - margin && rect.top - popRect.height - gap >= margin) {
    top = rect.top - popRect.height - gap;
  } else if (top + popRect.height > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - popRect.height - margin);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function showPopover(anchor: HTMLElement, kind: string, id: string, pinned = false) {
  if (modalFile || updateModalOpen) return;
  const html = buildPopoverHtml(kind, id);
  if (!html) return;
  window.clearTimeout(popHideTimer);
  const pop = $('#popover');
  pop.innerHTML = html;
  pop.hidden = false;
  popKey = `${kind}:${id}`;
  popPinned = pinned;
  positionPopover(anchor);
}

function closePopover() {
  window.clearTimeout(popShowTimer);
  window.clearTimeout(popHideTimer);
  const pop = document.getElementById('popover');
  if (pop) pop.hidden = true;
  popKey = '';
  popPinned = false;
}

function scheduleHidePopover() {
  if (popPinned) return;
  window.clearTimeout(popShowTimer);
  window.clearTimeout(popHideTimer);
  popHideTimer = window.setTimeout(closePopover, 150);
}

// Only explicit info triggers (.info-btn and expanded .skill-toggle chips) open hover popovers —
// never sweeping across full cards or switches, so popovers never overlap or duplicate card content.
$('#main').addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch' || modalFile || updateModalOpen || popPinned) return;
  const trigger = (e.target as HTMLElement).closest<HTMLElement>('.info-btn[data-pop-kind], .skill-toggle[data-pop-kind]');
  if (!trigger) return;
  const kind = trigger.dataset.popKind!;
  const id = trigger.dataset.popId!;
  const key = `${kind}:${id}`;
  window.clearTimeout(popHideTimer);
  if (popKey === key && !$('#popover').hidden) return;
  window.clearTimeout(popShowTimer);
  const delay = trigger.classList.contains('info-btn') ? 90 : 220;
  popShowTimer = window.setTimeout(() => showPopover(trigger, kind, id, false), delay);
});

$('#main').addEventListener('pointerout', (e) => {
  if (popPinned) return;
  const trigger = (e.target as HTMLElement).closest<HTMLElement>('.info-btn[data-pop-kind], .skill-toggle[data-pop-kind]');
  if (!trigger) return;
  const related = e.relatedTarget as Node | null;
  if (related && (trigger.contains(related) || $('#popover').contains(related))) return;
  scheduleHidePopover();
});

$('#main').addEventListener('focusin', (e) => {
  if (popPinned) return;
  const trigger = (e.target as HTMLElement).closest<HTMLElement>('.info-btn[data-pop-kind], .skill-toggle[data-pop-kind]');
  if (!trigger || !trigger.matches(':focus-visible')) return;
  showPopover(trigger, trigger.dataset.popKind!, trigger.dataset.popId!, false);
});

$('#main').addEventListener('focusout', (e) => {
  if (popPinned) return;
  const trigger = (e.target as HTMLElement).closest<HTMLElement>('.info-btn[data-pop-kind], .skill-toggle[data-pop-kind]');
  if (!trigger) return;
  scheduleHidePopover();
});

$('#popover').addEventListener('pointerenter', () => window.clearTimeout(popHideTimer));
$('#popover').addEventListener('pointerleave', () => scheduleHidePopover());
$('#main').addEventListener('scroll', () => closePopover(), {passive: true});
window.addEventListener('resize', () => closePopover());

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target.id === 'modal-root') return closeModal();
  const el = target.closest<HTMLElement>('[data-go],[data-act]');
  if (!el) {
    if (!target.closest('#popover')) closePopover();
    if (expandedKits.size && !target.closest('.kit-card.kit-expanded')) {
      expandedKits.clear();
      render();
    }
    return;
  }
  const act = el.dataset.act;
  if (act === 'toggle-pop' && el.dataset.popKind && el.dataset.popId) {
    const kind = el.dataset.popKind;
    const id = el.dataset.popId;
    const key = `${kind}:${id}`;
    if (popPinned && popKey === key && !$('#popover').hidden) closePopover();
    else showPopover(el, kind, id, true);
    return;
  }
  const go = el.dataset.go;
  if (go === 'overview') return navigateTo({kind: 'overview'});
  if (go === 'outside') return navigateTo({kind: 'outside'});
  if (go === 'project' && el.dataset.path) return navigateTo({kind: 'project', path: el.dataset.path});

  const current = view.kind === 'project' ? view.path : undefined;
  if (act === 'reset' && current && el.dataset.kit) void setKit(current, el.dataset.kit, 'auto');
  else if (act === 'toggle-skill' && current && el.dataset.kit && el.dataset.skill) {
    const proj = report?.projects.find((x) => x.path === current);
    const ks = proj?.kits[el.dataset.kit];
    const skillName = el.dataset.skill;
    const curOn = ks?.skillStates?.[skillName]?.on ?? Boolean(ks?.on);
    const nextOn = !curOn;
    const anyKitOn = (report?.kits ?? []).some((k) => k.kind === 'kit' && k.skills.includes(skillName) && proj?.kits[k.id]?.on);
    const nextVal: 'on' | 'off' | 'auto' = nextOn === anyKitOn ? 'auto' : nextOn ? 'on' : 'off';
    void setKit(current, `skill:${skillName}`, nextVal);
  }
  else if (act === 'reset-pins' && current) void resetPins(current);
  else if (act === 'pause' && current) void setIgnored(current, true);
  else if (act === 'resume' && current) void setIgnored(current, false);
  else if (act === 'rescan' && current) void rescan(current);
  else if (act === 'rescan-all') void rescan();
  else if (act === 'reload') void reloadData();
  else if (act === 'open-update') openUpdateModal();
  else if (act === 'check-update') void checkUpdates();
  else if (act === 'apply-update') void runApplyUpdate();
  else if (act === 'open-github' && el.dataset.url) void openExternalUrl(el.dataset.url);
  else if (act === 'open' && el.dataset.path) void openFile(el.dataset.path);
  else if (act === 'open-ide' && el.dataset.path) void openInIdeTab(el.dataset.path);
  else if (act === 'copy-path' && el.dataset.path) {
    void copyText(el.dataset.path).then((ok) => toast(ok ? t('path_copied') : el.dataset.path!));
  }
  else if (act === 'close-modal') closeModal();
  else if (act === 'save-kits') void saveKitsFromModal();
  else if (act === 'wrap-mcp' && el.dataset.mcp) void wrapMcp(el.dataset.mcp);
  else if (act === 'unwrap-mcp' && el.dataset.plugin) void unwrapMcp(el.dataset.plugin);
  else if (act === 'retry') void loadInitial();
  else if (act === 'ask-restore') { confirmRestore = true; render(); }
  else if (act === 'cancel-restore') { confirmRestore = false; render(); }
  else if (act === 'confirm-restore') void restoreDefaults();
  else if (act === 'toggle-skills' && el.dataset.kit) {
    closePopover();
    const wasOpen = expandedKits.has(el.dataset.kit);
    expandedKits.clear();
    if (!wasOpen) expandedKits.add(el.dataset.kit);
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modalFile || updateModalOpen) {
      e.preventDefault();
      closeModal();
    } else if (!$('#popover').hidden) {
      e.preventDefault();
      closePopover();
    } else if (expandedKits.size) {
      e.preventDefault();
      expandedKits.clear();
      render();
    }
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.matches('.pcard[data-go="project"]')) {
    e.preventDefault();
    const p = e.target.dataset.path;
    if (p) navigateTo({kind: 'project', path: p});
  }
});

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.matches('#picker')) {
    const v = el.value;
    navigateTo(v.startsWith('p:') ? {kind: 'project', path: v.slice(2)} : {kind: v as 'overview' | 'outside'});
    return;
  }
  if (el.matches('.lang-select')) {
    void switchLocale(el.value);
    return;
  }
  if (el.matches('.switch[data-kit]') && view.kind === 'project') {
    void setKit(view.path, el.dataset.kit!, el.checked ? 'on' : 'off');
  }
});

// Partial DOM update on search input so Vietnamese/CJK IME composition is never interrupted.
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement;
  if (el.matches('#file-editor') && modalFile?.editable) {
    modalFile.content = el.value;
    return;
  }
  if (el.matches('#project-filter') && report) {
    closePopover();
    projectQuery = el.value;
    const grid = document.getElementById('overview-grid');
    if (grid) grid.innerHTML = renderProjectCards();
  } else if (el.matches('#kit-filter') && report && view.kind === 'project') {
    closePopover();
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

// Swap broken Plugin/Project/Skill logos back to their emoji fallback without inline handlers.
document.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !('fallback' in img.dataset)) return;
    const pair = img.closest('.logo-pair');
    if (pair) {
      const sibling = Array.from(pair.querySelectorAll('img')).find((other) => other !== img);
      if (sibling) {
        sibling.classList.remove('logo-light', 'logo-dark');
        sibling.classList.add('logo-single');
        pair.replaceWith(sibling);
        return;
      }
    }
    const fallback = img.dataset.fallback ?? '';
    if (!fallback) {
      (pair || img).remove();
      return;
    }
    const span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    if (img.classList.contains('always-logo')) span.className = 'always-emoji';
    span.textContent = fallback;
    (pair || img).replaceWith(span);
  },
  true,
);

// ---------- host wiring ----------

function applyContext(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale) {
    hostLocale = ctx.locale;
    if (userLocale === null) {
      applyEffectiveLocale();
      render();
      if (modalFile || updateModalOpen) renderModal();
    }
  }
}

function receive(data: unknown) {
  const r = data as Report | undefined;
  if (!r || !Array.isArray(r.projects)) return;
  report = r;
  if (r.locale !== undefined) {
    userLocale = r.locale ?? null;
    applyEffectiveLocale();
  }
  if (r.focus) {
    const hit = r.projects.find((p) => p.path === r.focus);
    if (hit) view = {kind: 'project', path: hit.path};
  }
  render();
}

applyEffectiveLocale();
$('#main').innerHTML = `<p class="loading">${esc(t('loading'))}</p>`;
app.ontoolresult = (res) => receive(res.structuredContent);
app.onhostcontextchanged = (ctx) => applyContext(ctx);

await app.connect();
const hostCaps = app.getHostCapabilities();
canOpenAuxPane = Boolean(hostCaps?.message);
canOpenLinks = Boolean(hostCaps?.openLinks);
applyContext(app.getHostContext());
if (!report) await loadInitial();
