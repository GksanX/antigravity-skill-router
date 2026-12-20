// Safe on-demand update checker & fast-forward updater for Skill Router.
// Never makes background network calls, never uses shell interpolation,
// never force-pulls or overwrites local changes.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GIT_TIMEOUT_MS = 12000;

function readJsonSafe(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function repoUrlFromMeta(meta) {
  const raw = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}

function runGit(cwd, args, timeout = GIT_TIMEOUT_MS) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: {...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C'},
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function firstErrorLine(err) {
  const raw = String(err?.stderr || err?.message || err || 'Unknown git error');
  return raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'Unknown git error';
}

function parseSemver(raw) {
  const m = String(raw || '').match(/(?:^|[^0-9])v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return {major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || ''};
}

function cmpSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (!a.pre && b.pre) return 1;
  if (a.pre && !b.pre) return -1;
  return a.pre.localeCompare(b.pre, undefined, {numeric: true});
}

function gitAvailable(cwd) {
  try {
    runGit(cwd, ['--version'], 4000);
    return true;
  } catch {
    return false;
  }
}

function checkRemoteTags(cwd, repoUrl, currentVersion) {
  try {
    const gitUrl = repoUrl.endsWith('.git') ? repoUrl : `${repoUrl.replace(/\/+$/, '')}.git`;
    const raw = runGit(cwd, ['ls-remote', '--tags', '--refs', '--sort=-v:refname', gitUrl], GIT_TIMEOUT_MS);
    const localSv = parseSemver(currentVersion);
    let best = null;
    for (const line of raw.split(/\r?\n/)) {
      if (!line) continue;
      const tag = line.split('/').pop() || '';
      const sv = parseSemver(tag);
      if (!sv) continue;
      if (!best || cmpSemver(sv, best.sv) > 0) best = {tag, sv};
    }
    if (!best || !localSv) return {status: 'non_git', currentVersion, repoUrl, canApply: false};
    const latestVersion = `${best.sv.major}.${best.sv.minor}.${best.sv.patch}${best.sv.pre ? `-${best.sv.pre}` : ''}`;
    if (cmpSemver(best.sv, localSv) > 0) {
      return {status: 'manual_update', currentVersion, latestVersion, repoUrl, canApply: false};
    }
    return {status: 'up_to_date', currentVersion, latestVersion, repoUrl, canApply: false};
  } catch {
    return {status: 'non_git', currentVersion, repoUrl, canApply: false};
  }
}

function parseGitHubRepo(repoUrl) {
  if (!repoUrl) return null;
  const m = repoUrl.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git|\/.*)?$/i);
  return m ? {owner: m[1], repo: m[2]} : null;
}

