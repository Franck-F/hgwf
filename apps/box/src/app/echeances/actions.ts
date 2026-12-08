'use server';

/**
 * Loyers dus : génération, encaissement, annulation.
 *
 * Le calcul lui-même vit dans `@/lib/echeances`, sans base ni horloge, pour
 * rester vérifiable à la main. Ici on ne fait que lire les contrats, écrire ce
 * qui manque, et traduire les refus de la base.
 */
import { revalidatePath } from 'next/cache';
import { serveur } from '@/lib/supabase-serveur';
import type { Resultat } from '@/app/parametrage/actions';
import { aujourdhuiIso } from '@/lib/echeances';
import { euros, versCentimes } from '@/lib/charte';
import { genererLoyersManquants } from '@/lib/generation';

const texte = (v: FormDataEntryValue | null, max = 200) => String(v ?? '').trim().slice(0, max);

function rafraichir() {
  revalidatePath('/echeances');
  revalidatePath('/contrats');
  revalidatePath('/clients');
  revalidatePath('/clients/[id]', 'page');
  revalidatePath('/');
}

/**
 * Génère les loyers manquants de tous les contrats, jusqu'à la fin du mois en
 * cours. Le loyer est dû d'avance : le mois courant est émis en entier dès son
 * premier jour, prorata seulement si le contrat commence ou se termine dedans.
 *
 * Relancer la génération deux fois ne crée rien en double — l'index unique de
 * la base l'interdit, et on saute ce qui existe déjà avant même d'écrire.
 */
export async function genererEcheances(): Promise<Resultat> {
  const sanity = await serveur();
  const bilan = await genererLoyersManquants(sanity);
  if (!bilan.ok || bilan.sansContrat) return { ok: false, erreur: bilan.message };
  if (bilan.crees > 0) rafraichir();
  return { ok: true, message: bilan.message };
}

/**
 * Enregistre un règlement : le loyer entier, ou une tranche.
 *
 * Le montant saisi vaut par défaut le reste à régler. Moins que le reste,
 * c'est une tranche : le loyer reste dû pour la différence. La base refuse de
 * dépasser le reste et passe le loyer à « payé » à la tranche qui le solde
 * (db/006_reglements_en_tranches.sql).
 *
 * Tant que cette migration n'est pas appliquée, seul le règlement en totalité
 * est possible, comme avant.
 */
