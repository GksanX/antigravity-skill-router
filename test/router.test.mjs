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

// Personal skills: 2 in video Kit, 1 in writing Kit, 1 in always-on Kit, 1 ungrouped solo Skill (with BOM)
mk(path.join(cfg, 'skills', 'video-director', 'SKILL.md'), '---\nname: video-director\ndescription: Plan video scripts.\n---\n');
mk(path.join(cfg, 'skills', 'motion-studio', 'SKILL.md'), '---\nname: motion-studio\ndescription: Render 2.5D motion.\n---\n');
mk(path.join(cfg, 'skills', 'script-writer', 'SKILL.md'), '---\nname: script-writer\ndescription: Draft long-form scripts.\n---\n');
mk(path.join(cfg, 'skills', 'disk-clean', 'SKILL.md'), '---\nname: disk-clean\ndescription: Clean caches.\n---\n');
mk(path.join(cfg, 'skills', 'solo-notes', 'SKILL.md'), '\uFEFF---\nname: "Solo Notes"\ndescription: "Take quick notes."\n---\n');

// Installed Plugins (caveman & wrangler-helper enabled globally, cloudflare disabled, skill-router locked)
mk(path.join(cfg, 'plugins', 'cloudflare', 'plugin.json'), JSON.stringify({name: 'cloudflare', displayName: 'Cloudflare', description: 'CF'}));
mk(path.join(cfg, 'plugins', 'caveman', 'plugin.json'), JSON.stringify({name: 'caveman', description: 'Terse'}));
mk(path.join(cfg, 'plugins', 'wrangler-helper', 'plugin.json'), JSON.stringify({name: 'wrangler-helper', description: 'Workers'}));
mk(path.join(cfg, 'plugins', 'skill-router', 'plugin.json'), JSON.stringify({name: 'skill-router', description: 'Self'}));
mk(path.join(cfg, 'config.json'), JSON.stringify({plugins: {cloudflare: {enabled: false}, caveman: {enabled: true}, 'wrangler-helper': {enabled: true}, 'skill-router': {enabled: true}}}));

// User Kits — intentionally place `writing` (withKits: ['video']) BEFORE `video` to verify order independence,
// and include a missing skill name in `video` plus an empty Kit with only missing skills.
mk(
  path.join(cfg, 'skill-router', 'kits.json'),
  JSON.stringify({
    kits: [
      {
        id: 'writing',
        icon: '📖',
        name: 'Writing',
        skills: ['script-writer'],
        detect: {withKits: ['video'], nameKeywords: ['', 'essay']},
      },
      {
        id: 'video',
        icon: '🎬',
        name: 'Video',
        skills: ['video-director', 'motion-studio', 'ghost-skill'],
        detect: {files: ['production.json', '*/production.json', 'packages/*/video.config.*'], dependencies: ['Remotion']},
      },
      {
        id: 'general',
        icon: '🧹',
        name: 'General',
        skills: ['disk-clean'],
        detect: {always: true},
      },
      {
        id: 'empty-kit',
        icon: '🕳️',
        name: 'Empty Kit',
        skills: ['not-installed-yet'],
        detect: {always: true},
      },
    ],
    plugins: [
      {
        id: 'wrangler-helper',
        detect: {files: ['wrangler.toml'], withKits: ['video']},
      },
    ],
  }),
);

// Projects
const projVideo = path.join(tmp, 'proj-video');
const projPlain = path.join(tmp, 'proj-plain');
const projMono = path.join(tmp, 'proj-mono');
const projMissing = path.join(tmp, 'proj-unmounted');
mk(path.join(projVideo, 'production.json'), '{}');
mk(path.join(projVideo, 'AGENTS.md'), '# rules\n');
mk(path.join(projPlain, 'notes.md'), 'hi\n');
// Nested .git repo inside projPlain with a production.json must NOT trigger video Kit for projPlain
mk(path.join(projPlain, 'subrepo', '.git', 'HEAD'), 'ref: refs/heads/main\n');
mk(path.join(projPlain, 'subrepo', 'production.json'), '{}');
// Custom user exclude in projPlain must be preserved
mk(path.join(projPlain, '.agents', 'skills.json'), JSON.stringify({exclude: ['my-custom-exclude']}));
// 3-level glob match inside packages/app/video.config.ts
mk(path.join(projMono, 'packages', 'app', 'video.config.ts'), 'export default {};\n');

const reg = (id, name, p) =>
  mk(path.join(cfg, 'projects', `${id}.json`), JSON.stringify({id, name, projectResources: {resources: [{folderUri: pathToFileURL(p).href}]}}));
reg('p1', 'Video', projVideo);
reg('p2', 'Plain', projPlain);
reg('p3', 'Mono', projMono);
reg('p4', 'Unmounted', projMissing);

const router = await import('../lib/router.mjs');

test('loads user Kits, separates missing skills, and surfaces ungrouped personal Skills (with BOM)', () => {
  const {kits, errors, hasKitsFile} = router.loadKits();
  assert.deepEqual(errors, []);
  assert.equal(hasKitsFile, true);
  assert.deepEqual(kits.map((k) => [k.id, k.kind]), [
    ['writing', 'kit'],
    ['video', 'kit'],
    ['general', 'kit'],
    ['empty-kit', 'kit'],
    ['skill:solo-notes', 'skill'],
  ]);
  const video = kits.find((k) => k.id === 'video');
  assert.deepEqual(video.skills, ['video-director', 'motion-studio']);
  assert.deepEqual(video.missingSkills, ['ghost-skill']);
  const solo = kits.find((k) => k.id === 'skill:solo-notes');
  assert.equal(solo.name, 'Solo Notes');
  assert.equal(solo.description, 'Take quick notes.');
});

test('detects Kits with 3-level globs, order-independent withKits, empty keyword guard, and nested .git skip', () => {
  const {kits} = router.loadKits();
  const v = router.effectiveKits(projVideo, kits);
  assert.equal(v.video.on, true);
  assert.equal(v.writing.on, true); // declared BEFORE video in kits.json!
  assert.ok(v.writing.signals.includes('kit: video'));
  assert.equal(v.general.on, true);
  assert.equal(v['empty-kit'].on, false);
  assert.equal(v['empty-kit'].empty, true);

  const m = router.effectiveKits(projMono, kits);
  assert.equal(m.video.on, true);
  assert.ok(m.video.signals.includes('packages/app/video.config.ts'));

  const p = router.effectiveKits(projPlain, kits);
  assert.equal(p.video.on, false);
  assert.equal(p.writing.on, false); // empty keyword '' did NOT match!
  assert.equal(p.general.on, true);
  assert.equal(p['skill:solo-notes'].on, true);
});

