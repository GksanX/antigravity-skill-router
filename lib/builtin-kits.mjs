// Built-in Kits for popular Antigravity Marketplace plugins. Each `pick` receives
// the Project's stack signals and the Skills the installed plugin provides, and
// returns the subset to load plus the signals that justified it.

const has = (set, ...names) => names.some((n) => set.has(n));

export const BUILTIN_KITS = [
  {
    id: 'cloudflare',
    plugin: 'cloudflare',
    icon: '☁️',
    name: 'Cloudflare',
    description: 'Workers, Pages, Wrangler and the Cloudflare platform.',
    defaultOn: ['cloudflare', 'wrangler'],
    cli: ['wrangler', 'cf'],
    looksFor: ['wrangler.toml', 'wrangler.json', 'wrangler', '@cloudflare/*'],
    pick(sig) {
      const cfDeps = [...sig.deps].filter((d) => d === 'wrangler' || d.startsWith('@cloudflare/') || d === '@opennextjs/cloudflare');
      if (!sig.hasWrangler && !cfDeps.length) return {skills: [], signals: []};
      const w = sig.wranglerText;
      const webUi = sig.hasIndex || sig.webCfg.length > 0 || sig.ui.length > 0 || sig.deps.has('vite');
      const pagesOnly = w.includes('pages_build_output_dir') && !w.includes('main =') && !w.includes('"main"');
      const functionsDir = sig.topDirs.includes('functions');
      const skills = ['cloudflare', 'wrangler'];
      if (!pagesOnly || functionsDir || sig.deps.has('@cloudflare/workers-types')) skills.push('workers-best-practices', 'workers-development');
      if (w.includes('durable_objects') || w.includes('durableobject')) skills.push('durable-objects');
      if (has(sig.deps, 'next', '@opennextjs/cloudflare')) skills.push('nextjs-on-cloudflare');
      else if (webUi && (!pagesOnly || functionsDir)) skills.push('frameworks-on-cloudflare');
      if (has(sig.deps, 'agents', '@cloudflare/agents')) skills.push('agents-sdk');
      if (webUi || w.includes('pages_build_output_dir')) skills.push('web-perf');
      return {skills, signals: sig.hasWrangler ? ['wrangler.toml'] : cfDeps.slice(0, 2)};
    },
  },
  {
    id: 'firebase',
    plugin: 'firebase',
    icon: '🔥',
    name: 'Firebase',
    description: 'Auth, Firestore, Hosting and other Firebase services.',
    defaultOn: ['firebase_basics'],
    cli: ['firebase'],
    looksFor: ['firebase.json', '.firebaserc', 'firestore.rules', 'firebase'],
    pick(sig) {
      const fbDeps = ['firebase', 'firebase-admin', 'firebase-functions'].filter((d) => sig.deps.has(d));
      if (!sig.fbFiles.length && !fbDeps.length) return {skills: [], signals: []};
      const cfg = sig.fbCfg;
      const skills = ['firebase_basics'];
      if ('hosting' in cfg || sig.hasIndex) skills.push('firebase_hosting_basics');
      if (sig.topNames.includes('apphosting.yaml')) skills.push('firebase_app_hosting_basics');
      if ('firestore' in cfg || sig.fbFiles.includes('firestore.rules')) {
        skills.push('firebase_firestore', 'firestore_rules_creation', 'firebase_security_rules_auditor');
      }
      if (sig.deps.has('firebase') || 'firestore' in cfg) skills.push('firebase_auth_basics');
      if ('dataconnect' in cfg) skills.push('firebase_data_connect_basics');
      if (has(sig.deps, '@firebase/ai', 'firebase/ai')) skills.push('firebase_ai_logic_basics');
      return {skills, signals: [...sig.fbFiles, ...fbDeps].slice(0, 2)};
    },
  },
  {
    id: 'chrome-devtools',
    plugin: 'chrome-devtools-plugin',
    icon: '🧪',
    name: 'Chrome DevTools',
    description: 'Browser automation, performance, accessibility and memory debugging.',
    defaultOn: ['chrome-devtools'],
    looksFor: ['react', 'vue', 'svelte', 'next', 'astro', 'firebase.json hosting', 'wrangler.toml + web UI'],
    pick(sig) {
      const webUi = sig.hasIndex || sig.webCfg.length > 0 || sig.ui.length > 0 || sig.deps.has('vite');
      const cf = sig.hasWrangler || [...sig.deps].some((d) => d.startsWith('@cloudflare/'));
      const fbHosting = 'hosting' in sig.fbCfg;
      const uiFramework = sig.ui.length > 0;
      if (!(uiFramework || (cf && webUi) || fbHosting)) return {skills: [], signals: []};
      const skills = ['chrome-devtools'];
      if (cf || fbHosting || has(sig.deps, 'next', 'astro')) skills.push('debug-optimize-lcp');
      if (uiFramework) skills.push('a11y-debugging');
      if (sig.fbFiles.length || has(sig.deps, 'firebase', 'three', 'pixi.js')) skills.push('memory-leak-debugging');
      return {skills, signals: (sig.ui.length ? sig.ui : sig.webCfg).slice(0, 2)};
    },
  },
  {
    id: 'modern-web-guidance',
    plugin: 'modern-web-guidance-plugin',
    icon: '🌐',
    name: 'Modern Web Guidance',
    description: 'Up-to-date HTML, CSS and client-side JavaScript practices.',
    defaultOn: ['modern-web-guidance'],
    looksFor: ['index.html', 'vite.config.*', 'react', 'vue', 'svelte', 'manifest.json (extension)'],
    pick(sig) {
      const webUi = sig.hasIndex || sig.webCfg.length > 0 || sig.ui.length > 0 || sig.deps.has('vite');
      const skills = [];
      if (webUi) skills.push('modern-web-guidance');
      if (sig.extManifest) skills.push('chrome-extensions');
      const signals = [...sig.webCfg, ...sig.ui, ...(sig.hasIndex ? ['index.html'] : []), ...(sig.extManifest ? ['manifest.json'] : [])];
      return {skills, signals: signals.slice(0, 2)};
    },
  },
];
