import 'server-only';

/**
 * Lecture des loyers et de leurs tranches pour le suivi des paiements, et
 * calcul de l'état par contrat et par client. Une seule lecture, partagée par
 * tous les écrans : la pastille d'un client sur la liste des clients, sur le
 * plan du parc et sur la fiche d'un box est la même, calculée pareil.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Parc } from './parc';
import { situationContrat } from './etats';
import { aujourdhuiIso, echeancesDuContrat, finDuMois, versIso, versJalon } from './echeances';
import { nomClient } from './parc';
import {
  JOURS_ALERTE,
  MOIS_A_VENIR,
  alertes,
  moisParMois,
  suiviPaiement,
  type Alerte,
  type LoyerDuMois,
  type Mois,
  type LoyerPourSuivi,
  type SuiviPaiement,
} from './paiement';

export type Tranche = {
  id: string;
  echeance_id: string;
  montant_cents: number;
  paye_le: string;
  moyen_paiement: string | null;
};

export type Tranches = {
  /** Faux tant que la migration 006 n'est pas appliquée : un seul règlement, en totalité. */
  disponible: boolean;
  parEcheance: Map<string, Tranche[]>;
};

/**
 * Tranches reçues, par loyer (tous, ou seulement ceux de `ids`). Tolérant : si
 * la table n'existe pas encore, le suivi continue sans elles plutôt que de
 * faire tomber l'écran.
 */
export async function chargerTranches(sanity: SupabaseClient, ids?: string[]): Promise<Tranches> {
  let q = sanity.from('reglement').select('id, echeance_id, montant_cents, paye_le, moyen_paiement');
  if (ids) q = q.in('echeance_id', ids);
  const { data, error } = await q.order('paye_le');
  const parEcheance = new Map<string, Tranche[]>();
  if (error) return { disponible: false, parEcheance };
  for (const t of (data ?? []) as Tranche[]) {
    const liste = parEcheance.get(t.echeance_id) ?? [];
    liste.push(t);
    parEcheance.set(t.echeance_id, liste);
  }
  return { disponible: true, parEcheance };
}

/** Ajoute à chaque loyer le total et la date de ses tranches. */
export function avecTranches<T extends { id: string }>(
  loyers: T[],
  tranches: Tranches,
): (T & { regle_cents: number; dernier_regle_le: string | null })[] {
  return loyers.map((e) => {
    const liste = tranches.parEcheance.get(e.id) ?? [];
    return {
      ...e,
      regle_cents: liste.reduce((n, t) => n + t.montant_cents, 0),
      dernier_regle_le: liste.length ? liste[liste.length - 1]!.paye_le : null,
    };
  });
}

export async function chargerLoyers(sanity: SupabaseClient): Promise<{ loyers: LoyerPourSuivi[]; tranches: Tranches }> {
  const [rep, tranches] = await Promise.all([
    sanity
      .from('echeance')
      .select('id, contrat_id, periode_debut, periode_fin, montant_cents, statut, relance_envoyee_le, paye_le')
      .neq('statut', 'annulee'),
    chargerTranches(sanity),
  ]);
  const bruts = (rep.data ?? []) as LoyerPourSuivi[];
  return { loyers: avecTranches(bruts, tranches), tranches };
}

export type Suivis = {
  parContrat: Map<string, SuiviPaiement>;
  parClient: Map<string, SuiviPaiement>;
};

/** État de paiement de chaque contrat et de chaque client du parc, à la date du jour. */
export function suivisDuParc(parc: Parc, loyers: LoyerPourSuivi[], aujourdhui: string): Suivis {
  const parContratLoyers = new Map<string, LoyerPourSuivi[]>();
  for (const e of loyers) {
    const liste = parContratLoyers.get(e.contrat_id) ?? [];
    liste.push(e);
    parContratLoyers.set(e.contrat_id, liste);
  }

  const parContrat = new Map<string, SuiviPaiement>();
  const loyersParClient = new Map<string, LoyerPourSuivi[]>();
  const clientsActifs = new Set<string>();

  for (const c of parc.contrats) {
    const s = situationContrat(c, aujourdhui);
    const actif = s === 'en_cours' || s === 'sortie_prevue';
    if (actif) clientsActifs.add(c.client_id);
    const siens = parContratLoyers.get(c.id) ?? [];
    parContrat.set(c.id, suiviPaiement(siens, aujourdhui, actif));
    loyersParClient.set(c.client_id, [...(loyersParClient.get(c.client_id) ?? []), ...siens]);
  }

  const parClient = new Map<string, SuiviPaiement>();
  for (const [id, siens] of loyersParClient) {
    parClient.set(id, suiviPaiement(siens, aujourdhui, clientsActifs.has(id)));
  }

  return { parContrat, parClient };
}

type LoyerJoint = LoyerPourSuivi & {
  contrat: { client_id: string; client: { nom: string; raison_sociale: string | null; type: string } | null } | null;
};

/**
 * Les alertes de la cloche : les loyers impayés déjà échus ou dus dans la
 * semaine, regroupés par client. Une lecture courte, faite à chaque écran.
 */
