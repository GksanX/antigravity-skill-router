import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-int-'));
const cfg = path.join(tmp, 'config');
const env = {
  ...process.env,
  GEMINI_HOME: tmp,
  SKILL_ROUTER_PLUGIN_ROOT: path.join(cfg, 'plugins', 'skill-router'),
  SKILL_ROUTER_OFFLINE: '1',
};

const mk = (p, text) => {
  fs.mkdirSync(path.dirname(p), {recursive: true});
  if (text !== undefined) fs.writeFileSync(p, text);
};

// Seed personal skills, installed plugins, kits, and multiple projects (including large SVG logos so --report > 70 KB!)
mk(path.join(cfg, 'skills', 'alpha-skill', 'SKILL.md'), '---\nname: alpha-skill\ndescription: Alpha.\n---\n');
mk(path.join(cfg, 'skills', 'beta-skill', 'SKILL.md'), '---\nname: beta-skill\ndescription: Beta.\n---\n');
mk(path.join(cfg, 'plugins', 'caveman', 'plugin.json'), JSON.stringify({name: 'caveman', description: 'Terse'}));
mk(path.join(cfg, 'plugins', 'cloudflare', 'plugin.json'), JSON.stringify({name: 'cloudflare', description: 'CF'}));
mk(path.join(cfg, 'plugins', 'skill-router', 'plugin.json'), JSON.stringify({name: 'skill-router', description: 'Self'}));
mk(path.join(cfg, 'config.json'), JSON.stringify({plugins: {caveman: {enabled: true}, cloudflare: {enabled: false}, 'skill-router': {enabled: true}}}));
mk(
  path.join(cfg, 'skill-router', 'kits.json'),
  JSON.stringify({
    kits: [
      {id: 'alpha', icon: '⚡', name: 'Alpha', skills: ['alpha-skill'], detect: {files: ['alpha.flag']}},
      {id: 'beta', icon: '🧪', name: 'Beta', skills: ['beta-skill'], detect: {always: true}},
    ],
  }),
);

const bigSvg = `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${'x'.repeat(28000)} --></svg>`;
const projects = [];
for (let i = 1; i <= 4; i++) {
  const dir = path.join(tmp, `project-${i}`);
  mk(path.join(dir, 'readme.md'), `Project ${i}\n`);
  if (i === 1) {
    mk(path.join(dir, 'alpha.flag'), '1\n');
    mk(path.join(dir, 'AGENTS.md'), '# Project 1 rules\n');
  }
  mk(path.join(dir, 'public', 'favicon.svg'), bigSvg);
  mk(
    path.join(cfg, 'projects', `p${i}.json`),
    JSON.stringify({id: `p${i}`, name: `Project ${i}`, projectResources: {resources: [{folderUri: pathToFileURL(dir).href}]}}),
  );
  projects.push(dir);
}

test('CLI flushes >70 KB piped --report without truncation and validates flags', () => {
  const rep = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.mjs'), '--report'], {env, encoding: 'utf8'});
  assert.equal(rep.status, 0, rep.stderr);
  assert.ok(rep.stdout.length > 70000, `expected >70 KB output, got ${rep.stdout.length}`);
  const parsed = JSON.parse(rep.stdout);
  assert.equal(parsed.projects.length, 4);
  assert.equal(parsed.totalPersonalSkills, 2);

  const bad = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.mjs'), '--unknown-flag'], {env, encoding: 'utf8'});
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Unknown option/);

  const ver = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.mjs'), '--version'], {env, encoding: 'utf8'});
  assert.equal(ver.status, 0);
  const pluginMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  const pkgMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(ver.stdout.trim(), pluginMeta.version);
  assert.equal(pkgMeta.version, pluginMeta.version);

  const syncRes = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.mjs'), '--all', '--json'], {env, encoding: 'utf8'});
  assert.equal(syncRes.status, 0);
  const summary = JSON.parse(syncRes.stdout);
  assert.equal(summary.projects.length, 4);
});

