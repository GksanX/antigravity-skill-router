#!/usr/bin/env node
// Skill Router MCP App server (stdio, newline-delimited JSON-RPC 2.0).
// One tool the model and the sidebar can open, plus app-only tools the panel
// calls to read the report, pin Kits/Skills/Plugins per Project, inspect Rule
// files, edit kits.json, pause/resume, rescan, and reset.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {
  VERSION,
  buildReport,
  clearOverrides,
  discoverProjects,
  isRegistered,
  listInstalledPlugins,
  loadKits,
  pathKey,
  personalSkills,
  pluginLogoOrigins,
  readAllowedFile,
  runReset,
  runSync,
  saveKitsFile,
  setLocalePref,
  saveProjectPins,
  setProjectIgnored,
  unwrapGlobalMcp,
  wrapGlobalMcp,
} from '../lib/router.mjs';
import {applyUpdate, checkForUpdate} from '../lib/updater.mjs';
import {checkRuntimeScope} from '../lib/scope.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_HTML = process.env.SKILL_ROUTER_APP_HTML || path.join(HERE, '..', 'dist', 'app.html');
const APP_URI = 'ui://skill-router/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

const PANE_META = {
  ui: {resourceUri: APP_URI},
  'ui/resourceUri': APP_URI,
  'com.google.antigravity/ui': {
    entrypoints: [
      {type: 'aux_pane', title: 'Skill Router'},
      {type: 'global', title: 'Skill Router'},
    ],
  },
};
const APP_ONLY = {ui: {resourceUri: APP_URI, visibility: ['app']}};