export async function chargerAlertes(sanity: SupabaseClient): Promise<Alerte[]> {
  const aujourdhui = aujourdhuiIso();
  const limite = new Date(`${aujourdhui}T00:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() + JOURS_ALERTE);

  const { data, error } = await sanity
    .from('echeance')
    .select(
      'id, contrat_id, periode_debut, periode_fin, montant_cents, statut, relance_envoyee_le, paye_le, contrat(client_id, client(nom, raison_sociale, type))',
    )
    .eq('statut', 'due')
    .lte('periode_fin', limite.toISOString().slice(0, 10));
  if (error || !data?.length) return [];

  const lignes = data as unknown as LoyerJoint[];
  const tranches = await chargerTranches(
    sanity,
    lignes.map((l) => l.id),
  );
  return alertes(
    avecTranches(lignes, tranches)
      .filter((l) => l.contrat)
      .map((l) => ({ ...l, client_id: l.contrat!.client_id, client_nom: nomClient(l.contrat!.client) })),
    aujourdhui,
  );
}

export type ClientFiche = {
  id: string;
  type: string;
  nom: string;
  raison_sociale: string | null;
  siret: string | null;
  email: string | null;
  telephone: string | null;
  adresse: string | null;
  code_postal: string | null;
  ville: string | null;
  note: string | null;
  cree_le: string;
  archive_le: string | null;
};

export type ContratFiche = {
  id: string;
  reference: string;
  box_id: string;
  debut: string;
  fin_prevue: string | null;
  fin_effective: string | null;
  statut: string;
  loyer_mensuel_cents: number;
  depot_garantie_cents: number;
  preavis_jours: number;
  box: { code: string } | null;
};

export type Historique = {
  client: ClientFiche;
  contrats: ContratFiche[];
  /** Mois à venir puis historique, du plus récent au plus ancien. */
  mois: Mois[];
  suivi: SuiviPaiement;
  tranches: Tranches;
};

/** Premier jour du mois, `n` mois après celui de `iso`. */
function moisPlus(iso: string, n: number): string {
  const { annee, mois } = versJalon(iso);
  const total = annee * 12 + (mois - 1) + n;
  return versIso({ annee: Math.floor(total / 12), mois: (total % 12) + 1, jour: 1 });
}

/**
 * Tout ce qu'il faut pour suivre un client mois par mois : ses loyers émis,
 * avec leurs tranches, et les MOIS_A_VENIR prochains mois calculés d'après
 * ses contrats (même calcul que la génération, donc mêmes montants).
 */
export async function chargerHistorique(sanity: SupabaseClient, clientId: string): Promise<Historique | null> {
  const aujourdhui = aujourdhuiIso();
  const [repClient, repContrats] = await Promise.all([
    sanity
      .from('client')
      .select('id, type, nom, raison_sociale, siret, email, telephone, adresse, code_postal, ville, note, cree_le, archive_le')
      .eq('id', clientId)
      .maybeSingle(),
    sanity
      .from('contrat')
      .select(
        'id, reference, box_id, debut, fin_prevue, fin_effective, statut, loyer_mensuel_cents, depot_garantie_cents, preavis_jours, box(code)',
      )
      .eq('client_id', clientId)
      .order('debut'),
  ]);
  if (!repClient.data) return null;
  const client = repClient.data as ClientFiche;
  const contrats = (repContrats.data ?? []) as unknown as ContratFiche[];
  const codeDe = new Map(contrats.map((c) => [c.id, c.box?.code ?? '—']));

  const ids = contrats.map((c) => c.id);
  const repLoyers = ids.length
    ? await sanity
        .from('echeance')
        .select('id, contrat_id, periode_debut, periode_fin, montant_cents, statut, relance_envoyee_le, paye_le, moyen_paiement')
        .in('contrat_id', ids)
    : { data: [] };
  const bruts = (repLoyers.data ?? []) as (LoyerPourSuivi & { moyen_paiement: string | null })[];
  const tranches = await chargerTranches(
    sanity,
    bruts.map((l) => l.id),
  );
  const emis = avecTranches(bruts, tranches).map((l) => ({ ...l, box: codeDe.get(l.contrat_id) ?? '—' }));

  // Les mois à venir : ce que la génération émettra, tant que le contrat court.
  const deja = new Set(emis.map((l) => `${l.contrat_id}|${l.periode_debut}`));
  const debutMoisCourant = moisPlus(aujourdhui, 0);
  const jusquA = finDuMois(moisPlus(aujourdhui, MOIS_A_VENIR));
  const prevus: LoyerDuMois[] = [];
  for (const c of contrats) {
    for (const e of echeancesDuContrat({
      debut: c.debut,
      fin: c.fin_effective,
      loyerMensuelCents: c.loyer_mensuel_cents,
      jusquA,
    })) {
      if (e.periode_debut < debutMoisCourant) continue;
      if (deja.has(`${c.id}|${e.periode_debut}`)) continue;
      prevus.push({
        id: `prevu-${c.id}-${e.periode_debut}`,
        contrat_id: c.id,
        periode_debut: e.periode_debut,
        periode_fin: e.periode_fin,
        montant_cents: e.montant_cents,
        statut: 'due',
        relance_envoyee_le: null,
        paye_le: null,
        box: c.box?.code ?? '—',
        prevu: true,
      });
    }
  }

  const actif = contrats.some((c) => !c.fin_effective || c.fin_effective >= aujourdhui);
  return {
    client,
    contrats,
    mois: moisParMois([...emis, ...prevus], aujourdhui),
    suivi: suiviPaiement(emis, aujourdhui, actif),
    tranches,
  };
}
