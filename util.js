// Fonctions pures (sans DOM) : notes, dates de visionnage, masquage de clé, import LLM.
import { majInfos, VERSIONS } from './intel.js';
export const NOTES = { 1: "J'aime pas", 2: "J'aime", 3: "J'adore", 4: 'The best' };
export const EMOJI = { 1: '👎', 2: '🙂', 3: '😍', 4: '🏆' };
const STATUTS = ['avoir', 'encours', 'vu'];
// Sources hors streaming : cochées par défaut dans « Mes abonnements », jamais écrasées par TMDB.
export const SOURCES_LOCALES = ['DVD', 'NAS'];
export const estLocale = p => SOURCES_LOCALES.some(s => s.toLowerCase() === String(p).trim().toLowerCase());

// Le jeton Google reste valable ~1 h ; tant qu'il l'est, on sauvegarde sans rouvrir la fenêtre Google.
export const jetonValide = (expire, maintenant = Date.now()) => expire > maintenant;

// Type d'appareil pour les consignes d'installation. Un iPad récent se déclare « Macintosh » mais est tactile.
export const appareil = (ua, pointsTactiles = 0) =>
  /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && pointsTactiles > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'autre';
export const aujourdhui =() => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, heure locale

// Ancienne note /10 → 1-4. `noteV: 2` marque une note déjà dans la nouvelle échelle.
const conv = n => n < 4 ? 1 : n < 7 ? 2 : n < 9 ? 3 : 4;
export const migrerItem = i => i.noteV === 2 || i.note == null ? i : { ...i, note: conv(i.note), noteV: 2 };

// Passer en « vu » sans date → aujourd'hui, 1 visionnage.
export const marquerVu = (i, today) =>
  i.statut !== 'vu' ? i : { ...i, vuLe: i.vuLe || today, vuFois: Math.max(1, i.vuFois || 0) };

export const masquer = k => !k ? '' : k.length <= 8 ? '•'.repeat(k.length) : k.slice(0, 4) + '••••••' + k.slice(-4);

const clean = s => String(s).trim().toLowerCase();
// Même film = même id, ou même titre et même année (une année manquante ne bloque pas).
export const chercher = (existants, titre, annee, id) =>
  existants.find(e => id && e.id === id) ||
  existants.find(e => clean(e.titre) === clean(titre) && (!e.annee || !annee || e.annee === annee));

const arr = (v, nom) => {
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) throw new Error(nom + ' : tableau de textes attendu');
  return v;
};

