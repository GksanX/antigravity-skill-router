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
type SkillPinState = {on: boolean; user: boolean | null; customExcluded?: boolean};
type KitState = {
  on: boolean; auto: boolean; user: boolean | null; empty?: boolean; customExcluded?: boolean;
  signals: string[]; looksFor: string[]; skills: string[];
  skillStates?: Record<string, SkillPinState>;
};
type PluginState = {
  on: boolean; auto: boolean; user: boolean | null; locked: boolean;
  globallyEnabled: boolean; hasRule: boolean; signals: string[]; looksFor: string[];
  customExcluded?: boolean; workspaceOnly?: boolean;
};
type Rule = {file: string; path: string; size: number; overLimit?: boolean};
type Msg = {code: string; [k: string]: unknown};
type PluginInfo = {
  id: string; name: string; description: string;
  logo?: string | null; logoDark?: string | null; icon?: string | null;
  enabled: boolean; locked?: boolean; hasRule?: boolean;
  mcpWrapped?: boolean; wrappedServerName?: string | null;
  source?: string; projectPath?: string;
};
type GlobalMcpInfo = {
  name: string; transport: 'stdio' | 'http' | 'unknown'; target: string; disabled: boolean;
};
type Project = {
  id: string; name: string; path: string; logo?: string | null; logoDark?: string | null;
  ignored: boolean; missing: boolean; blocked?: string;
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
  outside: Record<string, {on: boolean; why: 'personal' | 'missing' | 'project_only'}>;
  plugins: PluginInfo[];
  globalMcps?: GlobalMcpInfo[];
  notices: Msg[]; paths: {overrides: string; kits: string; personalSkills: string; skillDirs?: string[]; globalMcpConfig?: string};
  focus?: string; note?: Msg | null;
  scopeCheck?: {available: boolean; configuredCount?: number; runtimeCount?: number; diffNames?: string[]; configuredOn?: string[]; runtimeOn?: string[]; workspaceOnly?: string[]};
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

// Cohesive inline monochrome icons for UI chrome (Project/Kit domain logos and emojis stay untouched).
const ICON_PATHS = {
  home: '<path d="M2.5 7.2 8 2.5l5.5 4.7v6.1a.7.7 0 0 1-.7.7H9.8V9.8H6.2V14H3.2a.7.7 0 0 1-.7-.7z"/>',
  chat: '<path d="M3 3.5h10a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H6.5L3.3 14v-2.3H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/>',
  refresh: '<path d="M13.3 8A5.3 5.3 0 1 1 11.7 4.2"/><path d="M12.5 2v2.8H9.7"/>',
  download: '<path d="M8 2.5v8"/><path d="m4.8 7.5 3.2 3.2 3.2-3.2"/><path d="M2.5 13.5h11"/>',
  settings: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg2)"/><circle cx="10.5" cy="8" r="1.4" fill="var(--bg2)"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg2)"/>',
  plug: '<path d="M6 2.5v3.2M10 2.5v3.2M4.2 5.7h7.6v2.1a3.8 3.8 0 0 1-7.6 0zM8 11.6V14"/>',
  link: '<path d="M6.7 9.3a3 3 0 0 0 4.2 0l1.7-1.7a3 3 0 0 0-4.2-4.2l-1 1"/><path d="M9.3 6.7a3 3 0 0 0-4.2 0L3.4 8.4a3 3 0 0 0 4.2 4.2l1-1"/>',
  file: '<path d="M4 2.3h5.2L12.5 5.6v8.1a.7.7 0 0 1-.7.7H4.2a.7.7 0 0 1-.7-.7V3a.7.7 0 0 1 .5-.7z"/><path d="M9 2.5v3.3h3.3"/>',
  alert: '<path d="M8 2.4 14 13H2z"/><path d="M8 6.3v3.2"/><circle cx="8" cy="11.3" r=".5" fill="currentColor" stroke="none"/>',
  sparkles: '<path d="M8 2.2 9.2 6l3.8 1.2L9.2 8.4 8 12.2 6.8 8.4 3 7.2 6.8 6z"/><path d="M12.5 10.6 13 12l1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z"/>',
  pin: '<path d="M9.8 2.5 13.5 6.2l-1.5 1.5-1.1-.4-2.5 2.5.4 1.8-1.1 1.1-2.2-2.2-2.8 2.8 2.8-2.8-2.2-2.2 1.1-1.1 1.8.4 2.5-2.5-.4-1.1z"/>',
  info: '<circle cx="8" cy="8" r="5.7"/><path d="M8 7.3v3.4"/><circle cx="8" cy="5.1" r=".55" fill="currentColor" stroke="none"/>',
  chevDown: '<path d="m4.2 6.2 3.8 3.8 3.8-3.8"/>',
  chevRight: '<path d="m6.2 4.2 3.8 3.8-3.8 3.8"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  external: '<path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7.5 8.5"/><path d="M11.5 9v3.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H7"/>',
  search: '<circle cx="7.2" cy="7.2" r="4.5"/><path d="m10.7 10.7 2.8 2.8"/>',
} as const;
type IconName = keyof typeof ICON_PATHS;

function ico(name: IconName, extraCls = ''): string {
  const cls = extraCls ? `ui-ico ${extraCls}` : 'ui-ico';
  return `<svg class="${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.7.0';
const app = new App({name: 'Skill Router', version: APP_VERSION}, {});

let report: Report | null = null;
let view: View = {kind: 'overview'};
let busy = false;
let toastTimer = 0;
let toastRemaining = 4500;
let toastStartedAt = 0;
let toastPaused = false;
let toastOpen = false;
let undoAction: (() => void) | null = null;
let hostLocale: string | undefined = navigator.language;
let userLocale: string | null = null;
let locale = resolveLocale(hostLocale);
let dict: Dict = LOCALES[locale];
let pluginsOpen = false;
let confirmRestore = false;
type ProjectFilter = 'all' | 'pinned' | 'attention';
type KitFilter = 'all' | 'on' | 'off' | 'pinned';
let projectQuery = '';
let projectFilter: ProjectFilter = 'all';
let kitQuery = '';
let kitFilter: KitFilter = 'all';
let outsideQuery = '';
let modalFile: OpenedFile | null = null;
let modalInitialContent = '';
let modalError = '';
let modalConfirmDiscard = false;
let modalSaving = false;
let updateModalOpen = false;
let modalInvoker: HTMLElement | null = null;
let canOpenAuxPane = false;
let canOpenLinks = false;
let updateInfo: UpdateInfo | null = null;
let updateBusy: 'check' | 'apply' | null = null;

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
    `<option value="auto">${esc(t('lang_auto'))}</option>` +
    LOCALE_LABELS.map(([code, label]) => `<option value="${code}">${esc(label)}</option>`).join('')
  );
}
function syncChromeControls() {
  $('#picker-label').textContent = t('pick_project');
  $('#nav').setAttribute('aria-label', t('projects'));
  const hasUpd = updateInfo?.status === 'update_available' || updateInfo?.status === 'manual_update';
  const reloadBar = document.getElementById('btn-reload-bar') as HTMLButtonElement | null;
  if (reloadBar) {
    reloadBar.innerHTML = ico('refresh');
    reloadBar.disabled = busy || Boolean(updateBusy);
    reloadBar.title = t('reload_title');
    reloadBar.setAttribute('aria-label', t('reload_title'));
  }
  const updBar = document.getElementById('btn-update-bar') as HTMLButtonElement | null;
  if (updBar) {
    updBar.innerHTML = ico('download');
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
  const toastClose = document.getElementById('toast-close');
  if (toastClose) {
    toastClose.innerHTML = ico('close', 'ico-sm');
    toastClose.setAttribute('aria-label', t('close'));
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
  if (typeof m.file === 'string') p.file = m.file;
  const prefix = m.code === 'project_missing' || m.code === 'ignored_has_excludes' ? 'w_' : m.code === 'scope_blocked' ? '' : 'n_';
  return t(prefix + m.code, p);
}

// ---------- helpers ----------

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]!);
const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : `${new Intl.NumberFormat(locale, {maximumFractionDigits: 1}).format(n / 1024)} KB`;
const normSearch = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

function showLayer(el: HTMLElement, bringToFront = false) {
  el.hidden = false;
  el.classList.add('is-open');
  if (typeof el.showPopover === 'function') {
    try {
      if (bringToFront && el.matches(':popover-open')) el.hidePopover();
      if (!el.matches(':popover-open')) el.showPopover();
    } catch { /* keep class fallback */ }
  }
}
function hideLayer(el: HTMLElement) {
  if (typeof el.hidePopover === 'function') {
    try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* ignore */ }
  }
  el.classList.remove('is-open');
  el.hidden = true;
}
function isLayerOpen(el: HTMLElement | null): boolean {
  if (!el || el.hidden) return false;
  if (el.classList.contains('is-open')) return true;
  try { return el.matches(':popover-open'); } catch { return false; }
}

function btnStackHtml(idleHtml: string, busyHtml: string, loading: boolean): string {
  return `<span class="btn-stack" data-loading="${loading ? 'true' : 'false'}"><span class="btn-idle">${idleHtml}</span><span class="btn-busy" aria-hidden="${loading ? 'false' : 'true'}"><span class="spinner" aria-hidden="true"></span>${busyHtml}</span></span>`;
}

function sortedProjects(): Project[] {
  return (report?.projects ?? []).toSorted((a, b) => a.name.localeCompare(b.name, locale));
}
function onKits(p: Project): Kit[] {
  return (report?.kits ?? []).filter((k) => (p.kits[k.id]?.skills.length ?? 0) > 0);
}
function pinnedCount(p: Project): number {
  const hasPin = (u: boolean | null | undefined) => u !== null && u !== undefined;
  const kitPins = Object.values(p.kits).filter((k) => hasPin(k.user)).length;
  const childSkillPins = new Set<string>();
  for (const k of report?.kits ?? []) {
    if (k.kind !== 'kit') continue;
    const states = p.kits[k.id]?.skillStates ?? {};
    for (const [s, st] of Object.entries(states)) if (hasPin(st.user)) childSkillPins.add(s);
  }
  const pluginPins = Object.values(p.plugins ?? {}).filter((pl) => !pl.customExcluded && !pl.workspaceOnly && hasPin(pl.user)).length;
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

const isModalOpen = () => Boolean(modalFile || updateModalOpen);
const isModalDirty = () => Boolean(modalFile?.editable && modalFile.content !== modalInitialContent);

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
      return `<li><button type="button" class="nav" data-go="project" data-path="${esc(p.path)}"${current ? ' aria-current="page"' : ''} title="${esc(p.name)}">
        <span class="nav-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'nav-logo', p.logoDark)}</span><span class="nav-name">${esc(p.name)}</span>${badge}</button></li>`;
    })
    .join('');
  $('#nav').innerHTML = `
    <div class="brand">
      <div class="brand-top"><strong>Skill Router</strong><span class="ver-pill">v${esc(ver)}</span></div>
      <span class="muted small">${esc(t('subtitle'))}</span>
    </div>
    <div class="nav-scroll">
      <button type="button" class="nav" data-go="overview"${view.kind === 'overview' ? ' aria-current="page"' : ''}><span class="nav-ico" aria-hidden="true">${ico('home')}</span><span class="nav-name">${esc(t('overview'))}</span></button>
      <div class="nav-head" id="nav-projects-head">${esc(t('projects'))}</div>
      <ul class="nav-list" aria-labelledby="nav-projects-head">${items}</ul>
      <div class="nav-head" id="nav-other-head">${esc(t('other'))}</div>
      <button type="button" class="nav" data-go="outside"${view.kind === 'outside' ? ' aria-current="page"' : ''}><span class="nav-ico" aria-hidden="true">${ico('chat')}</span><span class="nav-name">${esc(t('outside'))}</span></button>
    </div>
    <div class="nav-foot">
      <div class="nav-actions">
        <button type="button" class="nav-btn" id="btn-reload-nav" data-act="reload" title="${esc(t('reload_title'))}" ${busy || updateBusy ? 'disabled' : ''}>${ico('refresh')}<span>${esc(t('reload'))}</span></button>
        <button type="button" class="nav-btn${hasUpd ? ' has-upd' : ''}" id="btn-update-nav" data-act="open-update" title="${esc(t('updates'))}" ${busy ? 'disabled' : ''}>${ico('download')}<span>${esc(t('updates'))}</span></button>
      </div>
      <select id="lang-picker-nav" class="lang-select" aria-label="${esc(t('language'))}">${localeOptionsHtml()}</select>
    </div>`;
  const navScroll = document.querySelector('#nav .nav-scroll');
  if (navScroll) navScroll.scrollTop = prevNavScroll;
  const langNav = document.getElementById('lang-picker-nav') as HTMLSelectElement | null;
  if (langNav) langNav.value = userLocale ?? 'auto';

  const sel = $<HTMLSelectElement>('#picker');
  sel.innerHTML =
    `<option value="overview">${esc(t('overview'))}</option>` +
    sortedProjects().map((p) => `<option value="p:${esc(p.path)}">${esc(p.name)}</option>`).join('') +
    `<option value="outside">${esc(t('outside'))}</option>`;
  sel.value = view.kind === 'project' ? `p:${view.path}` : view.kind;
  syncChromeControls();
}

