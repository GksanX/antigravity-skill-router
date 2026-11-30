import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {applyUpdate, checkForUpdate} from '../lib/updater.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-upd-'));
const git = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com'},
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

test('reports non_git for plain folder without .git or repository URL', async () => {
  const dir = path.join(tmp, 'non-git');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({name: 'skill-router', version: '0.6.0'}));
  const res = await checkForUpdate({pluginRoot: dir, allowNetwork: false});
  assert.equal(res.status, 'non_git');
  assert.equal(res.currentVersion, '0.6.0');
  assert.equal(res.canApply, false);
});

test('checks GitHub raw plugin.json for non-git installs when repository URL is set', async () => {
  const dir = path.join(tmp, 'non-git-gh');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(
    path.join(dir, 'plugin.json'),
    JSON.stringify({name: 'skill-router', version: '0.6.0', repository: 'https://github.com/GksanX/antigravity-skill-router'}),
  );
  const mockFetch = async (url) => {
    assert.equal(url, 'https://raw.githubusercontent.com/GksanX/antigravity-skill-router/HEAD/plugin.json');
    return {ok: true, json: async () => ({version: '0.7.0'})};
  };
  const newer = await checkForUpdate({pluginRoot: dir, fetchImpl: mockFetch});
  assert.equal(newer.status, 'manual_update');
  assert.equal(newer.latestVersion, '0.7.0');
  assert.equal(newer.repoUrl, 'https://github.com/GksanX/antigravity-skill-router');
  assert.equal(newer.canApply, false);

  const sameFetch = async () => ({ok: true, json: async () => ({version: '0.6.0'})});
  const same = await checkForUpdate({pluginRoot: dir, fetchImpl: sameFetch});
  assert.equal(same.status, 'up_to_date');
  assert.equal(same.latestVersion, '0.6.0');
});

test('reports local_only for git repo with no remote configured', async () => {
  const dir = path.join(tmp, 'local-only');
  fs.mkdirSync(dir, {recursive: true});
  git(dir, ['init', '-b', 'main']);
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({name: 'skill-router', version: '0.6.0'}));
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'init']);

  const res = await checkForUpdate({pluginRoot: dir});
  assert.equal(res.status, 'local_only');
  assert.equal(res.canApply, false);
  await assert.rejects(() => applyUpdate({pluginRoot: dir}), /local_only/);
});

test('detects updates, blocks dirty trees, and cleanly fast-forwards via git pull --ff-only', async () => {
  const bare = path.join(tmp, 'origin.git');
  const author = path.join(tmp, 'author');
  const client = path.join(tmp, 'client');
  fs.mkdirSync(bare, {recursive: true});
  git(bare, ['init', '--bare', '-b', 'main']);

  git(tmp, ['clone', bare, author]);
  fs.writeFileSync(
    path.join(author, 'plugin.json'),
    JSON.stringify({name: 'skill-router', version: '0.6.0', repository: 'https://github.com/GksanX/antigravity-skill-router'}, null, 2),
  );
  git(author, ['add', '.']);
  git(author, ['commit', '-m', 'chore: release v0.6.0']);
  git(author, ['push', '-u', 'origin', 'main']);

  // Client clones at 0.6.0 -> up_to_date
  git(tmp, ['clone', bare, client]);
  const up = await checkForUpdate({pluginRoot: client});
  assert.equal(up.status, 'up_to_date');
  assert.equal(up.currentVersion, '0.6.0');
  assert.equal(up.repoUrl, 'https://github.com/GksanX/antigravity-skill-router');
  assert.equal(up.canApply, false);

  // Author pushes 0.6.1
  fs.writeFileSync(
    path.join(author, 'plugin.json'),
    JSON.stringify({name: 'skill-router', version: '0.6.1', repository: 'https://github.com/GksanX/antigravity-skill-router'}, null, 2),
  );
  git(author, ['add', '.']);
  git(author, ['commit', '-m', 'feat: release v0.6.1']);
  git(author, ['push']);

  // Dirty client working tree -> blocked (refuses to overwrite local edits!)
  const dirtyFile = path.join(client, 'local-note.txt');
  fs.writeFileSync(dirtyFile, 'wip\n');
  const blocked = await checkForUpdate({pluginRoot: client});
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.behind, 1);
  assert.equal(blocked.dirty, true);
  assert.equal(blocked.canApply, false);
  await assert.rejects(() => applyUpdate({pluginRoot: client}), /blocked/);

  // Clean working tree -> update_available -> applyUpdate fast-forwards cleanly
  fs.unlinkSync(dirtyFile);
  const avail = await checkForUpdate({pluginRoot: client});
  assert.equal(avail.status, 'update_available');
  assert.equal(avail.latestVersion, '0.6.1');
  assert.equal(avail.behind, 1);
  assert.deepEqual(avail.commits, ['feat: release v0.6.1']);
  assert.equal(avail.repoUrl, 'https://github.com/GksanX/antigravity-skill-router');
  assert.equal(avail.canApply, true);

  const applied = await applyUpdate({pluginRoot: client});
  assert.equal(applied.status, 'updated');
  assert.equal(applied.oldVersion, '0.6.0');
  assert.equal(applied.newVersion, '0.6.1');
  assert.equal(applied.needsReload, true);

  // After apply -> up_to_date at 0.6.1
  const after = await checkForUpdate({pluginRoot: client});
  assert.equal(after.status, 'up_to_date');
  assert.equal(after.currentVersion, '0.6.1');
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
