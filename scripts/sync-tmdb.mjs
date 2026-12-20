import fs from 'node:fs';
import path from 'node:path';

const KEY = process.env.TMDB_API_KEY;
const SITE = (process.env.SITE_URL || 'https://tv-u.github.io/U-movieHuB').replace(/\/+$/, '');
const TARGET = 10000;
const MAX_PAGES = 500;
const BASE = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const catalogFile = 'public/data/catalog.json';
const all = new Map();

if (!KEY) throw new Error('TMDB_API_KEY secret is missing');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(endpoint, params = {}) {
  const url = new URL(BASE + endpoint);
  url.searchParams.set('api_key', KEY);
  url.searchParams.set('language', 'en-US');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  for (let attempt = 1; attempt <= 7; attempt++) {
    const response = await fetch(url);
    if (response.ok) return response.json();

    if (![429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(`TMDB ${response.status}: ${endpoint}`);
    }

    const retry = Number(response.headers.get('retry-after') || 0);
    await sleep(Math.max(retry * 1000, attempt * 2500));
  }
  throw new Error(`TMDB retries exhausted: ${endpoint}`);
}

function mapItem(item, type) {
  const title = item.title || item.name;
  const date = item.release_date || item.first_air_date || '';
  if (!item.id || !title || !item.poster_path) return null;

  return {
    id: Number(item.id),
    tmdbId: Number(item.id),
    title,
    originalTitle: item.original_title || item.original_name || title,
    type,
    year: date ? Number(date.slice(0, 4)) : 0,
    releaseDate: date,
    rating: Number(item.vote_average || 0),
    voteCount: Number(item.vote_count || 0),
    runtime: '',
    quality: '',
    language: item.original_language || '',
    languageCode: item.original_language || '',
    genres: [],
    overview: item.overview || '',
    posterUrl: IMG + '/w500' + item.poster_path,
    backdropUrl: item.backdrop_path ? IMG + '/original' + item.backdrop_path : '',
    trailerYoutubeId: '',
    cast: []
  };
}

async function collect(type) {
  const endpoint = type === 'movie' ? '/discover/movie' : '/discover/tv';

  const first = await api(endpoint, {
    page: 1,
    include_adult: false,
    include_video: false,
    sort_by: 'popularity.desc'
  });

  const pages = Math.min(Number(first.total_pages || 1), MAX_PAGES);
  console.log(`${type}: scanning ${pages} TMDB pages`);

  for (let page = 1; page <= pages; page++) {
    const data = page === 1 ? first : await api(endpoint, {
      page,
      include_adult: false,
      include_video: false,
      sort_by: 'popularity.desc'
    });

    for (const item of data.results || []) {
      const mapped = mapItem(item, type);
      if (mapped) all.set(`${type}-${mapped.id}`, mapped);
    }

    if (page % 25 === 0 || page === pages) {
      console.log(`${type}: ${page}/${pages}, unique records ${all.size}`);
    }
    await sleep(250);
  }
}

await collect('movie');
await collect('tv');

const catalog = [...all.values()].sort((a, b) =>
  b.voteCount - a.voteCount || b.rating - a.rating
);

if (catalog.length < TARGET) {
  throw new Error(
    `Safety stop: only ${catalog.length} valid records; minimum target is ${TARGET}. Existing catalog preserved.`
  );
}

fs.mkdirSync(path.dirname(catalogFile), { recursive: true });

const output = {
  generatedAt: new Date().toISOString(),
  source: 'The Movie Database (TMDB)',
  total: catalog.length,
  movieCount: catalog.filter(x => x.type === 'movie').length,
  tvCount: catalog.filter(x => x.type === 'tv').length,
  movies: catalog
};

const temp = catalogFile + '.tmp';
fs.writeFileSync(temp, JSON.stringify(output));
fs.renameSync(temp, catalogFile);

const movies = catalog.filter(x => x.type === 'movie');
const tv = catalog.filter(x => x.type === 'tv');

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function makeSitemap(name, entries) {
  const files = [];
  const chunks = [];
  for (let i = 0; i < entries.length; i += 40000) {
    chunks.push(entries.slice(i, i + 40000));
  }

  for (let i = 0; i < chunks.length; i++) {
    const filename = `${name}-${String(i + 1).padStart(3, '0')}.xml`;
    const urls = chunks[i].map(item => {
      const route = item.type === 'tv' ? 'tv' : 'movie';
      const loc = `${SITE}/${route}/${item.id}/`;
      const lastmod = item.releaseDate || new Date().toISOString().slice(0, 10);
      const image = item.posterUrl
        ? `<image:image><image:loc>${xmlEscape(item.posterUrl)}</image:loc><image:title>${xmlEscape(item.title)}</image:title></image:image>`
        : '';
      return `<url><loc>${xmlEscape(loc)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority>${image}</url>`;
    }).join('\n');

    fs.writeFileSync(`public/${filename}`,
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls}\n</urlset>\n`
    );
    files.push(filename);
  }
  return files;
}

fs.mkdirSync('public', { recursive: true });

const movieMaps = makeSitemap('sitemap-movies', movies);
const tvMaps = makeSitemap('sitemap-tv', tv);

const staticUrls = [
  `${SITE}/`,
  `${SITE}/discover`,
  `${SITE}/movies`,
  `${SITE}/tv`,
  `${SITE}/categories`,
  `${SITE}/about`,
  `${SITE}/sitemap`
];

fs.writeFileSync('public/sitemap-pages.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
  staticUrls.map(u => `<url><loc>${xmlEscape(u)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`).join('\n') +
  '\n</urlset>\n'
);


// Main sitemap.xml: direct URL list for every catalog item.
const contentUrls = catalog.map(item => {
  const route = item.type === 'tv' ? 'tv' : 'movie';
  const loc = `${SITE}/${route}/${item.id}/`;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(item.releaseDate || '')
    ? item.releaseDate
    : new Date().toISOString().slice(0, 10);

  const image = item.posterUrl
    ? `<image:image><image:loc>${xmlEscape(item.posterUrl)}</image:loc><image:title>${xmlEscape(item.title)}</image:title></image:image>`
    : '';

  return `<url><loc>${xmlEscape(loc)}</loc><lastmod>${date}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority>${image}</url>`;
});

const pageEntries = staticUrls.map(loc =>
  `<url><loc>${xmlEscape(loc)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`
);

const allEntries = [...contentUrls, ...pageEntries];

if (allEntries.length > 50000) {
  throw new Error(`Sitemap limit exceeded: ${allEntries.length} URLs`);
}

const mainSitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
  allEntries.join('\n') +
  '\n</urlset>\n';

fs.writeFileSync('public/sitemap.xml', mainSitemap);

console.log(JSON.stringify({
  total: catalog.length,
  movies: movies.length,
  tv: tv.length,
  mainSitemapUrls: allEntries.length,
  imageEntries: catalog.filter(x => x.posterUrl).length,
  movieSitemaps: movieMaps,
  tvSitemaps: tvMaps,
  sitemap: `${SITE}/sitemap.xml`
}, null, 2));
