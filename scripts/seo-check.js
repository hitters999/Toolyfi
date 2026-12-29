#!/usr/bin/env node
/**
 * Toolyfi Automated Pre-Deploy SEO Gate (`npm run seo-check`)
 * Validates static HTML, sitemaps, robots.txt, canonicals, internal links,
 * deleted-URL protections, redirect rules, and live Express HTTP responses.
 * Exits with non-zero status on any critical SEO error.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const app = require('../server');

const ROOT = path.resolve(__dirname, '..');
const registry = JSON.parse(fs.readFileSync(path.join(__dirname, 'url-registry.json'), 'utf8'));
const ORIGIN = registry.canonicalOrigin || 'https://toolyfi.com';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.aistudio', 'scripts', 'reddit', 'images', 'public']);
const REDIRECTS = registry.redirects || {};
const GONE_LIST = registry.gone || [];
const GONE_PREFIXES = registry.gonePrefixes || [];
const NOINDEX_SET = new Set(registry.intentionalNoindex || []);

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function getAttr(tag, attr) {
  const m1 = tag.match(new RegExp(`\\b${attr}="([^"]*)"`, 'i'));
  if (m1) return m1[1];
  const m2 = tag.match(new RegExp(`\\b${attr}='([^']*)'`, 'i'));
  return m2 ? m2[1] : '';
}

function walkHtml(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, acc);
    else if (/\.html?$/i.test(entry.name)) acc.push(full);
  }
  return acc;
}

function toUrlPath(relFile) {
  const norm = '/' + relFile.replace(/\\/g, '/');
  if (norm === '/index.html') return '/';
  if (norm.endsWith('/index.html')) return norm.slice(0, -'index.html'.length);
  return norm;
}

function parseRobotsDisallows(robotsText) {
  const rules = [];
  let inStar = false;
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const mUA = line.match(/^User-agent:\s*(.+)$/i);
    if (mUA) {
      inStar = mUA[1].trim() === '*';
      continue;
    }
    if (inStar) {
      const mDis = line.match(/^Disallow:\s*(.*)$/i);
      if (mDis && mDis[1].trim()) rules.push(mDis[1].trim());
    }
  }
  return rules;
}

function httpRequest(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: reqPath, method: 'GET', headers },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  // 1. Deleted URLs must NOT exist on disk (nor misspelled netlyfi.toml)
  if (fs.existsSync(path.join(ROOT, 'netlyfi.toml'))) {
    fail('Misspelled netlyfi.toml still exists; use netlify.toml instead.');
  }
  if (!fs.existsSync(path.join(ROOT, 'netlify.toml')) || !fs.existsSync(path.join(ROOT, '_redirects'))) {
    fail('Missing netlify.toml or _redirects deployment config.');
  }

  for (const gonePath of GONE_LIST) {
    const rel = gonePath === '/' ? 'index.html' : gonePath.replace(/^\//, '');
    const candidate = gonePath.endsWith('/') ? path.join(ROOT, rel, 'index.html') : path.join(ROOT, rel);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      fail(`Deleted URL still exists as a file on disk: ${gonePath}`);
    }
    if (!gonePath.endsWith('/') && fs.existsSync(path.join(ROOT, rel, 'index.html'))) {
      fail(`Deleted directory index still exists on disk: ${gonePath}/index.html`);
    }
  }
  if (fs.existsSync(path.join(ROOT, 'updatesworld'))) {
    fail('Deleted directory /updatesworld still exists on disk.');
  }

  // 2. Check robots.txt
  const robotsPath = path.join(ROOT, 'robots.txt');
  if (!fs.existsSync(robotsPath)) fail('Missing /robots.txt');
  const robotsTxt = fs.existsSync(robotsPath) ? fs.readFileSync(robotsPath, 'utf8') : '';
  const disallows = parseRobotsDisallows(robotsTxt);
  if (!robotsTxt.includes('Sitemap: https://toolyfi.com/sitemap.xml')) {
    fail('robots.txt missing main sitemap declaration');
  }
  if (!robotsTxt.includes('Sitemap: https://toolyfi.com/pt-br/sitemap.xml')) {
    fail('robots.txt missing PT-BR sitemap declaration');
  }

  // 3. Scan HTML files
  const htmlFiles = walkHtml(ROOT).sort();
  const indexablePages = [];
  const indexableUrlPaths = new Set();
  const titleMap = new Map();
  const descMap = new Map();

  for (const absPath of htmlFiles) {
    const rel = path.relative(ROOT, absPath).replace(/\\/g, '/');
    const urlPath = toUrlPath(rel);
    const rawHtmlPath = '/' + rel;
    const html = fs.readFileSync(absPath, 'utf8');

    const isRedirectStub = /http-equiv=["']refresh["']/i.test(html) || /location\.replace\(/i.test(html);
    const robTag = (html.match(/<meta[^>]*\bname=["']robots["'][^>]*>/i) || [''])[0];
    const robotsMeta = getAttr(robTag, 'content');
    const hasNoindex = /noindex/i.test(robotsMeta);
    const isVerification = /^yandex_.*\.html$/i.test(path.basename(rel));

    if (NOINDEX_SET.has(rawHtmlPath)) {
      if (!hasNoindex) fail(`Expected noindex meta on ${rel}`);
      continue;
    }
    if (REDIRECTS[rawHtmlPath] || REDIRECTS[urlPath] || isRedirectStub || isVerification) {
      continue;
    }

    // Indexable page checks
    indexablePages.push({ rel, urlPath, html, absPath });
    indexableUrlPaths.add(urlPath);

    if (hasNoindex) fail(`Important/indexable page accidentally marked noindex: ${rel}`);
    for (const dis of disallows) {
      if (urlPath.startsWith(dis)) fail(`Indexable page blocked by robots.txt (${dis}): ${urlPath}`);
    }

    const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleM ? titleM[1].replace(/\s+/g, ' ').trim() : '';
    if (!title) fail(`Missing <title>: ${rel}`);
    else if (title.length > 65) fail(`Title exceeds 65 chars (${title.length}): ${rel}`);
    if (titleMap.has(title)) fail(`Duplicate <title> between ${rel} and ${titleMap.get(title)}`);
    else titleMap.set(title, rel);

    const descTag = (html.match(/<meta[^>]*\bname=["']description["'][^>]*>/i) || [''])[0];
    const desc = getAttr(descTag, 'content').replace(/\s+/g, ' ').trim();
    if (!desc) fail(`Missing meta description: ${rel}`);
    else if (desc.length > 165) fail(`Meta description exceeds 165 chars (${desc.length}): ${rel}`);
    if (descMap.has(desc)) fail(`Duplicate meta description between ${rel} and ${descMap.get(desc)}`);
    else descMap.set(desc, rel);

    const headOnly = html.split(/<\/head>/i)[0] || html;
    const cans = [...headOnly.matchAll(/<link[^>]*\brel=["']canonical["'][^>]*>/gi)];
    if (cans.length !== 1) fail(`Expected 1 canonical tag in <head>, found ${cans.length}: ${rel}`);
    else {
      const canHref = getAttr(cans[0][0], 'href').trim();
      const expectedCan = `${ORIGIN}${urlPath}`;
      if (canHref !== expectedCan) fail(`Canonical mismatch on ${rel}: got "${canHref}", expected "${expectedCan}"`);
    }

    const ogUrlTag = (headOnly.match(/<meta[^>]*\bproperty=["']og:url["'][^>]*>/i) || [''])[0];
    const ogUrl = getAttr(ogUrlTag, 'content').trim();
    if (ogUrl && ogUrl !== `${ORIGIN}${urlPath}`) fail(`og:url mismatch on ${rel}: ${ogUrl}`);

    if (!/<meta[^>]*\bproperty=["']og:image["']/i.test(headOnly)) fail(`Missing og:image: ${rel}`);
    if (!/<meta[^>]*\bname=["']twitter:card["']/i.test(headOnly)) fail(`Missing twitter:card: ${rel}`);

    for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        JSON.parse(m[1]);
        if (/AggregateRating/i.test(m[1])) fail(`Unverified AggregateRating in JSON-LD: ${rel}`);
      } catch (err) {
        fail(`Invalid JSON-LD on ${rel}: ${err.message}`);
      }
    }

    const cleanBody = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    const hs = [...cleanBody.matchAll(/<h([1-6])\b[^>]*>/gi)].map((m) => Number(m[1]));
    if (hs.filter((x) => x === 1).length !== 1) fail(`Expected 1 <h1>, found ${hs.filter((x) => x === 1).length}: ${rel}`);
    for (let i = 1; i < hs.length; i++) {
      if (hs[i] > hs[i - 1] + 1) fail(`Heading skip h${hs[i - 1]} -> h${hs[i]} on ${rel}`);
    }
    for (const m of cleanBody.matchAll(/<img\b([^>]*)>/gi)) {
      if (!/\balt=/i.test(m[1])) fail(`Image missing alt attribute on ${rel}`);
      const srcRaw = getAttr(m[0], 'src').split('?')[0];
      if (srcRaw && !srcRaw.startsWith('http') && !srcRaw.startsWith('data:') && !srcRaw.startsWith('${')) {
        const resolved = srcRaw.startsWith('/') ? srcRaw.slice(1) : path.posix.join(path.posix.dirname(rel), srcRaw);
        if (!fs.existsSync(path.join(ROOT, resolved))) fail(`Broken local img src="${srcRaw}" on ${rel}`);
      }
    }
  }

  // 4. Verify redirects point to final indexable URLs (no loops/chains/fragments)
  for (const [fromPath, targetPath] of Object.entries(REDIRECTS)) {
    if (targetPath.includes('#')) fail(`Redirect target contains fragment: ${fromPath} -> ${targetPath}`);
    if (REDIRECTS[targetPath]) fail(`Redirect chain detected: ${fromPath} -> ${targetPath} -> ${REDIRECTS[targetPath]}`);
    if (GONE_LIST.includes(targetPath)) fail(`Redirect points to deleted URL: ${fromPath} -> ${targetPath}`);
    if (!indexableUrlPaths.has(targetPath)) fail(`Redirect target is not an indexable canonical page: ${fromPath} -> ${targetPath}`);
  }

  // 5. Verify internal links across rendered HTML & active JS files
  const redirectKeys = new Set(Object.keys(REDIRECTS));
  const goneKeys = new Set(GONE_LIST);
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ptbrHubPath = path.join(ROOT, 'pt-br', 'index.html');
  const ptbrHubHtml = fs.existsSync(ptbrHubPath) ? fs.readFileSync(ptbrHubPath, 'utf8') : '';
  const isPtbrUrl = (p) => p.startsWith('/pt-br/') || p === '/Calculadora-taxas-marketplace.html';
  for (const { rel, urlPath, html } of indexablePages) {
    if (isPtbrUrl(urlPath)) {
      if (urlPath !== '/pt-br/') {
        const ptRel = urlPath.replace(/^\/pt-br\//, '').replace(/^\//, '');
        if (!ptbrHubHtml.includes(urlPath) && !ptbrHubHtml.includes(ptRel)) {
          fail(`Orphan risk: pt-br/index.html does not link to PT-BR page ${rel}`);
        }
      }
    } else if (urlPath !== '/' && !urlPath.startsWith('/15-Seconds-For-ALLAH/')) {
      const relUrlPath = urlPath.replace(/^\//, '');
      if (!indexHtml.includes(rel) && !indexHtml.includes(urlPath) && !indexHtml.includes(relUrlPath)) {
        fail(`Orphan risk: index.html does not link to indexable page ${rel}`);
      }
    }
    if (/#tools\b/i.test(html)) {
      fail(`Dead #tools anchor found on ${rel} (use #directory instead)`);
    }
    const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    for (const m of cleanHtml.matchAll(/<a\b[^>]*\bhref=["']([^"'#][^"']*)["']/gi)) {
      const raw = m[1].trim();
      if (/^(mailto:|tel:|javascript:|data:|\$\{)/i.test(raw)) continue;
      if (/^https?:\/\/www\.toolyfi\.com/i.test(raw)) fail(`Non-canonical www link on ${rel}: ${raw}`);
      if (/^http:\/\/toolyfi\.com/i.test(raw)) fail(`Insecure http:// toolyfi link on ${rel}: ${raw}`);
      if (/^https?:\/\/bg\.toolyfi\.com/i.test(raw)) fail(`Legacy subdomain link on ${rel}: ${raw}`);
      if (/^https?:\/\/(?!toolyfi\.com)/i.test(raw)) continue;

      const clean = raw.replace(/^https?:\/\/toolyfi\.com/i, '').split('#')[0].split('?')[0];
      if (!clean) continue;
      let resolvedPath = clean.startsWith('/')
        ? clean
        : '/' + path.posix.join(path.posix.dirname(rel), clean).replace(/^\.\//, '');
      if (resolvedPath === '/.') resolvedPath = '/';

      if (goneKeys.has(resolvedPath) || GONE_PREFIXES.some((p) => resolvedPath.startsWith(p))) {
        fail(`Internal link points to 410 deleted URL on ${rel}: ${raw}`);
      }
      if (redirectKeys.has(resolvedPath)) {
        fail(`Internal link points to 301 redirect alias on ${rel}: ${raw}`);
      }
      if (resolvedPath === '/scientific-calculator-apk.html') {
        fail(`Internal link points to noindex iframe page on ${rel}: ${raw}`);
      }

      let diskPath = resolvedPath.slice(1);
      if (diskPath === '' || resolvedPath.endsWith('/')) diskPath += 'index.html';
      if (!fs.existsSync(path.join(ROOT, diskPath))) {
        fail(`Broken internal link (404) on ${rel}: ${raw}`);
      }
    }
  }

  for (const jsFile of ['tools-loader.js', 'article-feed-auto.js', 'toolyfi-brand.js']) {
    const jsTxt = fs.readFileSync(path.join(ROOT, jsFile), 'utf8');
    if (jsTxt.includes('updatesworld/')) fail(`Dead updatesworld reference in ${jsFile}`);
    if (jsTxt.includes('bg.toolyfi.com')) fail(`Dead bg.toolyfi.com reference in ${jsFile}`);
  }

  // 6. Verify sitemap.xml (English), pt-br/sitemap.xml, and 15-Seconds-For-ALLAH/sitemap.xml exact match
  const mainXml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const mainLocs = [...mainXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  if (new Set(mainLocs).size !== mainLocs.length) fail('Duplicate <loc> entries in sitemap.xml');
  const mainLocSet = new Set(mainLocs);
  const expectedMain = [...indexableUrlPaths].filter((p) => !isPtbrUrl(p));
  for (const p of expectedMain) {
    if (!mainLocSet.has(`${ORIGIN}${p}`)) fail(`Indexable EN page missing from sitemap.xml: ${ORIGIN}${p}`);
  }
  for (const loc of mainLocs) {
    const p = loc.replace(ORIGIN, '');
    if (isPtbrUrl(p)) fail(`PT-BR URL should live in pt-br/sitemap.xml, not sitemap.xml: ${loc}`);
    if (!indexableUrlPaths.has(p)) fail(`Non-indexable/invalid URL present in sitemap.xml: ${loc}`);
  }

  const ptbrSitemapPath = path.join(ROOT, 'pt-br', 'sitemap.xml');
  if (!fs.existsSync(ptbrSitemapPath)) fail('Missing /pt-br/sitemap.xml');
  const ptbrXml = fs.existsSync(ptbrSitemapPath) ? fs.readFileSync(ptbrSitemapPath, 'utf8') : '';
  const ptbrLocs = [...ptbrXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  if (new Set(ptbrLocs).size !== ptbrLocs.length) fail('Duplicate <loc> entries in pt-br/sitemap.xml');
  const ptbrLocSet = new Set(ptbrLocs);
  const expectedPtbr = [...indexableUrlPaths].filter((p) => isPtbrUrl(p));
  for (const p of expectedPtbr) {
    if (!ptbrLocSet.has(`${ORIGIN}${p}`)) fail(`Indexable PT-BR page missing from pt-br/sitemap.xml: ${ORIGIN}${p}`);
  }
  for (const loc of ptbrLocs) {
    const p = loc.replace(ORIGIN, '');
    if (!isPtbrUrl(p) || !indexableUrlPaths.has(p)) {
      fail(`Non-PT-BR or invalid URL present in pt-br/sitemap.xml: ${loc}`);
    }
  }

  const subXml = fs.readFileSync(path.join(ROOT, '15-Seconds-For-ALLAH', 'sitemap.xml'), 'utf8');
  const subLocs = [...subXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  const expectedSub = [...indexableUrlPaths].filter((p) => p.startsWith('/15-Seconds-For-ALLAH/')).map((p) => `${ORIGIN}${p}`);
  if (subLocs.length !== expectedSub.length || expectedSub.some((u) => !subLocs.includes(u))) {
    fail('15-Seconds-For-ALLAH/sitemap.xml is out of sync with indexable subsite pages');
  }

  // 7. Verify _redirects sync
  const redirFile = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8');
  for (const fromPath of Object.keys(REDIRECTS)) {
    if (!redirFile.includes(`${fromPath} `)) fail(`_redirects missing 301 rule for ${fromPath}`);
  }
  for (const gonePath of GONE_LIST) {
    if (!gonePath.startsWith('/updatesworld/') && !redirFile.includes(`${gonePath} `)) {
      fail(`_redirects missing 410 rule for ${gonePath}`);
    }
  }

  // 8. Live Express HTTP verification on ephemeral port
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = server.address().port;

    // Test every EN & PT-BR sitemap URL + /llms.txt returns 200
    for (const loc of [...mainLocs, ...ptbrLocs, `${ORIGIN}/llms.txt`]) {
      const p = loc.replace(ORIGIN, '') || '/';
      const res = await httpRequest(port, p);
      if (res.status !== 200) fail(`Live HTTP ${res.status} (expected 200) for sitemap URL ${p}`);
    }

    // Test every 410 Gone URL returns 410 + noindex
    for (const gonePath of GONE_LIST) {
      const res = await httpRequest(port, gonePath);
      if (res.status !== 410) fail(`Live HTTP ${res.status} (expected 410) for deleted URL ${gonePath}`);
      if (!String(res.headers['x-robots-tag'] || '').includes('noindex')) {
        fail(`Missing X-Robots-Tag noindex on 410 response for ${gonePath}`);
      }
    }

    // Test every 301 redirect returns 301 -> exact canonical target
    for (const [fromPath, targetPath] of Object.entries(REDIRECTS)) {
      const res = await httpRequest(port, fromPath);
      if (res.status !== 301 || res.headers.location !== targetPath) {
        fail(`Live redirect failed for ${fromPath}: got ${res.status} -> ${res.headers.location} (expected 301 -> ${targetPath})`);
      }
    }

    // Test canonicalization: /index.html -> 301 /, /word-counter -> 301 /word-counter.html, www -> 301 apex
    const idxCheck = await httpRequest(port, '/index.html');
    if (idxCheck.status !== 301 || idxCheck.headers.location !== '/') {
      fail(`/index.html did not 301 to /: got ${idxCheck.status} -> ${idxCheck.headers.location}`);
    }
    const extlessCheck = await httpRequest(port, '/word-counter');
    if (extlessCheck.status !== 301 || extlessCheck.headers.location !== '/word-counter.html') {
      fail(`/word-counter did not 301 to /word-counter.html: got ${extlessCheck.status} -> ${extlessCheck.headers.location}`);
    }
    const wwwCheck = await httpRequest(port, '/word-counter.html', { Host: 'www.toolyfi.com' });
    if (wwwCheck.status !== 301 || wwwCheck.headers.location !== 'https://toolyfi.com/word-counter.html') {
      fail(`www host did not 301 to apex: got ${wwwCheck.status} -> ${wwwCheck.headers.location}`);
    }

    // Test protected internal paths return 404
    for (const priv of ['/server.js', '/package.json', '/scripts/url-registry.json', '/_redirects', '/public/assets/aistudio/Screenshot_2026_1204_235527_5f0a1ec7.jpg']) {
      const res = await httpRequest(port, priv);
      if (res.status !== 404) fail(`Protected path exposed (${res.status}): ${priv}`);
    }

    // Test 404 for unknown route
    const nf = await httpRequest(port, '/definitely-missing-seo-route');
    if (nf.status !== 404) fail(`Unknown route returned ${nf.status} instead of 404`);

    // Test intentional noindex headers
    for (const np of NOINDEX_SET) {
      if (np === '/404.html' || np === '/410.html') continue;
      const res = await httpRequest(port, np);
      if (!String(res.headers['x-robots-tag'] || '').includes('noindex')) {
        fail(`Missing X-Robots-Tag noindex header on ${np}`);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`SEO Check Complete: ${indexablePages.length} indexable pages, ${Object.keys(REDIRECTS).length} 301 redirects, ${GONE_LIST.length} 410 deleted routes.`);
  if (warnings.length) {
    console.warn(`Warnings (${warnings.length}):`);
    warnings.forEach((w) => console.warn('  ⚠ ' + w));
  }
  if (errors.length) {
    console.error(`CRITICAL SEO ERRORS (${errors.length}):`);
    errors.forEach((e) => console.error('  ✖ ' + e));
    process.exit(1);
  }
  console.log('ALL SEO CHECKS PASSED.');
}

main().catch((err) => {
  console.error('SEO check crashed:', err);
  process.exit(1);
});
