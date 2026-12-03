/**
 * Aides déterministes du devis (4.3) : jamais écrites d'office, aucun prix
 * inventé, aucun appel d'IA. Le seul montant proposé vient de la grille de la
 * fiche service ; sans prix renseigné ou sans volume lisible (ni poids
 * déclaré pour une ligne au kg), rien n'est proposé.
 */
import { debutDeJour } from './echeances';
import { formaterJourMois, formaterPoids, lireDatesRotation, lireVolume, poidsDeclare } from './format';
import type { Demande, Fiche, ProchaineCloture, Rotation } from './types';

export interface PropositionGrille {
  montantHT: number;
  /** « 8 m³ × 400 € = 3 200 € HT » ou « 120 kg × 4 € = 480 € HT » : le détail du calcul est montré. */
  detail: string;
}

export interface PropositionDelai {
  /** « Prochaine clôture le 14/11, départ le 18/11 ». */
  texte: string;
}

const NBSP = ' ';

/** « 3 200 € » (sans décimales inutiles), espace insécable pour ne pas couper le montant. */
function eurosCourts(n: number): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
    .format(n)
    .replace(/[  ]/g, NBSP)}${NBSP}€`;
}

const nombreCourt = (n: number) => String(n).replace('.', ',');

/**
 * Les unités de grille qu'une demande sait quantifier : le volume (texte libre,
 * lu par `lireVolume`) et, depuis le 03/12/2026, le poids déclaré en kg.
 */
const UNITES: {
  estLigne: (unite: string | undefined) => boolean;
  quantite: (d: Demande) => number | null;
  afficher: (q: number) => string;
}[] = [
  {
    estLigne: (u) => /m\s?[³3]/i.test(u ?? ''),
    quantite: (d) => lireVolume(d.volume),
    afficher: (q) => `${nombreCourt(q)}${NBSP}m³`,
  },
  {
    estLigne: (u) => /\bkg\b|\bkilo/i.test(u ?? ''),
    quantite: (d) => poidsDeclare(d.poidsKg),
    afficher: formaterPoids,
  },
];

const prixValide = (p: unknown): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0;

/**
 * Quantité × prix, quand exactement UNE ligne de grille s'applique : une ligne
 * au m³ avec un volume lisible, ou une ligne au kg avec un poids déclaré.
 * `null` sans fiche, sans prix, sans quantité, ou si plusieurs lignes se
 * disputent (deux prix au m³, ou un au m³ et un au kg : la règle qui
 * départagerait n'est écrite nulle part, on n'invente pas).
 */
export function appliquerGrille(demande: Demande, fiche: Fiche | null): PropositionGrille | null {
  if (!fiche) return null;
  const candidats: { quantite: number; prix: number; afficher: (q: number) => string }[] = [];
  for (const u of UNITES) {
    const quantite = u.quantite(demande);
    if (quantite === null) continue;
    for (const l of fiche.grille ?? []) {
      if (u.estLigne(l.unite) && prixValide(l.prixHT)) candidats.push({ quantite, prix: l.prixHT, afficher: u.afficher });
    }
  }
  const choisi = candidats.length === 1 ? candidats[0] : undefined;
  if (!choisi) return null;
  const montantHT = Math.round(choisi.quantite * choisi.prix * 100) / 100;
  return {
    montantHT,
    detail: `${choisi.afficher(choisi.quantite)} × ${eurosCourts(choisi.prix)} = ${eurosCourts(montantHT)} HT`,
  };
}

/** Rotation à venir la plus proche (clôture non passée), ou `null`. */
export function prochaineRotation(rotations: Rotation[], aujourdhui: Date): ProchaineCloture | null {
  const base = debutDeJour(aujourdhui).getTime();
  let meilleure: ProchaineCloture | null = null;
  for (const r of rotations) {
    const { cloture, depart } = lireDatesRotation(r, aujourdhui);
    if (!cloture || cloture.getTime() < base) continue;
    if (!meilleure || cloture.getTime() < meilleure.cloture.getTime()) {
      meilleure = { rotationId: r._id, nom: r.nom ?? '', cloture, depart };
    }
  }
  return meilleure;
}

/** `null` s'il n'y a pas de rotation à venir. */
export function proposerDelai(rotations: Rotation[], aujourdhui: Date): PropositionDelai | null {
  const p = prochaineRotation(rotations, aujourdhui);
  if (!p) return null;
  const texte = p.depart
    ? `Prochaine clôture le ${formaterJourMois(p.cloture)}, départ le ${formaterJourMois(p.depart)}`
    : `Prochaine clôture le ${formaterJourMois(p.cloture)}`;
  return { texte };
}
