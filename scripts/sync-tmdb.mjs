import fs from 'node:fs';
import path from 'node:path';

const key = process.env.TMDB_API_KEY;
if (!key) throw new Error('TMDB_API_KEY secret is missing');

const base = 'https://api.themoviedb.org/3';
const image = 'https://image.tmdb.org/t/p';
const all = new Map();

async function get(endpoint) {
  const url = new URL(base + endpoint);
  url.searchParams.set('api_key', key);
  url.searchParams.set('language', 'en-US');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`TMDB ${response.status}: ${endpoint}`);
  return response.json();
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
    quality: '1080p HD',
    language: item.original_language || '',
    languageCode: item.original_language || '',
    genres: [],
    overview: item.overview || '',
    posterUrl: image + '/w500' + item.poster_path,
    backdropUrl: item.backdrop_path ? image + '/original' + item.backdrop_path : '',
    trailerYoutubeId: '',
    cast: []
  };
}

async function collect(type, endpoint) {
  const first = await get(endpoint + '?page=1');
  const pages = Math.min(Number(first.total_pages || 1), 500);
  for (let page = 1; page <= pages; page++) {
    const data = page === 1 ? first : await get(endpoint + '?page=' + page);
    for (const item of data.results || []) {
      const mapped = mapItem(item, type);
      if (mapped) all.set(`${type}-${mapped.id}`, mapped);
    }
    if (page % 25 === 0) console.log(`${type}: ${page}/${pages}`);
  }
}

await collect('movie', '/trending/movie/week');
await collect('tv', '/trending/tv/week');
await collect('movie', '/movie/popular');
await collect('tv', '/tv/popular');

const catalog = [...all.values()];
if (!catalog.length) throw new Error('TMDB returned an empty catalog');

fs.mkdirSync('public/data', { recursive: true });
fs.writeFileSync('public/data/catalog.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  source: 'The Movie Database (TMDB)',
  total: catalog.length,
  movies: catalog
}));

const urls = [
  `${process.env.SITE_URL}/`,
  `${process.env.SITE_URL}/discover`,
  `${process.env.SITE_URL}/categories`,
  `${process.env.SITE_URL}/sitemap`
];
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
urls.map(u => `<url><loc>${u}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`).join('\n') +
`\n</urlset>\n`;
fs.writeFileSync('public/sitemap.xml', xml);
console.log(`Catalog generated: ${catalog.length} real TMDB records`);
