import * as db from './db.js';
import * as tm from './tmdb.js';
import { filtrer } from './filter.js';
import { sync } from './sync.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const csv = s => s.split(',').map(x => x.trim()).filter(Boolean);
const ST = { avoir: 'À voir', encours: 'En cours', vu: 'Vu' };
const err = e => navigator.onLine ? e.message : 'Hors ligne : utilise l\'ajout manuel ou réessaie avec du réseau';
const msg = t => $('#msg').textContent = t;
let items = [], statut = '';

const load = async () => { items = await db.all(); fillFilters(); render(); };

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

function card(i) {
  const seen = (i.vus || []).length, tot = Object.values(i.eps || {}).reduce((a, b) => a + b, 0);
  return `<div class="card" data-id="${esc(i.id)}">${i.affiche ? `<img src="${esc(i.affiche)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
  <div><h3>${esc(i.titre)}</h3>
  <div class="mut">${esc(i.annee || '')} · ${i.type === 'tv' ? 'Série' : 'Film'} · ${ST[i.statut]}${i.note != null ? ' · ★' + esc(i.note) : ''}${tot ? ` · ${seen}/${tot} ép.` : ''}</div>
  <div>${(i.providers || []).map(p => `<span class="chip ${isMine(p) ? 'ok' : ''}">${esc(p)}</span>`).join('')}</div>
  <div>${(i.scenario || []).map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div></div></div>`;
}

function render() {
  const list = filtrer(items, filters(), tm.cfg().services).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('pri', b.dataset.s === statut));
  $('#list').innerHTML = list.map(card).join('') || '<p class="mut">Rien ici. Ajoute un titre via l\'onglet Ajouter.</p>';
}

function openItem(i) {
  const d = $('#dlg'), vus = new Set(i.vus || []);
  let maj = i.providersMaj;
  const scens = [...new Set([...Object.keys(tm.SCENARIOS), ...items.flatMap(x => x.scenario || [])])];
  const tot = Object.values(i.eps || {}).reduce((a, b) => a + b, 0);
  const field = (id, label, arr) => `<label>${label}<input id="${id}" value="${esc((arr || []).join(', '))}"></label>`;
  d.innerHTML = `<h2>${esc(i.titre)} <span class="mut">${esc(i.annee || '')}</span></h2>
  <p>${esc(i.synopsis || '')}</p>
  ${field('d-genres', 'Genres (virgules)', i.genres)}${field('d-real', 'Réalisateurs', i.realisateurs)}${field('d-act', 'Acteurs', i.acteurs)}
  <label>Statut<select id="d-st">${Object.entries(ST).map(([v, t]) => `<option value="${v}" ${i.statut === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  <label>Note /10<input id="d-note" type="number" min="0" max="10" step="0.5" value="${esc(i.note ?? '')}"></label>
  <label>Avis<textarea id="d-avis" rows="3">${esc(i.avis)}</textarea></label>
  ${field('d-tags', 'Tags (virgules)', i.tags)}
  <label>Type de scénario</label><div>${scens.map(s => `<label style="display:inline-block;margin-right:8px"><input type="checkbox" class="d-sc" value="${esc(s)}" ${(i.scenario || []).includes(s) ? 'checked' : ''} style="width:auto"> ${esc(s)}</label>`).join('')}</div>
  ${field('d-prov', 'Où regarder (virgules)', i.providers)}
  <p class="mut">Streaming availability data provided by JustWatch.</p>
  ${i.tmdbId ? `<button type="button" id="d-ref">Actualiser les plateformes</button> <span class="mut">${maj ? 'maj ' + new Date(maj).toLocaleDateString() : ''}</span>` : ''}
  ${Object.entries(i.eps || {}).map(([n, c]) => `<label>Saison ${n} <button type="button" data-all="${n}">tout</button></label><div class="eps">${Array.from({ length: c }, (_, k) => `<button type="button" data-e="${n}x${k + 1}" class="${vus.has(`${n}x${k + 1}`) ? 'on' : ''}">${k + 1}</button>`).join('')}</div>`).join('')}
  <div class="row" style="margin-top:14px"><button class="pri" id="d-save">Enregistrer</button><button id="d-del">Supprimer</button><button id="d-close">Fermer</button></div>`;

  const mark = (k, on) => { on ? vus.add(k) : vus.delete(k); d.querySelector(`[data-e="${k}"]`).classList.toggle('on', on); };
  d.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.e) mark(b.dataset.e, !vus.has(b.dataset.e));
    else if (b.dataset.all) {
      const ks = [...d.querySelectorAll(`[data-e^="${b.dataset.all}x"]`)].map(x => x.dataset.e);
      const on = !ks.every(k => vus.has(k));
      ks.forEach(k => mark(k, on));
    } else if (b.id === 'd-close') d.close();
    else if (b.id === 'd-del' && confirm('Supprimer ?')) { await db.remove(i); d.close(); load(); }
    else if (b.id === 'd-ref') {
      try {
        const x = await tm.details(i.type, i.tmdbId);
        $('#d-prov').value = x.providers.join(', ');
        maj = x.providersMaj;
      } catch (x) { alert(err(x)); }
    } else if (b.id === 'd-save') {
      let st = $('#d-st').value;
      if (vus.size !== (i.vus || []).length) { // la progression change le statut, sauf si tu le fixes à la main
        if (tot && vus.size === tot) st = 'vu';
        else if (vus.size && st === 'avoir') st = 'encours';
      }
      const n = $('#d-note').value;
      await db.put({
        ...i, statut: st, note: n === '' ? null : +n, avis: $('#d-avis').value, tags: csv($('#d-tags').value),
        genres: csv($('#d-genres').value), realisateurs: csv($('#d-real').value), acteurs: csv($('#d-act').value),
        scenario: [...d.querySelectorAll('.d-sc:checked')].map(x => x.value),
        providers: csv($('#d-prov').value), providersMaj: maj, vus: [...vus],
      });
      d.close(); load();
    }
  };
  d.showModal();
}

async function addTmdb(type, id) {
  const key = `${type}-${id}`, ex = items.find(i => i.id === key);
  if (ex) return openItem(ex);
  const { scenarioAuto, ...x } = await tm.details(type, id);
  await db.put({ ...x, id: key, statut: 'avoir', note: null, avis: '', tags: [], scenario: scenarioAuto, vus: [] });
  await load(); switchTo('list');
}

const switchTo = v => {
  for (const s of ['list', 'search', 'set']) $('#v-' + s).classList.toggle('hide', s !== v);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
};

// --- événements ---
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { switchTo(b.dataset.v); if (b.dataset.v === 'set') openSettings(); });
document.querySelectorAll('#v-list input,#v-list select').forEach(el => el.oninput = render);
$('#tabs').onclick = e => { if (e.target.dataset.s !== undefined) { statut = e.target.dataset.s; render(); } };
$('#list').onclick = e => { const c = e.target.closest('.card'); if (c) openItem(items.find(i => i.id === c.dataset.id)); };

