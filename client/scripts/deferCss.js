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

fs.writeFileSync(htmlPath, html);
