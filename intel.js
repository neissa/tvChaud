// Logique « intelligente » pure (sans DOM, testable dans tests.html) :
// tri, proposition du soir, statistiques, fusion fine entre appareils, nouvelles plateformes.

// --- Tri ---
export const TRIS = { recent: 'Récents', titre: 'A → Z', note: 'Mieux notés', annee: 'Année', vu: 'Vus récemment' };
const recent = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);
const CMP = {
  recent,
  titre: (a, b) => a.titre.localeCompare(b.titre, 'fr', { sensitivity: 'base' }),
  note: (a, b) => (b.note || 0) - (a.note || 0) || (b.noteTmdb || 0) - (a.noteTmdb || 0),
  annee: (a, b) => (b.annee || 0) - (a.annee || 0),
  vu: (a, b) => (b.vuLe || '').localeCompare(a.vuLe || ''),
};
export const trier = (list, mode = 'recent') => [...list].sort((a, b) => (CMP[mode] || recent)(a, b) || recent(a, b));

// --- « Que regarder ce soir ? » ---
// Goûts déduits de MES notes : ce que j'adore tire vers le haut, ce que je n'aime pas tire vers le bas.
const POIDS_NOTE = { 1: -1.5, 2: 0.3, 3: 1, 4: 2 };
const POIDS_CHAMP = { realisateurs: 2, genres: 1, acteurs: 0.5 };
export function gouts(items) {
  const g = new Map();
  for (const i of items) {
    const p = POIDS_NOTE[i.note];
    if (!p || i.deleted) continue;
    for (const [k, w] of Object.entries(POIDS_CHAMP)) for (const v of i[k] || []) g.set(k + ':' + v, (g.get(k + ':' + v) || 0) + p * w);
  }
  return g;
}
const affinite = (it, g) => Math.max(-5, Math.min(5, Object.keys(POIDS_CHAMP).reduce((s, k) => s + (it[k] || []).reduce((t, v) => t + (g.get(k + ':' + v) || 0), 0), 0)));

// Pourquoi ce titre : le titre aimé le plus proche (même réalisateur, même acteur, sinon mêmes genres).
function parente(it, items) {
  const aimes = items.filter(x => x.note >= 3 && x.id !== it.id && !x.deleted).sort((a, b) => b.note - a.note);
  const commun = (x, k) => (it[k] || []).find(v => (x[k] || []).includes(v));
  for (const x of aimes) { const r = commun(x, 'realisateurs'); if (r) return `Même réalisateur que « ${x.titre} » que tu as aimé (${r})`; }
  for (const x of aimes) { const a = commun(x, 'acteurs'); if (a) return `Avec ${a}, que tu as vu dans « ${x.titre} »`; }
  let best = null;
  for (const x of aimes) { const c = (it.genres || []).filter(v => (x.genres || []).includes(v)); if (c.length && (!best || c.length > best[1].length)) best = [x, c]; }
  return best ? `Dans le genre de « ${best[0].titre} » (${best[1].join(', ')})` : null;
}

// opts : { services (minuscules), type, seulementMesServices, hasard, n, exclure:[ids] }
// Renvoie [{ item, raisons:[…], relache }] : en cours > disponible chez moi > proche de mes goûts > bien noté par les autres.
// relache = true quand rien ne passait le filtre « mes services » et qu'on a élargi à toute la liste.
export function proposer(items, { services = [], type = '', seulementMesServices = true, hasard = Math.random, n = 3, exclure = [] } = {}) {
  const g = gouts(items);
  const chezMoi = it => (it.providers || []).find(p => services.some(s => p.toLowerCase().includes(s)));
  const base = items.filter(i => !i.deleted && (i.statut === 'avoir' || i.statut === 'encours') && (!type || i.type === type) && !exclure.includes(i.id));
  let pool = seulementMesServices ? base.filter(i => chezMoi(i) || i.statut === 'encours') : base;
  const relache = seulementMesServices && !pool.length && base.length > 0;
  if (relache) pool = base;
  const res = pool.map(it => {
    const dispo = chezMoi(it), af = affinite(it, g), raisons = [];
    let score = hasard() * 0.8;
    if (it.statut === 'encours') { score += 3; raisons.push('Tu l\'as déjà commencé'); }
    if (dispo) { score += 2; raisons.push(/^(dvd|nas)$/i.test(dispo) ? `Sur ton ${dispo}` : `Disponible sur ${dispo}`); }
    if (af > 0) { score += af; const p = parente(it, items); if (p) raisons.push(p); }
    else if (af < 0) score += af;
    if (it.noteTmdb) { score += (it.noteTmdb - 6.5) * 0.5; if (it.noteTmdb >= 7.5) raisons.push(`Bien noté par les autres (${it.noteTmdb.toFixed(1)}/10)`); }
    return { item: it, score, raisons: raisons.length ? raisons : ['À voir dans ta liste'], relache };
  });
  return res.sort((a, b) => b.score - a.score).slice(0, n);
}

