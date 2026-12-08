/**
 * Suivi des paiements : qui est à jour, qui approche de l'échéance, qui est en
 * retard. Pur — aucune base, aucune horloge cachée, aucun import : la date du
 * jour entre par les arguments, ce qui rend chaque état vérifiable à la main
 * et testable sans serveur.
 *
 * Une seule règle d'échéance, celle de l'écran des loyers et des relances :
 * un loyer est échu le dernier jour de sa période (`periode_fin`). Il est
 * « en retard » dès le lendemain, et « en retard important » au-delà de
 * JOURS_RETARD_GRAVE jours — c'est-à-dire, en pratique, quand le mois suivant
 * est lui aussi passé sans règlement.
 *
 * L'état d'un client, d'un contrat ou d'un box est toujours le PIRE de ses
 * loyers : un client qui a réglé décembre mais pas novembre est en retard.
 *
 * Un loyer peut se régler en une ou plusieurs tranches. Tant que le total des
 * tranches n'atteint pas le montant, le loyer reste dû et les montants
 * affichés sont le RESTE à régler : un acompte ne rend pas un client « à
 * jour », mais il réduit ce qu'on lui réclame.
 */

/** Une échéance qui arrive dans ce nombre de jours (ou moins) est signalée. */
export const JOURS_ALERTE = 7;
/** Au-delà de ce nombre de jours après l'échéance, le retard devient important. */
export const JOURS_RETARD_GRAVE = 30;

export type LoyerPourSuivi = {
  id: string;
  contrat_id: string;
  periode_debut: string;
  periode_fin: string;
  montant_cents: number;
  statut: string;
  relance_envoyee_le: string | null;
  paye_le: string | null;
  /** Total des tranches déjà reçues, en centimes (0 si aucune). */
  regle_cents?: number;
  /** Date de la dernière tranche reçue. */
  dernier_regle_le?: string | null;
};

/** Ce qui reste à régler sur un loyer encore dû. */
export function resteDu(e: Pick<LoyerPourSuivi, 'montant_cents' | 'regle_cents'>): number {
  return Math.max(0, e.montant_cents - (e.regle_cents ?? 0));
}

export type EtatLoyer = 'payee' | 'annulee' | 'a_echoir' | 'proche' | 'retard' | 'retard_grave';

/** Du pire au meilleur : c'est l'ordre dans lequel on les traite. */
export type EtatPaiement = 'retard_grave' | 'retard' | 'proche' | 'a_jour' | 'sans_loyer';

export const ORDRE_PAIEMENTS: EtatPaiement[] = ['retard_grave', 'retard', 'proche', 'a_jour', 'sans_loyer'];

export const PAIEMENTS: Record<
  EtatPaiement,
  { libelle: string; pluriel: string; icone: string; classe: string; couleur: string }
> = {
  retard_grave: {
    libelle: 'Retard important',
    pluriel: 'Retard important',
    icone: 'ph-warning-octagon',
    classe: 'paiement-grave',
    couleur: 'var(--grave)',
  },
  retard: {
    libelle: 'En retard',
    pluriel: 'En retard',
    icone: 'ph-warning-circle',
    classe: 'paiement-retard',
    couleur: 'var(--erreur)',
  },
  proche: {
    libelle: 'Échéance proche',
    pluriel: 'Échéance proche',
    icone: 'ph-clock-countdown',
    classe: 'paiement-proche',
    couleur: 'var(--bientot)',
  },
  a_jour: {
    libelle: 'À jour',
    pluriel: 'À jour',
    icone: 'ph-check-circle',
    classe: 'paiement-a-jour',
    couleur: 'var(--libre)',
  },
  sans_loyer: {
    libelle: 'Sans loyer en cours',
    pluriel: 'Sans loyer',
    icone: 'ph-minus-circle',
    classe: 'paiement-neutre',
    couleur: 'var(--hors)',
  },
};

export function estEtatPaiement(v: string | undefined): v is EtatPaiement {
  return v !== undefined && (ORDRE_PAIEMENTS as string[]).includes(v);
}

const JOUR_MS = 86_400_000;

