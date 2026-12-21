// Langue de l'interface : français (par défaut) ou anglais.
// Usage dans le code : L('Texte français', 'English text') renvoie la chaîne de la langue courante.

export const LANGS = ['fr', 'en'];
let current = 'fr';

export function getLang() { return current; }
export function setLang(l) {
  current = LANGS.includes(l) ? l : 'fr';
  if (typeof document !== 'undefined') document.documentElement.lang = current;
  return current;
}
export const isEn = () => current === 'en';
/** Choisit la chaîne selon la langue courante. */
export function L(fr, en) { return current === 'en' && en != null ? en : fr; }

/** Langue au démarrage : ?lang=… dans l'adresse, sinon le réglage enregistré, sinon la langue de l'appareil. */
export function detectLang(saved) {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (LANGS.includes(q)) return q;
  } catch { /* pas de location (tests) */ }
  if (LANGS.includes(saved)) return saved;
  try { return /^fr\b/i.test(navigator.language || '') ? 'fr' : 'en'; } catch { return 'fr'; }
}
