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
export const CHAMPS_CONFLIT = ['statut', 'note', 'avis'];
export function fusionner(a, b, depuis = 0, conflits) {
  const [vieux, neuf] = (b.updatedAt || 0) > (a.updatedAt || 0) ? [a, b] : [b, a];
  if (neuf.deleted || vieux.deleted) return neuf;
  const out = { ...neuf };
  if ((vieux.vus || []).length || (neuf.vus || []).length) out.vus = [...new Set([...(vieux.vus || []), ...(neuf.vus || [])])];
  if (vieux.vuFois || neuf.vuFois) out.vuFois = Math.max(vieux.vuFois || 0, neuf.vuFois || 0);
  if (vieux.vuLe || neuf.vuLe) out.vuLe = [vieux.vuLe, neuf.vuLe].filter(Boolean).sort().pop();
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