export async function marquerPayee(
  _precedent: Resultat | null,
  form: FormData,
): Promise<Resultat> {
  const id = texte(form.get('echeance_id'), 40);
  const paye_le = texte(form.get('paye_le'), 10) || aujourdhuiIso();
  const moyen = texte(form.get('moyen_paiement'), 40);
  const saisie = texte(form.get('montant'), 20);

  if (!id) return { ok: false, erreur: 'Échéance introuvable.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paye_le)) return { ok: false, erreur: 'Date de paiement invalide.' };
  if (paye_le > aujourdhuiIso()) return { ok: false, erreur: 'Un paiement ne peut pas être daté dans le futur.' };

  const sanity = await serveur();
  const { data: avant } = await sanity
    .from('echeance')
    .select('id, statut, contrat_id, montant_cents')
    .eq('id', id)
    .maybeSingle();

  if (!avant) return { ok: false, erreur: 'Échéance introuvable.' };
  if (avant.statut === 'payee') return { ok: false, erreur: 'Ce loyer est déjà encaissé.' };
  if (avant.statut === 'annulee') return { ok: false, erreur: 'Ce loyer a été annulé.' };

  const { data: dejaData, error: sansTranches } = await sanity
    .from('reglement')
    .select('montant_cents')
    .eq('echeance_id', id);
  const deja = ((dejaData ?? []) as { montant_cents: number }[]).reduce((n, t) => n + t.montant_cents, 0);
  const reste = avant.montant_cents - deja;

  const montant = saisie ? versCentimes(saisie) : reste;
  if (montant === null || montant <= 0) return { ok: false, erreur: 'Montant invalide : saisissez par exemple 40 ou 39,50.' };
  if (montant > reste) return { ok: false, erreur: `C’est plus que le reste à régler (${euros(reste)}).` };

  const solde = montant === reste;

  if (sansTranches) {
    // Base sans la table des tranches : règlement en totalité uniquement.
    if (!solde) {
      return {
        ok: false,
        erreur: 'Le paiement en plusieurs tranches n’est pas encore activé sur la base (migration 006 à appliquer). Encaissez le loyer en totalité.',
      };
    }
    const { error } = await sanity
      .from('echeance')
      .update({ statut: 'payee', paye_le, moyen_paiement: moyen || null })
      .eq('id', id);
    if (error) return { ok: false, erreur: error.message };
  } else {
    const { error } = await sanity
      .from('reglement')
      .insert({ echeance_id: id, montant_cents: montant, paye_le, moyen_paiement: moyen || null });
    if (error) return { ok: false, erreur: error.message };
  }

  await sanity.from('mouvement').insert({
    type: 'note',
    contrat_id: avant.contrat_id,
    detail: solde
      ? `Loyer encaissé : ${euros(montant)}${deja > 0 ? ` (dernière tranche, ${euros(avant.montant_cents)} au total)` : ''}${moyen ? ` — ${moyen}` : ''}`
      : `Tranche reçue : ${euros(montant)} sur ${euros(avant.montant_cents)}, reste ${euros(reste - montant)}${moyen ? ` — ${moyen}` : ''}`,
  });

  rafraichir();
  return {
    ok: true,
    message: solde ? 'Loyer réglé en totalité.' : `Tranche enregistrée. Reste ${euros(reste - montant)}.`,
  };
}

/**
 * Retire une tranche saisie par erreur. Elle ne se corrige pas : on la retire,
 * puis on la saisit à nouveau. Si elle soldait le loyer, la base le repasse à
 * « dû ». Le retrait reste écrit dans le journal du contrat.
 */
export async function retirerTranche(
  _precedent: Resultat | null,
  form: FormData,
): Promise<Resultat> {
  const id = texte(form.get('tranche_id'), 40);
  if (!id) return { ok: false, erreur: 'Tranche introuvable.' };

  const sanity = await serveur();
  const { data: tranche } = await sanity
    .from('reglement')
    .select('id, montant_cents, paye_le, echeance(contrat_id, montant_cents)')
    .eq('id', id)
    .maybeSingle();

  if (!tranche) return { ok: false, erreur: 'Tranche introuvable.' };
  const t = tranche as unknown as {
    montant_cents: number;
    paye_le: string;
    echeance: { contrat_id: string; montant_cents: number } | null;
  };

  const { error } = await sanity.from('reglement').delete().eq('id', id);
  if (error) return { ok: false, erreur: error.message };

  await sanity.from('mouvement').insert({
    type: 'note',
    contrat_id: t.echeance?.contrat_id ?? null,
    detail: `Tranche retirée : ${euros(t.montant_cents)} du ${t.paye_le}${t.echeance ? ` (loyer de ${euros(t.echeance.montant_cents)})` : ''}`,
  });

  rafraichir();
  return { ok: true, message: 'Tranche retirée.' };
}

/**
 * Annule un loyer. Il n'est ni effacé ni corrigé : il reste, marqué annulé,
 * avec son motif. C'est ce qui permet de régénérer la période au prorata après
 * une sortie anticipée sans réécrire l'histoire.
 */
export async function annulerEcheance(
  _precedent: Resultat | null,
  form: FormData,
): Promise<Resultat> {
  const id = texte(form.get('echeance_id'), 40);
  const motif = texte(form.get('motif'), 200);

  if (!id) return { ok: false, erreur: 'Échéance introuvable.' };
  if (!motif) return { ok: false, erreur: 'Un motif écrit est obligatoire pour annuler.' };

  const sanity = await serveur();
  const { data: avant } = await sanity
    .from('echeance')
    .select('id, statut, contrat_id, montant_cents')
    .eq('id', id)
    .maybeSingle();

  if (!avant) return { ok: false, erreur: 'Échéance introuvable.' };
  if (avant.statut === 'annulee') return { ok: false, erreur: 'Ce loyer est déjà annulé.' };

  // Des sommes ont été reçues pour ce loyer : l'annuler les laisserait sans
  // loyer en face. On retire d'abord les tranches, en connaissance de cause.
  const { data: tranches } = await sanity.from('reglement').select('id').eq('echeance_id', id);
  if ((tranches ?? []).length > 0) {
    return {
      ok: false,
      erreur: 'Ce loyer a déjà reçu des règlements : retirez-les avant de l’annuler, puis reportez-les sur le loyer régénéré.',
    };
  }

  const { error } = await sanity
    .from('echeance')
    .update({ statut: 'annulee', note: motif })
    .eq('id', id);

  if (error) return { ok: false, erreur: error.message };

  await sanity.from('mouvement').insert({
    type: 'note',
    contrat_id: avant.contrat_id,
    detail: `Loyer annulé (${(avant.montant_cents / 100).toFixed(2)} €) : ${motif}`,
  });

  rafraichir();
  return {
    ok: true,
    message: 'Loyer annulé. La période peut être régénérée.',
  };
}
