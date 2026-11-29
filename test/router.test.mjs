import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-router-test-'));
process.env.GEMINI_HOME = tmp;
const cfg = path.join(tmp, 'config');
const mk = (p, text) => {
  fs.mkdirSync(path.dirname(p), {recursive: true});
  if (text !== undefined) fs.writeFileSync(p, text);
};

// Personal skills: 2 in a Kit, 1 in an always-on Kit, 1 ungrouped solo Skill
mk(path.join(cfg, 'skills', 'video-director', 'SKILL.md'), '---\nname: video-director\ndescription: Plan video scripts.\n---\n');
mk(path.join(cfg, 'skills', 'motion-studio', 'SKILL.md'), '---\nname: motion-studio\ndescription: Render 2.5D motion.\n---\n');
mk(path.join(cfg, 'skills', 'disk-clean', 'SKILL.md'), '---\nname: disk-clean\ndescription: Clean caches.\n---\n');
mk(path.join(cfg, 'skills', 'solo-notes', 'SKILL.md'), '---\nname: Solo Notes\ndescription: Take quick notes.\n---\n');

// Installed Plugins (read-only status in report, never mutated)
mk(path.join(cfg, 'plugins', 'cloudflare', 'plugin.json'), JSON.stringify({name: 'cloudflare', displayName: 'Cloudflare', description: 'CF'}));
mk(path.join(cfg, 'plugins', 'caveman', 'plugin.json'), JSON.stringify({name: 'caveman', description: 'Terse'}));
mk(path.join(cfg, 'config.json'), JSON.stringify({plugins: {cloudflare: {enabled: false}, caveman: {enabled: true}}}));

// User Kits
mk(
  path.join(cfg, 'skill-router', 'kits.json'),
  JSON.stringify({
    kits: [
      {
        id: 'video',
        icon: '🎬',
        name: 'Video',
        skills: ['video-director', 'motion-studio'],
        detect: {files: ['production.json', '*/production.json'], dependencies: ['remotion']},
      },
      {
        id: 'general',
        icon: '🧹',
        name: 'General',
        skills: ['disk-clean'],
        detect: {always: true},
      },
    ],
  }),
);

// Projects
const projVideo = path.join(tmp, 'proj-video');
const projPlain = path.join(tmp, 'proj-plain');
const projMissing = path.join(tmp, 'proj-unmounted');
mk(path.join(projVideo, 'production.json'), '{}');
mk(path.join(projVideo, 'AGENTS.md'), '# rules\n');
mk(path.join(projPlain, 'notes.md'), 'hi\n');
// Nested .git repo inside projPlain with a production.json must NOT trigger video Kit for projPlain
mk(path.join(projPlain, 'subrepo', '.git', 'HEAD'), 'ref: refs/heads/main\n');
mk(path.join(projPlain, 'subrepo', 'production.json'), '{}');
// Custom user exclude in projPlain must be preserved
mk(path.join(projPlain, '.agents', 'skills.json'), JSON.stringify({exclude: ['my-custom-exclude']}));

const reg = (id, name, p) =>
  mk(path.join(cfg, 'projects', `${id}.json`), JSON.stringify({id, name, projectResources: {resources: [{folderUri: pathToFileURL(p).href}]}}));
reg('p1', 'Video', projVideo);
reg('p2', 'Plain', projPlain);
reg('p3', 'Unmounted', projMissing);

const router = await import('../lib/router.mjs');

test('loads user Kits and surfaces ungrouped personal Skills automatically', () => {
  const {kits, errors} = router.loadKits();
  assert.deepEqual(errors, []);
  assert.deepEqual(kits.map((k) => [k.id, k.kind]), [
    ['video', 'kit'],
    ['general', 'kit'],
    ['skill:solo-notes', 'skill'],
  ]);
  const solo = kits.find((k) => k.id === 'skill:solo-notes');
  assert.equal(solo.name, 'Solo Notes');
  assert.equal(solo.description, 'Take quick notes.');
});

test('detects Kits per Project and skips nested .git repos', () => {
  const {kits} = router.loadKits();
  const v = router.effectiveKits(projVideo, kits);
  assert.equal(v.video.on, true);
  assert.equal(v.general.on, true);
  assert.equal(v['skill:solo-notes'].on, true);

  const p = router.effectiveKits(projPlain, kits);
  assert.equal(p.video.on, false);
  assert.equal(p.general.on, true);
  assert.equal(p['skill:solo-notes'].on, true);
});

