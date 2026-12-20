import test from 'node:test';
import assert from 'node:assert/strict';
import {compareRuntimePlugins, checkRuntimeScope} from '../lib/scope.mjs';

const report = {
  plugins: [
    {id: 'global-on', enabled: true},
    {id: 'global-off', enabled: false},
    {id: 'project-only', enabled: true, source: 'workspace', projectPath: '/p1'},
  ],
  projects: [{
    path: '/p1',
    plugins: {
      'global-on': {on: true},
      'global-off': {on: false},
      'project-only': {on: true, workspaceOnly: true},
    },
  }],
};
const runtime = [
  {path: '/plugins/global-on', disabled: false},
  {path: '/plugins/global-off', disabled: true},
  {path: '/p1/.agents/plugins/project-only', disabled: false},
];

test('compares configured global plugins with Antigravity runtime and ignores project-only installs', () => {
  const result = compareRuntimePlugins(runtime, report, '/p1');
  assert.equal(result.configuredCount, 1);
  assert.equal(result.runtimeCount, 1);
  assert.deepEqual(result.diffNames, []);
  assert.deepEqual(result.workspaceOnly, ['project-only']);
  assert.deepEqual(compareRuntimePlugins([{path: '/plugins/global-on', disabled: false}, {path: '/plugins/global-off', disabled: false}], report, '/p1').diffNames, ['global-off']);
});

test('outside comparison uses globally enabled plugins only', () => {
  const result = compareRuntimePlugins(runtime.slice(0, 2), report, null);
  assert.deepEqual(result.diffNames, []);
  assert.equal(result.configuredCount, 1);
  assert.equal(result.runtimeCount, 1);
});

test('scope check only calls a loopback endpoint and reports unavailable without credentials', async () => {
  assert.deepEqual(await checkRuntimeScope(report, {env: {}, fetchImpl: async () => { throw new Error('must not call'); }}), {available: false});
  let called = null;
  const result = await checkRuntimeScope(report, {
    projectPath: '/p1',
    env: {ANTIGRAVITY_LS_ADDRESS: 'localhost:5387', ANTIGRAVITY_CSRF_TOKEN: 'test-token'},
    fetchImpl: async (url, opts) => {
      called = {url, opts};
      return {ok: true, json: async () => ({plugins: runtime})};
    },
  });
  assert.equal(called.url, 'http://localhost:5387/exa.language_server_pb.LanguageServerService/GetAllPlugins');
  assert.equal(called.opts.headers['x-codeium-csrf-token'], 'test-token');
  assert.equal(result.available, true);
  assert.deepEqual(result.diffNames, []);

  const remote = await checkRuntimeScope(report, {
    env: {ANTIGRAVITY_LS_ADDRESS: 'https://example.com:5387', ANTIGRAVITY_CSRF_TOKEN: 'x'},
    fetchImpl: async () => { throw new Error('must not call remote'); },
  });
  assert.equal(remote.available, false);
});