function pluginReasonText(ps: PluginState): string {
  const mine = ps.user !== null && ps.user !== undefined;
  if (ps.workspaceOnly) return t('scope_project_only');
  if (ps.customExcluded) return t('scope_custom');
  if (!ps.globallyEnabled) return t('plugin_global_off_hint');
  if (ps.locked) return t('reason_always');
  if (ps.hasRule) return `${reasonText(ps)}${mine ? ` ${t('if_auto', {state: t(ps.auto ? 'state_on' : 'state_off')})}` : ''}`;
  return t('plugin_default_reason');
}

function renderInfoTrigger(kind: string, id: string, labelName: string): string {
  const key = `${kind}:${id}`;
  const expanded = popPinned && popKey === key && isLayerOpen(document.getElementById('popover'));
  return `<button type="button" class="card-info-btn" id="info-${esc(kind)}-${esc(id)}" data-act="pin-pop" data-pop-kind="${esc(kind)}" data-pop-id="${esc(id)}" aria-expanded="${expanded}" aria-controls="popover" aria-label="${esc(`${t('details')}: ${labelName}`)}" title="${esc(t('details'))}">${ico('info')}</button>`;
}

function pluginSwitchRow(pl: PluginInfo, ps: PluginState, globalView = false): string {
  const itemKey = `plugin:${pl.id}`;
  const id = `sw-pl-${pl.id}`;
  const mine = ps.user !== null && ps.user !== undefined;
  const disabled = ps.locked || !ps.globallyEnabled || Boolean(ps.customExcluded) || Boolean(ps.workspaceOnly);

  let badge: string;
  if (ps.workspaceOnly) {
    badge = `<span class="badge">${esc(t('scope_local', {names: pl.name || pl.id}))}</span>`;
  } else if (ps.customExcluded) {
    badge = `<span class="badge">${esc(t('scope_custom'))}</span>`;
  } else if (ps.locked) {
    badge = `<span class="badge">${esc(t('badge_required'))}</span>`;
  } else if (!ps.globallyEnabled) {
    badge = `<span class="badge">${esc(t('badge_global_off'))}</span>`;
  } else if (mine) {
    badge = `<span class="badge mine">${ico('pin', 'ico-sm')}${esc(t('badge_manual'))}</span><button type="button" class="link" data-act="reset" data-kit="${esc(itemKey)}">${esc(t(ps.hasRule ? 'reset_auto' : 'reset_default'))}</button>`;
  } else {
    badge = `<span class="badge">${ps.hasRule ? ico('sparkles', 'ico-sm') : ''}${esc(t(ps.hasRule ? 'badge_auto' : 'badge_default'))}</span>`;
  }

  return `<li class="card kit-card ${ps.on ? 'kit-on' : 'kit-off'}" data-pop-kind="plugin" data-pop-id="${esc(pl.id)}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${pl.logo ? renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark) : pl.icon ? esc(pl.icon) : ico('plug')}</span>
        <label for="${esc(id)}"><strong>${esc(pl.name)}</strong></label>
      </div>
      <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(itemKey)}"
        ${ps.on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
    </div>
    ${pl.description ? `<div class="kit-desc">${esc(pl.description)}</div>` : ''}
    <div class="kit-card-foot">
      ${badge}
      ${pl.mcpWrapped ? `<span class="badge">${esc(t('mcp_wrapped_badge'))}</span>${globalView ? `<button type="button" class="link" data-act="unwrap-mcp" data-plugin="${esc(pl.id)}">${esc(t('mcp_unwrap_btn'))}</button>` : ''}` : ''}
      ${renderInfoTrigger('plugin', pl.id, pl.name)}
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
          <span class="always-emoji" aria-hidden="true">${ico('link')}</span>
          <strong>${esc(m.name)}</strong>
          <span class="badge">${esc(m.transport)}</span>
          <span class="state ${m.disabled ? '' : 'on'}">${esc(t(m.disabled ? 'st_off' : 'st_on'))}</span>
        </span>
        <div class="mcp-global-foot">
          <span class="mcp-target">${esc(m.target || m.transport)}</span>
          <button type="button" class="btn subtle" data-act="wrap-mcp" data-mcp="${esc(m.name)}">${esc(t('mcp_wrap_btn'))}</button>
        </div>
      </li>`,
    )
    .join('');
  return `<div class="mcp-global-sec">
    <div class="mcp-global-head">${ico('link')}<strong>${esc(t('global_mcp_heading'))}</strong> <span class="badge">${mcps.length}</span></div>
    <p class="muted small">${esc(t('global_mcp_hint'))}</p>
    <ul class="always-list">${rows}</ul>
  </div>`;
}

function scopeBanner(): string {
  const sc = report?.scopeCheck;
  if (!sc) return '';
  if (!sc.available) return `<div class="alert info"><span>${esc(t('scope_unavailable'))}</span></div>`;
  if (sc.diffNames?.length) return `<div class="alert" role="status"><span class="alert-msg">${ico('alert')}<span>${esc(t('scope_diff', {names: list(sc.diffNames)}))}</span></span></div>`;
  return `<div class="alert info" role="status"><span>${esc(t('scope_match', {n: sc.runtimeCount ?? 0}))}</span></div>`;
}

function pluginsBlock(project: Project | null = null): string {
  if (project?.missing || project?.ignored) return '';
  const allPlugins = report?.plugins ?? [];
  if (project && !project.missing && !project.ignored) {
    const plugins = allPlugins.filter((pl) => pl.source !== 'workspace' || pl.projectPath === project.path);
    const activeCount = plugins.filter((pl) => project.plugins?.[pl.id]?.on).length;
    const rows = plugins
      .map((pl) => {
        const ps = project.plugins?.[pl.id] ?? {
          on: pl.enabled, auto: pl.enabled, user: null, locked: Boolean(pl.locked),
          globallyEnabled: pl.enabled, hasRule: Boolean(pl.hasRule), signals: [], looksFor: [],
        };
        return pluginSwitchRow(pl, ps, false);
      })
      .join('');
    return `<details class="always"${pluginsOpen ? ' open' : ''}>
      <summary>
        ${ico('chevRight', 'summary-chev')}
        <strong class="summary-title">${ico('plug')}${esc(t('always_on'))}</strong>
        <span class="badge">${esc(t('plugins_count', {on: activeCount, total: plugins.length}))}</span>
        <span class="muted small">${esc(t('plugins_project_sub'))}</span>
      </summary>
      <p class="muted small">${esc(t('plugins_project_hint'))}</p>
      <ul class="kit-grid always-switches">
        <li class="card kit-card kit-on" data-pop-kind="builtin" data-pop-id="builtin">
          <div class="kit-card-top">
            <div class="kit-card-head">
              <span class="kit-icon" aria-hidden="true">${ico('sparkles')}</span>
              <strong>${esc(t('builtin_tools'))}</strong>
            </div>
            <span class="state on">${esc(t('st_on'))}</span>
          </div>
          <div class="kit-desc">${esc(t('builtin_tools_desc'))}</div>
          <div class="kit-card-foot">
            <span class="badge">${esc(t('badge_required'))}</span>
            ${renderInfoTrigger('builtin', 'builtin', t('builtin_tools'))}
          </div>
        </li>
        ${rows}
      </ul>
    </details>`;
  }

  const plugins = allPlugins.filter((p) => p.source !== 'workspace');
  const enabledCount = plugins.filter((p) => p.enabled).length;
  const rows = plugins
    .map(
      (p) => `<li class="${p.enabled ? '' : 'plugin-off'}" data-pop-kind="plugin-global" data-pop-id="${esc(p.id)}">
        <span class="always-head">
          ${p.logo ? renderIcon(p.logo, p.icon || '🔌', 'always-logo', p.logoDark) : p.icon ? `<span class="always-emoji" aria-hidden="true">${esc(p.icon)}</span>` : `<span class="always-emoji" aria-hidden="true">${ico('plug')}</span>`}
          <strong>${esc(p.name)}</strong>
          ${p.mcpWrapped ? `<span class="badge">${esc(t('mcp_wrapped_badge'))}</span>` : ''}
          <span class="state ${p.enabled ? 'on' : ''}">${esc(t(p.enabled ? 'st_on' : 'st_off'))}</span>
        </span>
        <span class="muted kit-desc">${esc(p.description)}</span>
        <div class="always-foot">
          ${p.mcpWrapped ? `<button type="button" class="link" data-act="unwrap-mcp" data-plugin="${esc(p.id)}">${esc(t('mcp_unwrap_btn'))}</button>` : ''}
          ${renderInfoTrigger('plugin-global', p.id, p.name)}
        </div>
      </li>`,
    )
    .join('');
  return `<details class="always"${pluginsOpen ? ' open' : ''}>
    <summary>
      ${ico('chevRight', 'summary-chev')}
      <strong class="summary-title">${ico('plug')}${esc(t('always_on'))}</strong>
      <span class="badge">${esc(t('plugins_count', {on: enabledCount, total: plugins.length}))}</span>
      <span class="muted small">${esc(t('always_on_sub'))}</span>
    </summary>
    <p class="muted small">${esc(t('always_on_hint'))}</p>
    <ul class="always-list">
      <li data-pop-kind="builtin" data-pop-id="builtin">
        <span class="always-head">
          <span class="always-emoji" aria-hidden="true">${ico('sparkles')}</span>
          <strong>${esc(t('builtin_tools'))}</strong>
          <span class="state on">${esc(t('st_on'))}</span>
        </span>
        <span class="muted kit-desc">${esc(t('builtin_tools_desc'))}</span>
        <div class="always-foot">${renderInfoTrigger('builtin', 'builtin', t('builtin_tools'))}</div>
      </li>
      ${rows}
    </ul>
    ${globalMcpsSection()}
  </details>`;
}

