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
import { aujourdhuiIso } from './echeances';
import { nomClient } from './parc';
import {
  JOURS_ALERTE,
  alertes,
  suiviPaiement,
  type Alerte,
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
