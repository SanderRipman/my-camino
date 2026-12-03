import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, relative, resolve } from 'node:path';

const root = process.cwd();
const out = resolve(root, '_netlify_publish');
const PUBLIC_DEV_SITE_ID = '33549af8-6845-4c5b-b807-258ba5be1e99';
const PUBLIC_PROD_SITE_ID = '1b763521-f8c0-462a-a0cc-915c1ae56d08';
const PORTAL_SITE_ID = 'a90c686c-e9fc-4373-9956-629c9d31e622';
const PORTAL_DEMO_SITE_ID = '2c6fd4eb-8bca-47a4-aeaf-933cc7cf85c9';
const PORTAL_FAVICON = '<link rel="icon" type="image/webp" href="/vida/assets/AIDME_Logo-original-web.webp">';
const PORTAL_BUILD_VERSION = String(process.env.COMMIT_REF || process.env.GITHUB_SHA || process.env.DEPLOY_ID || 'local')
  .replace(/[^a-zA-Z0-9_-]/g, '')
  .slice(0, 16) || 'local';

const siteId = (process.env.SITE_ID || process.env.NETLIFY_SITE_ID || '').trim();
const siteName = (process.env.SITE_NAME || '').trim().toLowerCase();
let host = '';
for (const key of ['URL', 'DEPLOY_PRIME_URL', 'DEPLOY_URL']) {
  try {
    const value = process.env[key];
    if (value) { host = new URL(value).hostname.toLowerCase(); break; }
  } catch {}
}

const isPublicDev = siteId === PUBLIC_DEV_SITE_ID || siteName === 'dev-aidme-no' || host === 'dev.aidme.no';
const isPublicProd = siteId === PUBLIC_PROD_SITE_ID || siteName === 'aidme-public-candidate-20260817' || host === 'www.aidme.no' || host === 'aidme.no';
const isPortal = siteId === PORTAL_SITE_ID || siteId === PORTAL_DEMO_SITE_ID || siteName === 'mycamino' || siteName === 'mycamino-demo' || host === 'my.aidme.no' || host === 'demo.aidme.no' || host.endsWith('--mycamino.netlify.app') || host === 'mycamino.netlify.app' || host.endsWith('--mycamino-demo.netlify.app') || host === 'mycamino-demo.netlify.app';
const matchCount = [isPublicDev, isPublicProd, isPortal].filter(Boolean).length;

if (matchCount > 1) throw new Error(`Ambiguous Netlify target: siteId=${siteId} siteName=${siteName} host=${host}`);
if (matchCount === 0) throw new Error(`Unknown Netlify target; refusing to publish the wrong product. siteId=${siteId || '(empty)'} siteName=${siteName || '(empty)'} host=${host || '(empty)'}`);

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed with exit ${result.status}`);
}

async function finalizePortalHtml() {
  const portalDir = resolve(out, 'portal');
  for (const entry of await readdir(portalDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const file = resolve(portalDir, entry.name);
    const html = await readFile(file, 'utf8');
    let next = html;
    if (entry.name === 'index.html') {
      // Keep the operative staff chart. Synthetic panels have source-only fixtures.
      next = next.replace(/<nav\b[^>]*\bid="analysisHubTabs"[^>]*>[\s\S]*?<\/nav>/, '')
        .replace(/<section\b[^>]*\bid="analysisHubSources"[^>]*>[\s\S]*?<\/section>/, '')
        .replace(/<section\b[^>]*\bid="analysisHubReport"[^>]*>[\s\S]*?<\/section>/, '');
    }
    next = next.replace(/<a\b[^>]*href=["'][^"']*measurement-comparison-preview\.html(?:\?[^"']*)?["'][^>]*>[\s\S]*?<\/a>/gi, '');
    if (/\b(?:src|href)=["'][^"']*measurement-comparison-preview\.html/i.test(next)) {
      throw new Error(`Static comparison reference still linked from ${entry.name}`);
    }
    if (!/rel=["'](?:shortcut\s+)?icon["']/i.test(next) && /<\/head>/i.test(next)) {
      next = next.replace(/<\/head>/i, `${PORTAL_FAVICON}\n</head>`);
    }
    next = next.replace(/((?:src|href)=["']\.\/[^"']+\.(?:js|css))\?v=[^"']+(["'])/g, `$1?v=${PORTAL_BUILD_VERSION}$2`);
    if (next !== html) await writeFile(file, next, 'utf8');
  }
}

async function finalizeRetiredPortalRoutes() {
  const file = resolve(out, '_redirects');
  const current = await readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  const retired = [
    '/portal/measurement-comparison-preview.html',
    '/portal/participant-ux-a3',
    '/portal/participant-ux-a3/*',
  ].map(route => `${route} /portal/404.html 404`).join('\n');
  await writeFile(file, `${retired}\n${current}`);
  await writeFile(resolve(out, 'portal/404.html'), '<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Siden finnes ikke · AidMe</title><main><h1>Siden finnes ikke</h1><p><a href="/portal/">Til AidMe-portalen</a></p></main></html>');
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

if (isPublicDev || isPublicProd) {
  const mode = isPublicProd ? 'PUBLIC PROD' : 'PUBLIC DEV';
  console.log(`Netlify build router: ${mode} (${siteId || siteName || host})`);
  const buildEnv = isPublicProd
    ? { ...process.env, URL: 'https://aidme.no', CONTEXT: 'production' }
    : process.env;
  run(process.execPath, ['public-site/current/seo-build.mjs'], buildEnv);
  await cp(resolve(root, 'public-site/current/_site'), out, { recursive: true });
  console.log(`Netlify build router: ${mode} published public-site/current/_site -> _netlify_publish`);
} else {
  console.log(`Netlify build router: PORTAL (${siteId || siteName || host})`);
  run(process.execPath, ['portal/build-app.mjs']);
  const excluded = new Set(['.git', '.netlify', 'node_modules', '_netlify_publish']);
  const nonReleaseFolders = new Set(['scripts/uat/a6-readiness','scripts/uat/a7-frontend','portal/participant-ux-a3']);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    await cp(resolve(root, entry.name), resolve(out, entry.name), {
      recursive: true,
      // The static comparison is source material. A portal build must never publish its contents.
      filter: source => basename(source).toLowerCase() !== 'measurement-comparison-preview.html' &&
        !nonReleaseFolders.has(relative(root, source).replaceAll('\\','/').toLowerCase()),
    });
  }
  await finalizePortalHtml();
  await finalizeRetiredPortalRoutes();
  console.log(`Netlify build router: mirrored existing root publish output -> _netlify_publish with AidMe portal favicon + build-scoped local asset version ${PORTAL_BUILD_VERSION}`);
}
