#!/usr/bin/env node
// Command-line entry: sync Projects or print the panel report.
//   node bin/cli.mjs [paths...] [--all] [--dry-run] [--json] [--report]
import path from 'node:path';
import {buildReport, discoverProjects, runSync} from '../lib/router.mjs';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);

if (flag('-h') || flag('--help')) {
  console.log(`Skill Router

Usage: node bin/cli.mjs [paths...] [--all] [--dry-run] [--json] [--report]

  paths       Project directories to sync (default: current directory)
  --all       Sync every registered Antigravity Project
  --dry-run   Show what would change without writing files
  --json      Print the sync summary as JSON
  --report    Print the panel report as JSON and exit`);
  process.exit(0);
}

if (flag('--report')) {
  console.log(JSON.stringify(buildReport(), null, 2));
  process.exit(0);
}

const targets = [];
if (flag('--all')) targets.push(...discoverProjects().map((p) => p.path));
for (const a of args.filter((x) => !x.startsWith('--'))) targets.push(path.resolve(a));
if (!targets.length) targets.push(process.cwd());

const dryRun = flag('--dry-run');
const summary = runSync(targets, {dryRun});
if (flag('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const tag = dryRun ? '[DRY-RUN] ' : '';
  const row = (status, name, skills) =>
    console.log(`${tag}${status.padEnd(13)} | ${name.padEnd(28)} | ${skills.length ? skills.join(', ') : '-'}`);
  row(summary.global.status, 'GLOBAL skills.json', summary.global.skills);
  for (const p of summary.projects) row(p.status, path.basename(p.path), p.skills);
}
