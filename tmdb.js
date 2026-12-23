// TMDB : recherche + fiche complète (genres, casting, réalisateurs, keywords, plateformes JustWatch).
import { sujets } from './intel.js';
import { SOURCES_LOCALES, aujourdhui } from './util.js';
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

// Nombre d'épisodes, durées (minutes) et épisodes pas encore diffusés. Numérotés par position : certaines séries ne repartent pas à 1.
function episodes(d, saisons) {
  const auj = aujourdhui(), eps = {}, durees = {}, aVenir = {};
  for (const { season_number: n, episode_count } of saisons) {
    const l = d['season/' + n]?.episodes || [];
    eps[n] = l.length || episode_count;
    if (l.length) durees[n] = l.map(e => e.runtime || null);
    l.forEach((e, k) => { if (!e.air_date || e.air_date > auj) aVenir[`${n}x${k + 1}`] = e.air_date || ''; });
  }
  return { eps, durees, aVenir, dureeEp: d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || null };
}

export async function details(type, tmdbId) {
  // TMDB accepte 20 ajouts par requête : les 17 premières saisons viennent avec la fiche, les autres ensuite.
  const suite = l => l.map(n => 'season/' + n).join(',');
  const d = await get(`/${type}/${tmdbId}`, { append_to_response: 'credits,keywords,watch/providers' + (type === 'tv' ? ',' + suite(Array.from({ length: 17 }, (_, k) => k + 1)) : '') });
  const saisons = type === 'tv' ? d.seasons.filter(s => s.season_number > 0) : [];
  const reste = saisons.map(s => s.season_number).filter(n => n > 17);
  while (reste.length) Object.assign(d, await get(`/tv/${tmdbId}`, { append_to_response: suite(reste.splice(0, 20)) }));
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
    minutes: d.runtime || null, langue: d.original_language || null, // durée d'un film ; celles des épisodes sont dans durees
    sujets: sujets(kws, d.genres.map(g => g.name)),
    providers: (prov.flatrate || []).map(p => p.provider_name),
    providersMaj: Date.now(),
    ...(type === 'tv' ? episodes(d, saisons) : { eps: null }),
  };
}
