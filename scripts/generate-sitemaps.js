#!/usr/bin/env node
/**
 * Toolyfi Automatic Sitemap Generator
 * Generates /sitemap.xml and /15-Seconds-For-ALLAH/sitemap.xml directly from the
 * website HTML inventory and /scripts/url-registry.json.
 *
 * Smart <lastmod> tracking (no frozen stale dates, no fake mass bumps):
 *  - Tracks normalized SHA-256 content hashes in /scripts/sitemap-cache.json.
 *  - If a file's content hash has NOT changed, preserves its real lastmod date.
 *  - If a file is NEW or its content CHANGED:
 *      1) Uses `git log -1 --format=%cs -- <file>` when inside a git repo (CI / GitHub Actions).
 *      2) Otherwise falls back to current UTC date (YYYY-MM-DD).
 *  - Pass `--use-git` (used in GitHub Actions with fetch-depth: 0) to sync every page's
 *    lastmod directly from its real last Git commit date.
 *  - Pass `--touch path1.html path2.html` to force-bump specific modified files to today.
 *  - Pass `--refresh-all` to recompute every page's hash + lastmod from mtime/git.
 *
 * Automatically excludes 404, 410, 301 redirects, noindex, and verification files.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_PATH = path.join(__dirname, 'url-registry.json');
const CACHE_PATH = path.join(__dirname, 'sitemap-cache.json');

const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
const ORIGIN = registry.canonicalOrigin || 'https://toolyfi.com';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.github',
  'dist',
  '.aistudio',
  'scripts',
  'reddit',
  'images',
  'public'
]);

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

function hashContent(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 16);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isValidIsoDate(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function hasGitRepo() {
  return fs.existsSync(path.join(ROOT, '.git'));
}

function getGitLastCommitDate(relPath) {
  if (!hasGitRepo()) return null;
  try {
    const out = execFileSync(
      'git',
      ['log', '-1', '--format=%cs', '--', relPath],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    return isValidIsoDate(out) ? out : null;
  } catch {
    return null;
  }
}

function readExistingLastmod(xmlPath) {
  const map = new Map();
  if (!fs.existsSync(xmlPath)) return map;
  const xml = fs.readFileSync(xmlPath, 'utf8');
  for (const m of xml.matchAll(/<url>\s*<loc>(.*?)<\/loc>(?:\s*<lastmod>(.*?)<\/lastmod>)?\s*<\/url>/gi)) {
    const loc = m[1].trim();
    const date = m[2] ? m[2].trim() : '';
    if (isValidIsoDate(date)) map.set(loc, date);
  }
  return map;
}

function readCache() {
  if (!fs.existsSync(CACHE_PATH)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeCache(cache) {
  const sorted = {};
  for (const key of Object.keys(cache).sort()) {
    sorted[key] = cache[key];
  }
  fs.writeFileSync(CACHE_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
}

function toUrlPath(relFile) {
  const norm = '/' + relFile.replace(/\\/g, '/');
  if (norm === '/index.html') return '/';
  if (norm.endsWith('/index.html')) return norm.slice(0, -'index.html'.length);
  return norm;
}

function parseArgs(argv) {
  const opts = { useGit: false, refreshAll: false, touch: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--use-git') opts.useGit = true;
    else if (arg === '--refresh-all') opts.refreshAll = true;
    else if (arg === '--touch') {
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        i++;
        const norm = argv[i].replace(/\\/g, '/').replace(/^\.?\//, '');
        opts.touch.add(norm);
      }
    }
  }
  return opts;
}

function generate(options = {}) {
  const useGit = Boolean(options.useGit);
  const refreshAll = Boolean(options.refreshAll);
  const touchSet = options.touch instanceof Set ? options.touch : new Set(options.touch || []);
  const today = new Date().toISOString().slice(0, 10);

  const existingMain = readExistingLastmod(path.join(ROOT, 'sitemap.xml'));
  const existingPtbr = readExistingLastmod(path.join(ROOT, 'pt-br', 'sitemap.xml'));
  const existingSub = readExistingLastmod(path.join(ROOT, '15-Seconds-For-ALLAH', 'sitemap.xml'));
  const prevCache = readCache();
  const nextCache = {};

  const htmlFiles = walkHtml(ROOT).sort();
  const mainUrls = [];
  const ptbrUrls = [];
  const subUrls = [];
  let updatedCount = 0;

  const gitAvailable = hasGitRepo();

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

    const currentHash = hashContent(html);
    const prevEntry = prevCache[expectedLoc];
    const existingDate =
      existingMain.get(expectedLoc) ||
      existingPtbr.get(expectedLoc) ||
      existingSub.get(expectedLoc) ||
      null;
    const isForcedTouch = touchSet.has(rel) || touchSet.has(urlPath.replace(/^\//, ''));

    let lastmod;

    if (isForcedTouch) {
      lastmod = today;
    } else if (useGit && gitAvailable) {
      const gitDate = getGitLastCommitDate(rel);
      if (gitDate) {
        lastmod = gitDate;
      } else if (prevEntry && prevEntry.hash === currentHash && isValidIsoDate(prevEntry.lastmod)) {
        lastmod = prevEntry.lastmod;
      } else {
        lastmod = today;
      }
    } else if (refreshAll) {
      lastmod =
        (gitAvailable ? getGitLastCommitDate(rel) : null) ||
        fs.statSync(absPath).mtime.toISOString().slice(0, 10);
    } else if (prevEntry && prevEntry.hash === currentHash && isValidIsoDate(prevEntry.lastmod)) {
      // Content unchanged since last run — preserve real lastmod date.
      lastmod = prevEntry.lastmod;
    } else if (prevEntry && prevEntry.hash !== currentHash) {
      // Content CHANGED since last run — update lastmod automatically!
      lastmod = (gitAvailable ? getGitLastCommitDate(rel) : null) || today;
    } else if (existingDate && isValidIsoDate(existingDate)) {
      // First-time cache seed: preserve historical date without fake-bumping untouched pages.
      lastmod = existingDate;
    } else {
      // Brand new page not yet in sitemap.xml
      lastmod = (gitAvailable ? getGitLastCommitDate(rel) : null) || today;
    }

    if (existingDate && existingDate !== lastmod) {
      updatedCount++;
    } else if (!existingDate) {
      updatedCount++;
    }

    nextCache[expectedLoc] = { hash: currentHash, lastmod };

    const item = { loc: expectedLoc, lastmod, urlPath };
    if (urlPath.startsWith('/pt-br/') || urlPath === '/Calculadora-taxas-marketplace.html') {
      ptbrUrls.push(item);
    } else {
      mainUrls.push(item);
      if (urlPath.startsWith('/15-Seconds-For-ALLAH/')) {
        subUrls.push(item);
      }
    }
  }

  mainUrls.sort((a, b) => {
    if (a.urlPath === '/') return -1;
    if (b.urlPath === '/') return 1;
    return a.loc.localeCompare(b.loc);
  });
  ptbrUrls.sort((a, b) => {
    if (a.urlPath === '/pt-br/') return -1;
    if (b.urlPath === '/pt-br/') return 1;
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
        (u) =>
          `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n  </url>`
      ),
      '</urlset>',
      ''
    ].join('\n');

  fs.mkdirSync(path.join(ROOT, 'pt-br'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), renderXml(mainUrls), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'pt-br', 'sitemap.xml'), renderXml(ptbrUrls), 'utf8');
  fs.writeFileSync(path.join(ROOT, '15-Seconds-For-ALLAH', 'sitemap.xml'), renderXml(subUrls), 'utf8');
  writeCache(nextCache);

  console.log(
    `Generated sitemap.xml (${mainUrls.length} EN URLs), pt-br/sitemap.xml (${ptbrUrls.length} PT-BR URLs), and 15-Seconds-For-ALLAH/sitemap.xml (${subUrls.length} URLs) — ${updatedCount} new/updated lastmod.`
  );
  return { total: mainUrls.length + ptbrUrls.length, mainTotal: mainUrls.length, ptbrTotal: ptbrUrls.length, updated: updatedCount, subTotal: subUrls.length };
}

if (require.main === module) {
  generate(parseArgs(process.argv.slice(2)));
}

module.exports = { generate, parseArgs };
