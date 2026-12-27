#!/usr/bin/env node
/**
 * Toolyfi Root Sitemap Entry Point (`node sitemap.js`)
 * Delegates to /scripts/generate-sitemaps.js so both `node sitemap.js`
 * and `npm run generate-sitemaps` stay 100% consistent.
 *
 * Flags:
 *   --use-git        Read real last-commit dates from Git history (used in GitHub Actions)
 *   --touch <files>  Force-update lastmod to today for specific HTML files
 *   --refresh-all    Recompute all lastmod dates from Git or file mtime
 */

const { generate, parseArgs } = require('./scripts/generate-sitemaps');

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(
      'Usage: node sitemap.js [--use-git] [--refresh-all] [--touch file1.html file2.html]'
    );
    process.exit(0);
  }
  generate(parseArgs(args));
}

module.exports = { generate };
