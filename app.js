import * as db from './db.js';
import * as tm from './tmdb.js';
import { filtrer } from './filter.js';
import { sync, envoyerCopie, connecte, reglagesModifies } from './sync.js';
import { TRIS, trier, proposer, stats, nouveauxFournisseurs, progression, episodesAVoir, cocher, daterVisio, majEpisodes, majInfos, duree, nomEp, temps, versionNouvel, versionsEp, versionsFilm, versionFrequente, VERSIONS, NOMS_SUJETS, sujets } from './intel.js';
import { appareil, completer, incomplet, SOURCES_LOCALES, estLocale, NOTES, EMOJI, AIDE, aujourdhui, migrerItem, marquerVu, masquer, chercher, normaliser, suggestions, exportLLM } from './util.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const csv = s => s.split(',').map(x => x.trim()).filter(Boolean);
const ST = { avoir: 'À voir', encours: 'En cours', vu: 'Vu' };
const err = e => navigator.onLine ? e.message : 'Hors ligne : utilise l\'ajout manuel ou réessaie avec du réseau';
const msg = t => $('#msg').textContent = t;
let items = [], statut = '';

const load = async () => {
  items = await db.all();
  const mig = items.map(migrerItem); // anciennes notes /10 → 1-4
  const changed = mig.filter((m, k) => m !== items[k]);
  if (changed.length) { await db.putMany(changed); items = mig; }
  fillFilters(); render(); renderEpisodes();
};

function fillFilters() {
  const uniq = k => [...new Set(items.flatMap(i => i[k] || []))].sort();
  const fill = (sel, label, vals) => {
    const cur = $(sel).value;
    $(sel).innerHTML = `<option value="">${label}</option>` + vals.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  };
  fill('#f-genre', 'Tous genres', uniq('genres'));
  fill('#f-scen', 'Tous scénarios', uniq('scenario'));
}

const filters = () => ({
  statut, q: $('#q').value, type: $('#f-type').value, genre: $('#f-genre').value, scen: $('#f-scen').value,
  pers: $('#f-acteur').value, note: +$('#f-note').value, y1: +$('#f-y1').value, y2: +$('#f-y2').value,
  mine: $('#f-mine').checked,
});
const isMine = p => tm.cfg().services.some(s => p.toLowerCase().includes(s));

// Une plateforme que j'ai est apparue pour un titre pas encore vu (visible 30 jours).
const nouveau = i => i.statut !== 'vu' && i.dispoNouveau && Date.now() - i.dispoNouveau.le < 30 * 864e5;