test('SessionStart hook syncs registered workspace, handles cwd fallback, and never fails on malformed stdin', () => {
  // Reset project-2 first
  spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.mjs'), '--reset', projects[1]], {env});
  assert.equal(fs.existsSync(path.join(projects[1], '.agents', 'skills.json')), false);

  // Run hook with cwd fallback (empty workspacePaths)
  const h1 = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'hook.mjs')], {
    env,
    input: JSON.stringify({workspacePaths: [], cwd: projects[1]}),
    encoding: 'utf8',
  });
  assert.equal(h1.status, 0);
  assert.equal(h1.stdout, '{}');
  assert.equal(fs.existsSync(path.join(projects[1], '.agents', 'skills.json')), true);

  // Malformed stdin must still exit 0 and print "{}"
  const h2 = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'hook.mjs')], {
    env,
    input: '{not valid json',
    encoding: 'utf8',
  });
  assert.equal(h2.status, 0);
  assert.equal(h2.stdout, '{}');
});

test('MCP server handles initialize, tools, resources, pins, pause/resume, reset, and rejects unknown kits', async () => {
  const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'server.mjs')], {env, stdio: ['pipe', 'pipe', 'pipe']});
  const pending = new Map();
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const resolve = pending.get(msg.id);
      if (resolve) {
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });
  let nextId = 1;
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`RPC timeout: ${method}`)), 5000);
      pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
      child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
    });

  try {
    const init = await rpc('initialize', {protocolVersion: '2025-06-18'});
    assert.equal(init.result.serverInfo.name, 'skill-router');

    const tools = await rpc('tools/list');
    const names = tools.result.tools.map((t) => t.name);
    for (const expected of [
      'skill_router', 'app_get_report', 'app_set_kit', 'app_reset_pins',
      'app_set_ignored', 'app_rescan', 'app_reset_all', 'app_read_file',
      'app_save_kits', 'app_check_update', 'app_apply_update', 'app_set_locale', 'app_check_scope',
    ]) {
      assert.ok(names.includes(expected), `missing tool: ${expected}`);
    }

    // Check update tool runs cleanly and returns structured status without throwing
    const updCheck = await rpc('tools/call', {name: 'app_check_update', arguments: {}});
    assert.ok(!updCheck.result.isError);
    assert.ok(typeof updCheck.result.structuredContent.update.status === 'string');

    // Persisted UI language preference round-trips via prefs.json and rejects invalid locales
    const setVi = await rpc('tools/call', {name: 'app_set_locale', arguments: {locale: 'vi'}});
    assert.equal(setVi.result.structuredContent.locale, 'vi');
    const repVi = await rpc('tools/call', {name: 'app_get_report', arguments: {}});
    assert.equal(repVi.result.structuredContent.locale, 'vi');
    assert.match(repVi.result.structuredContent.repoUrl, /^https:\/\/github\.com\//);
    const badLoc = await rpc('tools/call', {name: 'app_set_locale', arguments: {locale: 'xx-INVALID'}});
    assert.equal(badLoc.result.isError, true);
    const setAuto = await rpc('tools/call', {name: 'app_set_locale', arguments: {locale: 'auto'}});
    assert.equal(setAuto.result.structuredContent.locale, null);
    const repAuto = await rpc('tools/call', {name: 'app_get_report', arguments: {}});
    assert.equal(repAuto.result.structuredContent.locale, null);

    const resList = await rpc('resources/list');
    assert.equal(resList.result.resources[0].uri, 'ui://skill-router/app.html');
    const resRead = await rpc('resources/read', {uri: 'ui://skill-router/app.html'});
    assert.match(resRead.result.contents[0].text, /<!doctype html>/i);

    // Invalid kit, locked self-plugin, and globally-disabled plugin are all rejected cleanly
    const badKit = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'does-not-exist', value: 'on'}});
    assert.equal(badKit.result.isError, true);
    const lockedPl = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'plugin:skill-router', value: 'off'}});
    assert.equal(lockedPl.result.isError, true);
    const disabledPl = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'plugin:cloudflare', value: 'on'}});
    assert.equal(disabledPl.result.isError, true);

    // Toggle enabled Plugin caveman OFF in project-2 -> writes .agents/plugins.json
    const hidePl = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'plugin:caveman', value: 'off'}});
    assert.equal(hidePl.result.structuredContent.projects.find((p) => p.path === projects[1]).plugins.caveman.on, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(projects[1], '.agents', 'plugins.json'), 'utf8')).exclude, ['caveman']);

    // Read allowlisted AGENTS.md & reject non-allowlisted file
    const readRule = await rpc('tools/call', {name: 'app_read_file', arguments: {path: path.join(projects[0], 'AGENTS.md')}});
    assert.equal(readRule.result.structuredContent.file.content, '# Project 1 rules\n');
    const readDenied = await rpc('tools/call', {name: 'app_read_file', arguments: {path: path.join(projects[0], 'readme.md')}});
    assert.equal(readDenied.result.isError, true);

    // Save kits.json via app_save_kits
    const kitsNow = JSON.parse(fs.readFileSync(path.join(cfg, 'skill-router', 'kits.json'), 'utf8'));
    kitsNow.plugins = [];
    const savedKits = await rpc('tools/call', {name: 'app_save_kits', arguments: {content: JSON.stringify(kitsNow, null, 2)}});
    assert.equal(savedKits.result.structuredContent.note.code, 'kits_saved');

    // Toggle an individual Skill INSIDE a Kit (beta-skill inside Kit beta) OFF, then reset via parent Kit
    const hideBetaSkill = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'skill:beta-skill', value: 'off'}});
    assert.ok(!hideBetaSkill.result.isError);
    const p2AfterSkillOff = hideBetaSkill.result.structuredContent.projects.find((p) => p.path === projects[1]);
    assert.equal(p2AfterSkillOff.kits.beta.on, true);
    assert.deepEqual(p2AfterSkillOff.kits.beta.skills, []);
    assert.equal(p2AfterSkillOff.kits.beta.skillStates['beta-skill'].user, false);
    assert.ok(JSON.parse(fs.readFileSync(path.join(projects[1], '.agents', 'skills.json'), 'utf8')).exclude.includes('beta-skill'));

    // Toggling parent Kit beta back to auto clears its child skill pin cleanly
    const resetBetaKit = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'beta', value: 'auto'}});
    const p2AfterKitAuto = resetBetaKit.result.structuredContent.projects.find((p) => p.path === projects[1]);
    assert.deepEqual(p2AfterKitAuto.kits.beta.skills, ['beta-skill']);
    assert.equal(p2AfterKitAuto.kits.beta.skillStates['beta-skill'].user, null);

    // Reject prototype-chain values in app_set_kit
    const badVal = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'alpha', value: 'toString'}});
    assert.equal(badVal.result.isError, true);

    // Pin alpha ON in project-2
    const pinned = await rpc('tools/call', {name: 'app_set_kit', arguments: {project: projects[1], kit: 'alpha', value: 'on'}});
    assert.equal(pinned.result.structuredContent.projects.find((p) => p.path === projects[1]).kits.alpha.on, true);

    // Reset pins on project-2 (clears both kit and plugin pins!)
    const unpinned = await rpc('tools/call', {name: 'app_reset_pins', arguments: {project: projects[1]}});
    assert.equal(unpinned.result.structuredContent.projects.find((p) => p.path === projects[1]).kits.alpha.on, false);
    assert.equal(unpinned.result.structuredContent.projects.find((p) => p.path === projects[1]).plugins.caveman.on, true);
    assert.equal(fs.existsSync(path.join(projects[1], '.agents', 'plugins.json')), false);

    // Pause and resume project-2
    const paused = await rpc('tools/call', {name: 'app_set_ignored', arguments: {project: projects[1], ignored: true}});
    assert.equal(paused.result.structuredContent.projects.find((p) => p.path === projects[1]).ignored, true);
    assert.equal(fs.existsSync(path.join(projects[1], '.agents', 'skills.json')), false);

    const resumed = await rpc('tools/call', {name: 'app_set_ignored', arguments: {project: projects[1], ignored: false}});
    assert.equal(resumed.result.structuredContent.projects.find((p) => p.path === projects[1]).ignored, false);
    assert.equal(fs.existsSync(path.join(projects[1], '.agents', 'skills.json')), true);

    // Reset all Projects back to defaults
    const resetAll = await rpc('tools/call', {name: 'app_reset_all', arguments: {clearOverrides: true}});
    assert.equal(resetAll.result.structuredContent.note.code, 'restored');
    for (const dir of projects) {
      assert.equal(fs.existsSync(path.join(dir, '.agents', 'skills.json')), false);
      assert.equal(fs.existsSync(path.join(dir, '.agents', 'plugins.json')), false);
    }

    // Wrap & unwrap standalone global MCP via app_wrap_mcp / app_unwrap_mcp
    const globalMcpPath = path.join(cfg, 'mcp_config.json');
    mk(globalMcpPath, JSON.stringify({mcpServers: {'demo-mcp': {command: 'node', args: ['-v']}}}));
    const wrapped = await rpc('tools/call', {name: 'app_wrap_mcp', arguments: {name: 'demo-mcp'}});
    assert.equal(wrapped.result.structuredContent.note.code, 'mcp_wrapped');
    assert.equal(wrapped.result.structuredContent.plugins.some((p) => p.id === 'demo-mcp' && p.mcpWrapped), true);
    assert.equal(wrapped.result.structuredContent.globalMcps.length, 0);

    const unwrapped = await rpc('tools/call', {name: 'app_unwrap_mcp', arguments: {pluginId: 'demo-mcp'}});
    assert.equal(unwrapped.result.structuredContent.note.code, 'mcp_unwrapped');
    assert.equal(unwrapped.result.structuredContent.globalMcps.some((m) => m.name === 'demo-mcp'), true);

    // Agent-callable skill_router_manage tool: batch set, read_kits, wrap/unwrap, reset_pins
    const listedTools = await rpc('tools/list');
    assert.ok(listedTools.result.tools.some((t) => t.name === 'skill_router_manage' && !t._meta?.ui?.visibility));
    const batchSet = await rpc('tools/call', {
      name: 'skill_router_manage',
      arguments: {
        action: 'set',
        project: projects[0],
        items: [{id: 'alpha', value: 'on'}, {id: 'skill:beta-skill', value: 'off'}, {id: 'plugin:caveman', value: 'off'}],
      },
    });
    assert.equal(batchSet.result.structuredContent.note.code, 'saved');
    const proj0Skills = JSON.parse(fs.readFileSync(path.join(projects[0], '.agents', 'skills.json'), 'utf8'));
    assert.ok(proj0Skills.exclude.includes('beta-skill'));
    const proj0Plugins = JSON.parse(fs.readFileSync(path.join(projects[0], '.agents', 'plugins.json'), 'utf8'));
    assert.ok(proj0Plugins.exclude.includes('caveman'));

    const readKits = await rpc('tools/call', {name: 'skill_router_manage', arguments: {action: 'read_kits'}});
    assert.ok(readKits.result.structuredContent.file.content.includes('"kits"'));

    const agentWrap = await rpc('tools/call', {name: 'skill_router_manage', arguments: {action: 'wrap_mcp', name: 'demo-mcp'}});
    assert.equal(agentWrap.result.structuredContent.note.code, 'mcp_wrapped');
    const agentUnwrap = await rpc('tools/call', {name: 'skill_router_manage', arguments: {action: 'unwrap_mcp', pluginId: 'demo-mcp'}});
    assert.equal(agentUnwrap.result.structuredContent.note.code, 'mcp_unwrapped');

    const agentReset = await rpc('tools/call', {name: 'skill_router_manage', arguments: {action: 'reset_pins', project: projects[0]}});
    assert.equal(agentReset.result.structuredContent.note.code, 'pins_reset');

    // Invalid batch must fail before applying earlier items.
    const badBatch = await rpc('tools/call', {
      name: 'skill_router_manage',
      arguments: {action: 'set', project: projects[0], items: [{id: 'alpha', value: 'on'}, {id: 'missing-kit', value: 'off'}]},
    });
    assert.equal(badBatch.result.isError, true);
    const repAfterBad = await rpc('tools/call', {name: 'app_get_report', arguments: {}});
    const p0AfterBad = repAfterBad.result.structuredContent.projects.find((p) => p.path === projects[0]);
    assert.equal(p0AfterBad.kits.alpha.user, null);
    fs.rmSync(globalMcpPath, {force: true});
  } finally {
    child.stdin.end();
    child.kill();
  }
});

