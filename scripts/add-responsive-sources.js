const fs = require('node:fs');
const file = 'index.html';
let html = fs.readFileSync(file, 'utf8');
html = html.replace(/<img([^>]*?)src="(index images\/[^"]+\.jpg)\.jfif\.jpeg"([^>]*)>/g,
  (_match, before, base, after) => (
    `<picture><source srcset="${base}.webp" type="image/webp"><img${before}src="${base}.jfif.jpeg"${after}></picture>`
  ));
html = html.replace(
  '<img src="index images/hero-team.jpg.jfif.jpeg" alt="">',
  '<img src="index images/hero-team.jpg.jfif.jpeg" alt="" width="1600" height="1200">'
);
html = html.replace(
  '<img src="index images/hero-community.jpg.jfif.jpeg" alt="">',
  '<img src="index images/hero-community.jpg.jfif.jpeg" alt="" width="1600" height="1200">'
);
fs.writeFileSync(file, html);
