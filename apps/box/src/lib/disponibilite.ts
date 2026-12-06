/**
 * Disponibilité des box à une date donnée, déduite des contrats.
 *
 * Le statut enregistré sur un box (« occupé », « disponible ») ne suffit pas :
 * il dit ce qui était vrai au moment du dernier clic. Un contrat qui commence
 * dans quinze jours ne rend pas le box occupé aujourd'hui, et une sortie
 * annoncée pour le mois prochain ne le libère pas ce matin. La disponibilité se
 * calcule donc ici, à partir des dates des contrats, pour n'importe quel jour.
 *
 * Le statut du box ne sert plus qu'à l'état physique : en maintenance ou retiré
 * du parc, il n'est pas louable, quels que soient ses contrats.
 *
 * Même convention que la contrainte d'exclusion de la base : un contrat occupe
 * l'intervalle [début, fin). Le jour de sortie, le box est de nouveau louable.
 * Une fin absente veut dire « sans date de sortie » : occupé indéfiniment.
 *
 * Pur, sans import : ni base, ni horloge, ni alias de chemin. C'est ce qui le
 * rend testable avec `node --test`, sans outillage.
 */

export type EtatBox = 'libre' | 'bientot' | 'reserve' | 'occupe' | 'hors_service';

/** Un box ne compte que par son identifiant et son état physique. */
export type BoxPourCalcul = { id: string; statut: string };

/** `fin` : la sortie effective si elle est connue, sinon la fin prévue. */
export type ContratPourCalcul = { id: string; box_id: string; debut: string; fin: string | null };

/** Sous ce délai, un box occupé « se libère bientôt » : on peut déjà le promettre. */
export const JOURS_BIENTOT = 30;

/** Sous ce délai, un box libre attend un client : il est « réservé ». */
export const JOURS_RESERVE = 30;

export type Disponibilite = {
  etat: EtatBox;
  /** Le contrat qui occupe le box à la date demandée, s'il y en a un. */
  enCours: ContratPourCalcul | null;
  /** Occupé : jour où le box redevient louable, contrats enchaînés compris. `null` = pas de date. */
  libreLe: string | null;
  /** Libre : début du prochain contrat, jour exclu. `null` = libre sans limite. */
  libreJusquAu: string | null;
  /** Prochain contrat qui commence après la date demandée. */
  prochain: ContratPourCalcul | null;
};

/* ── Dates « AAAA-MM-JJ », arithmétique en UTC pour ne jamais glisser d'un jour ── */

function versUtc(iso: string): number {
  const [a, m, j] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(a ?? 1970, (m ?? 1) - 1, j ?? 1);
}

function depuisUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function ajouterJours(iso: string, jours: number): string {
  return depuisUtc(versUtc(iso) + jours * 86_400_000);
}

/** Nombre de jours de `de` à `a` (négatif si `a` précède `de`). */
export function ecartJours(de: string, a: string): number {
  return Math.round((versUtc(a) - versUtc(de)) / 86_400_000);
}

/* ── Contrats ─────────────────────────────────────────────────────────────── */

export function couvre(c: ContratPourCalcul, date: string): boolean {
  return c.debut <= date && (c.fin === null || date < c.fin);
}

/** Deux intervalles [début, fin) se chevauchent-ils ? `null` = sans fin. */
export function chevauche(
  debutA: string,
  finA: string | null,
  debutB: string,
  finB: string | null,
): boolean {
  return (finB === null || debutA < finB) && (finA === null || debutB < finA);
}

export function estHorsService(box: BoxPourCalcul): boolean {
  return box.statut === 'maintenance' || box.statut === 'retire';
}

/** État d'un box à une date, avec les dates utiles pour répondre au téléphone. */
export function disponibilite(
  box: BoxPourCalcul,
  contratsDuBox: ContratPourCalcul[],
  date: string,
): Disponibilite {
  const tries = [...contratsDuBox].sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
  const enCours = tries.find((c) => couvre(c, date)) ?? null;
  const prochain = tries.find((c) => c.debut > date) ?? null;

  let etat: EtatBox;
  let libreLe: string | null = null;
  let libreJusquAu: string | null = null;

  if (enCours) {
    // Un contrat peut en enchaîner un autre le jour même de sa fin : le box
    // n'est alors jamais libre entre les deux. On suit la chaîne, bornée.
    libreLe = enCours.fin;
    for (let garde = 0; libreLe !== null && garde < 50; garde += 1) {
      const fin: string = libreLe;
      const suivant = tries.find((c) => c !== enCours && couvre(c, fin));
      if (!suivant) break;
      libreLe = suivant.fin;
    }
    etat = libreLe !== null && ecartJours(date, libreLe) <= JOURS_BIENTOT ? 'bientot' : 'occupe';
  } else {
    libreJusquAu = prochain?.debut ?? null;
    etat =
      libreJusquAu !== null && ecartJours(date, libreJusquAu) <= JOURS_RESERVE ? 'reserve' : 'libre';
  }

  if (estHorsService(box)) etat = 'hors_service';

  return { etat, enCours, libreLe, libreJusquAu, prochain };
}

/** Le box peut-il accueillir un contrat sur [début, fin) ? Ne regarde pas l'état physique. */
export function libreSurPeriode(
  contratsDuBox: ContratPourCalcul[],
  debut: string,
  fin: string | null,
): boolean {
  return !contratsDuBox.some((c) => chevauche(debut, fin, c.debut, c.fin));
}

/** Premier jour, à partir de `date`, où le box est libre (contrats enchaînés compris). */
export function premierJourLibre(contratsDuBox: ContratPourCalcul[], date: string): string | null {
  let jour: string | null = date;
  for (let garde = 0; jour !== null && garde < 50; garde += 1) {
    const j: string = jour;
    const occupant = contratsDuBox.find((c) => couvre(c, j));
    if (!occupant) return j;
    jour = occupant.fin;
  }
  return null;
}

/* ── Frise d'occupation ───────────────────────────────────────────────────── */

export type Segment = {
  contrat: ContratPourCalcul;
  /** Position et largeur sur la fenêtre, de 0 à 1. */
  gauche: number;
  largeur: number;
  /** Le contrat déborde de la fenêtre à gauche ou à droite. */
  coupeAvant: boolean;
  coupeApres: boolean;
};

/** Contrats visibles sur la fenêtre [début, fin), en fractions de sa largeur. */
export function segments(
  contratsDuBox: ContratPourCalcul[],
  fenetreDebut: string,
  fenetreFin: string,
): Segment[] {
  const total = ecartJours(fenetreDebut, fenetreFin);
  if (total <= 0) return [];
  return contratsDuBox
    .filter((c) => chevauche(c.debut, c.fin, fenetreDebut, fenetreFin))
    .map((c) => {
      const debut = c.debut > fenetreDebut ? c.debut : fenetreDebut;
      const fin = c.fin !== null && c.fin < fenetreFin ? c.fin : fenetreFin;
      return {
        contrat: c,
        gauche: ecartJours(fenetreDebut, debut) / total,
        largeur: ecartJours(debut, fin) / total,
        coupeAvant: c.debut < fenetreDebut,
        coupeApres: c.fin === null || c.fin > fenetreFin,
      };
    })
    .sort((a, b) => a.gauche - b.gauche);
}