// --- Statistiques ---
const top = (map, n = 5) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
const compte = (arr, map) => arr.forEach(v => map.set(v, (map.get(v) || 0) + 1));
export function stats(items) {
  const l = items.filter(i => !i.deleted);
  const vus = l.filter(i => i.statut === 'vu'), notes = l.filter(i => i.note);
  const an = new Map(), gen = new Map(), real = new Map();
  vus.forEach(i => i.vuLe && compte([i.vuLe.slice(0, 4)], an));
  vus.forEach(i => compte(i.genres || [], gen));
  l.filter(i => i.note >= 3).forEach(i => compte(i.realisateurs || [], real));
  return {
    total: l.length,
    parStatut: { avoir: l.filter(i => i.statut === 'avoir').length, encours: l.filter(i => i.statut === 'encours').length, vu: vus.length },
    parNote: [1, 2, 3, 4].map(n => notes.filter(i => i.note === n).length),
    noteMoyenne: notes.length ? notes.reduce((s, i) => s + i.note, 0) / notes.length : null,
    parAnnee: [...an].sort((a, b) => b[0].localeCompare(a[0])),
    topGenres: top(gen), topRealisateurs: top(real),
    revisions: vus.reduce((s, i) => s + Math.max(0, (i.vuFois || 1) - 1), 0),
    episodesVus: l.reduce((s, i) => s + (i.vus || []).length, 0),
  };
}

// --- Fusion fine entre deux versions d'une même fiche ---
// Le plus récent gagne pour chaque champ, SAUF ce qui ne fait que croître : épisodes vus (union), nombre de visionnages
// et date de dernier visionnage (le plus grand). Si les deux versions ont été modifiées depuis la dernière synchro et
// divergent sur statut / note / avis, on le signale dans `conflits` pour que l'utilisateur puisse rétablir l'autre.
// Date une baisse volontaire du nombre ou de la date de visionnage, pour que la fusion ne remette pas l'ancienne valeur.
export const daterVisio = (avant, apres, maintenant = Date.now()) =>
  avant && ((apres.vuFois || 0) < (avant.vuFois || 0) || (apres.vuLe || '') < (avant.vuLe || '')
    || Object.entries(avant.foisEp || {}).some(([k, n]) => (apres.foisEp?.[k] || 1) < n)) ? { ...apres, visioCorrige: maintenant } : apres;

export const CHAMPS_CONFLIT = ['statut', 'note', 'avis'];
export function fusionner(a, b, depuis = 0, conflits) {
  const [vieux, neuf] = (b.updatedAt || 0) > (a.updatedAt || 0) ? [a, b] : [b, a];
  if (neuf.deleted || vieux.deleted) return neuf;
  const out = { ...neuf };
  if ((vieux.vus || []).length || (neuf.vus || []).length) {
    // un épisode décoché après la dernière modification de l'autre version reste décoché
    const retire = (x, autre) => k => (x.decoches?.[k] || 0) > (autre.updatedAt || 0);
    out.vus = [...new Set([...(vieux.vus || []).filter(k => !retire(neuf, vieux)(k)), ...(neuf.vus || []).filter(k => !retire(vieux, neuf)(k))])];
    if (vieux.decoches || neuf.decoches) out.decoches = Object.fromEntries(Object.entries({ ...vieux.decoches, ...neuf.decoches }).filter(([k]) => !out.vus.includes(k)));
  }
  if (!((neuf.visioCorrige || 0) > (vieux.updatedAt || 0))) { // sauf si je les ai baissés exprès depuis l'autre version
    if (vieux.vuFois || neuf.vuFois) out.vuFois = Math.max(vieux.vuFois || 0, neuf.vuFois || 0);
    if (vieux.vuLe || neuf.vuLe) out.vuLe = [vieux.vuLe, neuf.vuLe].filter(Boolean).sort().pop();
    if (vieux.foisEp || neuf.foisEp) {
      const v = vieux.foisEp || {}, n = neuf.foisEp || {};
      out.foisEp = Object.fromEntries(Object.keys({ ...v, ...n }).filter(k => (out.vus || []).includes(k)).map(k => [k, Math.max(v[k] || 1, n[k] || 1)]));
    }
  }
  if (vieux.versions || neuf.versions) {
    const [x, y] = neuf.versions ? [neuf, vieux] : [vieux, neuf], l = versionsFilm(x);
    out.versions = [...l, ...versionsFilm(y).slice(l.length)].slice(0, Math.max(1, out.vuFois || 0));
  }
  // versions par visionnage : la fiche récente gagne, l'ancienne complète les visionnages que la récente ne connaît pas
  if (vieux.versionEp || neuf.versionEp) out.versionEp = Object.fromEntries(Object.keys({ ...vieux.versionEp, ...neuf.versionEp }).map(k => {
    const [x, y] = neuf.versionEp?.[k] ? [neuf, vieux] : [vieux, neuf], l = versionsEp(x, k);
    return [k, [...l, ...versionsEp(y, k).slice(l.length)].slice(0, out.foisEp?.[k] || 1)];
  }));
  if (conflits && (vieux.updatedAt || 0) > depuis && (neuf.updatedAt || 0) > depuis)
    for (const champ of CHAMPS_CONFLIT) if ((vieux[champ] ?? null) !== (neuf[champ] ?? null))
      conflits.push({ id: neuf.id, titre: neuf.titre, champ, garde: neuf[champ] ?? null, perdu: vieux[champ] ?? null, le: Date.now() });
  return out;
}