test('i18n has 100% key and placeholder parity across all 12 locales with zero unused keys', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app', 'i18n.ts'), 'utf8');
  // Strip TypeScript annotations so this check runs on every Node >= 18 without dev deps
  const js = src
    .replace(/^export type Dict = .*$/m, '')
    .replace(/:\s*Dict\b/g, '')
    .replace(/:\s*Record<string,\s*Dict>/g, '')
    .replace(/\(tag:\s*string \| undefined\):\s*string/g, '(tag)')
    .replace(/^export const LOCALES/m, 'const LOCALES')
    .replace(/^export function resolveLocale/m, 'function resolveLocale');
  const {LOCALES, resolveLocale} = new Function(`${js}\nreturn {LOCALES, resolveLocale};`)();

  const expectedLocales = ['en', 'vi', 'zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ru', 'id'];
  assert.deepEqual(Object.keys(LOCALES), expectedLocales);
  assert.equal(resolveLocale('vi-VN'), 'vi');
  assert.equal(resolveLocale('zh-Hant-HK'), 'zh-TW');
  assert.equal(resolveLocale('zh-Hans-CN'), 'zh-CN');
  assert.equal(resolveLocale('pt_PT'), 'pt-BR');
  assert.equal(resolveLocale('unknown-XX'), 'en');

  const enKeys = Object.keys(LOCALES.en).sort();
  const placeholders = (str) => [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  for (const loc of expectedLocales) {
    const keys = Object.keys(LOCALES[loc]).sort();
    assert.deepEqual(keys, enKeys, `key mismatch in locale ${loc}`);
    for (const k of enKeys) {
      assert.equal(typeof LOCALES[loc][k], 'string');
      assert.ok(LOCALES[loc][k].trim().length > 0, `empty translation ${loc}.${k}`);
      assert.deepEqual(placeholders(LOCALES[loc][k]), placeholders(LOCALES.en[k]), `placeholder mismatch in ${loc}.${k}`);
    }
  }

  // Every key in `en` must be referenced in app/app.ts (directly or via dynamic prefixes)
  const appTs = fs.readFileSync(path.join(ROOT, 'app', 'app.ts'), 'utf8');
  const dynamicAllowed = new Set([
    'w_project_missing', 'w_ignored_has_excludes', 'n_kits_file_error',
    'n_kits_missing_skills', 'n_kits_duplicate_skills', 'n_projects_missing',
    'why_personal', 'why_missing', 'why_project_only', 'scope_blocked',
  ]);
  const unused = enKeys.filter((k) => !dynamicAllowed.has(k) && !appTs.includes(`'${k}'`));
  assert.deepEqual(unused, [], `unused i18n keys: ${unused.join(', ')}`);
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