function card(i) {
  const p = progression(i, aujourdhui());
  return `<div class="card" data-id="${esc(i.id)}">${i.affiche ? `<img src="${esc(i.affiche)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
  <div style="flex:1"><h3>${esc(i.titre)}</h3>
  <div class="mut">${esc(i.annee || '')} · ${i.type === 'tv' ? 'Série' : 'Film'} · ${ST[i.statut]}${p.total ? ` · ${p.vus}/${p.total} ép.` : ''}${p.dernier ? ` · dernier vu ${nomEp(p.dernier)}` : ''}</div>
  <div class="mut">${[i.note ? `${EMOJI[i.note]} ${NOTES[i.note]}` : '', i.noteTmdb ? `TMDB ${i.noteTmdb.toFixed(1)}/10` : '', i.vuFois ? `vu ${i.vuFois}× (dernier : ${esc(i.vuLe || '?')})` : ''].filter(Boolean).join(' · ')}</div>
  ${nouveau(i) ? `<div><span class="chip ok">🆕 Maintenant sur ${esc(i.dispoNouveau.noms.join(', '))}</span></div>` : ''}
  <div>${(i.providers || []).map(p => `<span class="chip ${isMine(p) ? 'ok' : ''}">${esc(p)}</span>`).join('')}</div>
  <div>${(i.scenario || []).map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div></div>
  <button class="x" title="Supprimer" aria-label="Supprimer ${esc(i.titre)}">✕</button></div>`;
}

// Suppression en un tap, avec « Annuler » pendant 6 s (l'item est gardé en mémoire).
let undoTimer;
async function supprimer(i) {
  await db.remove(i); await load();
  const t = $('#toast');
  t.innerHTML = `${esc(i.titre)} supprimé <button id="undo">Annuler</button>`;
  t.classList.remove('hide');
  clearTimeout(undoTimer); undoTimer = setTimeout(() => t.classList.add('hide'), 6000);
  $('#undo').onclick = async () => { await db.put(i); t.classList.add('hide'); load(); };
}

// Défilement infini : on affiche 4 hauteurs d'écran de fiches, puis 4 de plus à chaque fois qu'on approche du bas.
const parPage = () => Math.ceil(4 * innerHeight / 100); // shortcut: ~100 px par fiche, suffisant pour dimensionner
let limite = 0, total = 0;
const filtreChange = () => { limite = 0; render(); };
const suite = new IntersectionObserver(([e]) => { if (e.isIntersecting && limite < total) { limite += parPage(); render(); } }, { rootMargin: '600px' });

function render() {
  const list = trier(filtrer(items, filters(), tm.cfg().services), $('#tri').value);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('pri', b.dataset.s === statut));
  // rappel d'accueil : une fois quelques titres ajoutés, tant qu'aucune sauvegarde n'a été faite
  $('#hint').classList.toggle('hide', !(tm.cfg().gid && !localStorage.lastSync && !localStorage.hintOff && items.length >= 3));
  const q = $('#q').value.trim();
  localStorage.tri = $('#tri').value;
  total = list.length; limite = Math.max(limite, parPage());
  $('#list').innerHTML = list.slice(0, limite).map(card).join('') + (total > limite ? '<div id="more" style="height:1px"></div>' : '') || (q
    ? `<p class="mut">Rien pour « ${esc(q)} ». <button id="to-tmdb">Chercher sur TMDB</button></p>`
    : '<p class="mut">Rien ici. Ajoute un titre via l\'onglet Ajouter.</p>');
  suite.disconnect(); if ($('#more')) suite.observe($('#more'));
}

function openItem(i) {
  const d = $('#dlg'), vus = new Set(i.vus || []);
  let maj = i.providersMaj, note = i.note ?? null, tmdbN = i.noteTmdb, tmdbV = i.votesTmdb;
  const tmdbTxt = () => tmdbN ? `Note TMDB : ${tmdbN.toFixed(1)}/10 (${tmdbV} votes)` : 'Note TMDB : inconnue';
  const scens = [...new Set([...Object.keys(tm.SCENARIOS), ...items.flatMap(x => x.scenario || [])])];
  const sujetsInit = i.sujets || sujets([], i.genres), fois = { ...i.foisEp }, versionEp = { ...i.versionEp };
  let versionDer = i.versionDer; // dernière version choisie dans cette fiche
  const choisirVersion = (v, der) => { versionDer = der; if (v) localStorage.derniereVersion = v; };
  const versions = k => versionsEp({ foisEp: fois, versionEp }, k);
  const versionSuivante = () => versionNouvel({ versionDer, version: $('#d-version').value }, versionDefaut());
  const voirEp = k => {
    if (vus.has(k)) return;
    vus.add(k);
    const v = versionSuivante();
    if (v || i.versionEp?.[k]) versionEp[k] = [v];
  };
  const revoirEp = k => { versionEp[k] = [...versions(k), versionSuivante()]; fois[k] = versionEp[k].length; };
  const oublierEp = k => { vus.delete(k); delete fois[k]; delete versionEp[k]; };
  // Film : un choix par visionnage, leur nombre suit « Nombre de fois ».
  const film = i.type !== 'tv', vf = film ? versionsFilm(i) : [];
  if (film && i.statut === 'vu' && !i.versions && !i.version) vf.fill(versionDefaut()); // jamais précisée : préremplie, gardée si j'enregistre
  const nbVf = () => Math.min(50, Math.max(1, Math.floor(+$('#d-fois').value) || 0)); // shortcut: 50 choix affichés au plus, au-delà la version de la fiche vaut
  const dessinerFilm = () => {
    const n = nbVf();
    while (vf.length < n) vf.push(vf.at(-1) || versionDefaut()); // un nouveau visionnage reprend la dernière version
    $('#d-versions').innerHTML = vf.slice(0, n).map((c, x) => `<label>${n > 1 ? `Version du ${x ? x + 1 + 'e' : '1er'} visionnage` : 'Version regardée'}<select data-vf="${x}"><option value="">Non précisée</option>${Object.entries(VERSIONS).map(([v, t]) => `<option value="${v}" ${c === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('');
  };
  const proposerVersion = () => { // premier visionnage : reprend la dernière version choisie, visible et modifiable avant d'enregistrer
    if (i.statut === 'vu' || i.vuFois || vus.size) return;
    if (film) { vf[0] ||= versionDefaut(); dessinerFilm(); }
    else $('#d-version').value ||= versionDefaut();
  };
  let choisi = null; // épisode dont on règle le nombre de visionnages
  const field = (id, label, arr) => `<label>${label}<input id="${id}" value="${esc((arr || []).join(', '))}"></label>`;
  // l'affiche est stockée en petit (w185) ; la fiche la demande en grand, et retombe sur la petite si hors ligne
  const grande = i.affiche ? `<img class="aff" src="${esc(i.affiche.replace('/w185/', '/w500/'))}" onerror="this.onerror=null;this.src='${esc(i.affiche)}'" alt="Affiche de ${esc(i.titre)}">` : '';
  d.innerHTML = `<button type="button" id="d-x" class="xx" aria-label="Fermer">✕</button>${grande}<h2>${esc(i.titre)} <span class="mut">${esc(i.annee || '')}</span></h2>
  <p>${esc(i.synopsis || '')}</p>
  ${field('d-genres', 'Genres (virgules)', i.genres)}${field('d-real', 'Réalisateurs', i.realisateurs)}${field('d-act', 'Acteurs', i.acteurs)}
  <label>Statut<select id="d-st">${Object.entries(ST).map(([v, t]) => `<option value="${v}" ${i.statut === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  <div id="d-eps"></div>
  <label>Ma note</label><div class="notes">${[1, 2, 3, 4].map(n => `<button type="button" data-n="${n}" class="${note === n ? 'on' : ''}">${EMOJI[n]} ${NOTES[n]}</button>`).join('')}</div>
  <p class="mut" id="d-tmdb">${tmdbTxt()}</p>
  <div class="row"><label>Dernier visionnage<input id="d-vule" type="date" value="${esc(i.vuLe || '')}"></label>
  <label>Nombre de fois<input id="d-fois" type="number" min="0" value="${esc(i.vuFois || '')}"></label></div>
  ${film ? '<div id="d-versions"></div>' : `<label>Version regardée<select id="d-version"><option value="">Non précisée</option>${Object.entries(VERSIONS).map(([v, t]) => `<option value="${v}" ${i.version === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`}
  <button type="button" id="d-revu">Revu aujourd'hui (+1)</button>
  <label>Avis<textarea id="d-avis" rows="3">${esc(i.avis)}</textarea></label>
  ${field('d-tags', 'Tags (virgules)', i.tags)}
  <label>Type de scénario</label><div>${scens.map(s => `<label style="display:inline-block;margin-right:8px"><input type="checkbox" class="d-sc" value="${esc(s)}" ${(i.scenario || []).includes(s) ? 'checked' : ''} style="width:auto"> ${esc(s)}</label>`).join('')}</div>
  <label>Sujets (pour les stats)</label><div>${NOMS_SUJETS.map(s => `<label style="display:inline-block;margin-right:8px"><input type="checkbox" class="d-sujet" value="${esc(s)}" ${sujetsInit.includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('')}</div>
  ${field('d-prov', 'Où regarder (virgules)', i.providers)}
  <div class="row">${SOURCES_LOCALES.map(s => `<button type="button" data-src="${s}">${(i.providers || []).some(p => p.toLowerCase() === s.toLowerCase()) ? '✓' : '+'} ${s}</button>`).join('')}</div>
  <p class="mut">Streaming availability data provided by JustWatch.</p>
  ${i.tmdbId ? `<button type="button" id="d-ref">${i.type === 'tv' ? 'Actualiser plateformes et épisodes' : 'Actualiser les plateformes'}</button> <span class="mut">${maj ? 'maj ' + new Date(maj).toLocaleDateString() : ''}</span>` : ''}
  <div class="row" style="margin-top:14px"><button class="pri" id="d-save">Enregistrer</button><button id="d-del">Supprimer</button><button id="d-close">Fermer</button></div>`;

  // Épisodes : redessinés à chaque coche ; au départ, seule la saison du prochain épisode est ouverte.
  const prog = () => progression({ ...i, vus: [...vus], foisEp: fois }, aujourdhui());
  const env = x => x.estime ? '≈ ' : '';
  const dessinerEps = () => {
    const p = prog(), z = $('#d-eps');
    if (!p.total) { z.innerHTML = ''; return; }
    const connues = z.querySelector('details'), ouvertes = connues ? [...z.querySelectorAll('details[open]')].map(x => x.dataset.s) : [(p.prochain || '').split('x')[0]];
    z.innerHTML = `<h2 class="t">Épisodes</h2>
    <p class="mut">${p.dernier ? `Dernier vu : <b>${nomEp(p.dernier)}</b>` : 'Aucun épisode vu'}${p.prochain ? ` · À suivre : <b>${nomEp(p.prochain)}</b>` : ''}<br>
    ${p.vus}/${p.total} vus${p.minutes ? ` · ${env(p)}${duree(p.minutes)} au total` : ''}${p.aVoir ? ` · reste ${p.aVoir} ép.${p.minutesAVoir ? ` (${env(p)}${duree(p.minutesAVoir)})` : ''}` : ''}</p>` +
    p.saisons.map(s => {
      const plein = s.vus && !s.aVoir;
      return `<div class="saison"><button type="button" data-all="${s.n}" class="${plein ? 'on' : ''}" aria-pressed="${!!plein}" aria-label="Saison ${s.n} entièrement vue">${plein ? '✓' : ''}</button>
      <details data-s="${s.n}" ${ouvertes.includes(s.n) ? 'open' : ''}><summary>Saison ${s.n} <span class="mut">${s.vus}/${s.total} vus${s.minutes ? ` · ${env(s)}${duree(s.minutes)}` : ''}</span></summary>
      <div class="eps">${s.episodes.map(e => `<button type="button" data-e="${e.k}" class="${e.vu ? 'on' : ''} ${e.aVenir ? 'futur' : ''}" aria-pressed="${e.vu}" aria-label="Épisode ${e.e}">${e.vu ? '✓ ' : ''}${e.e}${e.fois > 1 ? ` ×${e.fois}` : ''}<small>${e.aVenir ? (e.sortie ? new Date(e.sortie + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : 'à venir') : e.minutes ? env(e) + duree(e.minutes) : ''}${e.vu ? ' ' + [...new Set(versions(e.k).filter(Boolean))].join(' + ') : ''}</small></button>`).join('')}</div>
      ${s.episodes.filter(e => e.k === choisi).map(e => `<div class="pas"><span>${nomEp(e.k)}</span><button type="button" data-pas="-1" aria-label="Un visionnage de moins">−</button><b role="status">vu ${e.fois} fois</b><button type="button" data-pas="1" aria-label="Un visionnage de plus">+</button></div>
        ${versions(e.k).map((c, n, l) => `<label>${l.length > 1 ? `${n ? n + 1 + 'e' : '1er'} visionnage` : `Version de ${nomEp(e.k)}`}<select data-vis="${n}"><option value="">Comme la série</option>${Object.entries(VERSIONS).map(([v, t]) => `<option value="${v}" ${c === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}`).join('')}
      ${s.vus ? `<button type="button" data-resaison="${s.n}">Saison revue (+1)</button>` : ''}</details></div>`;
    }).join('');
    z.querySelectorAll('[data-vis]').forEach(sel => sel.onchange = () => {
      versionEp[choisi] = versions(choisi).map((v, n) => n === +sel.dataset.vis ? sel.value : v);
      choisirVersion(sel.value, sel.value); dessinerEps(); z.querySelector(`[data-vis="${sel.dataset.vis}"]`).focus();
    });
  };
  const sujetsChoisis = () => { // enregistrés seulement si je les ai changés, pour laisser TMDB remplir le reste
    const l = [...d.querySelectorAll('.d-sujet:checked')].map(x => x.value);
    return l.join() === sujetsInit.join() ? {} : { sujets: l };
  };
  const recevoirEps = x => { // épisodes reçus de TMDB pendant que la fiche est ouverte
    const n = majEpisodes({ ...i, vus: [...vus] }, x, aujourdhui());
    if (n.statut !== i.statut && $('#d-st').value === i.statut) $('#d-st').value = n.statut;
    i = { ...n, vus: i.vus };
    dessinerEps();
  };
  dessinerEps();
  if (film) {
    dessinerFilm();
    $('#d-fois').onchange = dessinerFilm;
    $('#d-versions').onchange = e => { vf[e.target.dataset.vf] = e.target.value; if (e.target.value) localStorage.derniereVersion = e.target.value; };
  } else {
    // déjà vue et jamais précisée (null ; '' = « Non précisée » enregistré exprès) : préremplie, gardée si j'enregistre
    if ((i.statut === 'vu' || vus.size) && i.version == null) $('#d-version').value = versionDer || versionDefaut();
    $('#d-version').onchange = e => choisirVersion(e.target.value, '');
  }
  $('#d-st').onchange = e => { if (e.target.value === 'vu') proposerVersion(); };
  const fiche = d.ouverte = {}; // jeton : ignore une réponse arrivée après l'ouverture d'une autre fiche
  if (i.type === 'tv' && i.tmdbId && !i.episodesMaj && tm.cfg().key && navigator.onLine)
    tm.details('tv', i.tmdbId).then(x => { if (d.open && d.ouverte === fiche) recevoirEps(x); }).catch(() => {}); // sans réseau : on garde ce qu'on a
  d.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.n) { // re-cliquer la note choisie l'efface
      note = note === +b.dataset.n ? null : +b.dataset.n;
      d.querySelectorAll('[data-n]').forEach(x => x.classList.toggle('on', +x.dataset.n === note));
    } else if (b.dataset.src) { // ajoute ou retire DVD / NAS dans « Où regarder »
      const cur = csv($('#d-prov').value), s = b.dataset.src, has = cur.some(p => p.toLowerCase() === s.toLowerCase());
      $('#d-prov').value = (has ? cur.filter(p => p.toLowerCase() !== s.toLowerCase()) : [...cur, s]).join(', ');
      b.textContent = `${has ? '+' : '✓'} ${s}`;
    } else if (b.id === 'd-revu') {
      proposerVersion();
      $('#d-vule').value = aujourdhui();
      $('#d-fois').value = (+$('#d-fois').value || 0) + 1;
      if (film) dessinerFilm();
    } else if (b.dataset.e) {
      const k = b.dataset.e;
      voirEp(k); // déjà vu : l'appui ouvre le compteur, « − » décoche
      choisi = k;
      dessinerEps(); d.querySelector(`[data-e="${k}"]`).focus();
    }
    else if (b.dataset.pas) {
      const n = (fois[choisi] || 1) * vus.has(choisi) + +b.dataset.pas;
      if (n < 1) oublierEp(choisi);
      else if (!vus.has(choisi)) voirEp(choisi);
      else if (+b.dataset.pas > 0) revoirEp(choisi);
      else { fois[choisi] = n; versionEp[choisi] = versions(choisi); } // retire le dernier visionnage
      const cible = n < 1 ? `[data-e="${choisi}"]` : `[data-pas="${b.dataset.pas}"]`;
      if (n < 1) choisi = null;
      dessinerEps(); d.querySelector(cible).focus();
    } else if (b.dataset.resaison) {
      prog().saisons.find(x => x.n === b.dataset.resaison).episodes.filter(e => e.vu).forEach(e => revoirEp(e.k));
      dessinerEps(); d.querySelector(`[data-resaison="${b.dataset.resaison}"]`).focus();
    }
    else if (b.dataset.all) {
      const s = prog().saisons.find(x => x.n === b.dataset.all), on = s.aVoir > 0; // coche ce qui est diffusé, sinon décoche tout
      s.episodes.forEach(e => on ? e.aVenir || voirEp(e.k) : oublierEp(e.k));
      choisi = null;
      dessinerEps(); d.querySelector(`[data-all="${s.n}"]`).focus();
    } else if (b.id === 'd-close' || b.id === 'd-x') d.close();
    else if (b.id === 'd-del') { d.close(); supprimer(i); }
    else if (b.id === 'd-ref') {
      try {
        const x = await tm.details(i.type, i.tmdbId);
        $('#d-prov').value = [...x.providers, ...csv($('#d-prov').value).filter(estLocale)].join(', '); // DVD/NAS restent
        maj = x.providersMaj; tmdbN = x.noteTmdb; tmdbV = x.votesTmdb;
        recevoirEps(x);
        $('#d-tmdb').textContent = tmdbTxt();
      } catch (x) { alert(err(x)); }
    } else if (b.id === 'd-save') {
      await db.put(daterVisio(i, marquerVu({
        ...i, ...cocher(i, [...vus], $('#d-st').value), note, noteV: 2, ...(film ? { versions: vf.slice(0, nbVf()), version: vf.slice(0, nbVf()).filter(Boolean).pop() || null } : { version: $('#d-version').value || (vus.size || $('#d-st').value === 'vu' ? '' : null) }),
        foisEp: Object.fromEntries(Object.entries(fois).filter(([k, n]) => n > 1 && vus.has(k))), ...((i.versionEp || Object.keys(versionEp).length) && { versionEp }), ...(versionDer !== undefined && { versionDer }), ...sujetsChoisis(), noteTmdb: tmdbN, votesTmdb: tmdbV,
        vuLe: $('#d-vule').value || null, vuFois: +$('#d-fois').value || 0,
        avis: $('#d-avis').value, tags: csv($('#d-tags').value),
        genres: csv($('#d-genres').value), realisateurs: csv($('#d-real').value), acteurs: csv($('#d-act').value),
        scenario: [...d.querySelectorAll('.d-sc:checked')].map(x => x.value),
        providers: csv($('#d-prov').value), providersMaj: maj,
      }, aujourdhui())));
      d.close(); load();
    }
  };
  d.showModal(); d.scrollTop = 0; // la fiche s'ouvre toujours en haut
}

// Version proposée par défaut : la dernière saisie sur cet appareil, sinon la plus utilisée dans ma liste.
const versionDefaut = () => localStorage.derniereVersion || versionFrequente(items);

// Ajoute depuis TMDB avec le statut choisi ; une série « déjà vue » a tous ses épisodes cochés.
async function addTmdb(type, id, st = 'avoir') {
  const { scenarioAuto, ...x } = await tm.details(type, id);
  const vus = st === 'vu' ? progression(x, aujourdhui()).saisons.flatMap(s => s.episodes).filter(e => !e.aVenir).map(e => e.k) : [];
  await db.put(marquerVu({ ...x, episodesMaj: x.eps ? x.providersMaj : undefined, id: `${type}-${id}`, statut: st, note: null, noteV: 2, avis: '', tags: [], scenario: scenarioAuto, vus, version: (st === 'vu' && versionDefaut()) || null }, aujourdhui()));
  await load();
}

const switchTo = v => {
  for (const s of ['list', 'eps', 'search', 'stats', 'set']) $('#v-' + s).classList.toggle('hide', s !== v);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
};

// --- événements ---
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { switchTo(b.dataset.v); if (b.dataset.v === 'set') openSettings(); if (b.dataset.v === 'stats') renderStats(); });
document.querySelectorAll('#v-list input,#v-list select').forEach(el => el.oninput = filtreChange);
$('#tabs').onclick = e => { if (e.target.dataset.s !== undefined) { statut = e.target.dataset.s; filtreChange(); } };
$('#list').onclick = e => {
  if (e.target.id === 'to-tmdb') { switchTo('search'); $('#s-q').value = $('#q').value; return $('#s-go').click(); }
  const c = e.target.closest('.card');
  if (!c) return;
  const i = items.find(x => x.id === c.dataset.id);
  if (e.target.closest('.x')) supprimer(i); else openItem(i);
};

// pas de "&&" : un onkeydown qui renvoie false annule la saisie
$('#s-q').onkeydown = e => { if (e.key === 'Enter') $('#s-go').click(); };
let found = [];
const dejaLa = x => chercher(items, x.title || x.name, +(x.release_date || x.first_air_date || '').slice(0, 4) || null, `${x.media_type}-${x.id}`);
function renderRes() {
  $('#s-res').innerHTML = found.map(x => {
    const mine = dejaLa(x);
    return `<div class="card" data-t="${esc(x.media_type)}" data-id="${esc(x.id)}">${x.poster_path ? `<img src="https://image.tmdb.org/t/p/w185${esc(x.poster_path)}" alt="">` : '<div class="ph"></div>'}
      <div style="flex:1"><h3>${esc(x.title || x.name)}</h3><div class="mut">${esc((x.release_date || x.first_air_date || '').slice(0, 4))} · ${x.media_type === 'tv' ? 'Série' : 'Film'}${x.vote_average ? ` · TMDB ${x.vote_average.toFixed(1)}/10` : ''}</div>
      <p class="mut">${esc((x.overview || '').slice(0, 120))}</p>
      ${mine ? '<span class="chip ok">Dans ma liste</span>' : '<button data-st="avoir">+ À voir</button> <button data-st="vu">+ Déjà vu</button>'}</div></div>`;
  }).join('') || '<p class="mut">Aucun résultat</p>';
}
$('#s-go').onclick = async () => {
  try { found = await tm.search($('#s-q').value); renderRes(); } catch (e) { $('#s-res').textContent = err(e); }
};
$('#s-res').onclick = async e => {
  const c = e.target.closest('.card'), b = e.target.closest('button[data-st]');
  if (!c) return;
  if (!b) { const i = dejaLa(found.find(x => String(x.id) === c.dataset.id && x.media_type === c.dataset.t)); return i && openItem(i); }
  b.disabled = true;
  try { await addTmdb(c.dataset.t, c.dataset.id, b.dataset.st); renderRes(); } catch (x) { b.disabled = false; alert(err(x)); }
};

// Ajout hors ligne : prompt() = le plus court ; à remplacer par un vrai formulaire si l'usage est fréquent.
$('#manual').onclick = async () => {
  const titre = prompt('Titre ?');
  if (!titre) return;
  const tv = confirm('Série ? OK = série, Annuler = film');
  const annee = +prompt('Année ?') || null;
  const eps = tv ? Object.fromEntries(csv(prompt('Épisodes par saison, ex : 10,8,8') || '').map(Number).filter(n => n > 0).map((n, k) => [k + 1, n])) : null;
  await db.put({ id: 'm-' + Date.now(), type: tv ? 'tv' : 'movie', titre, annee, genres: [], realisateurs: [], acteurs: [], statut: 'avoir', note: null, noteV: 2, avis: '', tags: [], scenario: [], providers: [], vus: [], eps });
  await load(); switchTo('list');
};

// --- réglages / sauvegarde ---
// Abonnements : cases à cocher. Liste = secours + liste TMDB du pays (mise en cache) + plateformes déjà vues dans tes fiches.
const SVC_FALLBACK = [...SOURCES_LOCALES, 'Netflix', 'Amazon Prime Video', 'Disney Plus', 'Canal+', 'Apple TV Plus', 'Max', 'Paramount Plus', 'Crunchyroll', 'Arte'];
function renderSvc() {
  const sel = new Set(tm.cfg().services);
  const stored = (localStorage.services ?? SOURCES_LOCALES.join(',')).split(',').map(s => s.trim()).filter(Boolean);
  const cached = JSON.parse(localStorage.provList || '[]');
  const names = [...new Map([...stored, ...SVC_FALLBACK, ...cached, ...items.flatMap(i => i.providers || [])].map(n => [n.toLowerCase(), n])).values()];
  $('#set-svc').innerHTML = names.map(n => `<label style="display:inline-block;margin:4px 12px 4px 0"><input type="checkbox" value="${esc(n)}" ${sel.has(n.toLowerCase()) ? 'checked' : ''} style="width:auto"> ${esc(n)}</label>`).join('');
}
$('#set-svc').onchange = () => {
  localStorage.services = [...document.querySelectorAll('#set-svc input:checked')].map(x => x.value).join(',');
  modifie(); render();
};
async function openSettings() {
  renderSvc(); renderRevue();
  if (!tm.cfg().key || !navigator.onLine) return;
  try { localStorage.provList = JSON.stringify(await tm.providerList()); renderSvc(); } catch { /* liste de secours */ }
}

// Clé TMDB : affichée masquée (abcd••••••wxyz) ; au focus le champ se vide pour en saisir une autre.
const keyIn = $('#set-key');
const showKey = () => { keyIn.value = masquer(localStorage.tmdbKey || ''); };
keyIn.onfocus = () => { if (keyIn.value === masquer(localStorage.tmdbKey || '')) keyIn.value = ''; };
keyIn.onblur = () => { if (!keyIn.value) showKey(); };
showKey();
const KEYS = { 'set-country': 'country', 'set-gid': 'gid' };
for (const [id, k] of Object.entries(KEYS)) $('#' + id).value = localStorage[k] || '';
$('#set-save').onclick = () => {
  for (const [id, k] of Object.entries(KEYS)) localStorage[k] = $('#' + id).value.trim();
  const v = keyIn.value.trim();
  if (v.startsWith('eyJ')) return msg('Ce long code est le « jeton ». Il faut la « Clé d\'API », plus courte (32 caractères).');
  if (v && v !== masquer(localStorage.tmdbKey || '')) localStorage.tmdbKey = v;
  modifie(); showKey(); msg('Enregistré'); render();
};
const lastSync = () => $('#last').textContent = localStorage.lastSync ? 'Dernière synchronisation : ' + new Date(localStorage.lastSync).toLocaleString() : 'Pas encore synchronisé.';
lastSync();

// Sauvegarde : un appui la première fois ; ensuite automatique 3 s après chaque modification tant que la connexion
// Google est valide (~1 h), sinon un point rouge sur « Réglages » signale qu'un appui suffit.
let dirty = false, syncing = false, timer;
async function sauver() {
  syncing = true; msg('Synchronisation en cours…');
  try { await sync(tm.cfg().gid); dirty = false; await load(); showKey(); renderSvc(); $('#set-country').value = localStorage.country || ''; lastSync(); renderRevue(); enrichirTout().then(actualiserEpisodes); const n = conflitsListe().length; msg('✓ Ta liste est synchronisée.' + (n ? ` ${n} fiche(s) à vérifier ci-dessous.` : '')); }
  catch (e) { msg(err(e)); }
  finally { syncing = false; $('#dot').classList.toggle('hide', !dirty); render(); }
}
function modifie(reglages = true) {
  if (reglages) reglagesModifies();
  if (syncing || !localStorage.lastSync) return; // pas encore connecté à Google, ou c'est la synchro elle-même
  dirty = true; $('#dot').classList.remove('hide');
  clearTimeout(timer);
  timer = setTimeout(() => { if (connecte()) sauver(); }, 3000);
}
db.setOnChange(() => modifie(false));
$('#sync').onclick = sauver;
$('#hint-go').onclick = sauver;
$('#hint-no').onclick = () => { localStorage.hintOff = '1'; render(); };
$('#exp').onclick = () => envoyerCopie().catch(e => msg(e.message));
$('#imp').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  try {
    const j = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(j) || j.some(i => !i || !i.id)) throw new Error('Fichier invalide');
    await db.putMany(db.merge(await db.allRaw(), j));
    await load(); msg('✓ Copie restaurée.'); enrichirTout();
  } catch (x) { msg(x.message); }
  e.target.value = '';
};

// --- LLM : copier-coller et interface window.tvchaud (voir AIDE dans util.js) ---
async function upsert(m) { const n = normaliser(m, items), it = daterVisio(items.find(i => i.id === n.id), n); await db.put(it); items = await db.all(); return it; }
// Complète depuis TMDB les fiches sans données (ex : ajoutées par un LLM avec seulement titre + année). Une seule passe à la fois.
let enCours = null;
function enrichirTout() {
  if (enCours) return enCours;
  const restants = () => items.filter(i => incomplet(i)).length;
  if (!tm.cfg().key) return Promise.resolve({ completes: 0, introuvables: [], restants: restants(), erreur: 'Clé TMDB manquante (Réglages).' });
  if (!navigator.onLine) return Promise.resolve({ completes: 0, introuvables: [], restants: restants(), erreur: 'Hors ligne.' });
  enCours = (async () => {
    let completes = 0, erreur; const introuvables = [];
    for (const i of items.filter(x => incomplet(x))) {
      try {
        const id = i.tmdbId || await tm.trouverId(i.titre, i.annee, i.type);
        if (!id) { await db.put({ ...i, tmdbEssai: Date.now() }); introuvables.push(i.titre); continue; }
        await db.put(completer(i, await tm.details(i.type, id)));
        completes++;
      } catch (e) { erreur = err(e); break; } // clé refusée, quota ou réseau : inutile de continuer
    }
    await load();
    return { completes, introuvables, restants: restants(), ...(erreur && { erreur }) };
  })().finally(() => { enCours = null; });
  return enCours;
}

async function importer(j) {
  const arr = Array.isArray(j) ? j : j?.items;
  if (!Array.isArray(arr)) throw new Error('Tableau JSON attendu');
  let ajoutes = 0; const erreurs = [];
  for (const m of arr) {
    try { await upsert(m); ajoutes++; } catch (e) { erreurs.push(`${m?.titre ?? '?'} : ${e.message}`); }
  }
  await load();
  enrichirTout(); // en arrière-plan ; le LLM peut attendre la fin avec completer()
  return { ajoutes, erreurs };
}
$('#llm-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(exportLLM(items)); msg('Copié : colle-le dans ton LLM.'); } catch { msg('Copie impossible sur ce navigateur.'); }
};
$('#llm-go').onclick = async () => {
  try {
    const txt = $('#llm-in').value.replace(/^\s*```(?:json)?|```\s*$/g, ''); // les LLM entourent souvent le JSON de ```
    const r = await importer(JSON.parse(txt));
    msg(`${r.ajoutes} ajouté(s) ou mis à jour.${r.erreurs.length ? ' Ignorés : ' + r.erreurs.join(' ; ') : ''}`);
    if (!r.erreurs.length) $('#llm-in').value = '';
  } catch (e) { msg('JSON invalide : ' + e.message); }
};
$('#llm-aide').textContent = AIDE;
window.tvchaud = {
  aide: () => AIDE,
  schema: () => ({ statut: ['avoir', 'encours', 'vu'], type: ['movie', 'tv'], note: NOTES, vuLe: 'AAAA-MM-JJ', vuFois: 'entier >= 0' }),
  lister: f => filtrer(items, f || {}, tm.cfg().services),
  ajouter: async m => { const it = await upsert(m); await load(); enrichirTout(); return it; },
  completer: enrichirTout,
  modifier: async (id, champs) => {
    const ex = items.find(i => i.id === id);
    if (!ex) throw new Error('id inconnu : ' + id);
    const it = await upsert({ ...ex, ...champs, id }); await load(); return it;
  },
  supprimer: async id => { const ex = items.find(i => i.id === id); if (!ex) throw new Error('id inconnu : ' + id); await db.remove(ex); await load(); },
  importer,
  suggestions: () => suggestions(items),
};

// --- installation de l'app (PWA) ---
// Chrome/Edge/Android : événement beforeinstallprompt → bouton. iPhone/iPad (Safari) : aucun bouton possible, on explique le geste.
let pret = null;
const dejaInstallee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const sousIos = appareil(navigator.userAgent, navigator.maxTouchPoints) === 'ios';
function majInstall() {
  const installee = dejaInstallee();
  const reporte = Date.now() - (+localStorage.installOff || 0) < 14 * 864e5;
  $('#install').classList.toggle('hide', installee || reporte || !(pret || sousIos));
  $('#install-go').classList.toggle('hide', !pret);
  $('#install-set').classList.toggle('hide', !pret);
  $('#install-txt').textContent = pret ? 'Installe tvChaud sur ton téléphone.' : 'Pour installer tvChaud : appuie sur Partager (le carré avec une flèche), puis « Sur l\'écran d\'accueil ».';
  $('#install-state').textContent = installee ? '✓ tvChaud est installée sur cet appareil.' : pret ? 'Installe tvChaud pour l\'ouvrir comme une vraie application.' : sousIos ? 'Sur iPhone / iPad : appuie sur Partager, puis « Sur l\'écran d\'accueil ».' : 'Si ton navigateur ne propose pas de bouton, suis l\'aide ci-dessous.';
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pret = e; majInstall(); });
window.addEventListener('appinstalled', () => { pret = null; majInstall(); msg('✓ tvChaud est installée.'); });
async function installer() {
  if (!pret) return;
  const e = pret; pret = null; // prompt() ne marche qu'une fois par événement
  e.prompt(); await e.userChoice; majInstall();
}
$('#install-go').onclick = $('#install-set').onclick = installer;
$('#install-no').onclick = () => { localStorage.installOff = Date.now(); majInstall(); };
majInstall();

$('#enrich').onclick = async () => {
  msg('Recherche des infos manquantes…');
  const r = await enrichirTout();
  msg(r.erreur ? r.erreur : `${r.completes} fiche(s) complétée(s)${r.introuvables.length ? ` ; introuvable : ${r.introuvables.join(', ')}` : ''}.`);
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
// --- tri ---
$('#tri').innerHTML = Object.entries(TRIS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
$('#tri').value = TRIS[localStorage.tri] ? localStorage.tri : 'recent';

// --- Que regarder ce soir ? : 3 idées tirées de mes goûts, de ce qui est disponible chez moi et de ce que j'ai commencé ---
function ouvrirSoir() {
  const d = $('#dlg'); let deja = [];
  d.innerHTML = `<button type="button" id="d-x" class="xx" aria-label="Fermer">✕</button><h2>🎲 Ce soir ?</h2>
  <select id="o-type" aria-label="Type"><option value="">Films et séries</option><option value="movie">Un film</option><option value="tv">Une série</option></select>
  <label><input type="checkbox" id="o-mine" checked> Seulement ce que je peux regarder (abonnements, DVD, NAS)</label>
  <div id="o-res"></div>
  <div class="row" style="margin-top:14px"><button class="pri" id="o-more">Autres idées</button><button id="d-close">Fermer</button></div>`;
  const choix = exclure => proposer(items, { services: tm.cfg().services, type: $('#o-type').value, seulementMesServices: $('#o-mine').checked, exclure });
  const go = suite => {
    if (!suite) deja = [];
    let r = choix(deja);
    if (!r.length && deja.length) { deja = []; r = choix(deja); } // tout a été proposé : on repart du début
    deja.push(...r.map(x => x.item.id));
    $('#o-res').innerHTML = r.length
      ? (r[0].relache ? '<p class="mut">Rien de disponible chez toi : voici d\'autres titres de ta liste.</p>' : '') + r.map(x => `<div class="card" data-id="${esc(x.item.id)}">${x.item.affiche ? `<img src="${esc(x.item.affiche)}" alt="">` : '<div class="ph"></div>'}
        <div style="flex:1"><h3>${esc(x.item.titre)}</h3><div class="mut">${esc(x.item.annee || '')} · ${x.item.type === 'tv' ? 'Série' : 'Film'}</div>${x.raisons.map(t => `<div class="mut">• ${esc(t)}</div>`).join('')}</div></div>`).join('')
      : '<p class="mut">Rien à proposer : ajoute des titres « À voir » dans ta liste.</p>';
  };
  $('#o-type').onchange = $('#o-mine').onchange = () => go(false);
  d.onclick = e => {
    if (e.target.closest('#d-x,#d-close')) return d.close();
    if (e.target.id === 'o-more') return go(true);
    const c = e.target.closest('.card'), it = c && items.find(i => i.id === c.dataset.id);
    if (it) { d.close(); openItem(it); }
  };
  go(false);
  d.showModal(); d.scrollTop = 0;
}
$('#soir').onclick = ouvrirSoir;

// --- Épisodes à voir : séries commencées et pas finies ---
function renderEpisodes() {
  const r = episodesAVoir(items, aujourdhui()), env = x => x.estime ? '≈ ' : '';
  $('#episodes').innerHTML = `<h2 class="t">Épisodes à voir</h2>` + (r.episodes
    ? `<p><b>${r.episodes} épisode${r.episodes > 1 ? 's' : ''}</b>${r.minutes ? ` · <b>${env(r)}${duree(r.minutes)}</b>` : ''} <span class="mut">dans ${r.series.length} série${r.series.length > 1 ? 's' : ''} commencée${r.series.length > 1 ? 's' : ''}</span></p>`
    : '<p class="mut">Rien à rattraper. Les séries que tu commences apparaissent ici.</p>')
    + r.series.map(({ item: i, p }) => `<div class="card" data-id="${esc(i.id)}">${i.affiche ? `<img src="${esc(i.affiche)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
      <div style="flex:1;min-width:0"><h3>${esc(i.titre)}</h3>
      <div>${p.aVoir} épisode${p.aVoir > 1 ? 's' : ''}${p.minutesAVoir ? ` · ${env(p)}${duree(p.minutesAVoir)}` : ''}</div>
      <div class="mut">${p.dernier ? `Dernier vu : ${nomEp(p.dernier)}` : 'Pas encore d\'épisode coché'}</div>
      <div class="piste" role="img" aria-label="${p.vus} épisodes vus sur ${p.total}"><div style="width:${Math.round(100 * p.vus / p.total)}%"></div></div>
      <button data-vu="${p.prochain}">✓ J'ai vu ${nomEp(p.prochain)}</button></div></div>`).join('')
    + (r.sansEpisodes.length ? `<p class="mut">Nombre d'épisodes inconnu : ${r.sansEpisodes.map(i => esc(i.titre)).join(', ')}.</p>` : '');
}
$('#episodes').onclick = async e => {
  const c = e.target.closest('.card'), i = c && items.find(x => x.id === c.dataset.id);
  if (!i) return;
  const b = e.target.closest('[data-vu]');
  if (!b) return openItem(i);
  b.disabled = true; // un double appui ne doit pas compter deux fois
  const v = versionNouvel(i, versionDefaut());
  await db.put(marquerVu({ ...i, ...((v || i.versionEp?.[b.dataset.vu]) && { versionEp: { ...i.versionEp, [b.dataset.vu]: [v] } }), ...cocher(i, [...(i.vus || []), b.dataset.vu]), vuLe: aujourdhui() }, aujourdhui()));
  await load();
};

// Durée, langue et sujets (une fois par titre), nouveaux épisodes (une fois par semaine et par série) : 40 titres au plus par lancement.
async function actualiserEpisodes() {
  if (!tm.cfg().key || !navigator.onLine) return;
  const l = items.filter(i => i.tmdbId && (i.langue === undefined || (i.type === 'tv' && (!i.episodesMaj || (i.statut !== 'avoir' && Date.now() - i.episodesMaj > 7 * 864e5)))))
    .sort((a, b) => ['encours', 'vu', 'avoir'].indexOf(a.statut) - ['encours', 'vu', 'avoir'].indexOf(b.statut)).slice(0, 40);
  let n = 0;
  for (const i of l) {
    try {
      const x = await tm.details(i.type, i.tmdbId), frais = (await db.all()).find(y => y.id === i.id); // relu : la fiche a pu changer entre-temps
      // updatedAt inchangé : ces données TMDB ne doivent pas l'emporter sur une vraie modification d'un autre appareil
      if (frais) { await db.putMany([majInfos(frais, x, aujourdhui())]); n++; }
    } catch { break; }
  }
  if (n) await load();
}

// --- Statistiques ---
function renderStats() {
  const s = stats(items), max = rows => Math.max(1, ...rows.map(r => r[1]));
  const barres = rows => rows.length ? rows.map(([nom, n]) => `<div class="ligne"><span>${esc(nom)}</span><div><div class="bar" style="width:${n ? Math.max(3, Math.round(100 * n / max(rows))) : 0}%"></div></div><span>${n}</span></div>`).join('') : '<p class="mut">Pas encore de données.</p>';
  const t = temps(items, aujourdhui(), localStorage.versionDefaut), env = t.estime ? '≈ ' : '';
  const heures = rows => rows.map(([nom, n]) => `<div class="ligne t"><span>${esc(nom)}</span><div><div class="bar" style="width:${Math.max(3, Math.round(100 * n / max(rows)))}%"></div></div><span>${duree(n)}</span></div>`).join('');
  const nomLangue = c => { try { const n = new Intl.DisplayNames('fr', { type: 'language' }).of(c === 'cn' ? 'yue' : c); return n[0].toUpperCase() + n.slice(1); } catch { return c; } }; // TMDB note « cn » le cantonais
  const etudes = [...t.sujets, ...t.langues.map(([c, n]) => [`Langue : ${nomLangue(c).toLowerCase()}`, n])].sort((a, b) => b[1] - a[1]);
  const jours = t.minutes / 1440;
  $('#stats').innerHTML = `<h2 class="t">Mon temps de visionnage</h2>` + (t.minutes
    ? `<p><b style="font-size:calc(24px*var(--z))">${env}${duree(t.minutes)}</b>${jours >= 1 ? ` <span class="mut">soit ${jours.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jours</span>` : ''}</p>`
      + heures([['Films', t.films], ['Séries', t.series], ['Dont revu', t.revu]].filter(r => r[1]))
      + '<h2 class="t">Par version</h2>' + heures(t.versions)
      + '<h2 class="t">Si c\'était des études</h2>' + (etudes.length ? heures(etudes) : '<p class="mut">Pas encore de sujet reconnu.</p>')
      + '<p class="mut">Temps passé devant des titres qui parlent de ce sujet. Un titre à plusieurs sujets compte dans chacun. Une langue compte quand tu regardes en VO, sous-titrée ou non.</p>'
    : '<p class="mut">Marque des titres comme vus pour voir ton temps ici.</p>')
    + (t.sansDuree ? `<p class="mut">${t.sansDuree} titre(s) vu(s) sans durée connue, non compté(s).</p>` : '')
    + `<label>Quand la version n'est pas précisée, compter comme<select id="st-version"><option value="">Non précisée</option>${Object.entries(VERSIONS).map(([v, n]) => `<option value="${v}" ${localStorage.versionDefaut === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`
    + `<h2 class="t">Ma liste (${s.total})</h2>` + barres([['À voir', s.parStatut.avoir], ['En cours', s.parStatut.encours], ['Vus', s.parStatut.vu]])
    + '<h2 class="t">Mes notes</h2>' + (s.noteMoyenne ? `<p class="mut">Moyenne : ${EMOJI[Math.round(s.noteMoyenne)]} ${s.noteMoyenne.toFixed(1)} sur 4</p>` : '')
    + barres([1, 2, 3, 4].map(n => [`${EMOJI[n]} ${NOTES[n]}`, s.parNote[n - 1]]))
    + '<h2 class="t">Vus par année</h2>' + barres(s.parAnnee)
    + '<h2 class="t">Genres les plus vus</h2>' + barres(s.topGenres)
    + '<h2 class="t">Réalisateurs que j\'aime</h2>' + barres(s.topRealisateurs)
    + `<p class="mut" style="margin-top:16px">${s.revisions} revisionnage(s) · ${s.episodesVus} épisode(s) vu(s)</p>`;
}

$('#stats').onchange = e => { if (e.target.id === 'st-version') { localStorage.versionDefaut = e.target.value; modifie(); renderStats(); } };

// --- Affichage : thème et taille du texte (appliqués aussi au démarrage par un petit script dans index.html) ---
$('#set-theme').value = localStorage.theme || 'auto';
$('#set-taille').value = localStorage.taille || '';
function affichage() {
  const r = document.documentElement;
  localStorage.theme = $('#set-theme').value; localStorage.taille = $('#set-taille').value;
  r.dataset.theme = localStorage.theme;
  r.style.setProperty('--z', { g: 1.15, t: 1.3 }[localStorage.taille] || 1);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(r).getPropertyValue('--bg').trim();
}
$('#set-theme').onchange = $('#set-taille').onchange = affichage;
affichage();

// --- À vérifier (modifications croisées entre appareils) et Supprimés récemment ---
const conflitsListe = () => JSON.parse(localStorage.conflits || '[]');
const LIB = { statut: 'le statut', note: 'ma note', avis: 'mon avis' };
const valTxt = (champ, v) => v == null || v === '' ? '(vide)' : champ === 'statut' ? ST[v] || v : champ === 'note' ? `${EMOJI[v]} ${NOTES[v]}` : `« ${String(v).slice(0, 40)} »`;
async function renderRevue() {
  const cs = conflitsListe();
  $('#conflits').classList.toggle('hide', !cs.length);
  $('#conflits-liste').innerHTML = cs.map((c, k) => `<div class="row" style="align-items:center"><span style="flex:3">${esc(c.titre)} : ${LIB[c.champ]} — gardé ${esc(valTxt(c.champ, c.garde))}, autre appareil ${esc(valTxt(c.champ, c.perdu))}</span><button data-c="${k}">Rétablir l'autre</button><button data-ok="${k}">OK</button></div>`).join('');
  const sup = (await db.allRaw()).filter(i => i.deleted && i.titre && Date.now() - (i.supprimeLe || 0) < 30 * 864e5).sort((a, b) => b.supprimeLe - a.supprimeLe);
  $('#corbeille').classList.toggle('hide', !sup.length);
  $('#corbeille-n').textContent = sup.length;
  $('#corbeille-liste').innerHTML = sup.map(i => `<div class="row" style="align-items:center"><span style="flex:3">${esc(i.titre)} <span class="mut">${esc(i.annee || '')}</span></span><button data-r="${esc(i.id)}">Rétablir</button></div>`).join('');
}
$('#conflits-liste').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  const cs = conflitsListe(), k = +(b.dataset.c ?? b.dataset.ok), c = cs[k];
  if (b.dataset.c !== undefined) { const it = items.find(i => i.id === c.id); if (it) await db.put({ ...it, [c.champ]: c.perdu }); }
  cs.splice(k, 1); localStorage.conflits = JSON.stringify(cs);
  await load(); renderRevue();
};
$('#corbeille-liste').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  const { deleted, supprimeLe, ...it } = (await db.allRaw()).find(i => i.id === b.dataset.r);
  await db.put(it); await load(); renderRevue();
};

// --- Nouvelles plateformes : une fois par semaine et par titre « à voir » (8 au plus par lancement) ---
async function verifierPlateformes() {
  if (!tm.cfg().key || !navigator.onLine) return;
  const services = tm.cfg().services, maj = [];
  const a = items.filter(i => i.statut === 'avoir' && i.tmdbId && i.providersMaj && Date.now() - i.providersMaj > 7 * 864e5).slice(0, 8);
  for (const i of a) {
    try {
      const x = await tm.details(i.type, i.tmdbId), noms = nouveauxFournisseurs(i.providers, x.providers, services);
      maj.push({ ...i, providers: [...x.providers, ...(i.providers || []).filter(estLocale)], providersMaj: x.providersMaj, updatedAt: Date.now(), ...(noms.length && { dispoNouveau: { noms, le: Date.now() } }) });
    } catch { break; } // clé refusée, quota ou réseau : on réessaiera au prochain lancement
  }
  if (maj.length) { await db.putMany(maj); await load(); }
}

// --- Version et mises à jour ---
// GitHub Pages date tous les fichiers à l'heure du déploiement : la date de la page chargée = la version qui tourne.
const versionCourante = new Date(document.lastModified);
$('#version').textContent = 'Version du ' + versionCourante.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
async function verifierMaj() {
  if (!navigator.onLine) return null;
  try {
    const r = await fetch('index.html', { method: 'HEAD', cache: 'no-store' });
    const dispo = new Date(r.headers.get('last-modified')) - versionCourante > 1000; // date absente → NaN → false
    $('#maj').classList.toggle('hide', !dispo);
    $('#maj-set').classList.toggle('hide', !dispo);
    return dispo;
  } catch { return null; }
}
// Lien de l'application (sans #, ni paramètres) : partage natif sur téléphone, sinon copie.
const LIEN = location.origin + location.pathname.replace(/index\.html$/, '');
$('#lien').value = LIEN;
$('#lien').onfocus = e => e.target.select();
$('#partager').onclick = async () => {
  const d = { title: 'tvChaud', text: 'tvChaud : ma liste de films et séries à voir, et où les regarder.', url: LIEN };
  if (navigator.share) { try { await navigator.share(d); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(LIEN); $('#partage-etat').textContent = '✓ Lien copié : colle-le dans un message.'; }
  catch { $('#lien').select(); $('#partage-etat').textContent = 'Copie le lien ci-dessus.'; }
};
$('#maj-go').onclick = $('#maj-set').onclick = () => location.reload();
$('#maj-check').onclick = async () => {
  $('#maj-etat').textContent = 'Vérification…';
  const d = await verifierMaj();
  $('#maj-etat').textContent = d === null ? 'Impossible de vérifier (pas de réseau ?).' : d ? 'Une nouvelle version est disponible.' : '✓ Tu as la dernière version.';
};
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verifierMaj(); });
setInterval(verifierMaj, 30 * 60 * 1000);

load().then(enrichirTout).then(verifierPlateformes).then(actualiserEpisodes);
verifierMaj();
