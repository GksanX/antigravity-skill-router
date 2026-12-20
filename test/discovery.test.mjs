import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Both manifests use the same schema. Put a Skill and Plugin in each test folder.
async function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-discovery-'));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const prevHome = process.env.GEMINI_HOME;
  process.env.GEMINI_HOME = home;
  t.after(() => {
    if (prevHome === undefined) delete process.env.GEMINI_HOME;
    else process.env.GEMINI_HOME = prevHome;
  });
  const router = await import(`../lib/router.mjs?${path.basename(home)}`);
  const write = (file, data) => {
    const dest = path.join(router.CONFIG_ROOT, file);
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.writeFileSync(dest, typeof data === 'string' ? data : JSON.stringify(data));
  };
  const add = (...dirs) => {
    for (const dir of dirs) {
      write(`${dir}/SKILL.md`, '---\nname: different-name\n---\n');
      write(`${dir}/plugin.json`, {name: 'different-name', displayName: dir});
    }
  };
  const discover = (manifest, ids) => {
    write('skills.json', manifest);
    write('plugins.json', manifest);
    const {skills} = router.discoverSkillCatalog();
    const plugins = router.listInstalledPlugins();
    assert.deepEqual([...skills.keys()].sort(), [...ids].sort());
    assert.deepEqual(plugins.map((p) => p.id).sort(), [...ids].sort());
    return {skills, plugins};
  };
  return {root: router.CONFIG_ROOT, add, write, discover};
}

test('entry filters use literal folder names and only scan one level by default', async (t) => {
  const {add, discover} = await fixture(t);
  add('pool/a.b', 'pool/axb', 'pool/experimental-foo', 'pool/team/nested');
  const patterns = ['a.b', 'experimental-.*'];
  discover({entries: [{path: 'pool', exclude: patterns}]}, ['axb', 'experimental-foo']);
  discover({entries: [{path: 'pool', include_only: patterns}]}, ['a.b']);
});

test('include_only selects safe relative subpaths without opening the entire entry', async (t) => {
  const {root, add, discover} = await fixture(t);
  add('pool/other', 'pool/team/tool', 'pool/team/skip', 'pool/dots..here', 'outside/escape');
  const invalid = ['/other', 'pool/other', '../outside/escape', 'team/../other', 'dots..here'];
  discover({entries: [{path: 'pool', include_only: invalid}]}, []);
  const {skills} = discover({entries: [{
    path: 'pool', include_only: [...invalid, 'team/tool', 'team/skip'], exclude: ['/team/skip'],
  }]}, ['tool']);
  assert.equal(skills.get('tool').dir, path.join(root, 'pool/team/tool'));
  assert.equal(skills.get('tool').root, path.join(root, 'pool'));
});

test('nested include_only cannot escape its declared root via a symlink', async (t) => {
  const {root, add, discover} = await fixture(t);
  add('pool/other', 'outside/escape');
  fs.symlinkSync(path.join(root, 'outside'), path.join(root, 'pool/link'), 'junction');
  discover({entries: [{path: 'pool', include_only: ['link/escape']}]}, []);
});

test('inherits filters each directory before deduplication and revisits sibling references safely', async (t) => {
  const {root, add, write, discover} = await fixture(t);
  add('my-team/copy', 'team/copy', 'my-team/extra', 'my-team/drop', 'team/other');
  write('shared.json', {inherits: ['cycle.json'], entries: ['my-team', 'team']});
  write('cycle.json', {inherits: ['shared.json']});
  const {skills, plugins} = discover({
    inherits: [
      {path: 'shared.json', include_only: ['/team/copy']},
      {path: 'shared.json', include_only: ['team/extra', 'team/drop', 'other'], exclude: ['/team/other']},
    ],
    exclude: ['team/drop'],
  }, ['copy', 'extra']);
  assert.equal(skills.get('copy').dir, path.join(root, 'team/copy'));
  assert.equal(plugins.find((p) => p.id === 'copy').name, 'team/copy');
});

test('local folders win collisions and global Plugin settings apply to folder IDs', async (t) => {
  const {add, write, discover} = await fixture(t);
  add('skills/local', 'plugins/local', 'pool/local', 'pool/disabled');
  write('config.json', {plugins: {disabled: {enabled: false}}});
  const {skills, plugins} = discover({entries: ['pool']}, ['local', 'disabled']);
  assert.equal(skills.get('local').source, 'personal');
  assert.equal(plugins.find((p) => p.id === 'local').name, 'plugins/local');
  assert.equal(plugins.find((p) => p.id === 'disabled').enabled, false);
});
