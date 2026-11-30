#!/usr/bin/env node
// Command-line entry: sync Projects, revert changes, or print the panel report.
//   node bin/cli.mjs [paths...] [--all] [--reset] [--clear-overrides] [--dry-run] [--json] [--report]
import path from 'node:path';
import {VERSION, buildReport, discoverProjects, runReset, runSync} from '../lib/router.mjs';

const KNOWN_FLAGS = new Set([
  '-h', '--help', '-v', '--version', '--all', '--reset', '--clear-overrides', '--dry-run', '--json', '--report',
]);

function main() {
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

Usage: node bin/cli.mjs [paths...] [--all] [--reset] [--clear-overrides] [--dry-run] [--json] [--report]

  paths              Project directories to target (default: current directory)
  --all              Target every registered Antigravity Project
  --reset            Remove Skill Router's managed excludes (restore Antigravity defaults)
  --clear-overrides  With --reset, also clear manual pins for targeted Projects
  --dry-run          Show what would change without writing files
  --json             Print the summary as JSON
  --report           Print the full panel report as JSON
  --version          Print the Skill Router version
`);
    return;
  }

  if (flag('-v') || flag('--version')) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  if (flag('--report')) {
    process.stdout.write(JSON.stringify(buildReport(), null, 2) + '\n');
    return;
  }

  const targets = [];
  if (flag('--all')) targets.push(...discoverProjects().map((p) => p.path));
  for (const a of args.filter((x) => !x.startsWith('-'))) targets.push(path.resolve(a));
  if (!targets.length) targets.push(process.cwd());

  const dryRun = flag('--dry-run');
  const reset = flag('--reset');
  const summary = reset
    ? runReset(targets, {dryRun, clearOverrides: flag('--clear-overrides')})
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

main();