test('manual pins win over auto detection and cascade cleanly to withKits dependents', () => {
  // Pinning video ON in projPlain cascades to writing (withKits: ['video'])
  router.setOverride(projPlain, 'video', true);
  router.setOverride(projPlain, 'skill:solo-notes', false);
  router.runSync([projPlain]);
  const {kits} = router.loadKits();
  const effOn = router.effectiveKits(projPlain, kits);
  assert.equal(effOn.video.on, true);
  assert.equal(effOn.writing.on, true);
  assert.equal(effOn['skill:solo-notes'].on, false);
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(plainCfg.exclude.sort(), ['my-custom-exclude', 'solo-notes']);

  // Pinning video OFF in projVideo cascades to turn writing OFF too
  router.setOverride(projVideo, 'video', false);
  const effOff = router.effectiveKits(projVideo, kits);
  assert.equal(effOff.video.on, false);
  assert.equal(effOff.writing.on, false);
  assert.equal(effOff.writing.auto, true); // pure auto remembers it would be on

  router.clearOverrides([projPlain, projVideo]);
  router.runSync([projPlain, projVideo]);
});

test('sync writes only installed personal excludes, preserves custom excludes, and cleans deleted skills via state ledger', () => {
  // Add a temporary personal skill, exclude it on projPlain, then delete the skill from disk
  const tempSkillDir = path.join(cfg, 'skills', 'ephemeral-skill');
  mk(path.join(tempSkillDir, 'SKILL.md'), '---\nname: ephemeral-skill\ndescription: Temp.\n---\n');
  router.setOverride(projPlain, 'skill:ephemeral-skill', false);
  router.runSync([projVideo, projPlain]);

  assert.equal(fs.existsSync(path.join(cfg, 'skills.json')), false);
  assert.equal(fs.existsSync(path.join(projVideo, '.agents', 'skills.json')), false);

  let plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.ok(plainCfg.exclude.includes('ephemeral-skill'));
  assert.ok(!plainCfg.exclude.includes('ghost-skill')); // missing skills never written
  assert.ok(plainCfg.exclude.includes('my-custom-exclude'));

  // Delete ephemeral-skill from ~/.gemini/config/skills/; next sync must remove stale exclude via state.json!
  fs.rmSync(tempSkillDir, {recursive: true, force: true});
  router.clearOverrides([projPlain]);
  router.runSync([projPlain]);
  plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.ok(!plainCfg.exclude.includes('ephemeral-skill'));
  assert.ok(plainCfg.exclude.includes('my-custom-exclude'));

  // Second run is idempotent
  const s2 = router.runSync([projVideo, projPlain]);
  assert.deepEqual(s2.projects.map((p) => p.status), ['CLEAN_NONE', 'UNCHANGED']);
});

test('report includes skill counts, missing-skill notice, honest outside statuses, and read-only plugins', () => {
  const r = router.buildReport();
  assert.equal(r.version, router.VERSION);
  assert.equal(r.totalPersonalSkills, 5);
  assert.equal(r.projects.length, 4);
  const v = r.projects.find((p) => p.name === 'Video');
  assert.equal(v.activeSkillCount, 5);
  assert.equal(v.totalSkillCount, 5);
  const pl = r.projects.find((p) => p.name === 'Plain');
  assert.equal(pl.activeSkillCount, 2); // disk-clean + solo-notes
  assert.equal(r.projects.find((p) => p.name === 'Unmounted').missing, true);
  assert.ok(r.notices.some((n) => n.code === 'projects_missing'));
  assert.ok(r.notices.some((n) => n.code === 'kits_missing_skills'));
  assert.equal(r.outside.video.why, 'personal');
  assert.equal(r.outside['empty-kit'].on, false);
  assert.equal(r.outside['empty-kit'].why, 'missing');
  assert.equal(r.plugins.find((p) => p.id === 'caveman').enabled, true);
  assert.equal(r.plugins.find((p) => p.id === 'cloudflare').enabled, false);
});