function versUtc(iso: string): number {
  const [a, m, j] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(a ?? 1970, (m ?? 1) - 1, j ?? 1);
}

/** Jours de `de` à `a` (négatif si `a` précède `de`). */
export function ecart(de: string, a: string): number {
  return Math.round((versUtc(a) - versUtc(de)) / JOUR_MS);
}

/** État d'un loyer à une date donnée. */
export function etatLoyer(
  e: Pick<LoyerPourSuivi, 'statut' | 'periode_fin'> & Partial<Pick<LoyerPourSuivi, 'montant_cents' | 'regle_cents'>>,
  aujourdhui: string,
): EtatLoyer {
  if (e.statut === 'payee') return 'payee';
  if (e.statut === 'annulee') return 'annulee';
  // Défensif : la base passe le loyer à « payé » dès que les tranches couvrent
  // le montant ; si ce n'était pas encore fait, rien n'est plus réclamé.
  if (e.montant_cents !== undefined && (e.regle_cents ?? 0) >= e.montant_cents) return 'payee';
  const restant = ecart(aujourdhui, e.periode_fin.slice(0, 10));
  if (restant < 0) return -restant > JOURS_RETARD_GRAVE ? 'retard_grave' : 'retard';
  return restant <= JOURS_ALERTE ? 'proche' : 'a_echoir';
}

/** Jours écoulés depuis l'échéance (0 si elle n'est pas passée). */
export function joursDeRetard(e: Pick<LoyerPourSuivi, 'periode_fin'>, aujourdhui: string): number {
  return Math.max(0, ecart(e.periode_fin.slice(0, 10), aujourdhui));
}

export type SuiviPaiement = {
  etat: EtatPaiement;
  /** Loyers échus et non réglés. */
  enRetard: number;
  /** Reste à régler sur les loyers en retard (tranches déjà reçues déduites). */
  retardCents: number;
  /** Échéance la plus ancienne parmi les loyers en retard. */
  plusAncienne: string | null;
  joursRetardMax: number;
  /** Loyers en retard qui n'ont encore reçu aucune relance. */
  nonRelances: number;
  derniereRelance: string | null;
  /** Loyers dus dont l'échéance tombe dans les JOURS_ALERTE jours. */
  proches: number;
  procheCents: number;
  /** Prochaine échéance non réglée (en retard exclu). */
  prochaine: string | null;
  prochaineCents: number;
  dernierReglement: string | null;
  /** Loyers encore dus qui ont déjà reçu au moins une tranche. */
  partiels: number;
  /** Total des tranches déjà reçues sur les loyers encore dus. */
  acomptesCents: number;
};

/**
 * Bilan d'un ensemble de loyers — ceux d'un client, d'un contrat ou d'un box.
 *
 * `actif` dit si un contrat est en cours : sans contrat en cours et sans
 * loyer à régler, il n'y a rien à suivre (« sans loyer »), ce qui n'est pas
 * la même chose qu'être à jour.
 */