const TOOLS = [
  {
    name: 'skill_router',
    title: 'Skill Router',
    description:
      'Open the Skill Router panel and return the current report of Projects, personal/shared Skills, Kits, Antigravity Plugins, and standalone global MCPs.',
    inputSchema: {type: 'object', properties: {project: {type: 'string', description: 'Optional Project path to focus.'}}},
    _meta: PANE_META,
  },
  {
    name: 'skill_router_manage',
    title: 'Manage Skill Router',
    description:
      'Let the agent manage per-Project Skill/Kit/Plugin routing, kits.json rules/skillDirs, or standalone global MCP wrapping on the user’s behalf. Actions: set (batch toggle skills/kits/plugins for a Project), reset_pins, pause, resume, sync, read_kits, save_kits, wrap_mcp, unwrap_mcp.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['set', 'reset_pins', 'pause', 'resume', 'sync', 'read_kits', 'save_kits', 'wrap_mcp', 'unwrap_mcp'],
        },
        project: {type: 'string', description: 'Registered Project path (required for set, reset_pins, pause, resume; optional for sync).'},
        items: {
          type: 'array',
          description: 'For action="set": list of items to toggle. Use "<kitId>", "skill:<name>", or "plugin:<id>".',
          items: {
            type: 'object',
            required: ['id', 'value'],
            properties: {
              id: {type: 'string'},
              value: {type: 'string', enum: ['on', 'off', 'auto']},
            },
          },
        },
        content: {type: 'string', description: 'For action="save_kits": full JSON string for ~/.gemini/config/skill-router/kits.json.'},
        name: {type: 'string', description: 'For action="wrap_mcp": server name in ~/.gemini/config/mcp_config.json.'},
        pluginId: {type: 'string', description: 'For action="unwrap_mcp": wrapped Plugin ID to restore to global mcp_config.json.'},
      },
    },
  },
  {
    name: 'app_get_report',
    description: 'Panel only: current routing report.',
    inputSchema: {type: 'object', properties: {}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_set_kit',
    description: 'Panel only: pin a Kit, personal Skill, or enabled Plugin (`plugin:<id>`) on/off for one Project, or return it to auto/default.',
    inputSchema: {
      type: 'object',
      required: ['project', 'kit', 'value'],
      properties: {
        project: {type: 'string'},
        kit: {type: 'string'},
        value: {type: 'string', enum: ['on', 'off', 'auto']},
      },
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_reset_pins',
    description: 'Panel only: clear all manual pins (Skills, Kits, and Plugins) for one Project and re-sync.',
    inputSchema: {
      type: 'object',
      required: ['project'],
      properties: {project: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_check_scope',
    description: 'Panel only: read-only comparison with Antigravity plugin discovery.',
    inputSchema: {type: 'object', properties: {project: {type: 'string'}}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_set_ignored',
    description: 'Panel only: pause routing (revert excludes + write ignore marker) or resume routing for one Project.',
    inputSchema: {
      type: 'object',
      required: ['project', 'ignored'],
      properties: {project: {type: 'string'}, ignored: {type: 'boolean'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_rescan',
    description: 'Panel only: rescan one Project (or all) and rewrite skills.json / plugins.json files.',
    inputSchema: {type: 'object', properties: {project: {type: 'string'}}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_reset_all',
    description: 'Panel only: cleanly remove Skill Router managed excludes from every Project to restore Antigravity defaults.',
    inputSchema: {type: 'object', properties: {clearOverrides: {type: 'boolean'}}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_read_file',
    description: 'Panel only: read an allowlisted file (kits.json or a Project Rule file) for the in-panel viewer.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {path: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_save_kits',
    description: 'Panel only: validate and save ~/.gemini/config/skill-router/kits.json, then re-sync all Projects.',
    inputSchema: {
      type: 'object',
      required: ['content'],
      properties: {content: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_check_update',
    description: 'Panel only: check whether a newer Skill Router version is available (on-demand only).',
    inputSchema: {type: 'object', properties: {}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_apply_update',
    description: 'Panel only: apply a safe fast-forward Git update (`git pull --ff-only`).',
    inputSchema: {type: 'object', properties: {}},
    _meta: APP_ONLY,
  },
  {
    name: 'app_set_locale',
    description: 'Panel only: persist the preferred UI locale (or "auto" to follow Antigravity host locale).',
    inputSchema: {
      type: 'object',
      required: ['locale'],
      properties: {locale: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_wrap_mcp',
    description: 'Panel only: convert a standalone global MCP server from ~/.gemini/config/mcp_config.json into a per-Project toggleable Antigravity Plugin.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {name: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
  {
    name: 'app_unwrap_mcp',
    description: 'Panel only: restore a Skill-Router-wrapped MCP Plugin back to ~/.gemini/config/mcp_config.json.',
    inputSchema: {
      type: 'object',
      required: ['pluginId'],
      properties: {pluginId: {type: 'string'}},
    },
    _meta: APP_ONLY,
  },
];

const log = (m) => process.stderr.write(`[skill-router] ${m}\n`);

const UNCHANGED_STATUSES = new Set(['UNCHANGED', 'CLEAN_NONE', 'SKIP_IGNORED', 'SKIP_INVALID', 'SKIP_UNSAFE', 'SKIP_MANIFEST', 'SKIP_CONFIG']);
const countChanged = (projects) => projects.filter((p) => !UNCHANGED_STATUSES.has(p.status)).length;

function summarize(report) {
  const lines = [...report.projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    if (p.missing) return `- ${p.name}: folder not reachable`;
    if (p.ignored) return `- ${p.name}: routing paused (all ${p.totalSkillCount} personal Skills)`;
    const on = report.kits
      .filter((k) => (p.kits[k.id]?.skills.length ?? 0) > 0)
      .map((k) => {
        const label = typeof k.name === 'string' ? k.name : k.name.en || Object.values(k.name)[0] || k.id;
        const active = p.kits[k.id].skills.length;
        return k.kind === 'kit' && active < k.skills.length ? `${label} (${active}/${k.skills.length})` : label;
      });
    const pinnedItems = report.kits
      .filter((k) => p.kits[k.id]?.user !== null && p.kits[k.id]?.user !== undefined)
      .map((k) => k.id);
    for (const k of report.kits) {
      if (k.kind !== 'kit') continue;
      for (const [s, st] of Object.entries(p.kits[k.id]?.skillStates || {})) {
        if (st.user !== null && st.user !== undefined) pinnedItems.push(`skill:${s}`);
      }
    }
    for (const [id, ps] of Object.entries(p.plugins ?? {})) {
      if (!ps.customExcluded && !ps.workspaceOnly && ps.user !== null && ps.user !== undefined) pinnedItems.push(`plugin:${id}`);
    }
    const hiddenPlugins = report.plugins.filter((pl) => pl.enabled && p.plugins?.[pl.id]?.on === false).map((pl) => pl.id);
    const counts = p.totalSkillCount ? ` [${p.activeSkillCount}/${p.totalSkillCount} Skills]` : '';
    const extra = [
      pinnedItems.length ? `pinned: ${[...new Set(pinnedItems)].join(', ')}` : '',
      hiddenPlugins.length ? `hidden Plugins: ${hiddenPlugins.join(', ')}` : '',
    ].filter(Boolean);
    return `- ${p.name}${counts}: ${on.join(', ') || 'built-in Skills only'}${extra.length ? ` (${extra.join('; ')})` : ''}`;
  });
  let text = `Personal Skills, Kits & Plugins per Project:\n${lines.join('\n') || '(no registered Projects)'}`;
  if (report.globalMcps?.length) {
    text += `\n\nStandalone Global MCPs (wrap as Plugin to toggle per Project): ${report.globalMcps.map((m) => `${m.name} (${m.transport}${m.disabled ? ', disabled' : ''})`).join(', ')}`;
  }
  if (report.notices.length) text += `\n\nNotices: ${report.notices.map((n) => n.code).join(', ')}`;
  return text;
}

function agentResult(report, note = null, prefix = '') {
  const summary = summarize(report);
  const text = prefix ? `${prefix}\n\n${summary}` : summary;
  return {
    content: [{type: 'text', text}],
    structuredContent: {
      note,
      projects: report.projects.map((p) => ({name: p.name, path: p.path, ignored: p.ignored, activeSkillCount: p.activeSkillCount, totalSkillCount: p.totalSkillCount})),
      globalMcps: report.globalMcps,
      notices: report.notices,
    },
  };
}

function prepareItemToggle(itemId, rawValue, allKits) {
  const value = rawValue === 'on' ? true : rawValue === 'off' ? false : rawValue === 'auto' ? null : undefined;
  if (value === undefined) throw new Error('value must be on, off or auto');
  const kit = validateTargetItem(itemId, value, allKits) ?? allKits.find((k) => k.id === itemId && k.kind === 'kit');
  const sharedWithOther = new Set(allKits.filter((k) => k.kind === 'kit' && k.id !== kit?.id).flatMap((k) => k.skills));
  const clearKeys = kit?.kind === 'kit'
    ? (value === null ? kit.skills : kit.skills.filter((s) => !sharedWithOther.has(s))).map((s) => `skill:${s}`)
    : [];
  return {itemId, value, clearKeys};
}

function result(report, note = null) {
  return {content: [{type: 'text', text: summarize(report)}], structuredContent: {...report, note}};
}

function requireProject(p) {
  const root = path.resolve(String(p || ''));
  if (!isRegistered(root)) throw new Error(`Not a registered Project: ${p}`);
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error();
  } catch {
    throw new Error(`Project folder not reachable: ${p}`);
  }
  return root;
}

function validateTargetItem(itemId, value, allKits) {
  if (value === null) return null; // Always allow clearing stale pins
  if (itemId.startsWith('plugin:')) {
    const pid = itemId.slice('plugin:'.length);
    const plugin = listInstalledPlugins().find((p) => p.id === pid);
    if (!plugin) throw new Error(`Unknown Plugin: ${pid}`);
    if (plugin.locked) throw new Error(`Plugin "${pid}" cannot be excluded per Project.`);
    if (!plugin.enabled) throw new Error(`Plugin "${pid}" is disabled globally in Settings.`);
    return null;
  }
  if (itemId.startsWith('skill:')) {
    const sid = itemId.slice('skill:'.length);
    if (!personalSkills().has(sid)) throw new Error(`Unknown Skill: ${sid}`);
    return null;
  }
  const hit = allKits.find((k) => k.id === itemId);
  if (!hit) throw new Error(`Unknown Kit: ${itemId}`);
  return hit;
}

async function callTool(name, args = {}) {
  if (name === 'skill_router' || name === 'app_get_report') {
    const report = buildReport();
    if (args.project) {
      const targetKey = pathKey(String(args.project));
      const matched = report.projects.find((p) => pathKey(p.path) === targetKey);
      report.focus = matched ? matched.path : path.resolve(String(args.project));
    }
    return result(report);
  }
  if (name === 'skill_router_manage') {
    const action = String(args.action || '');
    if (action === 'set') {
      const root = requireProject(args.project);
      const items = Array.isArray(args.items) ? args.items : [];
      if (!items.length) throw new Error('items must be a non-empty array of {id, value}');
      const allKits = loadKits().kits;
      const prepared = items.map((it) => {
        if (!it || typeof it !== 'object') throw new Error('Each item must be an object with id and value');
        return prepareItemToggle(String(it.id || ''), it.value, allKits);
      });
      const s = saveProjectPins(root, prepared);
      const report = buildReport({withLogos: false});
      const applied = items.map((i) => `${i.id}=${i.value}`).join(', ');
      return agentResult(
        report,
        {code: 'saved', status: s.projects[0]?.status},
        `Updated ${path.basename(root)} (${applied}; status: ${s.projects[0]?.status || 'OK'}). Applies from next new conversation.`,
      );
    }
    if (action === 'reset_pins') {
      const root = requireProject(args.project);
      const s = saveProjectPins(root, null);
      return agentResult(buildReport({withLogos: false}), {code: 'pins_reset', status: s.projects[0]?.status});
    }
    if (action === 'pause' || action === 'resume') {
      const root = requireProject(args.project);
      const ignored = action === 'pause';
      setProjectIgnored(root, ignored);
      return agentResult(buildReport({withLogos: false}), {code: ignored ? 'paused' : 'resumed'});
    }
    if (action === 'sync') {
      const targets = args.project ? [requireProject(args.project)] : discoverProjects().map((p) => p.path);
      const s = runSync(targets);
      return agentResult(buildReport({withLogos: false}), {code: 'rescanned', count: targets.length, changed: countChanged(s.projects)});
    }
    if (action === 'read_kits') {
      const file = readAllowedFile(buildReport({withLogos: false}).paths.kits);
      return {
        content: [{type: 'text', text: `${file.path} (${file.exists ? 'exists' : 'starter template'})\n\n${file.content}`}],
        structuredContent: {file},
      };
    }
    if (action === 'save_kits') {
      saveKitsFile(args.content);
      const targets = discoverProjects().map((p) => p.path);
      const s = runSync(targets);
      return agentResult(buildReport({withLogos: false}), {code: 'kits_saved', count: targets.length, changed: countChanged(s.projects)});
    }
    if (action === 'wrap_mcp') {
      const res = wrapGlobalMcp(args.name);
      return agentResult(
        buildReport({withLogos: false}),
        {code: 'mcp_wrapped', name: res.serverName, plugin: res.pluginId},
        `Converted global MCP "${res.serverName}" into Plugin "${res.pluginId}" (${res.pluginDir}). Reload Plugins in Antigravity Customizations (best done between sessions to keep prompt cache warm).`,
      );
    }
    if (action === 'unwrap_mcp') {
      const res = unwrapGlobalMcp(args.pluginId);
      return agentResult(
        buildReport({withLogos: false}),
        {code: 'mcp_unwrapped', name: res.serverName, plugin: res.pluginId},
        `Restored MCP "${res.serverName}" from Plugin "${res.pluginId}" back to global mcp_config.json. Reload Plugins in Antigravity Customizations (best done between sessions to keep prompt cache warm).`,
      );
    }
    throw new Error(`Unknown skill_router_manage action: ${action}`);
  }
  if (name === 'app_set_kit') {
    const root = requireProject(args.project);
    const itemId = String(args.kit || '');
    const allKits = loadKits().kits;
    const s = saveProjectPins(root, [prepareItemToggle(itemId, args.value, allKits)]);
    return result(buildReport(), {code: 'saved', status: s.projects[0]?.status});
  }
  if (name === 'app_reset_pins') {
    const root = requireProject(args.project);
    const s = saveProjectPins(root, null);
    return result(buildReport(), {code: 'pins_reset', status: s.projects[0]?.status});
  }
  if (name === 'app_check_scope') {
    const project = args.project ? requireProject(args.project) : null;
    const report = buildReport({withLogos: false});
    const scopeCheck = await checkRuntimeScope(report, {projectPath: project});
    return result({...report, scopeCheck});
  }
  if (name === 'app_set_ignored') {
    const root = requireProject(args.project);
    const ignored = Boolean(args.ignored);
    setProjectIgnored(root, ignored);
    return result(buildReport(), {code: ignored ? 'paused' : 'resumed'});
  }
  if (name === 'app_rescan') {
    const targets = args.project ? [requireProject(args.project)] : discoverProjects().map((p) => p.path);
    const s = runSync(targets);
    const changed = countChanged(s.projects);
    return result(buildReport(), {code: 'rescanned', count: targets.length, changed});
  }
  if (name === 'app_reset_all') {
    const targets = discoverProjects().map((p) => p.path);
    const clear = args.clearOverrides !== false;
    const s = runReset(targets, {clearOverrides: clear, clearAllOverrides: false});
    if (clear) {
      for (const target of s.projects.filter((p) => !p.status.startsWith('SKIP_'))) clearOverrides([target.path]);
    }
    const changed = countChanged(s.projects);
    return result(buildReport(), {code: 'restored', count: targets.length, changed});
  }
  if (name === 'app_read_file') {
    const file = readAllowedFile(args.path);
    return {
      content: [{type: 'text', text: `${file.name} (${file.size} bytes)`}],
      structuredContent: {file},
    };
  }
  if (name === 'app_save_kits') {
    saveKitsFile(args.content);
    const targets = discoverProjects().map((p) => p.path);
    const s = runSync(targets);
    const changed = countChanged(s.projects);
    return result(buildReport(), {code: 'kits_saved', count: targets.length, changed});
  }
  if (name === 'app_check_update') {
    const pluginRoot = process.env.SKILL_ROUTER_PLUGIN_ROOT || undefined;
    const allowNetwork = process.env.SKILL_ROUTER_OFFLINE !== '1';
    const update = await checkForUpdate({pluginRoot, allowNetwork});
    return {
      content: [{type: 'text', text: `Update status: ${update.status} (v${update.currentVersion})`}],
      structuredContent: {update},
    };
  }
  if (name === 'app_apply_update') {
    const pluginRoot = process.env.SKILL_ROUTER_PLUGIN_ROOT || undefined;
    const update = await applyUpdate({pluginRoot});
    const msg = update.status === 'updated'
      ? `Updated: v${update.oldVersion} -> v${update.newVersion}`
      : `Already up to date (v${update.newVersion})`;
    return {
      content: [{type: 'text', text: msg}],
      structuredContent: {update},
    };
  }
  if (name === 'app_set_locale') {
    const pref = setLocalePref(args.locale);
    return {
      content: [{type: 'text', text: `Locale: ${pref.locale || 'auto'}`}],
      structuredContent: {locale: pref.locale},
    };
  }
  if (name === 'app_wrap_mcp') {
    const res = wrapGlobalMcp(args.name);
    return result(buildReport(), {code: 'mcp_wrapped', name: res.serverName, plugin: res.pluginId});
  }
  if (name === 'app_unwrap_mcp') {
    const res = unwrapGlobalMcp(args.pluginId);
    return result(buildReport(), {code: 'mcp_unwrapped', name: res.serverName, plugin: res.pluginId});
  }
  throw new Error(`Unknown tool: ${name}`);
}

function appHtml() {
  try {
    return fs.readFileSync(APP_HTML, 'utf8');
  } catch {
    return '<!doctype html><meta charset=utf-8><body style="font:14px system-ui;padding:16px">UI not built. Run <code>npm run build</code> in the plugin folder.</body>';
  }
}

function uiMeta() {
  const origins = pluginLogoOrigins();
  return origins.length ? {prefersBorder: false, csp: {resourceDomains: origins}} : {prefersBorder: false};
}

async function handle(method, params = {}) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params.protocolVersion || '2025-06-18',
        capabilities: {tools: {listChanged: false}, resources: {listChanged: false}},
        serverInfo: {name: 'skill-router', version: VERSION},
      };
    case 'ping':
      return {};
    case 'tools/list':
      return {tools: TOOLS};
    case 'tools/call':
      try {
        return await callTool(params.name, params.arguments || {});
      } catch (e) {
        log(e?.stack || String(e));
        return {isError: true, content: [{type: 'text', text: `Error: ${e?.message || e}`}]};
      }
    case 'resources/list':
      return {resources: [{uri: APP_URI, name: 'Skill Router', mimeType: APP_MIME, _meta: {ui: uiMeta()}}]};
    case 'resources/templates/list':
      return {resourceTemplates: []};
    case 'resources/read':
      if (params.uri !== APP_URI) throw Object.assign(new Error(`Unknown resource: ${params.uri}`), {code: -32602});
      return {contents: [{uri: APP_URI, mimeType: APP_MIME, text: appHtml(), _meta: {ui: uiMeta()}}]};
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), {code: -32601});
  }
}

async function processLine(line) {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined || req.id === null) return; // notification
  const resp = {jsonrpc: '2.0', id: req.id};
  try {
    resp.result = await handle(req.method, req.params);
  } catch (e) {
    log(e?.stack || String(e));
    resp.error = {code: e?.code || -32603, message: String(e?.message || e)};
  }
  process.stdout.write(JSON.stringify(resp) + '\n');
}

const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
let queue = Promise.resolve();
rl.on('line', (line) => {
  queue = queue.then(() => processLine(line));
});
log(`started v${VERSION}`);