test('runReset & setProjectIgnored cleanly revert excludes and support git worktrees', () => {
  // Normal git repo
  const projOnlyManaged = path.join(tmp, 'proj-only-managed');
  mk(path.join(projOnlyManaged, 'readme.txt'), 'hi\n');
  mk(path.join(projOnlyManaged, '.git', 'info', 'exclude'), '# local\n');

  // Git worktree (.git file pointing to a worktree gitdir with commondir)
  const commonGit = path.join(tmp, 'common-git');
  const wtGit = path.join(commonGit, 'worktrees', 'wt1');
  const projWt = path.join(tmp, 'proj-worktree');
  mk(path.join(commonGit, 'info', 'exclude'), '# common\n');
  mk(path.join(wtGit, 'commondir'), '../..\n');
  mk(path.join(projWt, '.git'), `gitdir: ${wtGit}\n`);
  mk(path.join(projWt, 'hello.txt'), 'wt\n');

  // Forged .git gitdir pointing to a non-git directory & symlinked info/exclude must NOT be written
  const outsideDir = path.join(tmp, 'not-a-git-dir');
  fs.mkdirSync(outsideDir, {recursive: true});
  const projForgedGit = path.join(tmp, 'proj-forged-git');
  mk(path.join(projForgedGit, '.git'), `gitdir: ${outsideDir}\n`);
  mk(path.join(projForgedGit, 'hello.txt'), 'forged\n');

  const outsideTarget = path.join(tmp, 'outside-exclude.txt');
  fs.writeFileSync(outsideTarget, 'untouched\n');
  const projSymlinkGit = path.join(tmp, 'proj-symlink-git');
  mk(path.join(projSymlinkGit, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.mkdirSync(path.join(projSymlinkGit, '.git', 'info'), {recursive: true});
  let linkedExclude = false;
  try {
    fs.symlinkSync(outsideTarget, path.join(projSymlinkGit, '.git', 'info', 'exclude'));
    linkedExclude = true;
  } catch { /* skip on platforms without symlink permission */ }

  router.runSync([projOnlyManaged, projWt, projPlain, projForgedGit, projSymlinkGit]);
  assert.ok(fs.readFileSync(path.join(projOnlyManaged, '.git', 'info', 'exclude'), 'utf8').includes('.agents/skills.json'));
  assert.ok(fs.readFileSync(path.join(commonGit, 'info', 'exclude'), 'utf8').includes('.agents/skills.json'));
  assert.equal(fs.existsSync(path.join(outsideDir, 'info', 'exclude')), false);
  if (linkedExclude) {
    assert.equal(fs.readFileSync(outsideTarget, 'utf8'), 'untouched\n');
  }

  // Pause routing must reset excludes immediately and create ignore marker
  router.setProjectIgnored(projOnlyManaged, true);
  assert.equal(router.isIgnored(projOnlyManaged), true);
  assert.equal(fs.existsSync(path.join(projOnlyManaged, '.agents', 'skills.json')), false);
  // Resume removes marker and re-syncs excludes
  router.setProjectIgnored(projOnlyManaged, false);
  assert.equal(router.isIgnored(projOnlyManaged), false);
  assert.equal(fs.existsSync(path.join(projOnlyManaged, '.agents', 'skills.json')), true);

  // Full reset reverts worktree & normal repo, preserves custom excludes
  const res = router.runReset([projOnlyManaged, projWt, projPlain], {clearOverrides: true});
  assert.equal(res.projects[0].status, 'REMOVED');
  assert.equal(res.projects[1].status, 'REMOVED');
  assert.equal(fs.existsSync(path.join(projOnlyManaged, '.agents', 'skills.json')), false);
  assert.equal(fs.readFileSync(path.join(commonGit, 'info', 'exclude'), 'utf8').includes('.agents/skills.json'), false);
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(plainCfg.exclude, ['my-custom-exclude']);
});

test('detects dependencies across Python (incl. extras), Rust (incl. dotted tables), Go, PHP, and workspaces', () => {
  const poly = path.join(tmp, 'proj-polyglot');
  mk(
    path.join(poly, 'pyproject.toml'),
    '[project]\ndependencies = [\n  "uvicorn[standard]>=0.30", # inline comment\n  "fastapi>=0.110",\n  "scikit_learn==1.5"\n]\n',
  );
  mk(path.join(poly, 'requirements.txt'), '# comment\npandas>=2.0\n-r base.txt\n');
  mk(
    path.join(poly, 'src-tauri', 'Cargo.toml'),
    '[dependencies]\ntokio = { version = "1", features = ["full"] }\n[dependencies.axum]\nversion = "0.7"\n',
  );
  mk(path.join(poly, 'backend', 'go.mod'), 'module example.com/app\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0 // indirect\n)\n');
  mk(path.join(poly, 'composer.json'), JSON.stringify({require: {'laravel/framework': '^11.0'}}));
  mk(path.join(poly, 'packages', 'web', 'package.json'), JSON.stringify({dependencies: {remotion: '^4.0.0'}}));

  const sig = router.scanSignals(poly);
  for (const dep of ['uvicorn', 'fastapi', 'scikit-learn', 'pandas', 'tokio', 'axum', 'github.com/gin-gonic/gin', 'laravel/framework', 'remotion']) {
    assert.ok(sig.deps.has(dep), `missing dep: ${dep}`);
  }
  assert.ok(sig.found.includes('pyproject.toml'));
  assert.ok(sig.found.includes('Cargo.toml'));
  assert.ok(sig.found.includes('go.mod'));

  // Case-insensitive dependency matching ("Remotion" in kits.json matches "remotion" in package.json)
  const {kits} = router.loadKits();
  const det = router.effectiveKits(poly, kits, {}, sig);
  assert.equal(det.video.on, true);
  assert.ok(det.video.signals.includes('remotion'));
});

test('detects app icons from standard paths & index.html, blocks traversal, and skips oversized files', () => {
  const withIcon = path.join(tmp, 'proj-icon');
  mk(path.join(withIcon, 'public', 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.ok(router.projectLogo(withIcon)?.startsWith('data:image/svg+xml;base64,'));

  const withHtmlIcon = path.join(tmp, 'proj-html-icon');
  mk(path.join(withHtmlIcon, 'index.html'), '<html><head><link rel="icon" href="/brand-mark.svg?v=2"></head></html>');
  mk(path.join(withHtmlIcon, 'public', 'brand-mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.ok(router.projectLogo(withHtmlIcon)?.startsWith('data:image/svg+xml;base64,'));

  const traversal = path.join(tmp, 'proj-traversal');
  mk(path.join(tmp, 'outside.svg'), '<svg/>');
  mk(path.join(traversal, 'index.html'), '<link rel="icon" href="../outside.svg">');
  assert.equal(router.projectLogo(traversal), null);

  const huge = path.join(tmp, 'proj-huge-icon');
  mk(path.join(huge, 'icon.png'), Buffer.alloc(60000, 1));
  assert.equal(router.projectLogo(huge), null);

  // Inline data:image/svg+xml favicon in index.html (including >600 chars & raw <svg>, rejecting unsafe <script>/base64)
  const withDataUri = path.join(tmp, 'proj-data-uri');
  const pad = 'a'.repeat(700);
  mk(path.join(withDataUri, 'index.html'), `<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' data-p='${pad}'/>">`);
  assert.ok(router.projectLogo(withDataUri)?.startsWith('data:image/svg+xml,'));

  const withUnsafeDataUri = path.join(tmp, 'proj-unsafe-uri');
  mk(path.join(withUnsafeDataUri, 'index.html'), `<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3Cscript%3Ealert(1)%3C/script%3E%3C/svg%3E">`);
  assert.equal(router.projectLogo(withUnsafeDataUri), null);

  const withUnsafeB64 = path.join(tmp, 'proj-unsafe-b64');
  const evilB64 = Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64');
  mk(path.join(withUnsafeB64, 'index.html'), `<link rel="icon" href="data:image/svg+xml;base64,${evilB64}">`);
  assert.equal(router.projectLogo(withUnsafeB64), null);

  // Symlink escape outside project root must be blocked
  const withSymlinkEscape = path.join(tmp, 'proj-symlink-escape');
  fs.mkdirSync(path.join(withSymlinkEscape, 'public'), {recursive: true});
  try {
    fs.symlinkSync(path.join(tmp, 'outside.svg'), path.join(withSymlinkEscape, 'public', 'favicon.svg'));
    assert.equal(router.projectLogo(withSymlinkEscape), null);
  } catch { /* skip on platforms without symlink permission */ }

  // Theme-aware light/dark icons via media="(prefers-color-scheme: dark)"
  const withDarkHtml = path.join(tmp, 'proj-dark-html');
  mk(path.join(withDarkHtml, 'public', 'favicon.svg'), '<svg id="light"/>');
  mk(path.join(withDarkHtml, 'public', 'favicon-dark.svg'), '<svg id="dark"/>');
  mk(
    path.join(withDarkHtml, 'index.html'),
    `<link rel="icon" href="/favicon.svg" media="(prefers-color-scheme: light)">
     <link rel="icon" href="/favicon-dark.svg" media="(prefers-color-scheme: dark)">`,
  );
  const darkPair = router.projectLogoPair(withDarkHtml);
  assert.ok(darkPair?.src?.includes(Buffer.from('<svg id="light"/>').toString('base64')));
  assert.ok(darkPair?.darkSrc?.includes(Buffer.from('<svg id="dark"/>').toString('base64')));

  // Web app manifest + shallow scan for custom-named icons
  const withManifest = path.join(tmp, 'proj-manifest');
  mk(path.join(withManifest, 'public', 'manifest.webmanifest'), JSON.stringify({icons: [{src: '/brand-64.svg', sizes: '64x64'}]}));
  mk(path.join(withManifest, 'public', 'brand-64.svg'), '<svg id="mf"/>');
  assert.ok(router.projectLogo(withManifest)?.includes(Buffer.from('<svg id="mf"/>').toString('base64')));

  const withCustomAsset = path.join(tmp, 'proj-custom-asset');
  mk(path.join(withCustomAsset, 'assets', 'my-app-launcher.png'), Buffer.from([137, 80, 78, 71]));
  assert.ok(router.projectLogo(withCustomAsset)?.startsWith('data:image/png;base64,'));
});

test('detects light/dark Plugin logos, emoji Plugin icons, and Skill frontmatter/file icons', () => {
  const plugThemeDir = path.join(cfg, 'plugins', 'theme-plugin');
  mk(path.join(plugThemeDir, 'plugin.json'), JSON.stringify({name: 'theme-plugin', logo: 'assets/logo.svg'}));
  mk(path.join(plugThemeDir, 'assets', 'logo.svg'), '<svg id="default"/>');
  mk(path.join(plugThemeDir, 'assets', 'logo-light.svg'), '<svg id="pl-light"/>');
  mk(path.join(plugThemeDir, 'assets', 'logo-dark.svg'), '<svg id="pl-dark"/>');
  const plInfo = router.pluginLogo('theme-plugin');
  assert.ok(plInfo?.src?.includes(Buffer.from('<svg id="pl-light"/>').toString('base64')));
  assert.ok(plInfo?.darkSrc?.includes(Buffer.from('<svg id="pl-dark"/>').toString('base64')));

  const plugEmojiDir = path.join(cfg, 'plugins', 'emoji-plugin');
  mk(path.join(plugEmojiDir, 'plugin.json'), JSON.stringify({name: 'emoji-plugin', icon: '🪨'}));
  const emojiInfo = router.pluginLogo('emoji-plugin');
  assert.equal(emojiInfo?.src, null);
  assert.equal(emojiInfo?.icon, '🪨');

  // Skill frontmatter emoji + local icon file
  const skDir = path.join(cfg, 'skills', 'icon-skill');
  mk(path.join(skDir, 'SKILL.md'), '---\nname: icon-skill\nicon: ⚡\ndescription: Fast helper\n---\n');
  mk(path.join(skDir, 'icon.svg'), '<svg id="sk-light"/>');
  mk(path.join(skDir, 'icon-dark.svg'), '<svg id="sk-dark"/>');
  const rep = router.buildReport();
  const solo = rep.kits.find((k) => k.id === 'skill:icon-skill');
  assert.equal(solo?.icon, '⚡');
  assert.ok(solo?.logo?.includes(Buffer.from('<svg id="sk-light"/>').toString('base64')));
  assert.ok(solo?.logoDark?.includes(Buffer.from('<svg id="sk-dark"/>').toString('base64')));
  assert.equal(rep.skillIcons['icon-skill']?.icon, '⚡');
  assert.ok(rep.skillIcons['icon-skill']?.logo);

  const plugAsciiIconDir = path.join(cfg, 'plugins', 'ascii-icon-plugin');
  mk(path.join(plugAsciiIconDir, 'plugin.json'), JSON.stringify({name: 'ascii-icon-plugin', icon: 'terminal'}));
  assert.equal(router.pluginLogo('ascii-icon-plugin'), null);

  const plugIconDarkDir = path.join(cfg, 'plugins', 'icon-dark-plugin');
  mk(path.join(plugIconDarkDir, 'plugin.json'), JSON.stringify({name: 'icon-dark-plugin', icon: 'assets/icon.svg', iconDark: 'assets/icon-dark.svg'}));
  mk(path.join(plugIconDarkDir, 'assets', 'icon.svg'), '<svg id="i-light"/>');
  mk(path.join(plugIconDarkDir, 'assets', 'icon-dark.svg'), '<svg id="i-dark"/>');
  const iconDarkInfo = router.pluginLogo('icon-dark-plugin');
  assert.ok(iconDarkInfo?.src?.includes(Buffer.from('<svg id="i-light"/>').toString('base64')));
  assert.ok(iconDarkInfo?.darkSrc?.includes(Buffer.from('<svg id="i-dark"/>').toString('base64')));

  // Clean up test fixtures so subsequent tests see the original environment
  fs.rmSync(plugThemeDir, {recursive: true, force: true});
  fs.rmSync(plugEmojiDir, {recursive: true, force: true});
  fs.rmSync(plugAsciiIconDir, {recursive: true, force: true});
  fs.rmSync(plugIconDarkDir, {recursive: true, force: true});
  fs.rmSync(skDir, {recursive: true, force: true});
});

test('routes globally-enabled Plugins per Project via .agents/plugins.json and reverts cleanly', () => {
  // projPlain has no wrangler.toml and video kit is off -> wrangler-helper auto-excluded via .agents/plugins.json
  // caveman has no rule -> default ON; skill-router is locked ON; cloudflare is disabled globally so untouched
  router.runSync([projVideo, projPlain]);
  assert.equal(fs.existsSync(path.join(projVideo, '.agents', 'plugins.json')), false);
  let plainPlugins = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'plugins.json'), 'utf8'));
  assert.deepEqual(plainPlugins.exclude, ['wrangler-helper']);

  // Preserve custom user exclude in plugins.json while toggling caveman OFF per Project
  fs.writeFileSync(
    path.join(projPlain, '.agents', 'plugins.json'),
    JSON.stringify({exclude: ['wrangler-helper', 'my-custom-plugin-exclude']}),
  );
  router.setOverride(projPlain, 'plugin:caveman', false);
  router.runSync([projPlain]);
  plainPlugins = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'plugins.json'), 'utf8'));
  assert.deepEqual(plainPlugins.exclude.sort(), ['caveman', 'my-custom-plugin-exclude', 'wrangler-helper']);

  // Reset reverts managed plugin excludes while preserving custom exclude
  router.runReset([projPlain], {clearOverrides: true});
  plainPlugins = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'plugins.json'), 'utf8'));
  assert.deepEqual(plainPlugins.exclude, ['my-custom-plugin-exclude']);
  // Clean up test custom plugins.json
  fs.unlinkSync(path.join(projPlain, '.agents', 'plugins.json'));
});

