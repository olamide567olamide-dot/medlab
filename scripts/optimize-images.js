const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const roots = [
  path.join(__dirname, '..', 'index images'),
  path.join(__dirname, '..')
];

async function optimize(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() || entry.name === 'Nur. oladipupo precious.png') continue;
    const file = path.join(directory, entry.name);
    if (!/\.(jpe?g|png)$/i.test(entry.name)) continue;
    const outputBase = file.replace(/\.(jfif\.)?(jpe?g|png)$/i, '');
    await sharp(file).webp({ quality: 78 }).toFile(`${outputBase}.webp`);
  }
}

async function main() {
  await optimize(roots[0]);
  await optimize(path.join(roots[1], 'index images'));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
