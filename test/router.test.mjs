// Integration tests against a throwaway GEMINI_HOME. Run: node --test test/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-test-'));
process.env.GEMINI_HOME = home;
const cfg = path.join(home, 'config');
const w = (p, data) => {
  fs.mkdirSync(path.dirname(p), {recursive: true});
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data));
};
const skill = (dir, name) => w(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: x\n---\n`);

// Plugins and personal Skills
for (const s of ['cloudflare', 'wrangler', 'web-perf', 'workers-development']) skill(path.join(cfg, 'plugins/cloudflare/skills'), s);
for (const s of ['firebase_basics', 'firebase_hosting_basics']) skill(path.join(cfg, 'plugins/firebase/skills'), s);
for (const s of ['modern-web-guidance']) skill(path.join(cfg, 'plugins/modern-web-guidance-plugin/skills'), s);
for (const s of ['notes-helper', 'video-director']) skill(path.join(cfg, 'skills'), s);
w(path.join(cfg, 'skill-router/kits.json'), {kits: [
  {id: 'video', skills: ['video-director'], detect: {nameKeywords: ['video'], files: ['*/production.json']}},
  {id: 'everyday', skills: ['notes-helper'], detect: {always: true}},
]});

// Projects
const projects = path.join(home, 'projects');
const web = path.join(projects, 'shop');
w(path.join(web, 'wrangler.toml'), 'name = "shop"\nmain = "src/index.ts"\n');
w(path.join(web, 'index.html'), '<!doctype html>');
const film = path.join(projects, 'Pháp video');
w(path.join(film, 'ep1', 'production.json'), '{}');
const plain = path.join(projects, 'notes');
fs.mkdirSync(plain, {recursive: true});
let i = 0;
for (const p of [web, film, plain]) {
  w(path.join(cfg, 'projects', `p${i++}.json`), {id: `p${i}`, name: path.basename(p), projectResources: {folderUri: pathToFileURL(p).href}});
}

const r = await import('../lib/router.mjs');

test('detects Kits per Project', () => {
  const {kits} = r.loadKits();
  const shop = r.effectiveKits(web, kits);
  assert.ok(shop.cloudflare.on);
  assert.ok(shop['modern-web-guidance'].on);
  assert.ok(!shop.video.on);
  assert.ok(shop.everyday.on);
  const vid = r.effectiveKits(film, kits);
  assert.ok(vid.video.on);
  assert.ok(!vid.cloudflare.on);
});

test('sync writes global union and per-Project excludes, idempotently', () => {
  const first = r.runSync(r.discoverProjects().map((p) => p.path));
  assert.equal(first.global.status, 'UPDATED');
  const global = JSON.parse(fs.readFileSync(path.join(cfg, 'skills.json'), 'utf8'));
  assert.ok(global.entries.some((e) => e.path === 'plugins/cloudflare/skills' && e.include_only.includes('wrangler')));
  const notes = JSON.parse(fs.readFileSync(path.join(plain, '.agents/skills.json'), 'utf8'));
  assert.ok(notes.exclude.includes('cloudflare'));
  assert.ok(notes.exclude.includes('video-director'));
  assert.ok(!notes.exclude.includes('notes-helper'));
  const again = r.runSync(r.discoverProjects().map((p) => p.path));
  assert.ok([again.global, ...again.projects].every((x) => ['UNCHANGED', 'CLEAN_NONE'].includes(x.status)));
});

test('manual pins win over auto detection', () => {
  r.setOverride(plain, 'firebase', true);
  r.runSync([plain]);
  const notes = JSON.parse(fs.readFileSync(path.join(plain, '.agents/skills.json'), 'utf8'));
  assert.ok(!notes.exclude.includes('firebase_basics'));
  const global = JSON.parse(fs.readFileSync(path.join(cfg, 'skills.json'), 'utf8'));
  assert.ok(global.entries.some((e) => e.path === 'plugins/firebase/skills'));
  // The union grew, so other Projects were rewritten to hide the new Skill.
  const shop = JSON.parse(fs.readFileSync(path.join(web, '.agents/skills.json'), 'utf8'));
  assert.ok(shop.exclude.includes('firebase_basics'));
  r.setOverride(plain, 'firebase', null);
  r.runSync([plain]);
});

test('unreachable Projects keep their Plugin Skills', () => {
  const moved = web + '-offline';
  fs.renameSync(web, moved);
  try {
    const s = r.runSync(r.discoverProjects().map((p) => p.path));
    assert.ok(s.global.skills.includes('cloudflare'));
    const rep = r.buildReport();
    assert.ok(rep.notices.some((n) => n.code === 'projects_missing'));
  } finally {
    fs.renameSync(moved, web);
  }
});

test('report lists Kits, notices and outside state', () => {
  const rep = r.buildReport();
  assert.equal(rep.projects.length, 3);
  assert.ok(rep.kits.find((k) => k.id === 'video'));
  assert.ok(rep.notices.some((n) => n.code === 'plugin_not_installed' && n.kit === 'chrome-devtools'));
  assert.equal(rep.outside.everyday.why, 'personal');
});

test.after(() => fs.rmSync(home, {recursive: true, force: true}));