test('preserves same-ID user excludes and tolerates malformed native exclude values', () => {
  const project = path.join(tmp, 'proj-preexcluded');
  mk(path.join(project, 'notes.md'), 'pre-existing\n');
  mk(path.join(project, '.agents', 'plugins.json'), JSON.stringify({exclude: ['caveman']}));
  router.runSync([project]);
  let pluginCfg = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'plugins.json'), 'utf8'));
  assert.ok(pluginCfg.exclude.includes('caveman'));
  router.runReset([project]);
  pluginCfg = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'plugins.json'), 'utf8'));
  assert.deepEqual(pluginCfg.exclude, ['caveman']);

  fs.writeFileSync(path.join(project, '.agents', 'plugins.json'), JSON.stringify({exclude: 'caveman'}));
  router.runSync([project]);
  pluginCfg = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'plugins.json'), 'utf8'));
  assert.ok(Array.isArray(pluginCfg.exclude));
  assert.ok(pluginCfg.exclude.includes('caveman'));
});

test('ignores malformed detect fields and normalizes Windows file globs', () => {
  const prev = fs.readFileSync(router.USER_KITS_JSON, 'utf8');
  try {
    fs.writeFileSync(router.USER_KITS_JSON, JSON.stringify({
      kits: [{id: 'malformed', skills: ['disk-clean'], detect: {
        files: 'production.json', dependencies: {}, notKeywords: 'ignore',
        nameKeywords: 'proj', pathKeywords: null, topLevelKeywords: 42, withKits: 'other',
      }}],
    }));
    const {kits} = router.loadKits();
    assert.doesNotThrow(() => router.effectiveKits(projPlain, kits));

    const winProject = path.join(tmp, 'proj-windows-glob');
    mk(path.join(winProject, 'packages', 'app', 'vite.config.ts'), 'export default {};\n');
    const sig = router.scanSignals(winProject);
    const rule = {files: ['packages\\*\\vite.config.*']};
    const winEff = router.effectiveKits(winProject, [{id: 'x', kind: 'kit', skills: ['disk-clean'], missingSkills: [], detect: rule}], {}, sig);
    assert.equal(winEff.x.on, true);
    assert.ok(winEff.x.signals.includes('packages/app/vite.config.ts'));
  } finally {
    fs.writeFileSync(router.USER_KITS_JSON, prev);
  }
});