function renderEmptyMatches(target: 'project' | 'kit' | 'outside'): string {
  return `<div class="card empty-state">
    <span>${esc(t('no_matches'))}</span>
    <button type="button" class="btn subtle" data-act="clear-filter" data-target="${target}">${esc(t('clear_filter'))}</button>
  </div>`;
}

function shortPath(full: string): string {
  const parts = full.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 2) return full;
  return `…/${parts.slice(-2).join('/')}`;
}

function projectNeedsAttention(p: Project): boolean {
  return p.missing || p.ignored || p.warnings.length > 0;
}

function rankedOnKits(p: Project): Kit[] {
  const rank = (k: Kit) => {
    if (k.kind !== 'kit') return 2;
    return p.kits[k.id]?.signals.includes('always') ? 1 : 0;
  };
  return onKits(p).toSorted((a, b) => rank(a) - rank(b));
}

function renderProjectRows(): {html: string; shown: number; total: number} {
  const all = sortedProjects();
  if (!all.length) return {html: `<div class="card empty-state"><span>${esc(t('empty_projects'))}</span></div>`, shown: 0, total: 0};
  const q = normSearch(projectQuery.trim());
  const filtered = all.filter((p) => {
    if (projectFilter === 'pinned' && pinnedCount(p) === 0) return false;
    if (projectFilter === 'attention' && !projectNeedsAttention(p)) return false;
    if (!q) return true;
    return normSearch(`${p.name} ${p.path}`).includes(q);
  });
  if (!filtered.length) return {html: renderEmptyMatches('project'), shown: 0, total: all.length};
  const rows = filtered
    .map((p) => {
      const on = rankedOnKits(p);
      const pinned = pinnedCount(p);
      const visibleChips = on.slice(0, 2);
      const hiddenChips = on.slice(2);
      const kitsHtml = p.missing
        ? `<span class="badge warn">${esc(t('missing_card'))}</span>`
        : p.ignored
          ? `<span class="badge">${esc(t('ignored_card'))}</span>`
          : visibleChips
              .map((k) => {
                const name = kitName(k);
                return `<span class="chip" title="${esc(name)}"><span>${renderIcon(k.logo, k.icon, 'chip-logo', k.logoDark)}</span><span class="chip-text">${esc(name)}</span></span>`;
              })
              .join('') +
              (hiddenChips.length
                ? `<span class="chip chip-more" title="${esc(hiddenChips.map((k) => kitName(k)).join(', '))}">+${hiddenChips.length}</span>`
                : '') || `<span class="muted small">${esc(t('base_only'))}</span>`;
      const warnHtml = !p.missing && !p.ignored && p.warnings.length
        ? `<span class="warn-dot">${ico('alert', 'ico-sm')}${esc(t('needs_attention'))}</span>`
        : '';
      const pinHtml = pinned > 0
        ? `<span class="prow-pin" title="${esc(t('pinned_count', {n: pinned}))}">${ico('pin', 'ico-sm')}<span>${pinned}</span></span>`
        : '';
      const countHtml = !p.missing && !p.ignored && p.totalSkillCount
        ? `<span class="prow-count" title="${esc(t('using_skills', {on: p.activeSkillCount, total: p.totalSkillCount}))}">${p.activeSkillCount}/${p.totalSkillCount}</span>`
        : '';
      return `<button type="button" class="prow${p.missing || p.ignored ? ' prow-muted' : ''}" data-go="project" data-path="${esc(p.path)}">
        <span class="prow-id">
          <span class="prow-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'prow-logo', p.logoDark)}</span>
          <span class="prow-names">
            <strong title="${esc(p.name)}">${esc(p.name)}</strong>
            <span class="prow-path" title="${esc(p.path)}">${esc(shortPath(p.path))}</span>
          </span>
        </span>
        <span class="prow-kits">${kitsHtml}</span>
        <span class="prow-meta">${warnHtml}${pinHtml}${countHtml}<span class="prow-chev" aria-hidden="true">${ico('chevRight', 'ico-sm')}</span></span>
      </button>`;
    })
    .join('');
  return {html: `<div class="prow-list">${rows}</div>`, shown: filtered.length, total: all.length};
}

function restoreFooter(): string {
  if (!report!.projects.some((p) => !p.missing)) return '';
  const actions = confirmRestore
    ? `<div class="restore-confirm-row">
         <span class="small" id="restore-confirm-msg">${esc(t('restore_confirm'))}</span>
         <button type="button" class="btn danger" id="btn-confirm-restore" data-act="confirm-restore" ${busy ? 'disabled' : ''}>${esc(t('confirm'))}</button>
         <button type="button" class="btn primary" id="btn-cancel-restore" data-act="cancel-restore" aria-describedby="restore-confirm-msg" ${busy ? 'disabled' : ''}>${esc(t('cancel'))}</button>
       </div>`
    : `<button type="button" class="btn subtle" id="btn-restore" data-act="ask-restore" ${busy ? 'disabled' : ''}>${esc(t('restore_defaults'))}</button>`;
  return `<section class="restore-section"><div class="card restore-card">
    <div class="restore-copy">
      <strong class="small">${esc(t('restore_defaults'))}</strong>
      <span class="muted small">${esc(t('restore_hint'))}</span>
    </div>
    <div class="restore-actions">${actions}</div>
  </div></section>`;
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
  const checking = updateBusy === 'check';
  const applying = updateBusy === 'apply';
  const applyBtn = updateInfo?.canApply
    ? `<button type="button" class="btn primary" id="btn-apply-update-modal" data-act="apply-update" aria-busy="${applying}" aria-disabled="${Boolean(updateBusy || busy)}">${btnStackHtml(esc(t('update_now')), esc(t('updating_now')), applying)}</button>`
    : '';
  const releaseUrl = repoUrl
    ? (updateInfo?.status === 'manual_update' || updateInfo?.status === 'non_git'
        ? `${repoUrl.replace(/\/+$/, '')}/releases`
        : repoUrl)
    : null;
  const ghBtn = releaseUrl
    ? `<button type="button" class="btn subtle" data-act="open-github" data-url="${esc(releaseUrl)}">${esc(t('open_github'))}${ico('external', 'ico-sm')}</button>`
    : '';
  const checkBtn = `<button type="button" class="btn subtle" id="btn-check-update-modal" data-act="check-update" aria-busy="${checking}" aria-disabled="${Boolean(updateBusy || busy)}">${btnStackHtml(esc(t('check_update')), esc(t('checking_update')), checking)}</button>`;
  return {ver, statusClass, statusLine, commits, applyBtn, ghBtn, checkBtn};
}

function renderFilterInput(id: string, value: string, placeholder: string): string {
  return `<div class="filter-wrap"><span class="filter-ico" aria-hidden="true">${ico('search')}</span><input type="search" id="${id}" class="filter-input" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></div>`;
}