// pas de "&&" : un onkeydown qui renvoie false annule la saisie
$('#s-q').onkeydown = e => { if (e.key === 'Enter') $('#s-go').click(); };
$('#s-go').onclick = async () => {
  try {
    const r = await tm.search($('#s-q').value);
    $('#s-res').innerHTML = r.map(x => `<div class="card" data-t="${esc(x.media_type)}" data-id="${esc(x.id)}">${x.poster_path ? `<img src="https://image.tmdb.org/t/p/w185${esc(x.poster_path)}" alt="">` : '<div class="ph"></div>'}
      <div><h3>${esc(x.title || x.name)}</h3><div class="mut">${esc((x.release_date || x.first_air_date || '').slice(0, 4))} · ${x.media_type === 'tv' ? 'Série' : 'Film'}</div>
      <p class="mut">${esc((x.overview || '').slice(0, 120))}</p></div></div>`).join('') || '<p class="mut">Aucun résultat</p>';
  } catch (e) { $('#s-res').textContent = err(e); }
};
$('#s-res').onclick = async e => {
  const c = e.target.closest('.card');
  if (c) try { await addTmdb(c.dataset.t, c.dataset.id); } catch (x) { alert(err(x)); }
};

// Ajout hors ligne : prompt() = le plus court ; à remplacer par un vrai formulaire si l'usage est fréquent.
$('#manual').onclick = async () => {
  const titre = prompt('Titre ?');
  if (!titre) return;
  const tv = confirm('Série ? OK = série, Annuler = film');
  const annee = +prompt('Année ?') || null;
  const eps = tv ? Object.fromEntries(csv(prompt('Épisodes par saison, ex : 10,8,8') || '').map(Number).filter(n => n > 0).map((n, k) => [k + 1, n])) : null;
  await db.put({ id: 'm-' + Date.now(), type: tv ? 'tv' : 'movie', titre, annee, genres: [], realisateurs: [], acteurs: [], statut: 'avoir', note: null, avis: '', tags: [], scenario: [], providers: [], vus: [], eps });
  await load(); switchTo('list');
};