test('readAllowedFile & saveKitsFile enforce strict allowlist and validate JSON', () => {
  const ruleFile = router.readAllowedFile(path.join(projVideo, 'AGENTS.md'));
  assert.equal(ruleFile.editable, false);
  assert.equal(ruleFile.content, '# rules\n');

  const kitsFile = router.readAllowedFile(router.USER_KITS_JSON);
  assert.equal(kitsFile.editable, true);
  assert.ok(kitsFile.content.includes('wrangler-helper'));

  assert.throws(() => router.readAllowedFile(path.join(projPlain, 'notes.md')), /Only kits\.json/);
  assert.throws(() => router.readAllowedFile('/etc/passwd'), /Only kits\.json/);
  assert.throws(() => router.saveKitsFile('{bad json'), /Invalid JSON/);
  assert.throws(() => router.saveKitsFile('[]'), /JSON object/);
});

test('supports per-skill overrides inside a Kit without breaking Kit-level sync', () => {
  // In projVideo, "video" Kit (video-director, motion-studio) is auto-ON.
  // Turn OFF only motion-studio individually -> motion-studio excluded, video-director remains ON!
  router.setOverride(projVideo, 'skill:motion-studio', false);
  router.runSync([projVideo]);
  const videoCfg = JSON.parse(fs.readFileSync(path.join(projVideo, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(videoCfg.exclude, ['motion-studio']);

  const rep = router.buildReport();
  const pv = rep.projects.find((p) => p.name === 'Video');
  assert.equal(pv.kits.video.on, true);
  assert.deepEqual(pv.kits.video.skills, ['video-director']);
  assert.equal(pv.kits.video.skillStates['motion-studio'].on, false);
  assert.equal(pv.kits.video.skillStates['motion-studio'].user, false);
  assert.equal(pv.kits.video.skillStates['video-director'].on, true);
  assert.equal(pv.activeSkillCount, 4);
  assert.equal(rep.skillDescriptions['motion-studio'], 'Render 2.5D motion.');

  // In projPlain, "video" Kit is auto-OFF. Turn ON only video-director individually!
  router.setOverride(projPlain, 'skill:video-director', true);
  router.runSync([projPlain]);
  const plainCfg = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'skills.json'), 'utf8'));
  assert.ok(!plainCfg.exclude.includes('video-director'));
  assert.ok(plainCfg.exclude.includes('motion-studio'));

  // Clearing overrides restores clean state
  router.clearOverrides([projVideo, projPlain]);
  router.runSync([projVideo, projPlain]);
});

test('preserves inherits:false and unknown keys in .agents/skills.json and keeps withKits auto consistent', () => {
  const projInherits = path.join(tmp, 'proj-inherits');
  mk(path.join(projInherits, 'production.json'), '{}');
  mk(path.join(projInherits, '.agents', 'skills.json'), JSON.stringify({inherits: false, $schema: 'https://example.com/s.json'}));
  router.runSync([projInherits]);
  const afterSync = JSON.parse(fs.readFileSync(path.join(projInherits, '.agents', 'skills.json'), 'utf8'));
  assert.equal(afterSync.inherits, false);
  assert.equal(afterSync.$schema, 'https://example.com/s.json');

  // Pinning video ON and writing (withKits: ['video']) OFF: writing.auto must be true (matching its signals!)
  router.setOverride(projPlain, 'video', true);
  router.setOverride(projPlain, 'writing', false);
  const {kits} = router.loadKits();
  const eff = router.effectiveKits(projPlain, kits);
  assert.equal(eff.writing.auto, true);
  assert.ok(eff.writing.signals.includes('kit: video'));
  router.clearOverrides([projPlain]);

  // Manual .skills-router-ignore with leftover managed excludes surfaces ignored_has_excludes warning
  router.runSync([projPlain]);
  const manualIgnore = path.join(projPlain, '.agents', '.skills-router-ignore');
  fs.writeFileSync(manualIgnore, '');
  const repManual = router.buildReport();
  const pPlain = repManual.projects.find((p) => p.name === 'Plain');
  assert.ok(pPlain.warnings.some((w) => w.code === 'ignored_has_excludes'));
  fs.unlinkSync(manualIgnore);
});

