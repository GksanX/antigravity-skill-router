#!/usr/bin/env node
// Skill Router MCP App server (stdio, newline-delimited JSON-RPC 2.0).
// One tool the model and the sidebar can open, plus app-only tools the panel
// calls to read the report, pin Kits per Project, and rescan.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {VERSION, buildReport, discoverProjects, isRegistered, pluginLogoOrigins, runSync, setOverride} from '../lib/router.mjs';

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
      'Open the Skill Router panel: shows which Skill Kits each Antigravity Project loads and lets the user pin Kits on or off per Project.',
    inputSchema: {type: 'object', properties: {project: {type: 'string', description: 'Optional Project path to focus.'}}},
    _meta: PANE_META,
  },
  {name: 'app_get_report', description: 'Panel only: current routing report.',
    inputSchema: {type: 'object', properties: {}}, _meta: APP_ONLY},
  {name: 'app_set_kit', description: 'Panel only: pin a Kit on/off for one Project, or return it to auto.',
    inputSchema: {type: 'object', required: ['project', 'kit', 'value'], properties: {
      project: {type: 'string'}, kit: {type: 'string'}, value: {type: 'string', enum: ['on', 'off', 'auto']}}},
    _meta: APP_ONLY},
  {name: 'app_rescan', description: 'Panel only: rescan one Project (or all) and rewrite skills.json files.',
    inputSchema: {type: 'object', properties: {project: {type: 'string'}}}, _meta: APP_ONLY},
];

const log = (m) => process.stderr.write(`[skill-router] ${m}\n`);

function summarize(report) {
  const lines = [...report.projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    if (p.missing) return `- ${p.name}: folder not reachable`;
    if (p.ignored) return `- ${p.name}: ignored by the router`;
    const on = report.kits.filter((k) => p.kits[k.id]?.on).map((k) => (typeof k.name === 'string' ? k.name : k.name.en || k.id));
    const pinned = report.kits.filter((k) => p.kits[k.id]?.user !== null && p.kits[k.id]?.user !== undefined).map((k) => k.id);
    return `- ${p.name}: ${on.join(', ') || 'base Skills only'}${pinned.length ? ` (pinned: ${pinned.join(', ')})` : ''}`;
  });
  let text = `Skill Kits per Project:\n${lines.join('\n')}`;
  if (report.notices.length) text += `\n\nNotices: ${report.notices.map((n) => n.code).join(', ')}`;
  return text;
}

function result(report, note = null) {
  return {content: [{type: 'text', text: summarize(report)}], structuredContent: {...report, note}};
}

function requireProject(p) {
  const root = path.resolve(String(p || ''));
  if (!isRegistered(root)) throw new Error(`Not a registered Project: ${p}`);
  return root;
}

function callTool(name, args = {}) {
  if (name === 'skill_router' || name === 'app_get_report') {
    const report = buildReport();
    if (args.project) report.focus = path.resolve(String(args.project));
    return result(report);
  }
  if (name === 'app_set_kit') {
    const root = requireProject(args.project);
    const value = {on: true, off: false, auto: null}[args.value];
    if (value === undefined) throw new Error('value must be on, off or auto');
    setOverride(root, String(args.kit), value);
    const s = runSync([root]);
    return result(buildReport(), {code: 'saved', status: s.projects[0]?.status});
  }
  if (name === 'app_rescan') {
    const targets = args.project ? [requireProject(args.project)] : discoverProjects().map((p) => p.path);
    const s = runSync(targets);
    const changed = s.projects.filter((p) => !['UNCHANGED', 'CLEAN_NONE'].includes(p.status)).length;
    return result(buildReport(), {code: 'rescanned', count: targets.length, changed});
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

function handle(method, params = {}) {
  switch (method) {
    case 'initialize':
      return {protocolVersion: params.protocolVersion || '2025-06-18',
        capabilities: {tools: {listChanged: false}, resources: {listChanged: false}},
        serverInfo: {name: 'skill-router', version: VERSION}};
    case 'ping':
      return {};
    case 'tools/list':
      return {tools: TOOLS};
    case 'tools/call':
      try {
        return callTool(params.name, params.arguments || {});
      } catch (e) {
        log(e?.stack || String(e));
        return {isError: true, content: [{type: 'text', text: `Error: ${e?.message || e}`}]};
      }
    case 'resources/list': {
      const origins = pluginLogoOrigins();
      const ui = origins.length ? {prefersBorder: false, csp: {resourceDomains: origins}} : {prefersBorder: false};
      return {resources: [{uri: APP_URI, name: 'Skill Router', mimeType: APP_MIME, _meta: {ui}}]};
    }
    case 'resources/templates/list':
      return {resourceTemplates: []};
    case 'resources/read': {
      if (params.uri !== APP_URI) throw Object.assign(new Error(`Unknown resource: ${params.uri}`), {code: -32602});
      const origins = pluginLogoOrigins();
      const ui = origins.length ? {prefersBorder: false, csp: {resourceDomains: origins}} : {prefersBorder: false};
      return {contents: [{uri: APP_URI, mimeType: APP_MIME, text: appHtml(), _meta: {ui}}]};
    }
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), {code: -32601});
  }
}

const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
rl.on('line', (line) => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined || req.id === null) return; // notification
  const resp = {jsonrpc: '2.0', id: req.id};
  try {
    resp.result = handle(req.method, req.params);
  } catch (e) {
    log(e?.stack || String(e));
    resp.error = {code: e?.code || -32603, message: String(e?.message || e)};
  }
  process.stdout.write(JSON.stringify(resp) + '\n');
});
log(`started v${VERSION}`);
