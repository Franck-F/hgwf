import 'server-only';

/**
 * Génération des loyers manquants, partagée entre le bouton de l'écran et la
 * tâche planifiée du matin. Même code dans les deux cas, donc mêmes garanties.
 *
 * Le loyer est dû d'avance : le mois courant est émis en entier dès son
 * premier jour, au prorata seulement si le contrat commence ou se termine
 * dedans. Relancer la génération ne crée rien en double — l'index unique de la
 * base l'interdit, et on saute ce qui existe déjà avant même d'écrire.
 *
 * Sans cette génération quotidienne, un mois oublié ne laisserait aucun loyer
 * à suivre, et le client paraîtrait « à jour » à tort.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { aujourdhuiIso, echeancesDuContrat, finDuMois } from './echeances';

export type BilanGeneration = {
  ok: boolean;
  crees: number;
  totalCents: number;
  message: string;
  /** Aucun contrat en base : normal pour la tâche du matin, une erreur pour le bouton. */
  sansContrat?: true;
};

export async function genererLoyersManquants(sanity: SupabaseClient): Promise<BilanGeneration> {
  const jusquA = finDuMois(aujourdhuiIso());

  const { data: contratsData, error: erreurLecture } = await sanity
    .from('contrat')
    .select('id, reference, debut, fin_effective, loyer_mensuel_cents');

  if (erreurLecture) return { ok: false, crees: 0, totalCents: 0, message: erreurLecture.message };

  const contrats = (contratsData ?? []) as {
    id: string;
    reference: string;
    debut: string;
    fin_effective: string | null;
    loyer_mensuel_cents: number;
  }[];

  if (contrats.length === 0) {
    return {
      ok: true,
      crees: 0,
      totalCents: 0,
      message: 'Aucun contrat : il n’y a aucun loyer à calculer.',
      sansContrat: true,
    };
  }

  const { data: dejaData, error: erreurDeja } = await sanity
    .from('echeance')
    .select('contrat_id, periode_debut')
    .neq('statut', 'annulee');

  // Sans la liste de l'existant, on ne sait pas ce qui manque : mieux vaut ne
  // rien écrire que compter sur l'index pour rattraper un lot entier.
  if (erreurDeja) return { ok: false, crees: 0, totalCents: 0, message: erreurDeja.message };

  const deja = new Set(
    ((dejaData ?? []) as { contrat_id: string; periode_debut: string }[]).map(
      (e) => `${e.contrat_id}|${e.periode_debut}`,
    ),
  );

  const aEcrire = [];
  for (const c of contrats) {
    const calculees = echeancesDuContrat({
      debut: c.debut,
      fin: c.fin_effective,
      loyerMensuelCents: c.loyer_mensuel_cents,
      jusquA,
    });
    for (const e of calculees) {
      if (deja.has(`${c.id}|${e.periode_debut}`)) continue;
      aEcrire.push({ contrat_id: c.id, ...e });
    }
  }

  if (aEcrire.length === 0) {
    return { ok: true, crees: 0, totalCents: 0, message: 'Tout est déjà généré : aucun loyer ne manquait.' };
  }

  const { error } = await sanity.from('echeance').insert(aEcrire);
  if (error) return { ok: false, crees: 0, totalCents: 0, message: error.message };

  const total = aEcrire.reduce((n, e) => n + e.montant_cents, 0);
  return {
    ok: true,
    crees: aEcrire.length,
    totalCents: total,
    message: `${aEcrire.length} loyer${aEcrire.length > 1 ? 's' : ''} généré${aEcrire.length > 1 ? 's' : ''}, ${(total / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })} au total.`,
  };
}