test('discovers shared skill dirs (global skills.json, ~/.agents/skills, kits.json skillDirs) and syncs/resets cleanly', () => {
  const inheritedDir = path.join(tmp, 'team-inherited-skills');
  const globalEntryDir = path.join(tmp, 'global-shared-skills');
  const customKitDir = path.join(tmp, 'custom-kit-skills');
  const sharedAgentsDir = router.SHARED_AGENTS_SKILLS_ROOT;

  mk(path.join(inheritedDir, 'team-lint', 'SKILL.md'), '---\nname: team-lint\ndescription: Team linter\n---\n');
  mk(path.join(inheritedDir, 'team-secret', 'SKILL.md'), '---\nname: team-secret\ndescription: Excluded by inherit\n---\n');
  mk(path.join(globalEntryDir, 'global-shared', 'SKILL.md'), '---\nname: global-shared\ndescription: From global skills.json\n---\n');
  mk(path.join(globalEntryDir, 'experimental-foo', 'SKILL.md'), '---\nname: experimental-foo\ndescription: Excluded by literal folder name\n---\n');
  mk(path.join(sharedAgentsDir, 'cross-agent-a', 'SKILL.md'), '---\nname: cross-agent-a\nicon: 🤝\ndescription: Shared A\n---\n');
  mk(path.join(sharedAgentsDir, 'cross-agent-b', 'SKILL.md'), '---\nname: cross-agent-b\ndescription: Shared B\n---\n');
  mk(path.join(sharedAgentsDir, 'video-director', 'SKILL.md'), '---\nname: video-director-shadowed\ndescription: Should be shadowed by personal video-director\n---\n');
  mk(path.join(customKitDir, 'custom-dir-skill', 'SKILL.md'), '---\nname: custom-dir-skill\ndescription: From kits.json skillDirs\n---\n');
  mk(path.join(customKitDir, 'custom-dir-b', 'SKILL.md'), '---\nname: custom-dir-b\ndescription: Second custom dir skill\n---\n');

  const inheritedJson = path.join(tmp, 'team-skills.json');
  mk(inheritedJson, JSON.stringify({
    inherits: [{path: router.GLOBAL_SKILLS_JSON}], // cycle back to global skills.json must not loop
    entries: [{path: inheritedDir}],
  }));
  mk(router.GLOBAL_SKILLS_JSON, JSON.stringify({
    inherits: [{path: inheritedJson, exclude: ['team-secret']}],
    entries: [{path: globalEntryDir, exclude: ['experimental-foo']}],
  }));

  const prevKitsRaw = fs.readFileSync(router.USER_KITS_JSON, 'utf8');
  const parsedKits = JSON.parse(prevKitsRaw);
  parsedKits.skillDirs = [customKitDir];
  router.saveKitsFile(JSON.stringify(parsedKits, null, 2));
  assert.throws(() => router.saveKitsFile(JSON.stringify({...parsedKits, skillDirs: 'not-an-array'})), /skillDirs/);

  try {
    const catalog = router.discoverSkillCatalog();
    assert.equal(catalog.skills.get('video-director')?.source, 'personal');
    assert.equal(catalog.skills.get('team-lint')?.globallyLoaded, true);
    assert.equal(catalog.skills.has('team-secret'), false);
    assert.equal(catalog.skills.get('global-shared')?.globallyLoaded, true);
    assert.equal(catalog.skills.has('experimental-foo'), false);
    assert.equal(catalog.skills.get('cross-agent-a')?.globallyLoaded, true);
    assert.equal(catalog.skills.get('custom-dir-skill')?.source, 'custom');
    assert.equal(catalog.skills.get('custom-dir-skill')?.globallyLoaded, false);

    const rep = router.buildReport();
    assert.equal(rep.skillIcons['cross-agent-a']?.icon, '🤝');
    assert.equal(rep.skillDescriptions['custom-dir-skill'], 'From kits.json skillDirs');
    assert.ok(rep.paths.skillDirs.includes(sharedAgentsDir));
    assert.ok(rep.paths.skillDirs.includes(customKitDir));

    const projShared = path.join(tmp, 'proj-shared-test');
    fs.mkdirSync(projShared, {recursive: true});
    // Disable cross-agent-b (user-global ~/.agents/skills in Antigravity v2.36+), global-shared, and custom-dir-b
    router.setOverride(projShared, 'skill:cross-agent-b', false);
    router.setOverride(projShared, 'skill:global-shared', false);
    router.setOverride(projShared, 'skill:custom-dir-b', false);
    router.runSync([projShared]);

    const sFile = path.join(projShared, '.agents', 'skills.json');
    const synced = JSON.parse(fs.readFileSync(sFile, 'utf8'));
    assert.ok(synced.exclude.includes('global-shared'));
    assert.ok(synced.exclude.includes('cross-agent-b'));
    assert.equal(synced.entries?.some((e) => router.pathKey(e.path) === router.pathKey(sharedAgentsDir)), false);
    const customEntry = synced.entries?.find((e) => router.pathKey(e.path) === router.pathKey(customKitDir));
    assert.deepEqual(customEntry, {path: customKitDir, exclude: ['custom-dir-b']});
    assert.equal(synced.entries?.some((e) => router.pathKey(e.path) === router.pathKey(globalEntryDir)), false);

    // Turning OFF custom-dir-skill as well drops customKitDir from entries completely
    router.setOverride(projShared, 'skill:custom-dir-skill', false);
    router.runSync([projShared]);
    const syncedNoCustom = JSON.parse(fs.readFileSync(sFile, 'utf8'));
    assert.equal(syncedNoCustom.entries, undefined);

    // Custom project entry pointing to customKitDir is preserved without duplication, and disabled skills go to exclude
    mk(sFile, JSON.stringify({entries: [{path: customKitDir, customTag: true}]}));
    router.setOverride(projShared, 'skill:custom-dir-skill', true);
    router.runSync([projShared]);
    const syncedCustom = JSON.parse(fs.readFileSync(sFile, 'utf8'));
    assert.equal(syncedCustom.entries.filter((e) => router.pathKey(e.path) === router.pathKey(customKitDir)).length, 1);
    assert.equal(syncedCustom.entries[0].customTag, true);
    assert.ok(syncedCustom.exclude.includes('custom-dir-b'));

    // Reset removes managed entries & excludes while preserving custom project entry
    router.runReset([projShared], {clearOverrides: true});
    const afterReset = JSON.parse(fs.readFileSync(sFile, 'utf8'));
    assert.deepEqual(afterReset, {entries: [{path: customKitDir, customTag: true}]});
  } finally {
    fs.rmSync(router.GLOBAL_SKILLS_JSON, {force: true});
    fs.rmSync(sharedAgentsDir, {recursive: true, force: true});
    fs.rmSync(inheritedDir, {recursive: true, force: true});
    fs.rmSync(globalEntryDir, {recursive: true, force: true});
    fs.rmSync(customKitDir, {recursive: true, force: true});
    fs.rmSync(inheritedJson, {force: true});
    router.saveKitsFile(prevKitsRaw);
  }
});

