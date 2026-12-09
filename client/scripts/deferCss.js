const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'build', 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

html = html.replace(/<link\b([^>]*?)>/gi, (match) => {
  const href = match.match(/href="([^"]+\.css)"/i);
  if (!href) return match;
  if (!/rel="stylesheet"/i.test(match)) return match;
  const file = href[1];
  return `<link rel="preload" href="${file}" as="style" onload="this.onload=null;this.rel='stylesheet'"/><noscript><link rel="stylesheet" href="${file}"/></noscript>`;
});

html = html.replace(/<script\b([^>]*)>/gi, (match) => {
  if (!/\bsrc\s*=/i.test(match)) return match;
  let tag = match.replace(/\sasync(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/gi, '');
  if (!/\sdefer(?:\s*=|\s|>|\/>)/i.test(tag)) {
    tag = tag.replace(/<script\b/i, '<script defer="defer"');
  }
  return tag;
});

fs.writeFileSync(htmlPath, html);
