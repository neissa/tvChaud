// Sauvegarde Google Drive : un fichier tvchaud.json dans l'espace privé de l'app (appDataFolder).
import { allRaw, putMany, merge } from './db.js';
import { jetonValide } from './util.js';

// ID client Google (public, visible dans toute app web). À renseigner UNE fois par le propriétaire de l'app :
// sans lui, l'utilisateur doit saisir le sien dans Réglages > Avancé.
export const CLIENT_ID = '842733523974-kp3g3ni9ueo309hqronmnq3g0ed2ti4k.apps.googleusercontent.com';

let token = null, expire = 0;
export const connecte = () => jetonValide(expire);

// Réglages sauvegardés avec la liste (pas l'ID client Google : il est propre à l'appareil). Le plus récent gagne.
const CLES = ['tmdbKey', 'country', 'services', 'versionDefaut'];
export const reglagesModifies = () => { localStorage.reglagesMaj = Date.now(); };
const lireReglages = () => ({ maj: +localStorage.reglagesMaj || 0, valeurs: Object.fromEntries(CLES.filter(k => localStorage[k]).map(k => [k, localStorage[k]])) });
function fusionnerReglages(distant) {
  const local = lireReglages(), d = distant?.valeurs || {};
  if (distant?.valeurs && distant.maj > local.maj) {
    for (const k of CLES) if (typeof d[k] === 'string') localStorage[k] = d[k];
    localStorage.reglagesMaj = distant.maj;
  } else {
    // Ce qui manque ici est repris du Drive (ex : nouveau téléphone, ou réglages enregistrés avant leur synchro, datés 0).
    for (const k of CLES) if (!localStorage[k] && typeof d[k] === 'string' && d[k]) localStorage[k] = d[k];
  }
  return lireReglages();
}

const gis = () => new Promise((ok, ko) => {
  if (window.google?.accounts) return ok();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = ok;
  s.onerror = () => ko(new Error('Pas de réseau : réessaie quand tu es connecté à Internet.'));
  document.head.append(s);
});

const auth = clientId => new Promise((ok, ko) =>
  google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    callback: r => {
      if (r.error) return ko(new Error('Connexion Google refusée.'));
      token = r.access_token;
      expire = Date.now() + Math.max(0, (r.expires_in || 3600) - 300) * 1000; // 5 min de marge
      ok();
    },
    error_callback: () => ko(new Error('Connexion Google annulée.')),
  }).requestAccessToken());

const api = async (url, opt = {}) => {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token, ...opt.headers } });
  if (r.status === 401) { expire = 0; throw new Error('Connexion Google expirée : appuie à nouveau sur Synchroniser ma liste.'); }
  if (!r.ok) throw new Error('Synchronisation impossible pour le moment (erreur ' + r.status + ').');
  return r;
};

export async function sync(clientId = CLIENT_ID) {
  if (!clientId) throw new Error('Synchronisation Google non configurée.');
  if (!connecte()) { await gis(); await auth(clientId); }
  const q = encodeURIComponent("name='tvchaud.json'");
  const { files } = await (await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`)).json();
  const id = files[0]?.id;
  const brut = id ? await (await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json() : [];
  // ancien format : simple tableau de fiches ; nouveau : { fiches, reglages }
  const remote = Array.isArray(brut) ? brut : brut?.fiches;
  if (!Array.isArray(remote)) throw new Error('La copie trouvée sur Drive est illisible.');
  const conflits = [];
  const merged = merge(await allRaw(), remote, Date.parse(localStorage.lastSync) || 0, conflits);
  if (conflits.length) localStorage.conflits = JSON.stringify([...conflits, ...JSON.parse(localStorage.conflits || '[]')].slice(0, 30));
  await putMany(merged);
  const data = JSON.stringify({ fiches: merged, reglages: fusionnerReglages(brut.reglages) });
  if (id) {
    await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: data });
  } else {
    const b = 'tvc';
    const meta = JSON.stringify({ name: 'tvchaud.json', parents: ['appDataFolder'] });
    await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b },
      body: `--${b}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`,
    });
  }
  localStorage.lastSync = new Date().toISOString();
  return merged.filter(i => !i.deleted).length;
}

// « Envoyer une copie » : feuille de partage Android (WhatsApp, mail, Drive…), sinon téléchargement.
export async function envoyerCopie() {
  const nom = `tvchaud-${new Date().toISOString().slice(0, 10)}.json`;
  const f = new File([JSON.stringify(await allRaw())], nom, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'Ma liste tvChaud' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = nom;
  a.click();
}
