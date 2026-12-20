import fs from 'node:fs';
import path from 'node:path';

const catalog = JSON.parse(fs.readFileSync('public/data/catalog.json', 'utf8'));
const template = fs.readFileSync('dist/index.html', 'utf8');
const base = 'https://tv-u.github.io/U-movieHuB';

if (!Array.isArray(catalog.movies) || catalog.movies.length < 10000) {
  throw new Error('Refusing to prerender: catalog has fewer than 10000 records');
}

let count = 0;
for (const item of catalog.movies) {
  if (!item.id || !item.title) continue;

  const type = item.type === 'tv' ? 'tv' : 'movie';
  const route = `/${type}/${item.id}/`;
  const canonical = `${base}${route}`;
  const title = `${item.title} (${item.year || 'Details'}) | U-MOVIE HUB`;
  const description = (item.overview || `Explore ${item.title} details, rating and information on U-MOVIE HUB.`)
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 250);

  const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = html.replace('</head>',
    `<meta name="description" content="${escapeHtml(description)}">\n` +
    `<link rel="canonical" href="${canonical}">\n` +
    `<meta property="og:title" content="${escapeHtml(title)}">\n` +
    `<meta property="og:description" content="${escapeHtml(description)}">\n` +
    `<meta property="og:image" content="${escapeHtml(item.posterUrl || '')}">\n` +
    `<meta property="og:type" content="video.${type}">\n</head>`
  );

  const target = path.join('dist', type, String(item.id), 'index.html');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
  count++;
}

console.log(`Prerendered ${count} individual movie and TV detail pages`);
