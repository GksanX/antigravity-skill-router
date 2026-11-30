#!/usr/bin/env node
// Command-line entry: sync Projects, revert changes, check/apply updates, or print the panel report.
//   node bin/cli.mjs [paths...] [--all] [--reset] [--clear-overrides] [--dry-run] [--json] [--report] [--check-update] [--update]
import path from 'node:path';
import {
  VERSION,
  buildReport,
  discoverProjects,
  runReset,
  runSync,
  unwrapGlobalMcp,
  wrapGlobalMcp,
} from '../lib/router.mjs';
import {applyUpdate, checkForUpdate} from '../lib/updater.mjs';

const KNOWN_FLAGS = new Set([
  '-h', '--help', '-v', '--version', '--all', '--reset', '--clear-overrides',
  '--dry-run', '--json', '--report', '--check-update', '--update',
  '--wrap-mcp', '--unwrap-mcp',
]);

function readFlagValue(args, name) {
  const idx = args.indexOf(name);
  if (idx === -1) return null;
  const val = args[idx + 1];
  if (!val || val.startsWith('-')) throw new Error(`${name} requires a value.`);
  return val;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (f) => args.includes(f);
  const unknown = args.filter((a) => a.startsWith('-') && !KNOWN_FLAGS.has(a));
  if (unknown.length) {
    process.stderr.write(`Unknown option: ${unknown.join(', ')}\nRun with --help for usage.\n`);
    process.exitCode = 2;
    return;
  }

  if (flag('-h') || flag('--help')) {
    process.stdout.write(`Skill Router v${VERSION}

Usage: node bin/cli.mjs [paths...] [--all] [--reset] [--clear-overrides] [--dry-run] [--json] [--report] [--check-update] [--update] [--wrap-mcp <name>] [--unwrap-mcp <plugin>]

  paths              Project directories to target (default: current directory)
  --all              Target every registered Antigravity Project
  --reset            Remove Skill Router's managed excludes (restore Antigravity defaults)
  --clear-overrides  With --reset, also clear manual pins for targeted Projects
  --dry-run          Show what would change without writing files
  --json             Print the summary as JSON
  --report           Print the full panel report as JSON
  --wrap-mcp <name>  Convert a global MCP server in mcp_config.json into a toggleable Plugin
  --unwrap-mcp <id>  Restore a Skill-Router-wrapped MCP Plugin back to global mcp_config.json
  --check-update     Check whether a newer version of Skill Router is available
  --update           Apply a safe fast-forward Git update (git pull --ff-only)
  --version          Print the Skill Router version
`);
    return;
  }

  if (flag('-v') || flag('--version')) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  if (flag('--check-update')) {
    const info = await checkForUpdate();
    if (flag('--json')) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`${info.status} (current v${info.currentVersion}${info.latestVersion && info.latestVersion !== info.currentVersion ? `, latest v${info.latestVersion}` : ''}${info.error ? `: ${info.error}` : ''})\n`);
    if (info.status === 'error') process.exitCode = 1;
    return;
  }

  if (flag('--update')) {
    try {
      if (flag('--dry-run')) {
        const info = await checkForUpdate();
        if (flag('--json')) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
        else process.stdout.write(`[DRY-RUN] ${info.status} (current v${info.currentVersion}${info.latestVersion && info.latestVersion !== info.currentVersion ? `, latest v${info.latestVersion}` : ''})\n`);
        return;
      }
      const res = await applyUpdate();
      if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      else if (res.status === 'updated') {
        process.stdout.write(`Updated Skill Router: v${res.oldVersion} -> v${res.newVersion} (${res.oldSha}..${res.newSha}). Reload the Plugin in Antigravity Customizations.\n`);
      } else {
        process.stdout.write(`Already up to date (v${res.newVersion}).\n`);
      }
    } catch (e) {
      process.stderr.write(`Update failed: ${e?.message || e}\n`);
      process.exitCode = 1;
    }
    return;
  }

  if (flag('--report')) {
    process.stdout.write(JSON.stringify(buildReport(), null, 2) + '\n');
    return;
  }

  if (flag('--wrap-mcp')) {
    const serverName = readFlagValue(args, '--wrap-mcp');
    const res = wrapGlobalMcp(serverName);
    if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(`Converted global MCP "${res.serverName}" into Plugin "${res.pluginId}" (${res.pluginDir}). Reload Plugins in Antigravity Customizations.\n`);
    return;
  }

  if (flag('--unwrap-mcp')) {
    const pluginId = readFlagValue(args, '--unwrap-mcp');
    const res = unwrapGlobalMcp(pluginId);
    if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(`Restored MCP "${res.serverName}" from Plugin "${res.pluginId}" back to global mcp_config.json. Reload Plugins in Antigravity Customizations.\n`);
    return;
  }

  const targets = [];
  if (flag('--all')) targets.push(...discoverProjects().map((p) => p.path));
  for (const a of args.filter((x) => !x.startsWith('-'))) targets.push(path.resolve(a));
  if (!targets.length) targets.push(process.cwd());

  const dryRun = flag('--dry-run');
  const reset = flag('--reset');
  const summary = reset
    ? runReset(targets, {
        dryRun,
        clearOverrides: flag('--clear-overrides'),
        clearAllOverrides: flag('--all') && flag('--clear-overrides'),
      })
    : runSync(targets, {dryRun});

  if (flag('--json')) {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    return;
  }

  const tag = dryRun ? '[DRY-RUN] ' : '';
  for (const p of summary.projects) {
    const name = path.basename(p.path);
    const list = p.skills.length ? p.skills.join(', ') : '-';
    process.stdout.write(`${tag}${p.status.padEnd(13)} | ${name.padEnd(28)} | ${list}\n`);
  }
  if (reset && !dryRun) {
    process.stdout.write('\nRestored Antigravity defaults. Disable or remove Skill Router in Settings -> Customizations -> Plugins to keep defaults (otherwise SessionStart re-syncs when a Project opens).\n');
  }
}

main().catch((e) => {
  process.stderr.write(`${e?.message || e}\n`);
  process.exitCode = 1;
});