async function checkGitHubManifest(repoUrl, currentVersion, fetchImpl) {
  const gh = parseGitHubRepo(repoUrl);
  const localSv = parseSemver(currentVersion);
  if (!gh || !localSv || typeof fetchImpl !== 'function') return null;
  try {
    const url = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/HEAD/plugin.json`;
    const res = await fetchImpl(url, {
      headers: {Accept: 'application/json', 'User-Agent': 'skill-router'},
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
    });
    if (!res?.ok) return {status: 'error', currentVersion, repoUrl, error: `GitHub HTTP ${res?.status ?? 'error'}`, canApply: false};
    const remoteMeta = await res.json();
    const remoteSv = parseSemver(remoteMeta?.version);
    if (!remoteSv) return null;
    const latestVersion = `${remoteSv.major}.${remoteSv.minor}.${remoteSv.patch}${remoteSv.pre ? `-${remoteSv.pre}` : ''}`;
    if (cmpSemver(remoteSv, localSv) > 0) {
      return {status: 'manual_update', currentVersion, latestVersion, repoUrl, canApply: false};
    }
    return {status: 'up_to_date', currentVersion, latestVersion, repoUrl, canApply: false};
  } catch (e) {
    return {status: 'error', currentVersion, repoUrl, error: firstErrorLine(e), canApply: false};
  }
}

/**
 * Inspect whether an update is available for this Skill Router install.
 * Runs git fetch / GitHub check ONLY when called explicitly by the user.
 */
export async function checkForUpdate({pluginRoot = PLUGIN_ROOT, allowNetwork = true, fetchImpl = globalThis.fetch} = {}) {
  const root = path.resolve(pluginRoot);
  const meta = readJsonSafe(path.join(root, 'plugin.json'));
  const currentVersion = typeof meta.version === 'string' ? meta.version : '0.0.0';
  const repoUrl = repoUrlFromMeta(meta);
  const isGitRepo = fs.existsSync(path.join(root, '.git'));
  if (!isGitRepo && !repoUrl) return {status: 'non_git', currentVersion, repoUrl, canApply: false};
  // Even nominally local Git commands may fetch missing objects in a partial clone.
  if (!allowNetwork || process.env.SKILL_ROUTER_OFFLINE === '1') {
    return {status: 'error', currentVersion, repoUrl, error: 'Updates are disabled in offline mode.', canApply: false};
  }
  const hasGit = gitAvailable(root);

  if (!hasGit || !isGitRepo) {
    if (repoUrl) {
      const gh = await checkGitHubManifest(repoUrl, currentVersion, fetchImpl);
      if (gh && gh.status !== 'error') return gh;
      if (hasGit) {
        const tagRes = checkRemoteTags(root, repoUrl, currentVersion);
        if (tagRes.status !== 'non_git') return tagRes;
      }
      if (gh) return gh;
    }
    return {status: isGitRepo ? 'no_git' : 'non_git', currentVersion, repoUrl, canApply: false};
  }

  let branch = '';
  let dirty = false;
  let currentSha = '';
  try {
    branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    currentSha = runGit(root, ['rev-parse', '--short', 'HEAD']);
    dirty = Boolean(runGit(root, ['status', '--porcelain']));
  } catch (e) {
    return {status: 'error', currentVersion, repoUrl, error: firstErrorLine(e), canApply: false};
  }

  const remotes = runGit(root, ['remote']).split(/\r?\n/).filter(Boolean);
  if (!remotes.length) {
    return {status: 'local_only', currentVersion, currentSha, branch, dirty, repoUrl, canApply: false};
  }

  let upstream = '';
  try {
    upstream = runGit(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  } catch {
    return {status: 'no_upstream', currentVersion, currentSha, branch, dirty, repoUrl, canApply: false};
  }

  try {
    runGit(root, ['fetch', '--prune', '--quiet']);
  } catch (e) {
    return {status: 'error', currentVersion, currentSha, branch, dirty, repoUrl, error: firstErrorLine(e), canApply: false};
  }

  let behind = 0;
  let ahead = 0;
  let latestSha = currentSha;
  let latestVersion = currentVersion;
  let commits = [];
  try {
    const counts = runGit(root, ['rev-list', '--left-right', '--count', `${upstream}...HEAD`]).split(/\s+/);
    behind = Number(counts[0] || 0);
    ahead = Number(counts[1] || 0);
    latestSha = runGit(root, ['rev-parse', '--short', upstream]);
    try {
      const remoteMeta = JSON.parse(runGit(root, ['show', `${upstream}:plugin.json`]));
      if (typeof remoteMeta.version === 'string') latestVersion = remoteMeta.version;
    } catch { /* fallback to currentVersion */ }
    if (behind > 0) {
      commits = runGit(root, ['log', '--max-count=5', '--format=%s', `HEAD..${upstream}`])
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    }
  } catch (e) {
    return {status: 'error', currentVersion, currentSha, branch, dirty, repoUrl, error: firstErrorLine(e), canApply: false};
  }

  if (behind === 0) {
    return {status: 'up_to_date', currentVersion, latestVersion, currentSha, latestSha, branch, ahead, dirty, repoUrl, canApply: false};
  }
  if (dirty || ahead > 0) {
    return {status: 'blocked', currentVersion, latestVersion, currentSha, latestSha, branch, behind, ahead, dirty, commits, repoUrl, canApply: false};
  }
  return {status: 'update_available', currentVersion, latestVersion, currentSha, latestSha, branch, behind, ahead: 0, dirty: false, commits, repoUrl, canApply: true};
}

/**
 * Safely apply a fast-forward Git update (`git pull --ff-only`).
 * Refuses if not a clean fast-forwardable git checkout.
 */
export async function applyUpdate({pluginRoot = PLUGIN_ROOT, allowNetwork = true} = {}) {
  const root = path.resolve(pluginRoot);
  const check = await checkForUpdate({pluginRoot: root, allowNetwork});
  if (check.status === 'up_to_date') {
    return {status: 'up_to_date', currentVersion: check.currentVersion, oldVersion: check.currentVersion, newVersion: check.currentVersion, repoUrl: check.repoUrl, needsReload: false};
  }
  if (!check.canApply) {
    throw new Error(check.error || `Cannot auto-update (status: ${check.status})`);
  }
  try {
    runGit(root, ['pull', '--ff-only', '--quiet']);
  } catch (e) {
    throw new Error(`git pull --ff-only failed: ${firstErrorLine(e)}`);
  }
  const meta = readJsonSafe(path.join(root, 'plugin.json'));
  const newVersion = typeof meta.version === 'string' ? meta.version : check.latestVersion || check.currentVersion;
  const newSha = runGit(root, ['rev-parse', '--short', 'HEAD']);
  return {
    status: 'updated',
    oldVersion: check.currentVersion,
    newVersion,
    oldSha: check.currentSha,
    newSha,
    behind: check.behind,
    repoUrl: check.repoUrl,
    needsReload: true,
  };
}