// --- réglages / sauvegarde ---
// Abonnements : cases à cocher. Liste = secours + liste TMDB du pays (mise en cache) + plateformes déjà vues dans tes fiches.
const SVC_FALLBACK = ['Netflix', 'Amazon Prime Video', 'Disney Plus', 'Canal+', 'Apple TV Plus', 'Max', 'Paramount Plus', 'Crunchyroll', 'Arte'];
function renderSvc() {
  const sel = new Set(tm.cfg().services);
  const stored = (localStorage.services || '').split(',').map(s => s.trim()).filter(Boolean);
  const cached = JSON.parse(localStorage.provList || '[]');
  const names = [...new Map([...stored, ...SVC_FALLBACK, ...cached, ...items.flatMap(i => i.providers || [])].map(n => [n.toLowerCase(), n])).values()];
  $('#set-svc').innerHTML = names.map(n => `<label style="display:inline-block;margin:4px 12px 4px 0"><input type="checkbox" value="${esc(n)}" ${sel.has(n.toLowerCase()) ? 'checked' : ''} style="width:auto"> ${esc(n)}</label>`).join('');
}
$('#set-svc').onchange = () => {
  localStorage.services = [...document.querySelectorAll('#set-svc input:checked')].map(x => x.value).join(',');
  render();
};
async function openSettings() {
  renderSvc();
  if (!tm.cfg().key || !navigator.onLine) return;
  try { localStorage.provList = JSON.stringify(await tm.providerList()); renderSvc(); } catch { /* liste de secours */ }
}

const KEYS = { 'set-key': 'tmdbKey', 'set-country': 'country', 'set-gid': 'gid' };
for (const [id, k] of Object.entries(KEYS)) $('#' + id).value = localStorage[k] || '';
$('#set-save').onclick = () => { for (const [id, k] of Object.entries(KEYS)) localStorage[k] = $('#' + id).value.trim(); msg('Enregistré'); render(); };
$('#sync').onclick = async () => {
  try {
    if (!tm.cfg().gid) throw new Error('Client ID Google manquant');
    msg('Synchronisation…');
    const n = await sync(tm.cfg().gid);
    await load(); msg(`Sync OK (${n} éléments)`);
  } catch (e) { msg(err(e)); }
};
$('#exp').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await db.allRaw())], { type: 'application/json' }));
  a.download = `tvchaud-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$('#imp').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  try {
    const j = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(j) || j.some(i => !i || !i.id)) throw new Error('Fichier invalide');
    await db.putMany(db.merge(await db.allRaw(), j));
    await load(); msg('Import OK');
  } catch (x) { msg(x.message); }
  e.target.value = '';
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
load();