// Item minimal (venant d'un LLM) → item complet. Lève une erreur si une valeur est invalide.
export function normaliser(m, existants = [], today = aujourdhui()) {
  if (!m || typeof m !== 'object') throw new Error('objet attendu');
  const titre = String(m.titre || '').trim();
  if (!titre) throw new Error('titre manquant');
  const type = m.type === 'tv' ? 'tv' : 'movie';
  const annee = +m.annee || null;
  const id = m.tmdbId ? `${type}-${+m.tmdbId}` : m.id;
  const ex = chercher(existants, titre, annee, id);
  const base = ex || {
    id: id || `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, type, titre, annee,
    tmdbId: m.tmdbId ? +m.tmdbId : undefined, genres: [], realisateurs: [], acteurs: [], statut: 'avoir',
    note: null, avis: '', tags: [], scenario: [], providers: [], vus: [], eps: null,
  };
  const out = { ...base, noteV: 2 };
  if (annee && !out.annee) out.annee = annee;
  if (m.statut !== undefined) {
    if (!STATUTS.includes(m.statut)) throw new Error('statut : avoir, encours ou vu');
    out.statut = m.statut;
  }
  if (m.note !== undefined && m.note !== null) {
    if (![1, 2, 3, 4].includes(m.note)) throw new Error('note : 1, 2, 3 ou 4');
    out.note = m.note;
  }
  if (m.vuLe !== undefined && m.vuLe !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.vuLe)) throw new Error('vuLe : format AAAA-MM-JJ');
    out.vuLe = m.vuLe;
  }
  if (m.vuFois !== undefined && m.vuFois !== null) {
    if (!Number.isInteger(m.vuFois) || m.vuFois < 0) throw new Error('vuFois : entier >= 0');
    out.vuFois = m.vuFois;
  }
  if (m.version) {
    if (!VERSIONS[m.version]) throw new Error('version : VF, VOSTFR ou VO');
    out.version = m.version;
    if (out.versions) out.versions = out.versions.map(() => m.version); // vaut pour tous les visionnages
  }
  if (m.avis !== undefined) out.avis = String(m.avis);
  for (const k of ['tags', 'genres', 'providers']) if (m[k] !== undefined) out[k] = arr(m[k], k);
  return marquerVu(out, today);
}

// Complète une fiche avec les données TMDB (x = résultat de tmdb.details) SANS écraser ce que l'utilisateur ou un LLM a saisi.
const vide = v => v == null || v === '' || (Array.isArray(v) && !v.length);
export function completer(i, x) {
  const out = { ...i, tmdbId: i.tmdbId || x.tmdbId };
  for (const k of ['affiche', 'synopsis', 'genres', 'realisateurs', 'acteurs', 'noteTmdb', 'votesTmdb', 'annee']) if (vide(i[k])) out[k] = x[k];
  if (vide(i.scenario)) out.scenario = x.scenarioAuto || [];
  Object.assign(out, majInfos(out, x, aujourdhui()));
  out.providers = [...new Set([...(i.providers || []), ...(x.providers || [])])]; // garde DVD / NAS
  out.providersMaj = x.providersMaj;
  delete out.tmdbEssai;
  return out;
}
// À compléter : aucune donnée TMDB, et pas déjà essayé depuis moins de 7 jours sans succès.
export const incomplet = (i, maintenant = Date.now()) =>
  !i.deleted && !i.affiche && !i.noteTmdb && !(i.tmdbEssai && maintenant - i.tmdbEssai < 7 * 864e5);

const compact = i => Object.fromEntries(Object.entries({
  id: i.id, titre: i.titre, annee: i.annee, type: i.type, statut: i.statut, note: i.note, vuLe: i.vuLe,
  vuFois: i.vuFois, genres: i.genres, realisateurs: i.realisateurs, acteurs: (i.acteurs || []).slice(0, 5), noteTmdb: i.noteTmdb, version: i.version,
}).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));

// Pour recommander : ce que j'ai aimé, moyen, pas aimé, ce qui est déjà dans la liste.
export const suggestions = items => ({
  consigne: "Propose des titres ABSENTS de 'dejaDansLaListe', proches de ce qui est noté 3-4 (genres, réalisateurs, acteurs), loin de ce qui est noté 1. Demande avant d'ajouter.",
  aimes: items.filter(i => i.note >= 3).map(compact),
  moyens: items.filter(i => i.note === 2).map(compact),
  pasAimes: items.filter(i => i.note === 1).map(compact),
  aVoir: items.filter(i => i.statut === 'avoir').map(compact),
  dejaDansLaListe: items.map(i => i.titre),
});

// Texte lu par un LLM : window.tvchaud.aide(), bouton « Copier pour le LLM » et llms.txt (voir README du dépôt).
export const AIDE = `tvChaud : liste personnelle de films et séries. Les données sont dans le navigateur de l'utilisateur.

PARLER À L'APP (console JS de la page) : window.tvchaud
  aide()                  ce texte
  schema()                valeurs autorisées
  lister(filtre?)         items ; filtre : {statut, type, q, genre, note}
  ajouter(item)           ajoute ou met à jour (même titre + année = même film) ; renvoie l'item
  modifier(id, champs)    met à jour des champs d'un item
  supprimer(id)           supprime un item
  importer(json)          tableau d'items (ou {items:[…]}) ; renvoie {ajoutes, erreurs}
  completer()             va chercher sur TMDB les infos manquantes des fiches ; renvoie {completes, introuvables, restants}
  suggestions()           mes notes, dates et genres : la base pour recommander

ITEM (titre et type suffisent pour ajouter) :
  titre: texte, type: "movie" | "tv", annee: 2010
  statut: "avoir" | "encours" | "vu"
  note: 1 = j'aime pas, 2 = j'aime, 3 = j'adore, 4 = the best   (MA note, pas celle de TMDB)
  vuLe: "AAAA-MM-JJ" (dernier visionnage), vuFois: nombre de visionnages
  version: "VF" | "VOSTFR" | "VO" (version regardée, optionnel)
  avis: texte, tags: [texte], genres: [texte], tmdbId: nombre (optionnel)
  providers: où le regarder, ex ["Netflix"], ["DVD"] ou ["NAS"] (DVD et NAS = sources locales de l'utilisateur)
  noteTmdb: note des autres sur 10, lecture seule
Statut "vu" sans date : vuLe = aujourd'hui et vuFois = 1.
COMPLÉTER : l'app récupère seule depuis TMDB l'affiche, le synopsis, les genres, réalisateurs, acteurs, la note TMDB et les plateformes
  (titre + année suffisent ; ajoute tmdbId si tu le connais, c'est plus fiable). Ça ne remplace jamais ce que tu as saisi.
  Après un ajout en masse, appelle await completer() : renvoie {completes, introuvables:[titres], restants}. Nécessite la clé TMDB de l'utilisateur.

REMPLIR : « j'ai vu Inception en mai, j'adore » →
  ajouter({titre:"Inception", type:"movie", annee:2010, statut:"vu", note:3, vuLe:"2026-05-01", vuFois:1})
SUGGÉRER : appelle suggestions(), propose des titres absents de la liste, demande avant d'ajouter.
SANS ACCÈS À LA PAGE : renvoie à l'utilisateur un tableau JSON d'items à coller dans Réglages > Coller du JSON.`;

export const exportLLM = items =>
  `${AIDE}\n\nLISTE ACTUELLE (${items.length}) :\n${JSON.stringify(items.map(compact))}`;
