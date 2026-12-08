// Palette et typographies HGWF, identiques à celles du back-office fret.
// L'outil est indépendant techniquement, pas visuellement : un utilisateur doit
// reconnaître la maison en passant de l'un à l'autre.
export const MARINE = '#12395B';
export const CREME = '#FBF4E6';
export const IVOIRE = '#FFFDF8';
export const CIEL = '#4EA8DE';
export const CORAIL = '#FF6F5E';
export const OR = '#FFB23E';
export const ENCRE = '#29638D';
export const ROUGE = '#C24435';
export const VERT = '#2E7D5B';

export const SANS = "'Space Grotesk', system-ui, sans-serif";
export const MONO = "'Space Mono', monospace";

/** Centimes vers euros affichables. Jamais l'inverse sans arrondi explicite. */
export function euros(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  return (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

/** Euros saisis au clavier vers centimes entiers. Accepte « 89 », « 89,50 », « 89.50 ». */
export function versCentimes(saisie: string): number | null {
  const nettoye = saisie.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(nettoye)) return null;
  return Math.round(parseFloat(nettoye) * 100);
}

/** « 17 déc. » — pour les portes, les frises et les listes. Lu en UTC : jamais décalé d'un jour. */
export function dateCourte(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** « 17 décembre 2026 ». */
export function dateMoyenne(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** « samedi 5 décembre 2026 ». */
export function dateLongue(iso: string): string {
  const texte = new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** « aujourd'hui », « demain », « dans 12 jours », « il y a 3 jours ». */
export function delaiRelatif(jours: number): string {
  if (jours === 0) return 'aujourd’hui';
  if (jours === 1) return 'demain';
  if (jours === -1) return 'hier';
  return jours > 0 ? `dans ${jours} jours` : `il y a ${-jours} jours`;
}

/** Pluriel simple : « 1 box libre », « 3 box libres ». */
export function pluriel(n: number, singulier: string, pluriel?: string): string {
  return `${n} ${n > 1 ? (pluriel ?? `${singulier}s`) : singulier}`;
}

export function dateFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Deux initiales pour un avatar : « Jean Dupont » → « JD ». */
export function initiales(nom: string): string {
  const mots = nom.replace(/[^\p{L}\s-]/gu, ' ').split(/[\s-]+/).filter(Boolean);
  return ((mots[0]?.[0] ?? '') + (mots[1]?.[0] ?? '')).toUpperCase() || '?';
}