export function suiviPaiement(loyers: LoyerPourSuivi[], aujourdhui: string, actif: boolean): SuiviPaiement {
  const s: SuiviPaiement = {
    etat: 'a_jour',
    enRetard: 0,
    retardCents: 0,
    plusAncienne: null,
    joursRetardMax: 0,
    nonRelances: 0,
    derniereRelance: null,
    proches: 0,
    procheCents: 0,
    prochaine: null,
    prochaineCents: 0,
    dernierReglement: null,
    partiels: 0,
    acomptesCents: 0,
  };

  const noterReglement = (le: string | null | undefined) => {
    if (le && (!s.dernierReglement || le.slice(0, 10) > s.dernierReglement)) s.dernierReglement = le.slice(0, 10);
  };

  let pire = ORDRE_PAIEMENTS.indexOf('a_jour');
  let aSuivre = false;

  for (const e of loyers) {
    const etat = etatLoyer(e, aujourdhui);
    if (etat === 'annulee') continue;
    noterReglement(e.dernier_regle_le);
    if (etat === 'payee') {
      noterReglement(e.paye_le);
      continue;
    }

    aSuivre = true;
    const fin = e.periode_fin.slice(0, 10);
    const reste = resteDu(e);
    if ((e.regle_cents ?? 0) > 0) {
      s.partiels += 1;
      s.acomptesCents += e.regle_cents ?? 0;
    }

    if (etat === 'retard' || etat === 'retard_grave') {
      s.enRetard += 1;
      s.retardCents += reste;
      if (!s.plusAncienne || fin < s.plusAncienne) s.plusAncienne = fin;
      s.joursRetardMax = Math.max(s.joursRetardMax, joursDeRetard(e, aujourdhui));
      if (e.relance_envoyee_le) {
        const le = e.relance_envoyee_le.slice(0, 10);
        if (!s.derniereRelance || le > s.derniereRelance) s.derniereRelance = le;
      } else {
        s.nonRelances += 1;
      }
    } else {
      if (etat === 'proche') {
        s.proches += 1;
        s.procheCents += reste;
      }
      if (!s.prochaine || fin < s.prochaine) {
        s.prochaine = fin;
        s.prochaineCents = reste;
      } else if (fin === s.prochaine) {
        s.prochaineCents += reste;
      }
    }

    const rang = ORDRE_PAIEMENTS.indexOf(etat === 'a_echoir' ? 'a_jour' : etat);
    if (rang < pire) pire = rang;
  }

  s.etat = !aSuivre && !actif ? 'sans_loyer' : ORDRE_PAIEMENTS[pire]!;
  return s;
}

const euro = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

const date = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Le détail en quelques mots, à côté de la pastille : seulement quand il y a
 * quelque chose à faire. Un client à jour n'a besoin que de sa pastille.
 */
export function phrasePaiement(s: SuiviPaiement): string {
  switch (s.etat) {
    case 'retard_grave':
    case 'retard':
      return [
        euro(s.retardCents),
        `${s.joursRetardMax} j de retard`,
        s.derniereRelance ? `relancé le ${date(s.derniereRelance)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'proche':
      return `${euro(s.procheCents)} avant le ${s.prochaine ? date(s.prochaine) : '—'}`;
    case 'a_jour':
    case 'sans_loyer':
      return '';
  }
}

export type LoyerAvecClient = LoyerPourSuivi & {
  client_id: string;
  client_nom: string;
};

export type Alerte = {
  clientId: string;
  nom: string;
  etat: Extract<EtatPaiement, 'retard_grave' | 'retard' | 'proche'>;
  texte: string;
};

/**
 * Les alertes de l'outil : un client par ligne, le plus urgent d'abord. Elles
 * se calculent à chaque affichage et disparaissent d'elles-mêmes quand le
 * loyer est réglé — rien à marquer comme lu.
 */
export function alertes(loyers: LoyerAvecClient[], aujourdhui: string): Alerte[] {
  const parClient = new Map<string, { nom: string; loyers: LoyerPourSuivi[] }>();
  for (const l of loyers) {
    const g = parClient.get(l.client_id) ?? { nom: l.client_nom, loyers: [] };
    g.loyers.push(l);
    parClient.set(l.client_id, g);
  }
  const liste: (Alerte & { poids: number })[] = [];
  for (const [clientId, g] of parClient) {
    const s = suiviPaiement(g.loyers, aujourdhui, true);
    if (s.etat !== 'retard_grave' && s.etat !== 'retard' && s.etat !== 'proche') continue;
    liste.push({
      clientId,
      nom: g.nom,
      etat: s.etat,
      texte: phrasePaiement(s),
      poids: s.etat === 'proche' ? -(s.prochaine ? ecart(aujourdhui, s.prochaine) : 0) : s.joursRetardMax,
    });
  }
  return liste
    .sort(
      (a, b) =>
        ORDRE_PAIEMENTS.indexOf(a.etat) - ORDRE_PAIEMENTS.indexOf(b.etat) ||
        b.poids - a.poids ||
        a.nom.localeCompare(b.nom, 'fr'),
    )
    .map(({ poids: _poids, ...a }) => a);
}