test('lists standalone global MCPs (stripping secrets) and wraps/unwraps cleanly', () => {
  mk(router.GLOBAL_MCP_CONFIG_JSON, JSON.stringify({
    mcpServers: {
      'chrome-devtools': {
        command: 'npx',
        args: ['-y', 'chrome-devtools-mcp@latest', '--token=SUPER_SECRET'],
        env: {API_KEY: 'TOP_SECRET_VALUE'},
      },
      'remote-api': {
        serverUrl: 'https://user:pass@mcp.example.com/v1/mcp?token=LEAK',
        headers: {Authorization: 'Bearer SECRET_HEADER'},
        disabled: true,
      },
    },
  }, null, 2));

  try {
    const listed = router.listGlobalMcps();
    assert.equal(listed.length, 2);
    assert.equal(listed[0].name, 'chrome-devtools');
    assert.equal(listed[0].transport, 'stdio');
    assert.equal(listed[0].target, 'npx');
    assert.equal(listed[0].disabled, false);
    assert.equal(listed[1].name, 'remote-api');
    assert.equal(listed[1].transport, 'http');
    assert.equal(listed[1].target, 'https://mcp.example.com/v1/mcp');
    assert.equal(listed[1].disabled, true);

    // Report must never leak env/headers/query secrets
    const repJson = JSON.stringify(router.buildReport());
    assert.equal(repJson.includes('TOP_SECRET_VALUE'), false);
    assert.equal(repJson.includes('SUPER_SECRET'), false);
    assert.equal(repJson.includes('SECRET_HEADER'), false);
    assert.equal(repJson.includes('LEAK'), false);

    // Wrap chrome-devtools into a mini-plugin
    const wrapped = router.wrapGlobalMcp('chrome-devtools');
    assert.equal(wrapped.pluginId, 'chrome-devtools');
    assert.equal(fs.existsSync(path.join(wrapped.pluginDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(wrapped.pluginDir, 'mcp_config.json')), true);
    assert.equal(fs.existsSync(path.join(wrapped.pluginDir, 'assets', 'logo.svg')), true);

    const pluginMcp = JSON.parse(fs.readFileSync(path.join(wrapped.pluginDir, 'mcp_config.json'), 'utf8'));
    assert.equal(pluginMcp.mcpServers['chrome-devtools'].env.API_KEY, 'TOP_SECRET_VALUE');

    // Removed from global mcp_config.json; remote-api preserved
    const afterWrapGlobal = JSON.parse(fs.readFileSync(router.GLOBAL_MCP_CONFIG_JSON, 'utf8'));
    assert.equal('chrome-devtools' in afterWrapGlobal.mcpServers, false);
    assert.equal('remote-api' in afterWrapGlobal.mcpServers, true);

    // Appears in installed plugins with mcpWrapped=true and can be excluded per Project
    const repAfter = router.buildReport();
    const pl = repAfter.plugins.find((p) => p.id === 'chrome-devtools');
    assert.equal(pl?.mcpWrapped, true);
    assert.equal(pl?.wrappedServerName, 'chrome-devtools');

    router.setOverride(projPlain, 'plugin:chrome-devtools', false);
    router.runSync([projPlain]);
    const projPlugins = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'plugins.json'), 'utf8'));
    assert.ok(projPlugins.exclude.includes('chrome-devtools'));

    // Unwrapping an ordinary non-wrapped plugin must be refused
    assert.throws(() => router.unwrapGlobalMcp('caveman'), /not wrapped by Skill Router/);

    // A disabled MCP is now represented by the wrapper manifest, so the
    // restored global entry must retain its original disabled state.
    const unwrapped = router.unwrapGlobalMcp('chrome-devtools');
    assert.equal(unwrapped.serverName, 'chrome-devtools');
    assert.equal(fs.existsSync(wrapped.pluginDir), false);
    const restoredGlobal = JSON.parse(fs.readFileSync(router.GLOBAL_MCP_CONFIG_JSON, 'utf8'));
    assert.equal(restoredGlobal.mcpServers['chrome-devtools'].env.API_KEY, 'TOP_SECRET_VALUE');
    assert.equal(router.loadOverrides()[router.pathKey(projPlain)]?.['plugin:chrome-devtools'], undefined);

    // A disabled global MCP must remain disabled through wrap/unwrap.
    const disabledWrapped = router.wrapGlobalMcp('remote-api');
    const disabledPlugin = router.listInstalledPlugins().find((p) => p.id === disabledWrapped.pluginId);
    assert.equal(disabledPlugin?.enabled, false);
    router.unwrapGlobalMcp(disabledWrapped.pluginId);
    const restoredDisabled = JSON.parse(fs.readFileSync(router.GLOBAL_MCP_CONFIG_JSON, 'utf8'));
    assert.equal(restoredDisabled.mcpServers['remote-api'].disabled, true);
  } finally {
    fs.rmSync(router.GLOBAL_MCP_CONFIG_JSON, {force: true});
    fs.rmSync(router.MCP_WRAPPERS_JSON, {force: true});
    fs.rmSync(path.join(cfg, 'plugins', 'chrome-devtools'), {recursive: true, force: true});
  }
});

test('parses JSONC plugin.json manifests and flags Project Rule files over 24 KB', () => {
  const jsoncDir = path.join(router.PLUGINS_ROOT, 'jsonc-demo');
  mk(
    path.join(jsoncDir, 'plugin.json'),
    `{
      // JSONC line comment with URL-like text
      "name": "jsonc-demo",
      "displayName": "JSONC Demo",
      /* block comment */
      "homepage": "https://example.com/a//b,c}",
      "description": "Valid JSONC plugin manifest",
    }\n`,
  );
  const bigRulePath = path.join(projPlain, 'AGENTS.md');
  const hadBigRule = fs.existsSync(bigRulePath);
  const prevRuleContent = hadBigRule ? fs.readFileSync(bigRulePath, 'utf8') : null;
  try {
    const plugins = router.listInstalledPlugins();
    const hit = plugins.find((p) => p.id === 'jsonc-demo');
    assert.ok(hit, 'expected JSONC plugin to be discovered');
    assert.equal(hit.name, 'JSONC Demo');
    assert.equal(hit.description, 'Valid JSONC plugin manifest');

    fs.writeFileSync(bigRulePath, 'a'.repeat(router.RULE_MAX_BYTES + 10));
    const rep = router.buildReport();
    const plainProj = rep.projects.find((p) => p.path === projPlain);
    const rule = plainProj?.rules.find((r) => r.file === 'AGENTS.md');
    assert.ok(rule);
    assert.equal(rule.overLimit, true);
  } finally {
    fs.rmSync(jsoncDir, {recursive: true, force: true});
    if (hadBigRule) fs.writeFileSync(bigRulePath, prevRuleContent);
    else fs.rmSync(bigRulePath, {force: true});
  }
});

test('saveKitsFile rejects malformed kits/plugins/detect shapes before writing', () => {
  const prev = fs.readFileSync(router.USER_KITS_JSON, 'utf8');
  try {
    assert.throws(() => router.saveKitsFile(JSON.stringify({kits: [{id: 'bad-kit', skills: ['disk-clean'], detect: {files: 'package.json'}}]})), /detect\.files/);
    assert.throws(() => router.saveKitsFile(JSON.stringify({kits: [{id: 'bad kit', skills: []}]})), /\.id/);
    assert.throws(() => router.saveKitsFile(JSON.stringify({plugins: [{id: '', detect: {}}]})), /plugins\[0\]\.id/);
    assert.throws(() => router.saveKitsFile(JSON.stringify({plugins: [{id: 'wrangler-helper', detect: {always: 'yes'}}]})), /detect\.always/);
    assert.equal(fs.readFileSync(router.USER_KITS_JSON, 'utf8'), prev);
  } finally {
    fs.writeFileSync(router.USER_KITS_JSON, prev);
  }
});

