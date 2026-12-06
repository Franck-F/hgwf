/**
 * Vocabulaire des états d'un box : un libellé, une icône et une couleur par
 * état, et la même phrase partout où l'état s'affiche. Une couleur ne porte
 * jamais l'information seule : l'icône et le texte la répètent.
 */
import type { Disponibilite, EtatBox } from './disponibilite';
import { ecartJours } from './disponibilite';
import { dateCourte, delaiRelatif } from './charte';

export const ETATS: Record<EtatBox, { libelle: string; pluriel: string; icone: string; couleur: string }> = {
  libre: { libelle: 'Libre', pluriel: 'Libres', icone: 'ph-check-circle', couleur: 'var(--libre)' },
  bientot: {
    libelle: 'Se libère bientôt',
    pluriel: 'Se libèrent bientôt',
    icone: 'ph-clock-countdown',
    couleur: 'var(--bientot)',
  },
  reserve: { libelle: 'Réservé', pluriel: 'Réservés', icone: 'ph-calendar-check', couleur: 'var(--reserve)' },
  occupe: { libelle: 'Occupé', pluriel: 'Occupés', icone: 'ph-lock-simple', couleur: 'var(--occupe)' },
  hors_service: { libelle: 'Hors service', pluriel: 'Hors service', icone: 'ph-wrench', couleur: 'var(--hors)' },
};

export const ORDRE_ETATS: EtatBox[] = ['libre', 'bientot', 'reserve', 'occupe', 'hors_service'];

export function estEtat(v: string | undefined): v is EtatBox {
  return v !== undefined && (ORDRE_ETATS as string[]).includes(v);
}

/** Court, pour une porte du plan : « Libre », « Libre le 17 déc. », « Arrive le 3 janv. ». */
export function etatCourt(d: Disponibilite): string {
  switch (d.etat) {
    case 'libre':
      return 'Libre';
    case 'bientot':
      return `Libre le ${dateCourte(d.libreLe)}`;
    case 'reserve':
      return `Loué dès le ${dateCourte(d.libreJusquAu)}`;
    case 'occupe':
      return d.libreLe ? `Jusqu’au ${dateCourte(d.libreLe)}` : 'Occupé';
    case 'hors_service':
      return 'Maintenance';
  }
}

export type SituationContrat = 'a_venir' | 'en_cours' | 'sortie_prevue' | 'termine';

/**
 * Où en est un contrat aujourd'hui, d'après ses dates : le statut enregistré
 * (« actif », « terminé ») dit seulement si une sortie a été saisie.
 */
export function situationContrat(c: { debut: string; fin: string | null }, aujourdhui: string): SituationContrat {
  if (c.debut > aujourdhui) return 'a_venir';
  if (c.fin !== null && c.fin <= aujourdhui) return 'termine';
  return c.fin !== null ? 'sortie_prevue' : 'en_cours';
}

export const SITUATIONS: Record<SituationContrat, { libelle: string; classe: string }> = {
  a_venir: { libelle: 'À venir', classe: 'etat-reserve' },
  en_cours: { libelle: 'En cours', classe: 'etat-teinte' },
  sortie_prevue: { libelle: 'Sortie prévue', classe: 'etat-bientot' },
  termine: { libelle: 'Terminé', classe: 'etat-occupe' },
};

/**
 * Une phrase complète, celle qu'on dirait au téléphone :
 * « Libre jusqu'au 3 janvier, puis loué. » / « Occupé, libre le 17 décembre (dans 12 jours). »
 */
export function phraseEtat(d: Disponibilite, date: string, statut: string): string {
  if (d.etat === 'hors_service') {
    return statut === 'retire' ? 'Retiré du parc : plus proposé à la location.' : 'En maintenance : pas louable pour l’instant.';
  }
  if (d.enCours) {
    if (!d.libreLe) return 'Occupé, sans date de sortie.';
    return `Occupé, libre le ${dateCourte(d.libreLe)} (${delaiRelatif(ecartJours(date, d.libreLe))}).`;
  }
  if (!d.libreJusquAu) return 'Libre, sans réservation à venir.';
  return `Libre jusqu’au ${dateCourte(d.libreJusquAu)} (${delaiRelatif(ecartJours(date, d.libreJusquAu))}), puis loué.`;
}
