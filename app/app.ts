import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import {z} from 'zod';
import {LOCALES, resolveLocale, type Dict} from './i18n';

type Text = string | Record<string, string>;
type Kit = {id: string; kind: 'kit' | 'skill'; name: Text; icon: string; description: Text; skills: string[]};
type KitState = {on: boolean; auto: boolean; user: boolean | null; signals: string[]; looksFor: string[]; skills: string[]};
type Rule = {file: string; path: string; size: number};
type Msg = {code: string; [k: string]: unknown};
type PluginInfo = {id: string; name: string; description: string; logo?: string | null; enabled: boolean};
type Project = {
  id: string; name: string; path: string; logo?: string | null; ignored: boolean; missing: boolean;
  kits: Record<string, KitState>; found: string[]; rules: Rule[]; warnings: Msg[];
};
type Report = {
  version: string; kits: Kit[]; projects: Project[];
  outside: Record<string, {on: boolean; why: 'personal' | 'unused'}>;
  plugins: PluginInfo[];
  notices: Msg[]; paths: {overrides: string; kits: string; personalSkills: string};
  focus?: string; note?: Msg | null;
};
type View = {kind: 'overview'} | {kind: 'outside'} | {kind: 'project'; path: string};

const app = new App({name: 'Skill Router', version: '0.1.0'}, {});
let report: Report | null = null;
let view: View = {kind: 'overview'};
let busy = false;
let toastTimer = 0;
let undoAction: (() => void) | null = null;
let locale = resolveLocale(navigator.language);
let dict: Dict = LOCALES[locale];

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
const kitName = (k: Kit | undefined) => (k ? pickText(k.name) : '');
const kitDesc = (k: Kit) => pickText(k.description);
const list = (items: unknown[]) => items.map(String).join(', ');
function setLocale(tag: string | undefined) {
  locale = resolveLocale(tag);
  dict = LOCALES[locale];
  document.documentElement.lang = locale;
  $('#picker-label').textContent = t('pick_project');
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

function sortedProjects(): Project[] {
  return [...(report?.projects ?? [])].sort((a, b) => a.name.localeCompare(b.name, locale));
}
function onKits(p: Project): Kit[] {
  return (report?.kits ?? []).filter((k) => p.kits[k.id]?.on);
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
function reasonText(s: KitState): string {
  if (s.auto) {
    if (s.signals.includes('always')) return t('reason_always');
    return t('reason_on', {signals: list(s.signals.slice(0, 3).map(signalText))});
  }
  return s.looksFor.length ? t('reason_off', {looks: list(s.looksFor.slice(0, 4).map(signalText))}) : t('reason_off_plain');
}

// ---------- rendering ----------

function renderNav() {
  const items = sortedProjects()
    .map((p) => {
      const current = view.kind === 'project' && view.path === p.path;
      const count = onKits(p).length;
      const badge = p.missing || p.ignored
        ? '<span class="nav-meta muted">⊘</span>'
        : p.warnings.length
          ? `<span class="nav-meta warn" title="${esc(t('needs_attention'))}">!</span>`
          : count
            ? `<span class="nav-meta">${count}</span>`
            : '';
      return `<li><button class="nav" data-go="project" data-path="${esc(p.path)}" aria-current="${current}" title="${esc(p.name)}">
        <span class="nav-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'nav-logo')}</span><span class="nav-name">${esc(p.name)}</span>${badge}</button></li>`;
    })
    .join('');
  $('#nav').innerHTML = `
    <div class="brand"><strong>Skill Router</strong><span class="muted small">${esc(t('subtitle'))}</span></div>
    <button class="nav" data-go="overview" aria-current="${view.kind === 'overview'}">🏠 <span class="nav-name">${esc(t('overview'))}</span></button>
    <h2 class="nav-head">${esc(t('projects'))}</h2>
    <ul class="nav-list">${items}</ul>
    <h2 class="nav-head">${esc(t('other'))}</h2>
    <button class="nav" data-go="outside" aria-current="${view.kind === 'outside'}">💬 <span class="nav-name">${esc(t('outside'))}</span></button>`;

  const sel = $<HTMLSelectElement>('#picker');
  sel.innerHTML =
    `<option value="overview">🏠 ${esc(t('overview'))}</option>` +
    sortedProjects().map((p) => `<option value="p:${esc(p.path)}">${projectIcon(p)} ${esc(p.name)}</option>`).join('') +
    `<option value="outside">💬 ${esc(t('outside'))}</option>`;
  sel.value = view.kind === 'project' ? `p:${view.path}` : view.kind;
}

function renderIcon(logo: string | null | undefined, fallback: string, cls: string): string {
  if (logo) return `<img class="${cls}" src="${esc(logo)}" alt="" decoding="async" data-fallback="${esc(fallback)}">`;
  return esc(fallback);
}

function pluginsBlock(): string {
  const plugins = report?.plugins ?? [];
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
  return `<details class="card always">
    <summary><strong>${esc(t('always_on'))}</strong> <span class="badge">${esc(t('plugins_count', {on: enabledCount, total: plugins.length}))}</span> <span class="muted">${esc(t('always_on_sub'))}</span></summary>
    <p class="muted small">${esc(t('always_on_hint'))}</p>
    <ul class="always-list">
      <li><span class="always-head"><span class="always-emoji" aria-hidden="true">✨</span><strong>${esc(t('builtin_tools'))}</strong><span class="state on">${esc(t('st_on'))}</span></span><span class="muted">${esc(t('builtin_tools_desc'))}</span></li>
      ${rows}
    </ul></details>`;
}

function renderOverview(): string {
  const totalKits = report!.kits.length;
  const cards = sortedProjects()
    .map((p) => {
      const on = onKits(p);
      const pinned = Object.values(p.kits).filter((k) => k.user !== null).length;
      const chips = p.missing
        ? `<span class="muted small">${esc(t('missing_card'))}</span>`
        : p.ignored
          ? `<span class="muted small">${esc(t('ignored_card'))}</span>`
          : on.map((k) => `<span class="chip"><span>${esc(k.icon)}</span><span>${esc(kitName(k))}</span></span>`).join('') ||
            `<span class="muted small">${esc(t('base_only'))}</span>`;
      const meta = p.missing || p.ignored
        ? ''
        : p.warnings.length
          ? `<span class="warn-dot">${esc(t('needs_attention'))}</span>`
          : totalKits
            ? `<span class="pcard-count muted small">${on.length}/${totalKits}</span>`
            : '';
      return `<button class="card pcard" data-go="project" data-path="${esc(p.path)}">
        <span class="pcard-head"><span class="pcard-ico" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'pcard-logo')}</span><strong>${esc(p.name)}</strong>${meta}</span>
        <span class="chips">${chips}</span>
        ${pinned ? `<span class="muted small">${esc(t('pinned_count', {n: pinned}))}</span>` : ''}</button>`;
    })
    .join('');
  const notices = (report?.notices ?? []).map((n) => `<div class="alert" role="status">⚠ ${esc(msgText(n))}</div>`).join('');
  const emptyNote = !totalKits
    ? `<div class="alert info">${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</div>`
    : '';
  const stats = t('stats_summary', {projects: report!.projects.length, kits: totalKits});
  return `<header class="head">
      <div><h1>${esc(t('overview'))}</h1><p class="muted">${esc(t('overview_intro'))}</p></div>
      <button class="btn" data-act="rescan-all" ${busy ? 'disabled' : ''}>${esc(t('rescan_all'))}</button>
    </header>
    <div class="hint-bar"><span>${esc(stats)}</span><span class="hint-sep" aria-hidden="true">·</span><span class="muted">${esc(t('switch_hint'))}</span></div>
    ${notices}${emptyNote}
    <div class="grid">${cards}</div>
    ${pluginsBlock()}`;
}

function kitRow(p: Project, k: Kit): string {
  const s = p.kits[k.id];
  if (!s) return '';
  const mine = s.user !== null;
  const solo = k.kind === 'skill';
  const activeSkills = s.on && s.skills.length ? s.skills : k.skills;
  const skillPill = !solo && activeSkills.length
    ? `<span class="skill-pill" title="${esc(activeSkills.join(', '))}">${esc(t('skill_count', {n: activeSkills.length}))}</span>`
    : '';
  const badge = mine
    ? `<span class="badge mine">${esc(t('badge_manual'))}</span><button class="link" data-act="reset" data-kit="${esc(k.id)}">${esc(t(solo ? 'reset_default' : 'reset_auto'))}</button>`
    : `<span class="badge">${esc(t(solo ? 'badge_default' : 'badge_auto'))}</span>`;
  const reason = solo
    ? t('reason_default')
    : `${reasonText(s)}${mine ? ` ${t('if_auto', {state: t(s.auto ? 'state_on' : 'state_off')})}` : ''}`;
  const id = `sw-${k.id}`;
  const desc = kitDesc(k);
  return `<li class="kit ${s.on ? 'kit-on' : 'kit-off'}">
    <span class="kit-icon" aria-hidden="true">${esc(k.icon)}</span>
    <div class="kit-body">
      <div class="kit-title"><label for="${esc(id)}"><strong>${esc(kitName(k))}</strong></label>${skillPill}${badge}</div>
      ${desc ? `<div class="kit-desc">${esc(desc)}</div>` : ''}
      <div class="kit-reason ${s.on ? 'on' : ''}" id="${esc(id)}-d"><span class="dot" aria-hidden="true"></span><span>${esc(reason)}</span></div>
    </div>
    <input type="checkbox" switch role="switch" class="switch" id="${esc(id)}" data-kit="${esc(k.id)}"
      ${s.on ? 'checked' : ''} ${busy ? 'disabled' : ''} aria-describedby="${esc(id)}-d">
  </li>`;
}

function renderKitGroups(p: Project): string {
  if (!report!.kits.length) {
    return `<div class="alert info">${esc(t('empty_kits', {dir: report!.paths.personalSkills, kits: report!.paths.kits}))}</div>`;
  }
  const groupedKits = report!.kits.filter((k) => k.kind === 'kit');
  const soloSkills = report!.kits.filter((k) => k.kind === 'skill');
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
  return `<ul class="card list">${report!.kits.map((k) => kitRow(p, k)).join('')}</ul>`;
}

function renderProject(p: Project): string {
  const total = report!.kits.length;
  const on = onKits(p).length;
  const warn = p.warnings.length
    ? p.warnings.map((w) => `<div class="alert" role="status">⚠ ${esc(msgText(w))}</div>`).join('')
    : '';
  const found = p.found.length
    ? `<p class="muted small found">${esc(t('found_in_project'))} ${p.found.map((f) => `<code>${esc(f)}</code>`).join(' ')}</p>`
    : '';
  const rules = p.rules.length
    ? `<section><h2>${esc(t('project_rules'))}</h2><ul class="card list">${p.rules
        .map((r) => `<li class="row"><code>${esc(r.file)}</code><span class="muted small">${fmtSize(r.size)}</span>
          <button class="link" data-act="open" data-path="${esc(r.path)}">${esc(t('open_file'))}</button></li>`)
        .join('')}</ul></section>`
    : '';
  let body: string;
  if (p.missing) body = `<div class="alert">${esc(t('missing_body'))}</div>`;
  else if (p.ignored) body = `<div class="alert">${esc(t('ignored_body'))}</div>`;
  else
    body = `<section class="kits-sec">
        <div class="sec-head"><h2>${esc(t('kits_for_project'))}</h2><p class="muted small sec-hint">ℹ ${esc(t('switch_hint'))}</p></div>
        ${renderKitGroups(p)}
      </section>`;
  return `<header class="head">
      <div class="title-row"><span class="big-icon" aria-hidden="true">${renderIcon(p.logo, projectIcon(p), 'big-logo')}</span>
      <div><h1>${esc(p.name)}</h1>
      <p class="muted small">${p.missing || !total ? '' : `${esc(t('using', {on, total}))} · `}<span class="path">${esc(p.path)}</span></p></div></div>
      <button class="btn" data-act="rescan" ${busy || p.missing ? 'disabled' : ''}>${esc(t('rescan_project'))}</button>
    </header>
    ${warn}${found}${body}${rules}${pluginsBlock()}`;
}

function renderOutside(): string {
  const rows = report!.kits
    .map((k) => {
      const s = report!.outside[k.id];
      return `<li class="kit"><span class="kit-icon" aria-hidden="true">${esc(k.icon)}</span>
        <div class="kit-body"><strong>${esc(kitName(k))}</strong><div class="muted small">${esc(t(`why_${s?.why ?? 'unused'}`))}</div></div>
        <span class="state ${s?.on ? 'on' : ''}">${esc(t(s?.on ? 'st_on' : 'st_off'))}</span></li>`;
    })
    .join('');
  return `<header class="head"><div class="title-row"><span class="big-icon" aria-hidden="true">💬</span>
      <div><h1>${esc(t('outside'))}</h1><p class="muted">${esc(t('outside_sub'))}</p></div></div></header>
    <div class="alert info">${esc(t('outside_info'))}</div>
    ${rows ? `<section><h2>${esc(t('loaded_now'))}</h2><ul class="card list">${rows}</ul></section>` : ''}
    ${pluginsBlock()}`;
}

function render() {
  if (!report) return;
  renderNav();
  let html: string;
  if (view.kind === 'project') {
    const path = view.path;
    const p = report.projects.find((x) => x.path === path);
    html = p ? renderProject(p) : renderOverview();
  } else if (view.kind === 'outside') {
    html = renderOutside();
  } else {
    html = renderOverview();
  }
  $('#main').innerHTML = html;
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

async function call(name: string, args: Record<string, unknown>): Promise<Report | null> {
  try {
    const res = await app.callServerTool({name, arguments: args});
    if (res.isError) {
      const text = (res.content ?? []).map((c) => ('text' in c ? c.text : '')).join(' ');
      toast(text || t('error'));
      return null;
    }
    return (res.structuredContent as Report) ?? null;
  } catch (e) {
    toast(`${t('error')}: ${(e as Error).message}`);
    return null;
  }
}

async function setKit(path: string, kit: string, value: 'on' | 'off' | 'auto', silent = false) {
  if (busy) return;
  const prev = report?.projects.find((x) => x.path === path)?.kits[kit];
  const prevValue: 'on' | 'off' | 'auto' = prev?.user == null ? 'auto' : prev.user ? 'on' : 'off';
  busy = true;
  render();
  try {
    const next = await call('app_set_kit', {project: path, kit, value});
    if (next) report = next;
  } finally {
    busy = false;
    render();
  }
  if (silent) return;
  const name = kitName(kitById(kit)) || kit;
  const key = value === 'auto' ? 'toast_auto' : value === 'on' ? 'toast_on' : 'toast_off';
  toast(t(key, {kit: name}), () => void setKit(path, kit, prevValue, true));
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

function fileUri(p: string): string {
  const norm = p.replace(/\\/g, '/');
  return 'file://' + (norm.startsWith('/') ? '' : '/') + encodeURI(norm);
}

async function openFile(path: string) {
  try {
    const res = await app.request(
      {method: 'com.google.antigravity/toggle-aux-pane', params: {tabType: 'fileView', uri: fileUri(path)}},
      z.object({isError: z.boolean().optional()}).passthrough(),
    );
    if (res?.isError) throw new Error('no pane');
  } catch {
    try {
      await navigator.clipboard.writeText(path);
      toast(t('open_fallback'));
    } catch {
      toast(path);
    }
  }
}

// ---------- events ----------

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-go],[data-act]');
  if (!el) return;
  const go = el.dataset.go;
  if (go === 'overview') view = {kind: 'overview'};
  else if (go === 'outside') view = {kind: 'outside'};
  else if (go === 'project' && el.dataset.path) view = {kind: 'project', path: el.dataset.path};
  if (go) {
    render();
    const main = $('#main');
    main.scrollTop = 0;
    main.focus({preventScroll: true});
    return;
  }
  const act = el.dataset.act;
  const current = view.kind === 'project' ? view.path : undefined;
  if (act === 'reset' && current && el.dataset.kit) void setKit(current, el.dataset.kit, 'auto');
  else if (act === 'rescan' && current) void rescan(current);
  else if (act === 'rescan-all') void rescan();
  else if (act === 'open' && el.dataset.path) void openFile(el.dataset.path);
});

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.matches('#picker')) {
    const v = el.value;
    view = v.startsWith('p:') ? {kind: 'project', path: v.slice(2)} : {kind: v as 'overview' | 'outside'};
    render();
    $('#main').scrollTop = 0;
    return;
  }
  if (el.matches('.switch[data-kit]') && view.kind === 'project') {
    void setKit(view.path, el.dataset.kit!, el.checked ? 'on' : 'off');
  }
});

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
applyContext(app.getHostContext());
if (!report) {
  const r = await call('app_get_report', {});
  if (r) receive(r);
}
