// TMDB : recherche + fiche complète (genres, casting, réalisateurs, keywords, plateformes JustWatch).
import { SOURCES_LOCALES } from './util.js';
import { CLIENT_ID } from './sync.js';

export const cfg =() => ({
  key: localStorage.tmdbKey || '', country: localStorage.country || 'FR',
  services: (localStorage.services ?? SOURCES_LOCALES.join(',')).split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
  gid: localStorage.gid || CLIENT_ID,
});

// Types de scénario proposés par défaut, avec le mot-clé TMDB qui les déclenche.
export const SCENARIOS = {
  'boucle temporelle': 'time loop', 'cliffhanger': 'cliffhanger', 'twist final': 'twist ending',
  'récit non linéaire': 'nonlinear timeline', 'huis clos': 'single location',
  'narrateur non fiable': 'unreliable narrator', 'braquage': 'heist', 'voyage dans le temps': 'time travel',
};

const get = async (path, params = {}) => {
  const { key } = cfg();
  if (!key) throw new Error('Clé TMDB manquante (Réglages)');
  const u = new URL('https://api.themoviedb.org/3' + path);
  u.search = new URLSearchParams({ api_key: key, language: 'fr-FR', ...params });
  const r = await fetch(u);
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
};

// Plateformes de streaming du pays, les plus courantes d'abord.
export const providerList = async () => (await get('/watch/providers/movie', { watch_region: cfg().country.toUpperCase() }))
  .results.sort((a, b) => a.display_priority - b.display_priority).slice(0, 40).map(p => p.provider_name);

// Retrouve l'id TMDB d'un titre (même année, à un an près) : sert à compléter les fiches ajoutées sans id.
export async function trouverId(titre, annee, type) {
  const r = (await get(`/search/${type}`, { query: titre, include_adult: 'false' })).results;
  const an = x => +(x.release_date || x.first_air_date || '').slice(0, 4);
  return (annee ? r.find(x => an(x) === annee) || r.find(x => Math.abs(an(x) - annee) <= 1) : r[0])?.id || null;
}

export const search = async q => (await get('/search/multi', { query: q, include_adult: 'false' }))
  .results.filter(r => r.media_type === 'movie' || r.media_type === 'tv');

export async function details(type, tmdbId) {
  const d = await get(`/${type}/${tmdbId}`, { append_to_response: 'credits,keywords,watch/providers' });
  const kws = (d.keywords.keywords || d.keywords.results || []).map(k => k.name.toLowerCase());
  const country = cfg().country.toUpperCase();
  const prov = (d['watch/providers'].results || {})[country] || {};
  return {
    tmdbId, type,
    titre: d.title || d.name,
    annee: +(d.release_date || d.first_air_date || '0').slice(0, 4) || null,
    synopsis: d.overview || '',
    noteTmdb: d.vote_average || null, votesTmdb: d.vote_count || 0,
    affiche: d.poster_path ? 'https://image.tmdb.org/t/p/w185' + d.poster_path : '',
    genres: d.genres.map(g => g.name),
    realisateurs: type === 'movie'
      ? d.credits.crew.filter(c => c.job === 'Director').map(c => c.name)
      : (d.created_by || []).map(c => c.name),
    acteurs: d.credits.cast.slice(0, 10).map(c => c.name),
    // pré-remplit les types de scénario reconnus dans les keywords
    scenarioAuto: Object.keys(SCENARIOS).filter(s => kws.includes(SCENARIOS[s])),
    providers: (prov.flatrate || []).map(p => p.provider_name),
    providersMaj: Date.now(),
    eps: type === 'tv' ? Object.fromEntries(d.seasons.filter(s => s.season_number > 0).map(s => [s.season_number, s.episode_count])) : null,
  };
}
