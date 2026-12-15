// Sync Google Drive : un fichier tvchaud.json dans l'espace privé de l'app (appDataFolder).
// shortcut: reconnexion Google à chaque sync (token non conservé), à améliorer si c'est pénible.
import { allRaw, putMany, merge } from './db.js';

const gis = () => new Promise((ok, ko) => {
  if (window.google?.accounts) return ok();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = ok;
  s.onerror = () => ko(new Error('Google injoignable (hors ligne ?)'));
  document.head.append(s);
});

const auth = clientId => new Promise((ok, ko) =>
  google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    callback: r => r.error ? ko(new Error(r.error)) : ok(r.access_token),
    error_callback: e => ko(new Error(e.type)),
  }).requestAccessToken());

const api = async (t, url, opt = {}) => {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + t, ...opt.headers } });
  if (!r.ok) throw new Error('Drive ' + r.status);
  return r;
};

export async function sync(clientId) {
  await gis();
  const t = await auth(clientId);
  const q = encodeURIComponent("name='tvchaud.json'");
  const { files } = await (await api(t, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`)).json();
  const id = files[0]?.id;
  const remote = id ? await (await api(t, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json() : [];
  if (!Array.isArray(remote)) throw new Error('Fichier Drive invalide');
  const merged = merge(await allRaw(), remote);
  await putMany(merged);
  const data = JSON.stringify(merged);
  if (id) {
    await api(t, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: data });
  } else {
    const b = 'tvc';
    const meta = JSON.stringify({ name: 'tvchaud.json', parents: ['appDataFolder'] });
    await api(t, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b },
      body: `--${b}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`,
    });
  }
  localStorage.lastSync = new Date().toISOString();
  return merged.filter(i => !i.deleted).length;
}
