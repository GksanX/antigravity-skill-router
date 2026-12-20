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
  pruneMissingProjects,
  unwrapGlobalMcp,
  wrapGlobalMcp,
} from '../lib/router.mjs';
import {applyUpdate, checkForUpdate} from '../lib/updater.mjs';

const COMMANDS = new Set(['--report', '--check-update', '--update', '--wrap-mcp', '--unwrap-mcp', '--prune-missing']);
const KNOWN_FLAGS = new Set([
  '-h', '--help', '-v', '--version', '--all', '--reset', '--clear-overrides', '--dry-run', '--json', ...COMMANDS,
]);
const ROUTING_ERRORS = new Set(['SKIP_UNSAFE', 'SKIP_MANIFEST', 'SKIP_CONFIG', 'SKIP_INVALID']);

function usageError(message) {
  process.stderr.write(`${message}\nRun with --help for usage.\n`);
  process.exitCode = 2;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (f) => args.includes(f);
  const unknown = args.filter((a) => a.startsWith('-') && !KNOWN_FLAGS.has(a));
  if (unknown.length) return usageError(`Unknown option: ${unknown.join(', ')}`);

  if (flag('-h') || flag('--help')) {
    process.stdout.write(`Skill Router v${VERSION}

Usage: node bin/cli.mjs [paths...] [--all] [--reset [--clear-overrides]] [--dry-run] [--json]
       node bin/cli.mjs (--report | --check-update | --update | --prune-missing) [--dry-run] [--json]
       node bin/cli.mjs (--wrap-mcp <name> | --unwrap-mcp <plugin>) [--json]

  paths              Project directories to target (default: current directory)
  --all              Target every registered Antigravity Project
  --reset            Remove Skill Router's managed excludes (restore Antigravity defaults)
  --clear-overrides  With --reset, also clear manual pins for targeted Projects
  --dry-run          Preview changes (unsupported for --wrap-mcp and --unwrap-mcp)
  --json             Print the summary as JSON
  --report           Print the full panel report as JSON
  --wrap-mcp <name>  Convert a global MCP server in mcp_config.json into a toggleable Plugin
  --unwrap-mcp <id>  Restore a Skill-Router-wrapped MCP Plugin back to global mcp_config.json
  --check-update     Check whether a newer version of Skill Router is available
  --update           Apply a safe fast-forward Git update (git pull --ff-only)
  --prune-missing    Remove registry records whose project folders no longer exist
  --version          Print the Skill Router version
`);
    return;
  }

  if (flag('-v') || flag('--version')) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  const dryRun = flag('--dry-run');
  const reset = flag('--reset');
  if (flag('--clear-overrides') && !reset) return usageError('--clear-overrides requires --reset.');
  const commands = args.filter((a) => COMMANDS.has(a));
  if (commands.length > 1) return usageError(`Conflicting commands: ${commands.join(', ')}`);
  const [command] = commands;
  const isMcp = command === '--wrap-mcp' || command === '--unwrap-mcp';
  const values = args.filter((a) => !a.startsWith('-'));
  if (command && (reset || flag('--all') || values.length > (isMcp ? 1 : 0))) {
    return usageError(`${command} cannot be combined with project paths, --all or --reset.`);
  }
  const mcpTarget = isMcp && args[args.indexOf(command) + 1];
  if (isMcp && (!mcpTarget || mcpTarget.startsWith('-'))) return usageError(`${command} requires a value.`);
  if (isMcp && dryRun) return usageError(`--dry-run is unsupported for ${command}. No changes made.`);

  if (command === '--check-update' || (command === '--update' && dryRun)) {
    const info = await checkForUpdate();
    const tag = command === '--update' ? '[DRY-RUN] ' : '';
    if (flag('--json')) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`${tag}${info.status} (current v${info.currentVersion}${info.latestVersion && info.latestVersion !== info.currentVersion ? `, latest v${info.latestVersion}` : ''}${info.error ? `: ${info.error}` : ''})\n`);
    if (info.status === 'error') process.exitCode = 1;
    return;
  }

  if (command === '--update') {
    try {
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

  if (command === '--prune-missing') {
    const res = pruneMissingProjects({dryRun});
    if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else {
      const tag = dryRun ? '[DRY-RUN] ' : '';
      process.stdout.write(`${tag}${res.removed.length} stale project record(s) ${dryRun ? 'would be removed' : 'removed'}.\n`);
      for (const item of res.removed) process.stdout.write(`- ${item.name} (${item.file})\n`);
    }
    return;
  }

  if (command === '--report') {
    process.stdout.write(JSON.stringify(buildReport(), null, 2) + '\n');
    return;
  }

  if (command === '--wrap-mcp') {
    const res = wrapGlobalMcp(mcpTarget);
    if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(`Converted global MCP "${res.serverName}" into Plugin "${res.pluginId}" (${res.pluginDir}). Reload Plugins in Antigravity Customizations.\n`);
    return;
  }

  if (command === '--unwrap-mcp') {
    const res = unwrapGlobalMcp(mcpTarget);
    if (flag('--json')) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(`Restored MCP "${res.serverName}" from Plugin "${res.pluginId}" back to global mcp_config.json. Reload Plugins in Antigravity Customizations.\n`);
    return;
  }

  const targets = [];
  if (flag('--all')) targets.push(...discoverProjects().map((p) => p.path));
  for (const value of values) targets.push(path.resolve(value));
  if (!targets.length && flag('--all')) {
    process.stdout.write(flag('--json') ? '{"projects":[]}\n' : 'No registered Projects to process.\n');
    return;
  }
  if (!targets.length) targets.push(process.cwd());

  const summary = reset
    ? runReset(targets, {
        dryRun,
        clearOverrides: flag('--clear-overrides'),
        clearAllOverrides: flag('--all') && flag('--clear-overrides'),
      })
    : runSync(targets, {dryRun});
  if (summary.projects.some((p) => ROUTING_ERRORS.has(p.status))) process.exitCode = 1;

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
  if (reset && !dryRun && !summary.projects.some((p) => p.status.startsWith('SKIP_'))) {
    process.stdout.write('\nRestored Antigravity defaults. Disable or remove Skill Router in Settings -> Customizations -> Plugins to keep defaults (otherwise SessionStart re-syncs when a Project opens).\n');
  }
}

main().catch((e) => {
  process.stderr.write(`${e?.message || e}\n`);
  process.exitCode = 1;
});
