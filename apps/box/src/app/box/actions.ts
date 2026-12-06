'use server';

/**
 * Mise en maintenance d'un box, et remise en service.
 *
 * C'est le seul état qu'on règle à la main : le reste (libre, réservé,
 * occupé) se déduit des contrats. Chaque bascule laisse une ligne au journal
 * des mouvements, avec son motif.
 */
import { revalidatePath } from 'next/cache';
import { serveur } from '@/lib/supabase-serveur';
import { aujourdhuiIso } from '@/lib/echeances';
import type { Resultat } from '@/app/parametrage/actions';

const texte = (v: FormDataEntryValue | null, max = 200) => String(v ?? '').trim().slice(0, max);

export async function basculerMaintenance(_precedent: Resultat | null, form: FormData): Promise<Resultat> {
  const box_id = texte(form.get('box_id'), 40);
  const motif = texte(form.get('motif'), 300);
  if (!box_id) return { ok: false, erreur: 'Box introuvable.' };

  const client = await serveur();
  const { data: box } = await client.from('box').select('id, code, statut').eq('id', box_id).maybeSingle();
  if (!box) return { ok: false, erreur: 'Box introuvable.' };
  if (box.statut === 'retire') return { ok: false, erreur: `Le box ${box.code} est retiré du parc.` };

  const versMaintenance = box.statut !== 'maintenance';

  let statut = 'maintenance';
  if (!versMaintenance) {
    // De retour en service : occupé si un contrat court aujourd'hui, libre sinon.
    const jour = aujourdhuiIso();
    const { data: contrats } = await client
      .from('contrat')
      .select('debut, fin_prevue, fin_effective')
      .eq('box_id', box_id)
      .lte('debut', jour);
    const occupe = (contrats ?? []).some((c) => {
      const fin = c.fin_effective ?? c.fin_prevue;
      return fin === null || jour < fin;
    });
    statut = occupe ? 'occupe' : 'disponible';
  }

  const { error } = await client.from('box').update({ statut }).eq('id', box_id);
  if (error) return { ok: false, erreur: error.message };

  await client.from('mouvement').insert({
    type: 'maintenance',
    box_id,
    detail: versMaintenance
      ? `Box ${box.code} mis en maintenance${motif ? ` — ${motif}` : ''}`
      : `Box ${box.code} remis en service${motif ? ` — ${motif}` : ''}`,
  });

  revalidatePath('/');
  revalidatePath('/box/[id]', 'page');
  return {
    ok: true,
    message: versMaintenance
      ? `Le box ${box.code} est en maintenance : il n’est plus proposé à la location.`
      : `Le box ${box.code} est de nouveau louable.`,
  };
}