test('sync writes only per-Project excludes, preserves custom excludes, never touches global skills.json', () => {
  const s1 = router.runSync([projVideo, projPlain]);
  assert.equal(fs.existsSync(path.join(cfg, 'skills.json')), false);

  // projVideo uses all managed personal Skills -> no .agents/skills.json needed
  assert.equal(s1.projects[0].status, 'CLEAN_NONE');
  assert.equal(fs.existsSync(path.join(projVideo, '.agents', 'skills.json')), false);

  // projPlain excludes video-director & motion-studio, preserves my-custom-exclude
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(plainCfg.exclude.sort(), ['motion-studio', 'my-custom-exclude', 'video-director']);

  // Second run is idempotent
  const s2 = router.runSync([projVideo, projPlain]);
  assert.deepEqual(s2.projects.map((p) => p.status), ['CLEAN_NONE', 'UNCHANGED']);
});

test('manual pins win over auto detection for both Kits and individual personal Skills', () => {
  router.setOverride(projPlain, 'video', true);
  router.setOverride(projPlain, 'skill:solo-notes', false);
  router.runSync([projPlain]);
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(plainCfg.exclude.sort(), ['my-custom-exclude', 'solo-notes']);

  router.setOverride(projPlain, 'video', null);
  router.setOverride(projPlain, 'skill:solo-notes', null);
  router.runSync([projPlain]);
});

test('report lists Kits, Projects, read-only Plugin states, and missing-drive notice', () => {
  const r = router.buildReport();
  assert.equal(r.projects.length, 3);
  assert.equal(r.projects.find((p) => p.name === 'Unmounted').missing, true);
  assert.ok(r.notices.some((n) => n.code === 'projects_missing'));
  assert.equal(r.plugins.length, 2);
  assert.equal(r.plugins.find((p) => p.id === 'caveman').enabled, true);
  assert.equal(r.plugins.find((p) => p.id === 'cloudflare').enabled, false);
  assert.equal(r.outside.video.on, true);
});

test('runReset cleanly reverts managed excludes while preserving custom excludes', () => {
  const projOnlyManaged = path.join(tmp, 'proj-only-managed');
  mk(path.join(projOnlyManaged, 'readme.txt'), 'hi\n');
  mk(path.join(projOnlyManaged, '.git', 'info', 'exclude'), '# local\n');

  router.runSync([projOnlyManaged, projPlain]);
  assert.equal(fs.existsSync(path.join(projOnlyManaged, '.agents', 'skills.json')), true);
  assert.ok(fs.readFileSync(path.join(projOnlyManaged, '.git', 'info', 'exclude'), 'utf8').includes('.agents/skills.json'));

  const res = router.runReset([projOnlyManaged, projPlain]);
  assert.equal(res.projects[0].status, 'REMOVED');
  assert.equal(fs.existsSync(path.join(projOnlyManaged, '.agents', 'skills.json')), false);
  assert.equal(fs.readFileSync(path.join(projOnlyManaged, '.git', 'info', 'exclude'), 'utf8').includes('.agents/skills.json'), false);

  // projPlain still keeps the user's own custom exclude
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(plainCfg.exclude, ['my-custom-exclude']);
});

test('detects dependencies across Python, Rust, Go, and PHP manifests', () => {
  const poly = path.join(tmp, 'proj-polyglot');
  mk(path.join(poly, 'pyproject.toml'), '[project]\ndependencies = [\n  "fastapi>=0.110",\n  "scikit_learn==1.5"\n]\n');
  mk(path.join(poly, 'requirements.txt'), '# comment\npandas>=2.0\n-r base.txt\n');
  mk(path.join(poly, 'Cargo.toml'), '[dependencies]\ntokio = { version = "1", features = ["full"] }\nserde = "1"\n');
  mk(path.join(poly, 'go.mod'), 'module example.com/app\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n)\n');
  mk(path.join(poly, 'composer.json'), JSON.stringify({require: {'laravel/framework': '^11.0'}}));

  const sig = router.scanSignals(poly);
  for (const dep of ['fastapi', 'scikit-learn', 'pandas', 'tokio', 'serde', 'github.com/gin-gonic/gin', 'laravel/framework']) {
    assert.ok(sig.deps.has(dep), `missing dep: ${dep}`);
  }
  assert.ok(sig.found.includes('pyproject.toml'));
  assert.ok(sig.found.includes('Cargo.toml'));
  assert.ok(sig.found.includes('go.mod'));
});

test('detects app icons inside Projects and skips oversized files', () => {
  const withIcon = path.join(tmp, 'proj-icon');
  mk(path.join(withIcon, 'public', 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.ok(router.projectLogo(withIcon)?.startsWith('data:image/svg+xml;base64,'));

  const huge = path.join(tmp, 'proj-huge-icon');
  mk(path.join(huge, 'icon.png'), Buffer.alloc(70000, 1));
  assert.equal(router.projectLogo(huge), null);
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