test('discovers alternate plugin manifests and global plugins.json entries', () => {
  const extParent = path.join(tmp, 'external-plugins');
  mk(path.join(extParent, 'ext-plugin', '.antigravity-plugin', 'plugin.json'), JSON.stringify({name: 'ext-plugin', displayName: 'External', description: 'Ext'}));
  mk(path.join(extParent, 'ext-other', '.gemini-plugin', 'plugin.json'), JSON.stringify({name: 'ext-other', displayName: 'Other'}));
  mk(path.join(cfg, 'plugins', 'alt-manifest', '.antigravity-plugin', 'plugin.json'), JSON.stringify({name: 'alt-manifest', displayName: 'Alt'}));
  const prevGlobalPlugins = fs.existsSync(router.GLOBAL_PLUGINS_JSON) ? fs.readFileSync(router.GLOBAL_PLUGINS_JSON, 'utf8') : null;
  try {
    mk(router.GLOBAL_PLUGINS_JSON, JSON.stringify({
      entries: [{path: extParent, exclude: ['ext-other']}],
    }));
    const plugins = router.listInstalledPlugins();
    const ext = plugins.find((p) => p.id === 'ext-plugin');
    assert.ok(ext);
    assert.equal(ext.name, 'External');
    assert.equal(plugins.some((p) => p.id === 'ext-other'), false);
    assert.ok(plugins.find((p) => p.id === 'alt-manifest'));

    router.setOverride(projPlain, 'plugin:ext-plugin', false);
    router.runSync([projPlain]);
    const plainPlugins = JSON.parse(fs.readFileSync(path.join(projPlain, '.agents', 'plugins.json'), 'utf8'));
    assert.ok(plainPlugins.exclude.includes('ext-plugin'));
    router.runReset([projPlain], {clearOverrides: true});
  } finally {
    if (prevGlobalPlugins === null) fs.rmSync(router.GLOBAL_PLUGINS_JSON, {force: true});
    else fs.writeFileSync(router.GLOBAL_PLUGINS_JSON, prevGlobalPlugins);
    fs.rmSync(extParent, {recursive: true, force: true});
    fs.rmSync(path.join(cfg, 'plugins', 'alt-manifest'), {recursive: true, force: true});
  }
});

test('skips symlinked .agents manifests and preserves string entries', () => {
  const project = path.join(tmp, 'proj-string-entries');
  mk(path.join(project, '.agents', 'skills.json'), JSON.stringify({entries: ['./shared-skills']}));
  router.runSync([project]);
  const cfgAfter = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'skills.json'), 'utf8'));
  assert.deepEqual(cfgAfter.entries, ['./shared-skills']);

  const outside = path.join(tmp, 'outside-agents-target');
  fs.mkdirSync(outside, {recursive: true});
  const unsafeProject = path.join(tmp, 'proj-symlink-agents');
  fs.mkdirSync(unsafeProject, {recursive: true});
  let madeSymlink = false;
  try {
    fs.symlinkSync(outside, path.join(unsafeProject, '.agents'));
    madeSymlink = true;
  } catch { /* skip on platforms without symlink permission */ }
  if (madeSymlink) {
    const res = router.runSync([unsafeProject]);
    assert.equal(res.projects[0].status, 'SKIP_UNSAFE');
    assert.equal(fs.existsSync(path.join(outside, 'skills.json')), false);

    const unsafeManifestProj = path.join(tmp, 'proj-symlink-manifest');
    mk(path.join(unsafeManifestProj, 'readme.md'), 'x');
    fs.mkdirSync(path.join(unsafeManifestProj, '.agents'), {recursive: true});
    const outsideFile = path.join(outside, 'skills.json');
    fs.writeFileSync(outsideFile, '{"custom":true}\n');
    fs.symlinkSync(outsideFile, path.join(unsafeManifestProj, '.agents', 'skills.json'));
    const res2 = router.runSync([unsafeManifestProj]);
    assert.equal(res2.projects[0].status, 'SKIP_UNSAFE');
    assert.equal(fs.readFileSync(outsideFile, 'utf8'), '{"custom":true}\n');
  }
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

test('auto-off preserves a pre-existing user exclusion and malformed manifests are never overwritten', () => {
  const project = path.join(tmp, 'proj-auto-custom');
  mk(path.join(project, 'notes.md'), 'x\n');
  mk(path.join(project, '.agents', 'plugins.json'), JSON.stringify({exclude: ['wrangler-helper']}));
  // wrangler-helper is auto-excluded in this project by kits.json; it must still survive reset.
  router.runSync([project]);
  let plugins = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'plugins.json'), 'utf8'));
  assert.ok(plugins.exclude.includes('wrangler-helper'));
  router.runReset([project], {clearOverrides: true});
  plugins = JSON.parse(fs.readFileSync(path.join(project, '.agents', 'plugins.json'), 'utf8'));
  assert.deepEqual(plugins.exclude, ['wrangler-helper']);

  const broken = path.join(tmp, 'proj-broken-manifest');
  mk(path.join(broken, '.agents', 'plugins.json'), '{"exclude": [');
  const before = fs.readFileSync(path.join(broken, '.agents', 'plugins.json'), 'utf8');
  reg('p-broken', 'Broken', broken);
  try {
    const result = router.runSync([broken]);
    assert.equal(result.projects[0].status, 'SKIP_MANIFEST');
    assert.equal(fs.readFileSync(path.join(broken, '.agents', 'plugins.json'), 'utf8'), before);
    const report = router.buildReport();
    const blocked = report.projects.find((p) => p.path === broken);
    assert.equal(blocked.blocked, '.agents/plugins.json');
    assert.ok(blocked.warnings.some((w) => w.code === 'scope_blocked'));
    assert.throws(() => router.saveProjectPins(broken, [{itemId: 'skill:disk-clean', value: false}]));
    assert.equal(fs.readFileSync(path.join(broken, '.agents', 'plugins.json'), 'utf8'), before);
  } finally {
    fs.rmSync(path.join(cfg, 'projects', 'p-broken.json'), {force: true});
  }
});

test('malformed kits.json blocks sync instead of rewriting project manifests', () => {
  const prev = fs.readFileSync(router.USER_KITS_JSON, 'utf8');
  const project = path.join(tmp, 'proj-bad-kits');
  mk(path.join(project, 'notes.md'), 'x\n');
  try {
    fs.writeFileSync(router.USER_KITS_JSON, '{"kits": [');
    const res = router.runSync([project]);
    assert.equal(res.projects[0].status, 'SKIP_CONFIG');
    assert.equal(fs.existsSync(path.join(project, '.agents', 'skills.json')), false);
  } finally {
    fs.writeFileSync(router.USER_KITS_JSON, prev);
  }
});
