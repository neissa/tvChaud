// Filtrage pur (sans DOM) : testable dans tests.html.
const has = (arr, s) => arr.some(x => x.toLowerCase().includes(s));

export const filtrer = (items, f, services = []) => items.filter(i =>
  (!f.statut || i.statut === f.statut) &&
  (!f.type || i.type === f.type) &&
  (!f.genre || (i.genres || []).includes(f.genre)) &&
  (!f.scen || (i.scenario || []).includes(f.scen)) &&
  (!f.q || i.titre.toLowerCase().includes(f.q.toLowerCase())) &&
  (!f.pers || has([...(i.acteurs || []), ...(i.realisateurs || [])], f.pers.toLowerCase())) &&
  (!f.note || (i.note || 0) >= f.note) &&
  (!f.y1 || i.annee >= f.y1) && (!f.y2 || i.annee <= f.y2) &&
  (!f.mine || (i.providers || []).some(p => services.some(s => p.toLowerCase().includes(s)))));