function renderOverview(): string {
  const projects = report!.projects;
  const kitGroupCount = report!.kits.filter((k) => k.kind === 'kit').length;
  const notices = (report?.notices ?? []).map((n) => `<div class="alert" role="status"><span class="alert-msg">${ico('alert')}<span>${esc(msgText(n))}</span></span></div>`).join('');
  const emptyNote = !report!.kits.length
    ? `<div class="alert info"><span>${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</span></div>`
    : '';
  const stats = kitGroupCount
    ? t('stats_summary_kits', {projects: projects.length, kits: kitGroupCount, skills: report!.totalPersonalSkills})
    : t('stats_summary', {projects: projects.length, skills: report!.totalPersonalSkills});
  const pinnedTotal = projects.filter((p) => pinnedCount(p) > 0).length;
  const attentionTotal = projects.filter(projectNeedsAttention).length;
  const segButtons = [
    `<button type="button" class="seg-btn" data-act="set-project-filter" data-val="all" aria-pressed="${projectFilter === 'all'}"><span>${esc(t('filter_all'))}</span><span class="seg-count">${projects.length}</span></button>`,
    `<button type="button" class="seg-btn" data-act="set-project-filter" data-val="pinned" aria-pressed="${projectFilter === 'pinned'}"><span>${esc(t('filter_pinned'))}</span><span class="seg-count">${pinnedTotal}</span></button>`,
    ...(attentionTotal > 0 || projectFilter === 'attention'
      ? [`<button type="button" class="seg-btn" data-act="set-project-filter" data-val="attention" aria-pressed="${projectFilter === 'attention'}"><span>${esc(t('filter_attention'))}</span><span class="seg-count">${attentionTotal}</span></button>`]
      : []),
  ].join('');
  const filterInput = projects.length > 5 || projectQuery.length > 0
    ? renderFilterInput('project-filter', projectQuery, t('filter_projects'))
    : '';
  const toolbar = projects.length > 0
    ? `<div class="toolbar-row"><div class="seg-group" id="project-seg" role="group" aria-label="${esc(t('projects'))}">${segButtons}</div>${filterInput}</div>`
    : '';
  const kitsBtn = `<button type="button" class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">${ico('settings')}<span>${esc(t('open_kits_file'))}</span></button>`;
  const scopeBtn = `<button type="button" class="btn subtle" data-act="check-scope" ${busy ? 'disabled' : ''}>${esc(t('scope_check'))}</button>`;
  const syncBtn = `<button type="button" class="btn" id="btn-rescan-all" data-act="rescan-all" aria-disabled="${busy}">${btnStackHtml(`${ico('refresh')}<span>${esc(t('rescan_all'))}</span>`, esc(t('rescan_all')), false)}</button>`;
  const rows = renderProjectRows();
  return `<header class="head">
      <div class="head-main">
        <div class="head-title-row"><h1>${esc(t('overview'))}</h1><span class="stats-pill">${esc(stats)}</span></div>
        <p class="muted">${esc(t('overview_intro'))}</p>
      </div>
      <div class="head-actions">${kitsBtn}${scopeBtn}${syncBtn}</div>
    </header>
    ${toolbar}
    <div id="filter-status" class="sr-only" aria-live="polite"></div>
    ${notices}${scopeBanner()}${emptyNote}
    <div id="overview-grid" class="overview-wrap">${rows.html}</div>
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
        const pinned = st.user !== null && st.user !== undefined;
        const customExcluded = Boolean(st.customExcluded);
        const statusKey = pinned
          ? (st.on ? 'skill_pin_on' : 'skill_pin_off')
          : (st.on ? 'skill_on_kit' : 'skill_off_kit');
        const desc = report?.skillDescriptions?.[s] ?? '';
        const tip = desc ? `${desc} (${t(statusKey)})` : t(statusKey);
        return `<button type="button" class="skill-toggle ${st.on ? 'is-on' : 'is-off'}${pinned ? ' is-pin' : ''}"
          id="sk-${esc(k.id)}-${esc(s)}" data-act="toggle-skill" data-kit="${esc(k.id)}" data-skill="${esc(s)}"
          title="${esc(customExcluded ? t('scope_custom') : tip)}" aria-pressed="${st.on}" ${customExcluded ? 'disabled' : ''}>
          <span class="dot" aria-hidden="true"></span>${renderSkillMiniIcon(s)}<span>${esc(s)}</span>${pinned ? `<span class="skill-pin-mark" aria-hidden="true">${ico('pin', 'ico-sm')}</span>` : ''}
        </button>`;
      })
      .join('');
    const missHtml = missing.map((s) => `<span class="skill-chip missing">! ${esc(s)}</span>`).join('');
    return `<div class="skill-toggle-wrap">
      ${k.skills.length ? `<span class="skill-toggle-hint">${esc(t('skill_toggle_hint'))}</span>` : ''}
      <div class="skill-chips">${buttons}${missHtml}</div>
    </div>`;
  }
  return `<div class="skill-chips">${k.skills.map((s) => {
    const desc = report?.skillDescriptions?.[s] ?? '';
    return `<span class="skill-chip"${desc ? ` title="${esc(desc)}"` : ''}>${renderSkillMiniIcon(s)}${esc(s)}</span>`;
  }).join('')}${missing
    .map((s) => `<span class="skill-chip missing">! ${esc(s)}</span>`)
    .join('')}</div>`;
}

function kitReasonText(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  if (s.customExcluded) return t('scope_custom');
  const mine = s.user !== null && s.user !== undefined;
  const solo = k.kind === 'skill';
  if (s.empty) return t('kit_empty_hint');
  if (solo) return t('reason_default');
  return `${reasonText(s)}${mine ? ` ${t('if_auto', {state: t(s.auto ? 'state_on' : 'state_off')})}` : ''}`;
}

function kitRow(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  const mine = s.user !== null && s.user !== undefined;
  const solo = k.kind === 'skill';
  const empty = Boolean(s.empty);
  const customExcluded = Boolean(s.customExcluded);
  const missing = k.missingSkills ?? [];
  const totalInKit = k.skills.length + missing.length;
  const activeInKit = s.skills.length;
  const childPinned = !solo ? Object.values(s.skillStates ?? {}).filter((st) => st.user !== null && st.user !== undefined).length : 0;
  const partial = !solo && (childPinned > 0 || (activeInKit > 0 && activeInKit < k.skills.length));
  const countLabel = partial ? `${activeInKit}/${k.skills.length}` : String(k.skills.length);
  const popOpenHere = popPinned && popKey === `kit:${k.id}` && isLayerOpen(document.getElementById('popover'));
  const labelText = kitName(k);
  const trailingAction = !solo && totalInKit
    ? `<button type="button" class="skill-pill${partial ? ' partial' : ''}" id="pill-${esc(k.id)}" data-act="pin-pop" data-pop-kind="kit" data-pop-id="${esc(k.id)}" aria-expanded="${popOpenHere}" aria-controls="popover" title="${esc(t('skill_toggle_hint'))}"><span>${esc(t('skill_count', {n: countLabel}))}${missing.length ? ` · ${esc(t('missing_skill_count', {n: missing.length}))}` : ''}</span>${ico('chevDown', 'ico-sm pill-chev')}</button>`
    : renderInfoTrigger('kit', k.id, labelText);
  const badge = customExcluded
    ? `<span class="badge">${esc(t('scope_custom'))}</span>`
    : empty
    ? (missing.length
        ? `<span class="badge warn">${esc(t('missing_skill_count', {n: missing.length}))}</span>`
        : `<span class="badge">${esc(t('skill_count', {n: 0}))}</span>`)
    : mine || childPinned > 0
      ? `<span class="badge mine">${ico('pin', 'ico-sm')}${esc(t('badge_manual'))}</span><button type="button" class="link" data-act="reset" data-kit="${esc(k.id)}">${esc(t(solo ? 'reset_default' : 'reset_auto'))}</button>`
      : `<span class="badge">${!solo ? ico('sparkles', 'ico-sm') : ''}${esc(t(solo ? 'badge_default' : 'badge_auto'))}</span>`;
  const id = `sw-${k.id}`;
  const desc = kitDesc(k);
  const anyActive = activeInKit > 0;
  return `<li class="card kit-card ${anyActive ? 'kit-on' : 'kit-off'}" data-pop-kind="kit" data-pop-id="${esc(k.id)}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span>
        <label for="${esc(id)}"><strong>${esc(labelText)}</strong></label>
      </div>
      <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(k.id)}"
        ${s.on ? 'checked' : ''} ${empty || customExcluded ? 'disabled' : ''}>
    </div>
    ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
    <div class="kit-card-foot">
      ${empty ? '<span class="status-dot warn" aria-hidden="true"></span>' : ''}
      ${badge}
      ${trailingAction}
    </div>
  </li>`;
}

function kitIsPinned(p: Project, k: Kit): boolean {
  const s = p.kits[k.id];
  if (!s) return false;
  if (s.user !== null && s.user !== undefined) return true;
  if (k.kind === 'kit') {
    return Object.values(s.skillStates ?? {}).some((st) => st.user !== null && st.user !== undefined);
  }
  return false;
}

function kitIsOn(p: Project, k: Kit): boolean {
  return (p.kits[k.id]?.skills.length ?? 0) > 0;
}

function renderKitGroups(p: Project): {html: string; shown: number; total: number} {
  const total = report!.kits.length;
  if (!total) {
    return {html: `<div class="alert info"><span>${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</span></div>`, shown: 0, total: 0};
  }
  const q = kitQuery.trim();
  const visible = report!.kits.filter((k) => {
    if (kitFilter === 'on' && !kitIsOn(p, k)) return false;
    if (kitFilter === 'off' && kitIsOn(p, k)) return false;
    if (kitFilter === 'pinned' && !kitIsPinned(p, k)) return false;
    return matchesKit(k, q);
  });
  if (!visible.length) return {html: renderEmptyMatches('kit'), shown: 0, total};
  const groupedKits = visible.filter((k) => k.kind === 'kit');
  const soloSkills = visible.filter((k) => k.kind === 'skill');
  if (groupedKits.length && soloSkills.length) {
    return {
      html: `<div class="kit-group">
          <h3 class="group-head">${esc(t('personal_kits'))} <span class="muted">(${groupedKits.length})</span></h3>
          <ul class="kit-grid">${groupedKits.map((k) => kitRow(p, k)).join('')}</ul>
        </div>
        <div class="kit-group">
          <h3 class="group-head">${esc(t('individual_skills'))} <span class="muted">(${soloSkills.length})</span></h3>
          <ul class="kit-grid">${soloSkills.map((k) => kitRow(p, k)).join('')}</ul>
        </div>`,
      shown: visible.length,
      total,
    };
  }
  return {html: `<ul class="kit-grid">${visible.map((k) => kitRow(p, k)).join('')}</ul>`, shown: visible.length, total};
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
    ? p.warnings.map((w) => `<div class="alert" role="status"><span class="alert-msg">${ico('alert')}<span>${esc(msgText(w))}</span></span></div>`).join('')
    : '';
  const found = p.found.length
    ? `<p class="muted small found">${esc(t('found_in_project'))} ${p.found.map((f) => `<code>${esc(f)}</code>`).join(' ')}</p>`
    : '';
  const rules = p.rules.length
    ? `<section><h2 class="section-heading">${ico('file')}<span>${esc(t('project_rules'))}</span></h2><ul class="rules-grid">${p.rules
        .map((r) => {
          const over = r.overLimit || r.size > 24000;
          const warnBadge = over
            ? `<span class="badge warn" title="${esc(t('rule_over_limit'))}">${ico('alert', 'ico-sm')}&gt; 24 KB</span>`
            : '';
          return `<li class="card rule-card"><code title="${esc(r.file)}">${esc(r.file)}</code><span class="muted small">${fmtSize(r.size)}</span>${warnBadge}
          <button type="button" class="link" data-act="open" data-path="${esc(r.path)}">${esc(t('open_file'))}</button></li>`;
        })
        .join('')}</ul></section>`
    : '';

  const headerActions: string[] = [];
  if (!p.missing && pinned > 0 && !p.ignored) {
    headerActions.push(`<button type="button" class="btn subtle" data-act="reset-pins" ${busy ? 'disabled' : ''}>${esc(t('reset_all_pins', {n: pinned}))}</button>`);
  }
  if (!p.missing) {
    headerActions.push(`<button type="button" class="btn subtle" data-act="check-scope" ${busy ? 'disabled' : ''}>${esc(t('scope_check'))}</button>`);
    headerActions.push(
      p.ignored
        ? `<button type="button" class="btn" data-act="resume" ${busy ? 'disabled' : ''}>${esc(t('resume_routing'))}</button>`
        : `<button type="button" class="btn subtle" data-act="pause" ${busy ? 'disabled' : ''}>${esc(t('pause_routing'))}</button>`,
    );
    if (!p.ignored) {
      headerActions.push(`<button type="button" class="btn" id="btn-rescan-project" data-act="rescan" aria-disabled="${busy}">${btnStackHtml(`${ico('refresh')}<span>${esc(t('rescan_project'))}</span>`, esc(t('rescan_project')), false)}</button>`);
    }
  }

  let body: string;
  if (p.missing) body = `<div class="alert"><span class="alert-msg">${ico('alert')}<span>${esc(t('missing_body'))}</span></span></div>`;
  else if (p.ignored) {
    body = `<div class="alert info"><span>${esc(t('ignored_body'))}</span></div>`;
  } else if (p.blocked) {
    body = `<div class="alert"><span class="alert-msg">${ico('alert')}<span>${esc(t('scope_blocked', {file: p.blocked}))}</span></span></div>`;
  } else {
    const allKits = report!.kits;
    const onCount = allKits.filter((k) => kitIsOn(p, k)).length;
    const offCount = allKits.length - onCount;
    const pinCount = allKits.filter((k) => kitIsPinned(p, k)).length;
    const kitSeg = allKits.length > 0
      ? `<div class="seg-group" id="kit-seg" role="group" aria-label="${esc(t('kits_for_project'))}">
          <button type="button" class="seg-btn" data-act="set-kit-filter" data-val="all" aria-pressed="${kitFilter === 'all'}"><span>${esc(t('filter_all'))}</span><span class="seg-count">${allKits.length}</span></button>
          <button type="button" class="seg-btn" data-act="set-kit-filter" data-val="on" aria-pressed="${kitFilter === 'on'}"><span>${esc(t('st_on'))}</span><span class="seg-count">${onCount}</span></button>
          <button type="button" class="seg-btn" data-act="set-kit-filter" data-val="off" aria-pressed="${kitFilter === 'off'}"><span>${esc(t('st_off'))}</span><span class="seg-count">${offCount}</span></button>
          <button type="button" class="seg-btn" data-act="set-kit-filter" data-val="pinned" aria-pressed="${kitFilter === 'pinned'}"><span>${esc(t('filter_pinned'))}</span><span class="seg-count">${pinCount}</span></button>
        </div>`
      : '';
    const filterBox = allKits.length > 5 || kitQuery.length > 0
      ? renderFilterInput('kit-filter', kitQuery, t('filter_kits'))
      : '';
    const kitsBtn = `<button type="button" class="btn subtle" data-act="open" data-path="${esc(report!.paths.kits)}">${ico('settings')}<span>${esc(t('open_kits_file'))}</span></button>`;
    const groups = renderKitGroups(p);
    body = `<section class="kits-sec">
        <div class="sec-bar">
          <div class="sec-head"><h2>${esc(t('kits_for_project'))}</h2><p class="muted small sec-hint">${esc(t('switch_hint'))}</p></div>
          <div class="sec-tools">${kitsBtn}</div>
        </div>
        ${allKits.length > 0 ? `<div class="toolbar-row">${kitSeg}${filterBox}</div>` : ''}
        <div id="filter-status" class="sr-only" aria-live="polite"></div>
        <div id="kits-body">${groups.html}</div>
      </section>`;
  }

  return `<header class="head">
      <div class="title-row"><span class="big-icon" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'big-logo', p.logoDark)}</span>
      <div><h1>${esc(p.name)}</h1>
      <p class="muted small">${esc(usage)}<span class="path">${esc(p.path)}</span></p></div></div>
      <div class="head-actions">${headerActions.join('')}</div>
    </header>
    ${warn}${scopeBanner()}${found}${body}${rules}${p.blocked ? '' : pluginsBlock(p)}`;
}

function renderOutsideCard(k: Kit): string {
  const s = report!.outside[k.id];
  const solo = k.kind === 'skill';
  const missing = k.missingSkills ?? [];
  const labelText = kitName(k);
  const popOpenHere = popPinned && popKey === `outside:${k.id}` && isLayerOpen(document.getElementById('popover'));
  const trailingAction = !solo && (k.skills.length || missing.length)
    ? `<button type="button" class="skill-pill" id="pill-out-${esc(k.id)}" data-act="pin-pop" data-pop-kind="outside" data-pop-id="${esc(k.id)}" aria-expanded="${popOpenHere}" aria-controls="popover"><span>${esc(t('skill_count', {n: k.skills.length}))}${missing.length ? ` · ${esc(t('missing_skill_count', {n: missing.length}))}` : ''}</span>${ico('chevDown', 'ico-sm pill-chev')}</button>`
    : renderInfoTrigger('outside', k.id, labelText);
  const desc = kitDesc(k);
  const dotCls = !s?.on && missing.length ? 'warn' : s?.on ? 'on' : '';
  return `<li class="card kit-card ${s?.on ? 'kit-on' : 'kit-off'}" data-pop-kind="outside" data-pop-id="${esc(k.id)}">
    <div class="kit-card-top">
      <div class="kit-card-head">
        <span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span>
        <strong>${esc(labelText)}</strong>
      </div>
      <span class="state ${s?.on ? 'on' : ''}">${esc(t(s?.on ? 'st_on' : 'st_off'))}</span>
    </div>
    ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
    <div class="kit-card-foot">
      <span class="status-dot ${dotCls}" aria-hidden="true"></span>
      ${trailingAction}
    </div>
  </li>`;
}

function renderOutsideGroups(): {html: string; shown: number; total: number} {
  const total = report!.kits.length;
  if (!total) return {html: '', shown: 0, total: 0};
  const q = outsideQuery.trim();
  const visible = q ? report!.kits.filter((k) => matchesKit(k, q)) : report!.kits;
  if (!visible.length) return {html: renderEmptyMatches('outside'), shown: 0, total};
  const groupedKits = visible.filter((k) => k.kind === 'kit');
  const soloSkills = visible.filter((k) => k.kind === 'skill');
  if (groupedKits.length && soloSkills.length) {
    return {
      html: `<div class="kit-group"><h3 class="group-head">${esc(t('personal_kits'))} <span class="muted">(${groupedKits.length})</span></h3>
          <ul class="kit-grid">${groupedKits.map(renderOutsideCard).join('')}</ul></div>
        <div class="kit-group"><h3 class="group-head">${esc(t('individual_skills'))} <span class="muted">(${soloSkills.length})</span></h3>
          <ul class="kit-grid">${soloSkills.map(renderOutsideCard).join('')}</ul></div>`,
      shown: visible.length,
      total,
    };
  }
  return {html: `<ul class="kit-grid">${visible.map(renderOutsideCard).join('')}</ul>`, shown: visible.length, total};
}

function renderOutside(): string {
  const groups = renderOutsideGroups();
  const filterBox = report!.kits.length > 6 || outsideQuery.length > 0
    ? renderFilterInput('outside-filter', outsideQuery, t('filter_kits'))
    : '';
  const body = report!.kits.length
    ? `<section class="kits-sec">
        <div class="sec-bar">
          <div class="sec-head"><h2>${esc(t('loaded_now'))}</h2></div>
          ${filterBox ? `<div class="sec-tools">${filterBox}</div>` : ''}
        </div>
        <div id="filter-status" class="sr-only" aria-live="polite"></div>
        <div id="outside-body">${groups.html}</div>
      </section>`
    : '';
  return `<header class="head"><div class="title-row"><span class="big-icon" aria-hidden="true">${ico('chat', 'ico-lg')}</span>
      <div><h1>${esc(t('outside'))}</h1><p class="muted">${esc(t('outside_sub'))}</p></div></div><div class="head-actions"><button type="button" class="btn subtle" data-act="check-scope" ${busy ? 'disabled' : ''}>${esc(t('scope_check'))}</button></div></header>
    <div class="alert info"><span>${esc(t('outside_info'))}</span></div>
    ${scopeBanner()}${body}
    ${pluginsBlock(null)}`;
}

// ---------- native <dialog> modals ----------

function modalFootHtml(): string {
  if (!modalFile?.editable) return '';
  if (modalConfirmDiscard) {
    return `<div class="modal-dirty-bar">
      <span class="modal-dirty-msg" id="modal-dirty-msg">${esc(t('unsaved_confirm'))}</span>
      <div class="modal-dirty-actions">
        <button type="button" class="btn danger" id="btn-discard-changes" data-act="discard-modal">${esc(t('discard_changes'))}</button>
        <button type="button" class="btn primary" id="btn-keep-editing" data-act="keep-editing" aria-describedby="modal-dirty-msg">${esc(t('keep_editing'))}</button>
      </div>
    </div>`;
  }
  return `<button type="button" class="btn subtle" data-act="close-modal" ${modalSaving ? 'disabled' : ''}>${esc(t('cancel'))}</button>
    <button type="button" class="btn primary" id="btn-save-kits" data-act="save-kits" aria-busy="${modalSaving}" aria-disabled="${modalSaving}">${btnStackHtml(esc(t('save_apply')), esc(t('save_apply')), modalSaving)}</button>`;
}

function syncModalErrorSlot() {
  const slot = document.getElementById('modal-error');
  if (!slot) return;
  if (!modalError) {
    slot.replaceChildren();
    return;
  }
  slot.innerHTML = `<div class="alert danger" role="alert"><span class="alert-msg">${ico('alert')}<span>${esc(modalError)}</span></span></div>`;
}

function syncModalFooter() {
  const foot = document.getElementById('modal-foot');
  if (foot) foot.innerHTML = modalFootHtml();
}

function renderModal({preserveEditor = false} = {}) {
  const dialog = $<HTMLDialogElement>('#modal-dialog');
  if (updateModalOpen) {
    const {ver, statusClass, statusLine, commits, applyBtn, ghBtn, checkBtn} = updateStatusParts();
    const existingBody = document.getElementById('update-modal-body');
    const existingFoot = document.getElementById('update-modal-foot');
    if (dialog.open && existingBody && existingFoot) {
      existingBody.innerHTML = `<p class="${statusClass}" style="margin:0">${esc(statusLine)}</p>${commits}`;
      existingFoot.innerHTML = `${checkBtn}${applyBtn}<button type="button" class="btn subtle" data-act="close-modal">${esc(t('close'))}</button>`;
      return;
    }
    dialog.innerHTML = `<div class="modal-head">
        <div class="modal-title">
          <h1 id="modal-heading" class="modal-heading">${esc(t('update_title', {version: ver}))}</h1>
          <span class="muted small">${esc(t('updates'))}</span>
        </div>
        <div class="modal-actions">
          ${ghBtn}
          <button type="button" class="btn subtle icon-only" id="btn-close-modal" data-act="close-modal" aria-label="${esc(t('close'))}">${ico('close')}</button>
        </div>
      </div>
      <div class="modal-body" id="update-modal-body">
        <p class="${statusClass}" style="margin:0">${esc(statusLine)}</p>
        ${commits}
      </div>
      <div class="modal-foot" id="update-modal-foot">
        ${checkBtn}
        ${applyBtn}
        <button type="button" class="btn subtle" data-act="close-modal">${esc(t('close'))}</button>
      </div>`;
    if (!dialog.open) dialog.showModal();
    return;
  }
  if (!modalFile) {
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    return;
  }
  if (preserveEditor && dialog.open && document.getElementById('file-editor')) {
    syncModalErrorSlot();
    syncModalFooter();
    return;
  }
  const f = modalFile;
  const ideBtn = canOpenAuxPane
    ? `<button type="button" class="btn subtle" data-act="open-ide" data-path="${esc(f.path)}">${esc(t('open_in_ide'))}</button>`
    : '';
  const body = f.editable
    ? `<div id="modal-error" class="modal-error-slot"></div>
       <textarea id="file-editor" class="file-editor" spellcheck="false" aria-label="${esc(f.name)}">${esc(f.content)}</textarea>`
    : `${f.truncated ? `<div class="alert info"><span>${esc(t('file_truncated'))}</span></div>` : ''}
       <pre class="file-pre">${esc(f.content)}</pre>`;
  const foot = f.editable ? `<div class="modal-foot" id="modal-foot">${modalFootHtml()}</div>` : '';
  dialog.innerHTML = `<div class="modal-head">
      <div class="modal-title">
        <h1 id="modal-heading" class="modal-heading">${esc(f.name)} <span class="muted small">(${esc(fmtSize(f.size))})</span></h1>
        <span class="muted small path">${esc(f.path)}</span>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn subtle" data-act="copy-path" data-path="${esc(f.path)}">${esc(t('copy_path'))}</button>
        ${ideBtn}
        <button type="button" class="btn subtle icon-only" id="btn-close-modal" data-act="close-modal" aria-label="${esc(t('close'))}">${ico('close')}</button>
      </div>
    </div>
    <div class="modal-body">${body}</div>
    ${foot}`;
  syncModalErrorSlot();
  if (!dialog.open) dialog.showModal();
}

function render({resetScroll = false, focusId = '', keepPopover = false} = {}) {
  if (!report) return;
  if (!keepPopover) closePopover();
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
  if (keepPopover) refreshOpenPopover();

  if (!resetScroll && activeId && !isModalOpen()) {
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
  $('#main').innerHTML = `<div class="alert"><span class="alert-msg">${ico('alert')}<span>${esc(t('load_failed'))}</span></span>
    <button type="button" class="btn" data-act="retry">${esc(t('retry'))}</button></div>`;
}

// ---------- toast with hover & focus countdown pause ----------

function closeToast() {
  window.clearTimeout(toastTimer);
  toastOpen = false;
  toastPaused = false;
  undoAction = null;
  hideLayer($('#toast'));
}
function startToastTimer(ms: number) {
  window.clearTimeout(toastTimer);
  toastRemaining = ms;
  toastStartedAt = Date.now();
  toastTimer = window.setTimeout(closeToast, ms);
}
function pauseToastTimer() {
  if (!toastOpen || toastPaused) return;
  toastPaused = true;
  window.clearTimeout(toastTimer);
  toastRemaining = Math.max(1800, toastRemaining - (Date.now() - toastStartedAt));
}
function resumeToastTimer() {
  if (!toastOpen || !toastPaused) return;
  toastPaused = false;
  startToastTimer(toastRemaining);
}
function toast(msg: string, undo: (() => void) | null = null) {
  undoAction = undo;
  $('#toast-text').textContent = msg;
  const btn = $<HTMLButtonElement>('#toast-undo');
  btn.textContent = t('undo');
  btn.hidden = !undo;
  const el = $('#toast');
  showLayer(el, true);
  toastOpen = true;
  toastPaused = false;
  startToastTimer(undo ? 5200 : 4200);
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

function markButtonLoading(btn: HTMLElement | null, loading: boolean) {
  if (!btn) return;
  btn.setAttribute('aria-busy', String(loading));
  btn.setAttribute('aria-disabled', String(loading));
  const stack = btn.querySelector('.btn-stack');
  if (stack) stack.setAttribute('data-loading', String(loading));
}

type ToggleJob = {
  path: string;
  itemId: string;
  value: 'on' | 'off' | 'auto';
  silent: boolean;
  keepPopover: boolean;
  focusId: string;
};
const toggleQueue: ToggleJob[] = [];
let toggleRunning = false;
const isActionBusy = () => busy || toggleRunning || Boolean(updateBusy);

async function drainToggleQueue() {
  if (toggleRunning) return;
  toggleRunning = true;
  let lastFocusId = '';
  let keepPop = false;
  try {
    while (toggleQueue.length) {
      const job = toggleQueue.shift()!;
      lastFocusId = job.focusId || lastFocusId;
      keepPop = job.keepPopover;
      const isPlugin = job.itemId.startsWith('plugin:');
      const isGroupedSkill = job.itemId.startsWith('skill:') && !kitById(job.itemId);
      const proj = report?.projects.find((x) => x.path === job.path);
      let prevUser: boolean | null | undefined;
      let clearedChildren = false;
      if (isPlugin) {
        prevUser = proj?.plugins?.[job.itemId.slice('plugin:'.length)]?.user;
      } else if (isGroupedSkill) {
        const sid = job.itemId.slice('skill:'.length);
        for (const ks of Object.values(proj?.kits ?? {})) {
          if (ks.skillStates && sid in ks.skillStates) {
            prevUser = ks.skillStates[sid].user;
            break;
          }
        }
      } else {
        prevUser = proj?.kits[job.itemId]?.user;
        const states = proj?.kits[job.itemId]?.skillStates;
        clearedChildren = Boolean(states && Object.values(states).some((st) => st.user !== null && st.user !== undefined));
      }
      const prevValue: 'on' | 'off' | 'auto' = prevUser == null ? 'auto' : prevUser ? 'on' : 'off';
      const kitObj = isPlugin ? undefined : kitById(job.itemId);
      const pluginObj = isPlugin ? pluginById(job.itemId.slice('plugin:'.length)) : undefined;

      const next = await call('app_set_kit', {project: job.path, kit: job.itemId, value: job.value});
      if (next) {
        report = next;
        if (!job.silent) {
          const name = itemDisplayName(job.itemId);
          const usesDefault = isPlugin ? !pluginObj?.hasRule : kitObj?.kind === 'skill';
          const key = job.value === 'auto'
            ? (usesDefault ? 'toast_default' : 'toast_auto')
            : job.value === 'on' ? 'toast_on' : 'toast_off';
          const undoFn = !clearedChildren && prevValue !== job.value
            ? () => void setKit(job.path, job.itemId, prevValue, true, job.keepPopover)
            : null;
          toast(t(key, {kit: name}), undoFn);
        }
      }
    }
  } finally {
    toggleRunning = false;
    render({focusId: lastFocusId, keepPopover: keepPop});
  }
}

async function setKit(
  path: string,
  itemId: string,
  value: 'on' | 'off' | 'auto',
  silent = false,
  keepPopover = false,
  triggerEl: HTMLElement | null = null,
) {
  if (busy || updateBusy) return;
  if (!keepPopover) closePopover();
  const focusId = (document.activeElement as HTMLElement | null)?.id || triggerEl?.id || '';
  const busyCard = triggerEl?.closest<HTMLElement>('.kit-card') ?? null;
  triggerEl?.setAttribute('aria-busy', 'true');
  busyCard?.setAttribute('aria-busy', 'true');

  // Coalesce repeated queued toggles on the same item to the latest value so rapid clicks never drop.
  const idx = toggleQueue.findIndex((j) => j.path === path && j.itemId === itemId);
  const job: ToggleJob = {path, itemId, value, silent, keepPopover, focusId};
  if (idx >= 0) toggleQueue[idx] = job;
  else toggleQueue.push(job);
  await drainToggleQueue();
}

async function resetPins(path: string, triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  busy = true;
  triggerEl?.setAttribute('aria-busy', 'true');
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

async function setIgnored(path: string, ignored: boolean, triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  busy = true;
  triggerEl?.setAttribute('aria-busy', 'true');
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

async function rescan(path?: string, triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  busy = true;
  markButtonLoading(triggerEl, true);
  try {
    const next = await call('app_rescan', path ? {project: path} : {});
    if (next) {
      report = next;
      const n = next.note;
      toast(n?.code === 'rescanned' ? t('rescanned', {count: n.count, changed: n.changed}) : t('saved'));
    }
  } finally {
    busy = false;
    markButtonLoading(triggerEl, false);
    render();
  }
}

async function restoreDefaults() {
  if (isActionBusy()) return;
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
  if (isActionBusy()) return;
  busy = true;
  confirmRestore = false;
  syncChromeControls();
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
    if (isModalOpen()) renderModal({preserveEditor: true});
  }
}

async function switchLocale(val: string) {
  const prev = userLocale;
  const next = val === 'auto' ? null : val;
  userLocale = next;
  applyEffectiveLocale();
  render();
  if (isModalOpen()) renderModal();
  const res = await callRaw<{locale?: string | null}>('app_set_locale', {locale: next ?? 'auto'});
  if (res) {
    if (report && userLocale === next) report.locale = res.locale ?? null;
  } else if (userLocale === next) {
    userLocale = prev;
    applyEffectiveLocale();
    render();
    if (isModalOpen()) renderModal();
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

async function openFile(path: string, invoker: HTMLElement | null = null) {
  if (isActionBusy()) return;
  busy = true;
  invoker?.setAttribute('aria-busy', 'true');
  let fileData: OpenedFile | null = null;
  try {
    const data = await callRaw<{file?: OpenedFile}>('app_read_file', {path});
    if (data?.file) fileData = data.file;
  } finally {
    busy = false;
    invoker?.removeAttribute('aria-busy');
  }
  if (!fileData) return;
  closePopover();
  modalInvoker = invoker ?? (document.activeElement as HTMLElement | null);
  updateModalOpen = false;
  modalFile = fileData;
  modalInitialContent = fileData.content;
  modalError = '';
  modalConfirmDiscard = false;
  modalSaving = false;
  renderModal();
  const focusTarget = document.getElementById(modalFile.editable ? 'file-editor' : 'btn-close-modal');
  focusTarget?.focus({preventScroll: true});
}

async function saveKitsFromModal() {
  if (isActionBusy() || !modalFile?.editable) return;
  const editor = document.getElementById('file-editor') as HTMLTextAreaElement | null;
  if (!editor) return;
  const content = editor.value;
  modalFile = {...modalFile, content};
  modalConfirmDiscard = false;
  try {
    const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(t('json_must_be_object'));
    }
  } catch (e) {
    modalError = (e as Error).message;
    syncModalErrorSlot();
    syncModalFooter();
    editor.focus({preventScroll: true});
    return;
  }
  busy = true;
  modalSaving = true;
  modalError = '';
  syncModalErrorSlot();
  syncModalFooter();
  try {
    const next = await call('app_save_kits', {content});
    if (next) {
      report = next;
      modalSaving = false;
      forceCloseModal();
      render();
      const n = next.note;
      toast(n?.code === 'kits_saved' ? t('toast_kits_saved', {count: n.count, changed: n.changed}) : t('saved'));
    }
  } finally {
    busy = false;
    modalSaving = false;
    if (modalFile) syncModalFooter();
  }
}

async function checkScope(triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  busy = true;
  triggerEl?.setAttribute('aria-busy', 'true');
  try {
    const next = await call('app_check_scope', view.kind === 'project' ? {project: view.path} : {});
    if (next) report = next;
  } finally {
    busy = false;
    triggerEl?.setAttribute('aria-busy', 'false');
    render();
  }
}

async function wrapMcp(name: string, triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  if (!window.confirm(t('mcp_global_confirm', {name}))) return;
  busy = true;
  triggerEl?.setAttribute('aria-busy', 'true');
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

async function unwrapMcp(pluginId: string, triggerEl: HTMLElement | null = null) {
  if (isActionBusy()) return;
  if (!window.confirm(t('mcp_unwrap_confirm', {name: pluginId}))) return;
  busy = true;
  triggerEl?.setAttribute('aria-busy', 'true');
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
  syncChromeControls();
  if (updateModalOpen) renderModal();
  try {
    const res = await callRaw<{update?: UpdateInfo}>('app_check_update', {});
    if (res?.update) updateInfo = res.update;
  } finally {
    updateBusy = null;
    renderNav();
    if (updateModalOpen) renderModal();
  }
}

async function runApplyUpdate() {
  if (updateBusy || busy) return;
  updateBusy = 'apply';
  syncChromeControls();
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
    renderNav();
    if (updateModalOpen) renderModal();
  }
}

function openUpdateModal(invoker: HTMLElement | null = null) {
  closePopover();
  modalInvoker = invoker ?? (document.activeElement as HTMLElement | null);
  modalFile = null;
  modalInitialContent = '';
  modalError = '';
  modalConfirmDiscard = false;
  updateModalOpen = true;
  renderModal();
  if (!updateInfo && !updateBusy) void checkUpdates();
  document.getElementById('btn-close-modal')?.focus({preventScroll: true});
}

function forceCloseModal() {
  if (!isModalOpen()) return;
  const invoker = modalInvoker;
  modalFile = null;
  modalInitialContent = '';
  modalError = '';
  modalConfirmDiscard = false;
  updateModalOpen = false;
  modalInvoker = null;
  renderModal();
  if (invoker?.isConnected) invoker.focus({preventScroll: true});
}

function requestCloseModal() {
  if (!isModalOpen()) return;
  if (busy && modalFile?.editable) return;
  if (isModalDirty() && !modalConfirmDiscard) {
    modalConfirmDiscard = true;
    syncModalFooter();
    document.getElementById('btn-keep-editing')?.focus({preventScroll: true});
    return;
  }
  forceCloseModal();
}

// ---------- navigation ----------

function navigateTo(next: View) {
  if (report) delete report.scopeCheck;
  if (next.kind !== view.kind || (next.kind === 'project' && view.kind === 'project' && next.path !== view.path)) {
    kitQuery = '';
    kitFilter = 'all';
    outsideQuery = '';
    confirmRestore = false;
  }
  view = next;
  render({resetScroll: true});
  $('#main').focus({preventScroll: true});
}

// ---------- interactive floating popover / hovercard ----------

let popShowTimer = 0;
let popHideTimer = 0;
let popKey = '';
let popPinned = false;
let popTriggerId = '';
let popAnchorEl: HTMLElement | null = null;

function buildPopoverData(kind: string, id: string, pinned: boolean): {html: string; label: string; interactive: boolean} | null {
  if (!report) return null;
  const closeBtn = pinned
    ? `<button type="button" class="pop-close" data-act="close-pop" aria-label="${esc(t('close'))}">${ico('close', 'ico-sm')}</button>`
    : '';
  if (kind === 'kit' && view.kind === 'project') {
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const k = kitById(id);
    const s = p?.kits[id];
    if (!p || !k || !s) return null;
    const name = kitName(k);
    const desc = kitDesc(k);
    const reason = kitReasonText(p, k);
    const anyActive = s.skills.length > 0;
    const dotCls = s.empty ? 'warn' : anyActive ? 'on' : '';
    const missing = k.missingSkills ?? [];
    const chipsHtml = k.kind === 'kit' && (k.skills.length || missing.length) ? renderSkillChips(k, p) : '';
    const skillLabel = s.skills.length !== k.skills.length && k.skills.length > 0
      ? `${s.skills.length}/${k.skills.length}`
      : String(k.skills.length);
    return {
      label: name,
      interactive: Boolean(chipsHtml || pinned),
      html: `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span><strong>${esc(name)}</strong>
          <span class="state ${anyActive ? 'on' : ''}">${esc(t(anyActive ? 'st_on' : 'st_off'))}</span>${closeBtn}</div>
        ${desc ? `<p class="pop-desc">${esc(desc)}</p>` : ''}
        <div class="pop-reason"><span class="status-dot ${dotCls}" aria-hidden="true"></span><span>${esc(reason)}</span></div>
        ${chipsHtml ? `<div class="pop-sec"><span class="pop-sec-label">${esc(t('skill_count', {n: skillLabel}))}</span>${chipsHtml}</div>` : ''}`,
    };
  }
  if (kind === 'plugin' && view.kind === 'project') {
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const pl = pluginById(id);
    if (!p || !pl) return null;
    const ps = p.plugins?.[pl.id] ?? {
      on: pl.enabled, auto: pl.enabled, user: null, locked: Boolean(pl.locked),
      globallyEnabled: pl.enabled, hasRule: Boolean(pl.hasRule), signals: [], looksFor: [],
    };
    return {
      label: pl.name,
      interactive: pinned,
      html: `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${pl.logo ? renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark) : pl.icon ? esc(pl.icon) : ico('plug')}</span><strong>${esc(pl.name)}</strong>
          <span class="state ${ps.on ? 'on' : ''}">${esc(t(ps.on ? 'st_on' : 'st_off'))}</span>${closeBtn}</div>
        ${pl.description ? `<p class="pop-desc">${esc(pl.description)}</p>` : ''}
        <div class="pop-reason"><span class="status-dot ${ps.on ? 'on' : ''}" aria-hidden="true"></span><span>${esc(pluginReasonText(ps))}</span></div>`,
    };
  }
  if (kind === 'plugin-global') {
    const pl = pluginById(id);
    if (!pl) return null;
    return {
      label: pl.name,
      interactive: pinned,
      html: `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${pl.logo ? renderIcon(pl.logo, pl.icon || '🔌', 'kit-logo', pl.logoDark) : pl.icon ? esc(pl.icon) : ico('plug')}</span><strong>${esc(pl.name)}</strong>
          <span class="state ${pl.enabled ? 'on' : ''}">${esc(t(pl.enabled ? 'st_on' : 'st_off'))}</span>${closeBtn}</div>
        ${pl.description ? `<p class="pop-desc">${esc(pl.description)}</p>` : ''}`,
    };
  }
  if (kind === 'builtin') {
    const name = t('builtin_tools');
    return {
      label: name,
      interactive: pinned,
      html: `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${ico('sparkles')}</span><strong>${esc(name)}</strong>
          <span class="state on">${esc(t('st_on'))}</span>${closeBtn}</div>
        <p class="pop-desc">${esc(t('builtin_tools_desc'))}</p>
        <div class="pop-reason"><span class="status-dot on" aria-hidden="true"></span><span>${esc(t('reason_always'))}</span></div>`,
    };
  }
  if (kind === 'outside') {
    const k = kitById(id);
    const s = report.outside[id];
    if (!k || !s) return null;
    const name = kitName(k);
    const desc = kitDesc(k);
    const chips = k.kind === 'kit' ? renderSkillChips(k) : '';
    return {
      label: name,
      interactive: pinned,
      html: `<div class="pop-head"><span class="kit-icon" aria-hidden="true">${renderIcon(k.logo, k.icon, 'kit-logo', k.logoDark)}</span><strong>${esc(name)}</strong>
          <span class="state ${s.on ? 'on' : ''}">${esc(t(s.on ? 'st_on' : 'st_off'))}</span>${closeBtn}</div>
        ${desc ? `<p class="pop-desc">${esc(desc)}</p>` : ''}
        <div class="pop-reason"><span class="status-dot ${s.on ? 'on' : ''}" aria-hidden="true"></span><span>${esc(t(`why_${s.why}`))}</span></div>
        ${chips ? `<div class="pop-sec"><span class="pop-sec-label">${esc(t('skill_count', {n: k.skills.length}))}</span>${chips}</div>` : ''}`,
    };
  }
  return null;
}

function positionPopover(anchor: HTMLElement) {
  const pop = $('#popover');
  const rect = anchor.getBoundingClientRect();
  const margin = 12;
  const gap = 4;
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

function syncPopoverTriggerStates() {
  const open = popPinned && isLayerOpen(document.getElementById('popover'));
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('[data-act="pin-pop"]'))) {
    const key = `${btn.dataset.popKind}:${btn.dataset.popId}`;
    btn.setAttribute('aria-expanded', String(open && key === popKey));
  }
}

function refreshOpenPopover() {
  const pop = document.getElementById('popover');
  if (!pop || !isLayerOpen(pop) || !popKey) return;
  const sep = popKey.indexOf(':');
  if (sep < 0) return;
  const data = buildPopoverData(popKey.slice(0, sep), popKey.slice(sep + 1), popPinned);
  if (!data) return closePopover();
  pop.innerHTML = data.html;
  pop.setAttribute('role', data.interactive ? 'region' : 'tooltip');
  pop.setAttribute('aria-label', data.label);
  const anchor = popTriggerId ? document.getElementById(popTriggerId) : popAnchorEl;
  if (anchor?.isConnected) {
    popAnchorEl = anchor;
    positionPopover(anchor);
  }
  syncPopoverTriggerStates();
}

function showPopover(anchor: HTMLElement, kind: string, id: string, pinned = false, focusInside = false) {
  if (isModalOpen()) return;
  const data = buildPopoverData(kind, id, pinned);
  if (!data) return;
  window.clearTimeout(popShowTimer);
  window.clearTimeout(popHideTimer);
  const pop = $('#popover');
  pop.innerHTML = data.html;
  pop.setAttribute('role', data.interactive ? 'region' : 'tooltip');
  pop.setAttribute('aria-label', data.label);
  showLayer(pop);
  popKey = `${kind}:${id}`;
  popPinned = pinned;
  popTriggerId = pinned ? anchor.id : '';
  popAnchorEl = anchor;
  positionPopover(anchor);
  syncPopoverTriggerStates();
  if (focusInside) {
    const first = pop.querySelector<HTMLElement>('button.skill-toggle, button.pop-close');
    first?.focus({preventScroll: true});
  }
}

function closePopover(returnFocus = false) {
  window.clearTimeout(popShowTimer);
  window.clearTimeout(popHideTimer);
  const prevTriggerId = popTriggerId;
  const pop = document.getElementById('popover');
  if (pop) hideLayer(pop);
  popKey = '';
  popPinned = false;
  popTriggerId = '';
  popAnchorEl = null;
  syncPopoverTriggerStates();
  if (returnFocus && prevTriggerId) {
    document.getElementById(prevTriggerId)?.focus({preventScroll: true});
  }
}

function scheduleHidePopover() {
  if (popPinned) return;
  window.clearTimeout(popShowTimer);
  window.clearTimeout(popHideTimer);
  popHideTimer = window.setTimeout(() => closePopover(), 260);
}

// Only explicit triggers (.skill-pill and .card-info-btn) open hover previews — never sweeping across full cards.
function findHoverTrigger(target: HTMLElement | null): HTMLElement | null {
  if (!target) return null;
  return target.closest<HTMLElement>('.skill-pill[data-pop-kind], .card-info-btn[data-pop-kind]');
}

// ---------- event wiring ----------

// Hover preview for desktop pointers; essential per-Skill editing stays click/keyboard-accessible via .skill-pill.
$('#main').addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch' || isModalOpen() || popPinned) return;
  const trigger = findHoverTrigger(e.target as HTMLElement);
  if (!trigger) {
    if (popKey) scheduleHidePopover();
    return;
  }
  const kind = trigger.dataset.popKind!;
  const id = trigger.dataset.popId!;
  const key = `${kind}:${id}`;
  window.clearTimeout(popHideTimer);
  if (popKey === key && isLayerOpen(document.getElementById('popover'))) return;
  window.clearTimeout(popShowTimer);
  popShowTimer = window.setTimeout(() => showPopover(trigger, kind, id, false, false), 260);
});

$('#main').addEventListener('pointerout', (e) => {
  if (popPinned) return;
  const trigger = findHoverTrigger(e.target as HTMLElement);
  if (!trigger) return;
  const related = e.relatedTarget as HTMLElement | null;
  if (related && ($('#popover').contains(related) || findHoverTrigger(related) === trigger)) return;
  scheduleHidePopover();
});

$('#popover').addEventListener('pointerenter', () => window.clearTimeout(popHideTimer));
$('#popover').addEventListener('pointerleave', () => scheduleHidePopover());

$('#main').addEventListener(
  'scroll',
  () => {
    if (!isLayerOpen(document.getElementById('popover'))) return;
    if (!popPinned) return closePopover();
    if (popAnchorEl?.isConnected) {
      const r = popAnchorEl.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) closePopover();
      else positionPopover(popAnchorEl);
    } else {
      closePopover();
    }
  },
  {passive: true},
);
window.addEventListener('resize', () => {
  if (!isLayerOpen(document.getElementById('popover'))) return;
  if (popPinned && popAnchorEl?.isConnected) positionPopover(popAnchorEl);
  else closePopover();
});

// Toast hover/focus countdown pause so Undo never vanishes under the user's pointer or focus.
const toastEl = $('#toast');
toastEl.addEventListener('pointerenter', pauseToastTimer);
toastEl.addEventListener('pointerleave', () => {
  if (!toastEl.contains(document.activeElement)) resumeToastTimer();
});
toastEl.addEventListener('focusin', pauseToastTimer);
toastEl.addEventListener('focusout', (e) => {
  const next = e.relatedTarget as Node | null;
  if (!next || !toastEl.contains(next)) resumeToastTimer();
});
$('#toast-undo').addEventListener('click', () => {
  const fn = undoAction;
  closeToast();
  fn?.();
});
$('#toast-close').addEventListener('click', () => closeToast());

// Native <dialog> cancel (Esc) and safe outside-backdrop click (requires press + release outside).
const modalDialog = $<HTMLDialogElement>('#modal-dialog');
modalDialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  requestCloseModal();
});
let dialogPressedOutside = false;
const isOutsideDialog = (e: PointerEvent) => {
  const r = modalDialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
};
modalDialog.addEventListener('pointerdown', (e) => {
  dialogPressedOutside = modalDialog.open && isOutsideDialog(e);
});
modalDialog.addEventListener('pointerup', (e) => {
  if (dialogPressedOutside && modalDialog.open && isOutsideDialog(e)) requestCloseModal();
  dialogPressedOutside = false;
});

function announceFilterCount(shown: number, total: number) {
  const status = document.getElementById('filter-status');
  if (status) status.textContent = t('filter_results', {shown, total});
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const el = target.closest<HTMLElement>('[data-go],[data-act]');
  if (!el) {
    if (!target.closest('#popover') && isLayerOpen(document.getElementById('popover'))) closePopover();
    return;
  }
  const act = el.dataset.act;
  const go = el.dataset.go;
  if (go === 'overview') return navigateTo({kind: 'overview'});
  if (go === 'outside') return navigateTo({kind: 'outside'});
  if (go === 'project' && el.dataset.path) return navigateTo({kind: 'project', path: el.dataset.path});

  if (act === 'pin-pop' && el.dataset.popKind && el.dataset.popId) {
    const key = `${el.dataset.popKind}:${el.dataset.popId}`;
    if (popPinned && popKey === key && isLayerOpen(document.getElementById('popover'))) {
      closePopover(true);
    } else {
      showPopover(el, el.dataset.popKind, el.dataset.popId, true, true);
    }
    return;
  }
  if (act === 'close-pop') return closePopover(true);

  const current = view.kind === 'project' ? view.path : undefined;
  if (act === 'reset' && current && el.dataset.kit) void setKit(current, el.dataset.kit, 'auto', false, false, el);
  else if (act === 'toggle-skill' && current && el.dataset.kit && el.dataset.skill) {
    const inPop = Boolean(el.closest('#popover'));
    if (inPop && !popPinned) {
      popPinned = true;
      popTriggerId = `pill-${el.dataset.kit}`;
    }
    const proj = report?.projects.find((x) => x.path === current);
    const ks = proj?.kits[el.dataset.kit];
    const skillName = el.dataset.skill;
    const curOn = ks?.skillStates?.[skillName]?.on ?? Boolean(ks?.on);
    const nextOn = !curOn;
    const anyKitOn = (report?.kits ?? []).some((k) => k.kind === 'kit' && k.skills.includes(skillName) && proj?.kits[k.id]?.on);
    const nextVal: 'on' | 'off' | 'auto' = nextOn === anyKitOn ? 'auto' : nextOn ? 'on' : 'off';
    void setKit(current, `skill:${skillName}`, nextVal, false, inPop, el);
  }
  else if (act === 'set-project-filter' && el.dataset.val && report) {
    closePopover();
    projectFilter = el.dataset.val as ProjectFilter;
    for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#project-seg .seg-btn'))) {
      btn.setAttribute('aria-pressed', String(btn.dataset.val === projectFilter));
    }
    const res = renderProjectRows();
    const grid = document.getElementById('overview-grid');
    if (grid) grid.innerHTML = res.html;
    announceFilterCount(res.shown, res.total);
  }
  else if (act === 'set-kit-filter' && el.dataset.val && report && view.kind === 'project') {
    closePopover();
    kitFilter = el.dataset.val as KitFilter;
    for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#kit-seg .seg-btn'))) {
      btn.setAttribute('aria-pressed', String(btn.dataset.val === kitFilter));
    }
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const body = document.getElementById('kits-body');
    if (p && body) {
      const res = renderKitGroups(p);
      body.innerHTML = res.html;
      announceFilterCount(res.shown, res.total);
    }
  }
  else if (act === 'clear-filter') {
    const which = el.dataset.target;
    if (which === 'project' && report) {
      projectQuery = '';
      projectFilter = 'all';
      for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#project-seg .seg-btn'))) {
        btn.setAttribute('aria-pressed', String(btn.dataset.val === 'all'));
      }
      const input = document.getElementById('project-filter') as HTMLInputElement | null;
      if (input) input.value = '';
      const res = renderProjectRows();
      const grid = document.getElementById('overview-grid');
      if (grid) grid.innerHTML = res.html;
      announceFilterCount(res.shown, res.total);
      input?.focus({preventScroll: true});
    } else if (which === 'kit' && report && view.kind === 'project') {
      kitQuery = '';
      kitFilter = 'all';
      for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#kit-seg .seg-btn'))) {
        btn.setAttribute('aria-pressed', String(btn.dataset.val === 'all'));
      }
      const input = document.getElementById('kit-filter') as HTMLInputElement | null;
      if (input) input.value = '';
      const projectPath = view.path;
      const p = report.projects.find((x) => x.path === projectPath);
      const body = document.getElementById('kits-body');
      if (p && body) {
        const res = renderKitGroups(p);
        body.innerHTML = res.html;
        announceFilterCount(res.shown, res.total);
      }
      input?.focus({preventScroll: true});
    } else if (which === 'outside' && report && view.kind === 'outside') {
      outsideQuery = '';
      const input = document.getElementById('outside-filter') as HTMLInputElement | null;
      if (input) input.value = '';
      const body = document.getElementById('outside-body');
      if (body) {
        const res = renderOutsideGroups();
        body.innerHTML = res.html;
        announceFilterCount(res.shown, res.total);
      }
      input?.focus({preventScroll: true});
    }
  }
  else if (act === 'reset-pins' && current) void resetPins(current, el);
  else if (act === 'pause' && current) void setIgnored(current, true, el);
  else if (act === 'resume' && current) void setIgnored(current, false, el);
  else if (act === 'rescan' && current) void rescan(current, el);
  else if (act === 'rescan-all') void rescan(undefined, el);
  else if (act === 'reload') void reloadData();
  else if (act === 'check-scope') void checkScope(el);
  else if (act === 'open-update') openUpdateModal(el);
  else if (act === 'check-update') void checkUpdates();
  else if (act === 'apply-update') void runApplyUpdate();
  else if (act === 'open-github' && el.dataset.url) void openExternalUrl(el.dataset.url);
  else if (act === 'open' && el.dataset.path) void openFile(el.dataset.path, el);
  else if (act === 'open-ide' && el.dataset.path) void openInIdeTab(el.dataset.path);
  else if (act === 'copy-path' && el.dataset.path) {
    void copyText(el.dataset.path).then((ok) => toast(ok ? t('path_copied') : el.dataset.path!));
  }
  else if (act === 'close-modal') requestCloseModal();
  else if (act === 'discard-modal') forceCloseModal();
  else if (act === 'keep-editing') {
    modalConfirmDiscard = false;
    syncModalFooter();
    document.getElementById('file-editor')?.focus({preventScroll: true});
  }
  else if (act === 'save-kits') void saveKitsFromModal();
  else if (act === 'wrap-mcp' && el.dataset.mcp) void wrapMcp(el.dataset.mcp, el);
  else if (act === 'unwrap-mcp' && el.dataset.plugin) void unwrapMcp(el.dataset.plugin, el);
  else if (act === 'retry') void loadInitial();
  else if (act === 'ask-restore') {
    confirmRestore = true;
    render({focusId: 'btn-cancel-restore'});
  }
  else if (act === 'cancel-restore') {
    confirmRestore = false;
    render({focusId: 'btn-restore'});
  }
  else if (act === 'confirm-restore') void restoreDefaults();
});

document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape') {
    if (isLayerOpen(document.getElementById('popover'))) {
      e.preventDefault();
      closePopover(true);
    } else if (!isModalOpen() && confirmRestore) {
      e.preventDefault();
      confirmRestore = false;
      render({focusId: 'btn-restore'});
    }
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
    void setKit(view.path, el.dataset.kit!, el.checked ? 'on' : 'off', false, false, el);
  }
});

// Partial DOM update on search & editor input so Vietnamese/CJK IME composition is never interrupted.
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement;
  if (el.matches('#file-editor') && modalFile?.editable) {
    modalFile.content = el.value;
    if (modalError) {
      modalError = '';
      syncModalErrorSlot();
    }
    if (modalConfirmDiscard) {
      modalConfirmDiscard = false;
      syncModalFooter();
    }
    return;
  }
  if (el.matches('#project-filter') && report) {
    closePopover();
    projectQuery = el.value;
    const res = renderProjectRows();
    const grid = document.getElementById('overview-grid');
    if (grid) grid.innerHTML = res.html;
    announceFilterCount(res.shown, res.total);
  } else if (el.matches('#kit-filter') && report && view.kind === 'project') {
    closePopover();
    kitQuery = el.value;
    const projectPath = view.path;
    const p = report.projects.find((x) => x.path === projectPath);
    const body = document.getElementById('kits-body');
    if (p && body) {
      const res = renderKitGroups(p);
      body.innerHTML = res.html;
      announceFilterCount(res.shown, res.total);
    }
  } else if (el.matches('#outside-filter') && report && view.kind === 'outside') {
    closePopover();
    outsideQuery = el.value;
    const body = document.getElementById('outside-body');
    if (body) {
      const res = renderOutsideGroups();
      body.innerHTML = res.html;
      announceFilterCount(res.shown, res.total);
    }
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

let readyFrame = 0;
function enableTransitionsAfterPaint() {
  window.cancelAnimationFrame(readyFrame);
  readyFrame = window.requestAnimationFrame(() => {
    readyFrame = window.requestAnimationFrame(() => {
      document.documentElement.classList.add('ready');
    });
  });
}

function applyContext(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) {
    document.documentElement.classList.remove('ready');
    applyDocumentTheme(ctx.theme);
    enableTransitionsAfterPaint();
  }
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale) {
    hostLocale = ctx.locale;
    if (userLocale === null) {
      applyEffectiveLocale();
      render();
      if (isModalOpen()) renderModal({preserveEditor: true});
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
enableTransitionsAfterPaint();