// --- Plateformes apparues depuis la dernière vérification, et seulement celles que j'ai ---
export const nouveauxFournisseurs = (anciens = [], nouveaux = [], services = []) => {
  const connus = new Set(anciens.map(p => p.toLowerCase()));
  return nouveaux.filter(p => !connus.has(p.toLowerCase()) && services.some(s => p.toLowerCase().includes(s)));
};

// --- Épisodes ---
// eps {saison: nb}, vus ["2x5"], durees {saison: [minutes|null…]}, aVenir {"3x1": "2027-01-10"|""} (pas encore diffusés), dureeEp (durée type)
const cle = k => { const [s, e] = k.split('x').map(Number); return s * 1e5 + e; };
export const nomEp = k => k ? `S${k.split('x')[0]} É${k.split('x')[1]}` : '';
export const duree = m => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`; };
const moyenne = l => { const c = l.filter(Boolean); return c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0; };

// Avancement d'une série. aVoir = diffusés et pas vus ; une durée manquante est estimée (moyenne de la saison, puis de la série).
export function progression(i, auj) {
  const vus = new Set(i.vus || []), serie = moyenne(Object.values(i.durees || {}).flat()) || i.dureeEp || 0;
  const r = { saisons: [], total: 0, vus: 0, aVoir: 0, minutes: 0, minutesAVoir: 0, estime: false, dernier: null, prochain: null };
  const libres = [];
  for (const [n, nb] of Object.entries(i.eps || {})) {
    const d = i.durees?.[n] || [], moy = moyenne(d) || serie;
    const s = { n, total: nb, vus: 0, aVoir: 0, minutes: 0, minutesAVoir: 0, estime: false, episodes: [] };
    for (let e = 1; e <= nb; e++) {
      const k = `${n}x${e}`, sortie = i.aVenir?.[k], vu = vus.has(k);
      const fois = vu ? i.foisEp?.[k] || 1 : 0;
      const ep = { k, e, vu, fois, minutes: d[e - 1] || moy, estime: !d[e - 1], sortie, aVenir: sortie !== undefined && (!sortie || sortie > auj) };
      s.episodes.push(ep);
      s.minutes += ep.minutes; if (ep.estime) s.estime = true;
      if (vu) { s.vus++; if (!r.dernier || cle(k) > cle(r.dernier)) r.dernier = k; }
      else if (!ep.aVenir) { s.aVoir++; s.minutesAVoir += ep.minutes; libres.push(k); }
    }
    r.saisons.push(s);
    for (const c of ['total', 'vus', 'aVoir', 'minutes', 'minutesAVoir']) r[c] += s[c];
    if (s.estime) r.estime = true;
  }
  r.prochain = libres.find(k => r.dernier && cle(k) > cle(r.dernier)) || libres[0] || null;
  return r;
}

// Séries commencées et pas finies, avec ce qu'il reste à voir.
export function episodesAVoir(items, auj) {
  const enCours = items.filter(i => !i.deleted && i.type === 'tv' && (i.statut === 'encours' || (i.statut === 'avoir' && (i.vus || []).length)));
  const series = enCours.map(i => ({ item: i, p: progression(i, auj) }));
  const l = series.filter(s => s.p.aVoir).sort((a, b) => recent(a.item, b.item));
  return {
    series: l, sansEpisodes: series.filter(s => !s.p.total).map(s => s.item),
    episodes: l.reduce((t, s) => t + s.p.aVoir, 0), minutes: l.reduce((t, s) => t + s.p.minutesAVoir, 0), estime: l.some(s => s.p.estime),
  };
}

// Change les épisodes vus : le statut suit la progression, et chaque épisode décoché est daté (voir fusionner).
export function cocher(i, vus, statut = i.statut, maintenant = Date.now()) {
  const avant = i.vus || [], decoches = { ...i.decoches };
  avant.filter(k => !vus.includes(k)).forEach(k => { decoches[k] = maintenant; });
  vus.forEach(k => delete decoches[k]);
  const p = progression({ ...i, vus });
  if (vus.length !== avant.length) {
    if (p.total && p.vus === p.total) statut = 'vu';
    else if (vus.length && (statut === 'avoir' || (statut === 'vu' && vus.length < avant.length))) statut = 'encours';
  }
  return { vus: [...vus], decoches, statut };
}

// Applique les épisodes reçus de TMDB (x = tmdb.details). Les épisodes vus ne disparaissent jamais.
// Une série « vue » en entier qui reçoit de nouveaux épisodes diffusés repasse « en cours ».
export function majEpisodes(i, x, auj) {
  if (!x.eps) return i;
  const vus = i.vus || [], eps = { ...x.eps };
  for (const k of vus) { const [s, e] = k.split('x').map(Number); eps[s] = Math.max(eps[s] || 0, e); }
  const out = { ...i, eps, durees: x.durees || {}, aVenir: x.aVenir || {}, dureeEp: x.dureeEp || null, episodesMaj: x.providersMaj };
  const avant = progression(i, '').saisons.flatMap(s => s.episodes);
  if (i.statut === 'vu' && vus.length && avant.length && avant.every(e => e.vu || e.aVenir) && progression(out, auj).aVoir) out.statut = 'encours';
  return out;
}

// --- Temps de visionnage ---
export const VERSIONS = { VF: 'VF', VOSTFR: 'VO sous-titrée', VO: 'VO sans sous-titres' };
// Sujets « étudiés » : mots-clés TMDB (en anglais) et genres (en français).
const SUJETS = {
  'Espace': [/\b(outer space|space|spaceship|spacecraft|astronauts?|nasa|planets?|mars|moon|galaxy|astronomy|cosmos|black hole|solar system)\b/],
  'Nature et animaux': [/\b(nature|wildlife|animals?|ocean|sea|forest|jungle|ecology|environment|environmental|climate change|dinosaurs?|marine biology)\b/],
  'Histoire': [/\b(history|historical|world war (i|ii)|biography|ancient \w+|medieval|middle ages|cold war|\d+(th|st|nd|rd) century)\b/, 'Histoire', 'Guerre'],
  'Sciences et techno': [/\b(science|scientists?|mathematics|mathematician|physics|physicist|artificial intelligence|a\.i\.|robots?|computers?|hacker|engineer|chemistry|genetics|inventor)\b/],
  'Médecine': [/\b(hospital|doctor|medicine|medical|surgeon|surgery|nurse|disease|virus|pandemic|epidemic)\b/],
  'Droit et enquête': [/\b(lawyer|trial|courtroom|law|judge|detective|investigation|forensic|police)\b/, 'Crime'],
  'Politique et économie': [/\b(politics|political|politician|president|government|election|diplomacy|finance|wall street|economics|business)\b/, 'War & Politics'],
  'Psychologie': [/\b(psychology|psychological|psychologist|psychiatrist|psychiatry|mental illness|therapist|therapy|memory)\b/],
  'Art et musique': [/\b(art|artist|painter|painting|museum|music|musician|singer|composer|dance|dancer|ballet)\b/, 'Musique'],
  'Cuisine': [/\b(cooking|cook|chef|restaurant|food|gastronomy|baking)\b/],
  'Sport': [/\b(sports?|football|soccer|basketball|boxing|boxer|tennis|baseball|olympic games|athlete|martial arts)\b/],
};
export const NOMS_SUJETS = Object.keys(SUJETS);
export const sujets = (motsCles = [], genres = []) => NOMS_SUJETS.filter(s =>
  SUJETS[s].some(r => r instanceof RegExp ? motsCles.some(m => r.test(m)) : genres.includes(r)));

// Ajoute durée, langue d'origine, sujets et épisodes reçus de TMDB ; les sujets que j'ai corrigés restent.
export const majInfos = (i, x, auj) => ({ ...majEpisodes(i, x, auj), minutes: x.minutes || i.minutes || null, langue: x.langue || i.langue || null, sujets: i.sujets || x.sujets || null });

// Temps passé sur un titre, visionnages répétés compris. null = vu, mais durée inconnue.
export function tempsVu(i, auj) {
  const n = Math.max(i.vuFois || 0, i.statut === 'vu' ? 1 : 0);
  if (i.type !== 'tv') {
    if (!n) return { minutes: 0, revu: 0 };
    if (!i.minutes) return null;
    const r = { minutes: i.minutes * n, revu: i.minutes * (n - 1) };
    if (i.versions) { r.parVersion = {}; for (const v of versionsFilm(i, n)) r.parVersion[v] = (r.parVersion[v] || 0) + i.minutes; }
    return r;
  }
  const p = progression(i, auj), eps = p.saisons.flatMap(s => s.episodes);
  // série déclarée vue sans épisode coché : tous ceux déjà diffusés comptent
  const vus = p.vus ? eps.filter(e => e.vu) : i.statut === 'vu' ? eps.filter(e => !e.aVenir) : [];
  if (!vus.length) return i.statut === 'vu' ? null : { minutes: 0, revu: 0 };
  if (vus.some(e => !e.minutes)) return null;
  const r = { minutes: 0, revu: 0, estime: vus.some(e => e.estime) };
  for (const e of vus) { const f = Math.max(e.fois || 1, i.statut === 'vu' ? n : 1); r.minutes += e.minutes * f; r.revu += e.minutes * (f - 1);
    if (i.versionEp) for (const x of versionsEp(i, e.k, f)) { const v = x || i.version || ''; (r.parVersion ||= {})[v] = (r.parVersion[v] || 0) + e.minutes; }
  }
  return r;
}

// Version de chaque visionnage d'un épisode ('' = comme la série). Un texte seul = ancien format, valable pour tous.
export const versionsEp = (i, k, n = i.foisEp?.[k] || 1) => {
  const v = i.versionEp?.[k];
  return Array.from({ length: n }, (_, x) => (Array.isArray(v) ? v[x] : v) || '');
};

// Idem pour un film ('' = non précisée) ; sans détail, la version de la fiche vaut pour tous.
export const versionsFilm = (i, n = Math.max(1, i.vuFois || 0)) => Array.from({ length: n }, (_, x) => i.versions?.[x] ?? i.version ?? '');

// Version la plus utilisée, visionnage par visionnage ; un titre d'origine française ne dit rien de l'habitude.
export function versionFrequente(items) {
  const m = new Map();
  for (const i of items) if (!i.deleted && i.langue !== 'fr') {
    const l = i.type === 'tv' ? (i.vus || []).flatMap(k => versionsEp(i, k).map(v => v || i.version)) : i.statut === 'vu' ? versionsFilm(i) : [];
    compte(l.filter(Boolean), m);
  }
  return top(m, 1)[0]?.[0] || '';
}

// Version d'un épisode qu'on vient de voir : la dernière choisie dans la série, sinon celle de la série, sinon la dernière choisie ailleurs. '' = comme la série.
export const versionNouvel = (i, derniere = '') => {
  const v = i.versionDer ?? (i.version ? '' : derniere);
  return v === i.version ? '' : v;
};

// versionDefaut : version supposée quand la fiche ne la précise pas. Un titre à plusieurs sujets compte dans chacun.
export function temps(items, auj, versionDefaut = '') {
  const r = { minutes: 0, films: 0, series: 0, revu: 0, estime: false, sansDuree: 0 }, version = new Map(), langue = new Map(), sujet = new Map();
  const plus = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const i of items) {
    if (i.deleted) continue;
    const t = tempsVu(i, auj);
    if (!t) { r.sansDuree++; continue; }
    if (!t.minutes) continue;
    r.minutes += t.minutes; r.revu += t.revu; r[i.type === 'tv' ? 'series' : 'films'] += t.minutes;
    if (t.estime) r.estime = true;
    for (const [choix, m] of Object.entries(t.parVersion || { [i.version || '']: t.minutes })) {
      const v = choix || versionDefaut;
      plus(version, i.langue === 'fr' ? 'Français d\'origine' : VERSIONS[v] || 'Non précisée', m);
      if (i.langue && i.langue !== 'fr' && (v === 'VO' || v === 'VOSTFR')) plus(langue, i.langue, m);
    }
    for (const s of i.sujets || sujets([], i.genres)) plus(sujet, s, t.minutes);
  }
  return { ...r, versions: top(version, 9), langues: top(langue, 9), sujets: top(sujet, 20) };
}
