const express = require('express');
const fs = require('fs');
const path = require('path');
const registry = require('./scripts/url-registry.json');

const app = express();
const envPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT) || 8080;
const PORT = envPort && envPort !== nginxPort ? envPort : Number(process.env.DEFAULT_APP_PORT) || 3000;
const HOST = '0.0.0.0';

const REDIRECTS = new Map(Object.entries(registry.redirects || {}));
const GONE_SET = new Set(registry.gone || []);
const GONE_PREFIXES = registry.gonePrefixes || [];
const NOINDEX_SET = new Set(registry.intentionalNoindex || []);

// Protect internal, config, and script paths from public static exposure
const BLOCKED_PREFIXES = ['/.git', '/.github', '/scripts/', '/reddit/', '/node_modules/', '/public/'];
const BLOCKED_EXACT = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/netlify.toml',
  '/_redirects',
  '/CNAME',
  '/.env',
  '/.env.example',
  '/metadata.json',
  '/research-queue.md',
  '/DISTRIBUTION-PLAYBOOK.md'
]);

const INDEX_ALIASES = new Map([
  ['/index.html', '/'],
  ['/pt-br/index.html', '/pt-br/'],
  ['/15-Seconds-For-ALLAH/index.html', '/15-Seconds-For-ALLAH/'],
  ['/pt-br/calculadora-shopee/index.html', '/pt-br/calculadora-shopee/'],
  ['/pt-br/calculadora-mercado-livre/index.html', '/pt-br/calculadora-mercado-livre/'],
  ['/pt-br/calculadora-tiktok-shop/index.html', '/pt-br/calculadora-tiktok-shop/'],
  ['/pt-br/calculadora-shein/index.html', '/pt-br/calculadora-shein/'],
  ['/pt-br/calculadora-amazon/index.html', '/pt-br/calculadora-amazon/'],
  ['/pt-br/calculadora-magalu/index.html', '/pt-br/calculadora-magalu/'],
  ['/pt-br/calculadora-ifood/index.html', '/pt-br/calculadora-ifood/'],
  ['/pt-br/calculadora-enjoei/index.html', '/pt-br/calculadora-enjoei/'],
  ['/pt-br/cortador-etiqueta-envio/index.html', '/pt-br/cortador-etiqueta-envio/'],
  ['/pt-br/foto-mercado-livre-1200x1200/index.html', '/pt-br/foto-mercado-livre-1200x1200/'],
  ['/pt-br/gerador-declaracao-conteudo/index.html', '/pt-br/gerador-declaracao-conteudo/'],
  ['/pt-br/gerador-tabela-medidas/index.html', '/pt-br/gerador-tabela-medidas/'],
  ['/pt-br/gerador-codigo-barras-ean13/index.html', '/pt-br/gerador-codigo-barras-ean13/'],
  ['/pt-br/calculadora-roas-ads/index.html', '/pt-br/calculadora-roas-ads/'],
  ['/pt-br/gerador-recibo-mei/index.html', '/pt-br/gerador-recibo-mei/'],
  ['/pt-br/calculadora-importacao-shein/index.html', '/pt-br/calculadora-importacao-shein/'],
  ['/pt-br/etiqueta-casada-shopee/index.html', '/pt-br/etiqueta-casada-shopee/']
]);

app.set('trust proxy', true);

app.use((req, res, next) => {
  const hostHeader = (req.headers.host || '').split(':')[0].toLowerCase();
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();

  // Enforce canonical https://toolyfi.com only on production hostnames (never break localhost/preview domains)
  if (hostHeader === 'www.toolyfi.com' || (hostHeader === 'toolyfi.com' && proto === 'http')) {
    return res.redirect(301, `https://toolyfi.com${req.originalUrl}`);
  }

  const reqPath = req.path;

  if (BLOCKED_EXACT.has(reqPath) || BLOCKED_PREFIXES.some((prefix) => reqPath.startsWith(prefix))) {
    return res.status(404).sendFile(path.join(__dirname, '404.html'));
  }

  // Reinforce robots directives via HTTP X-Robots-Tag header (including directory roots before redirect)
  if (NOINDEX_SET.has(reqPath) || reqPath === '/15-Seconds-For-ALLAH/') {
    res.setHeader(
      'X-Robots-Tag',
      reqPath === '/15-Seconds-For-ALLAH/admin.html' || reqPath === '/410.html'
        ? 'noindex, nofollow'
        : 'noindex, follow'
    );
  }

  // Normalize /index.html aliases to canonical directory URLs
  if (INDEX_ALIASES.has(reqPath)) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(301, INDEX_ALIASES.get(reqPath) + qs);
  }

  // Genuine 301 redirects for moved/aliased URLs
  if (REDIRECTS.has(reqPath)) {
    return res.redirect(301, REDIRECTS.get(reqPath));
  }

  // Permanently removed URLs return HTTP 410 Gone
  if (GONE_SET.has(reqPath) || GONE_PREFIXES.some((prefix) => reqPath.startsWith(prefix))) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.status(410).sendFile(path.join(__dirname, '410.html'));
  }

  // Canonicalize extensionless HTML URLs (/word-counter -> 301 /word-counter.html)
  // rather than serving duplicate HTTP 200 copies
  if (reqPath !== '/' && !reqPath.endsWith('/') && !path.posix.basename(reqPath).includes('.')) {
    const htmlCandidate = path.join(__dirname, reqPath.slice(1) + '.html');
    if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      return res.redirect(301, reqPath + '.html' + qs);
    }
  }

  if (reqPath === '/service-worker.js') {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  }

  next();
});

app.use(express.static(__dirname, { extensions: false, redirect: true }));

app.use((req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, follow');
  res.status(404).sendFile(path.join(__dirname, '404.html'));
});

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`Toolyfi server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = app;
