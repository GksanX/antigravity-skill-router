#!/usr/bin/env node
// SessionStart hook: keep the opened Project's skills.json in sync.
// Reads the hook payload on stdin, never blocks the session on errors, and
// always prints "{}" (no injected messages, no extra tokens).
import fs from 'node:fs';
import {isRegistered, runSync} from '../lib/router.mjs';

let payload = {};
try {
  const raw = fs.readFileSync(0, 'utf8');
  payload = raw.trim() ? JSON.parse(raw) : {};
} catch {
  payload = {};
}

try {
  const paths = (Array.isArray(payload.workspacePaths) ? payload.workspacePaths : [])
    .filter((p) => typeof p === 'string' && fs.existsSync(p) && isRegistered(p));
  if (paths.length) runSync(paths);
} catch (e) {
  process.stderr.write(`[skill-router] hook error: ${e?.message || e}\n`);
}
process.stdout.write('{}');
