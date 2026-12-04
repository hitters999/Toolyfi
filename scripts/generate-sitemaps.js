#!/usr/bin/env node
/**
 * Toolyfi Automatic Sitemap Generator
 * Generates /sitemap.xml and /15-Seconds-For-ALLAH/sitemap.xml directly from the
 * actual website file inventory and /scripts/url-registry.json.
 * Automatically excludes 404, 410, 301 redirects, noindex, and verification files.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const registry = JSON.parse(fs.readFileSync(path.join(__dirname, 'url-registry.json'), 'utf8'));
const ORIGIN = registry.canonicalOrigin || 'https://toolyfi.com';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.aistudio', 'scripts', 'reddit', 'images', 'public']);
const REDIRECT_PATHS = new Set(Object.keys(registry.redirects || {}));
const GONE_PATHS = new Set(registry.gone || []);
const GONE_PREFIXES = registry.gonePrefixes || [];
const NOINDEX_PATHS = new Set(registry.intentionalNoindex || []);

function walkHtml(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, acc);
    else if (/\.html?$/i.test(entry.name)) acc.push(full);
  }
  return acc;
}

function getAttr(tag, attr) {
  const m1 = tag.match(new RegExp(`\\b${attr}="([^"]*)"`, 'i'));
  if (m1) return m1[1];
  const m2 = tag.match(new RegExp(`\\b${attr}='([^']*)'`, 'i'));
  return m2 ? m2[1] : '';
}

function readExistingLastmod(xmlPath) {
  const map = new Map();
  if (!fs.existsSync(xmlPath)) return map;
  const xml = fs.readFileSync(xmlPath, 'utf8');
  for (const m of xml.matchAll(/<url>\s*<loc>(.*?)<\/loc>(?:\s*<lastmod>(.*?)<\/lastmod>)?\s*<\/url>/gi)) {
    if (m[2]) map.set(m[1].trim(), m[2].trim());
  }
  return map;
}

function toUrlPath(relFile) {
  const norm = '/' + relFile.replace(/\\/g, '/');
  if (norm === '/index.html') return '/';
  if (norm.endsWith('/index.html')) return norm.slice(0, -'index.html'.length);
  return norm;
}

function generate() {
  const existingMain = readExistingLastmod(path.join(ROOT, 'sitemap.xml'));
  const existingSub = readExistingLastmod(path.join(ROOT, '15-Seconds-For-ALLAH', 'sitemap.xml'));

  const htmlFiles = walkHtml(ROOT).sort();
  const mainUrls = [];
  const subUrls = [];

  for (const absPath of htmlFiles) {
    const rel = path.relative(ROOT, absPath).replace(/\\/g, '/');
    const urlPath = toUrlPath(rel);
    const rawHtmlPath = '/' + rel;

    if (rel === '404.html' || rel === '410.html' || /^yandex_.*\.html$/i.test(path.basename(rel))) continue;
    if (REDIRECT_PATHS.has(rawHtmlPath) || REDIRECT_PATHS.has(urlPath)) continue;
    if (GONE_PATHS.has(rawHtmlPath) || GONE_PATHS.has(urlPath)) continue;
    if (GONE_PREFIXES.some((p) => urlPath.startsWith(p))) continue;
    if (NOINDEX_PATHS.has(rawHtmlPath) || NOINDEX_PATHS.has(urlPath)) continue;

    const html = fs.readFileSync(absPath, 'utf8');
    const isRedirectStub = /http-equiv=["']refresh["']/i.test(html) || /location\.replace\(/i.test(html);
    if (isRedirectStub) continue;

    const robTag = (html.match(/<meta[^>]*\bname=["']robots["'][^>]*>/i) || [''])[0];
    const robots = getAttr(robTag, 'content');
    if (/noindex/i.test(robots)) continue;

    const canTag = (html.match(/<link[^>]*\brel=["']canonical["'][^>]*>/i) || [''])[0];
    const canonical = getAttr(canTag, 'href').trim();
    const expectedLoc = `${ORIGIN}${urlPath}`;
    if (canonical && canonical !== expectedLoc) continue;

    const mtimeDate = fs.statSync(absPath).mtime.toISOString().slice(0, 10);
    const lastmod = existingMain.get(expectedLoc) || existingSub.get(expectedLoc) || mtimeDate;

    const item = { loc: expectedLoc, lastmod, urlPath };
    mainUrls.push(item);
    if (urlPath.startsWith('/15-Seconds-For-ALLAH/')) {
      subUrls.push(item);
    }
  }

  mainUrls.sort((a, b) => {
    if (a.urlPath === '/') return -1;
    if (b.urlPath === '/') return 1;
    return a.loc.localeCompare(b.loc);
  });
  subUrls.sort((a, b) => {
    if (a.urlPath === '/15-Seconds-For-ALLAH/') return -1;
    if (b.urlPath === '/15-Seconds-For-ALLAH/') return 1;
    return a.loc.localeCompare(b.loc);
  });

  const renderXml = (items) =>
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...items.map(
        (u) => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n  </url>`
      ),
      '</urlset>',
      ''
    ].join('\n');

  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), renderXml(mainUrls), 'utf8');
  fs.writeFileSync(path.join(ROOT, '15-Seconds-For-ALLAH', 'sitemap.xml'), renderXml(subUrls), 'utf8');

  console.log(`Generated sitemap.xml (${mainUrls.length} URLs) and 15-Seconds-For-ALLAH/sitemap.xml (${subUrls.length} URLs).`);
}

if (require.main === module) {
  generate();
}

module.exports = { generate };
