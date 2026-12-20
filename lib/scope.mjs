import {pathToFileURL} from 'node:url';

// Read-only comparison of Skill Router's configured view with Antigravity's plugin discovery.
// Never changes plugin state; only talks to the documented local language-server endpoint.
export function compareRuntimePlugins(runtimePlugins, report, projectPath = null) {
  const project = projectPath ? report.projects.find((p) => p.path === projectPath) : null;
  const runtimeOn = new Set(
    (Array.isArray(runtimePlugins) ? runtimePlugins : [])
      .filter((p) => p && p.isBuiltin !== true && p.disabled !== true && typeof p.path === 'string' && p.path.trim())
      .map((p) => p.path.split(/[\\/]/).filter(Boolean).pop()),
  );
  const configuredOn = new Set();
  const workspaceOnly = new Set();
  if (project && !project.missing) {
    for (const p of report.plugins ?? []) {
      const ps = project.plugins?.[p.id];
      if (ps?.on) configuredOn.add(p.id);
      if (ps?.workspaceOnly) workspaceOnly.add(p.id);
    }
  } else {
    for (const p of report.plugins ?? []) {
      if (p.source !== 'workspace' && p.enabled) configuredOn.add(p.id);
    }
  }
  const comparableConfigured = [...configuredOn].filter((id) => !workspaceOnly.has(id));
  const comparableRuntime = [...runtimeOn].filter((id) => !workspaceOnly.has(id));
  const diffNames = [...new Set([...comparableRuntime, ...comparableConfigured])].filter((id) => runtimeOn.has(id) !== configuredOn.has(id)).sort();
  return {
    configuredCount: comparableConfigured.length,
    runtimeCount: comparableRuntime.length,
    diffNames,
    workspaceOnly: [...workspaceOnly].sort(),
    configuredOn: [...configuredOn].sort(),
    runtimeOn: [...runtimeOn].sort(),
  };
}

export async function checkRuntimeScope(report, {projectPath = null, env = process.env, fetchImpl = globalThis.fetch} = {}) {
  const address = String(env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const token = String(env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!address || !token || typeof fetchImpl !== 'function') return {available: false};
  let base;
  try {
    base = new URL(address.includes('://') ? address : `http://${address}`);
  } catch { return {available: false}; }
  const host = base.hostname.replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(host) || !base.port) return {available: false};
  const payload = projectPath ? {workspaceUris: [pathToFileURL(projectPath).href]} : {};
  try {
    const res = await fetchImpl(`${base.origin}/exa.language_server_pb.LanguageServerService/GetAllPlugins`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'x-codeium-csrf-token': token},
      body: JSON.stringify(payload), signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
    });
    if (!res.ok) return {available: false};
    const data = await res.json();
    if (!Array.isArray(data.plugins)) return {available: false};
    const plugins = data.plugins.map((p) => ({path: p.path, disabled: Boolean(p.disabled), isBuiltin: Boolean(p.isBuiltin)}));
    return {available: true, ...compareRuntimePlugins(plugins, report, projectPath)};
  } catch { return {available: false}; }
}
