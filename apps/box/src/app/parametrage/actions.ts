'use server';

/**
 * Écritures du paramétrage : locaux, tailles avec leur prix, box.
 *
 * Toute la validation est ici, côté serveur, jamais seulement dans le
 * formulaire : un champ HTML `required` se contourne en trois secondes.
 * Les contraintes vraiment structurantes (unicité d'un code de box, absence de
 * chevauchement de contrats) sont tenues par la base elle-même — ce fichier se
 * contente de traduire ses refus en phrases lisibles.
 */
import { revalidatePath } from 'next/cache';
import { serveur } from '@/lib/supabase-serveur';
import { versCentimes } from '@/lib/charte';
import { ajouterJours } from '@/lib/disponibilite';
import { aujourdhuiIso } from '@/lib/echeances';

export type Resultat = { ok: true; message: string } | { ok: false; erreur: string };

const texte = (v: FormDataEntryValue | null, max = 200) => String(v ?? '').trim().slice(0, max);

export async function creerSite(_precedent: Resultat | null, form: FormData): Promise<Resultat> {
  const nom = texte(form.get('nom'), 120);
  const adresse = texte(form.get('adresse'), 300);
  if (!nom || !adresse) return { ok: false, erreur: 'Le nom et l’adresse sont obligatoires.' };

  const client = await serveur();
  const { error } = await client.from('site').insert({
    nom,
    adresse,
    code_postal: texte(form.get('code_postal'), 10) || null,
    ville: texte(form.get('ville'), 120) || null,
    horaires: texte(form.get('horaires'), 200) || null,
  });

  if (error) return { ok: false, erreur: error.message };
  revalidatePath('/parametrage');
  revalidatePath('/');
  return { ok: true, message: `Site « ${nom} » créé.` };
}

async function creerTarif(_precedent: Resultat | null, form: FormData): Promise<Resultat> {
  const categorie_id = texte(form.get('categorie_id'), 40);
  const montant = versCentimes(texte(form.get('montant'), 20));
  const applicable_du = texte(form.get('applicable_du'), 10);

  if (!categorie_id) return { ok: false, erreur: 'Choisir une catégorie.' };
  if (montant === null) {
    return { ok: false, erreur: 'Montant invalide. Exemples acceptés : 89 ou 89,50.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(applicable_du)) {
    return { ok: false, erreur: 'Indiquer la date d’entrée en vigueur.' };
  }

  const client = await serveur();

  // Un tarif ne s'écrase pas : on ferme le précédent la veille du nouveau, et
  // on ajoute une ligne. Sans cela, un contrat ancien devient irrelisable.
  const veilleIso = ajouterJours(applicable_du, -1);

  await client
    .from('tarif')
    .update({ applicable_au: veilleIso })
    .eq('categorie_id', categorie_id)
    .is('applicable_au', null)
    .lt('applicable_du', applicable_du);

  const { error } = await client.from('tarif').insert({
    categorie_id,
    montant_mensuel_cents: montant,
    applicable_du,
  });

  if (error) return { ok: false, erreur: error.message };
  revalidatePath('/parametrage');
  return { ok: true, message: 'Tarif enregistré. Le précédent a été clôturé, pas effacé.' };
}

/**
 * Tout en un : « 10 box de 6 m² à 89 € ». Crée au besoin le local et la taille
 * (avec son prix), puis la série de box. C'est le seul formulaire à remplir
 * pour déclarer un entrepôt.
 */
export async function ajouterBox(_precedent: Resultat | null, form: FormData): Promise<Resultat> {
  const client = await serveur();

  // 1. Le local : celui choisi, ou un nouveau saisi dans le même formulaire.
  let site_id = texte(form.get('site_id'), 40);
  if (!site_id || site_id === 'nouveau') {
    const nom = texte(form.get('site_nom'), 120);
    const adresse = texte(form.get('adresse'), 300);
    if (!nom || !adresse) return { ok: false, erreur: 'Indiquer le nom et l’adresse du local.' };
    const { data, error } = await client
      .from('site')
      .insert({
        nom,
        adresse,
        code_postal: texte(form.get('code_postal'), 10) || null,
        ville: texte(form.get('ville'), 120) || null,
      })
      .select('id')
      .single();
    if (error || !data) return { ok: false, erreur: error?.message ?? 'Le local n’a pas pu être créé.' };
    site_id = (data as { id: string }).id;
  }

  // 2. La taille : celle choisie, ou une nouvelle avec son prix.
  let categorie_id = texte(form.get('categorie_id'), 40);
  if (!categorie_id || categorie_id === 'nouvelle') {
    const nom = texte(form.get('taille_nom'), 60);
    const montant = versCentimes(texte(form.get('prix'), 20));
    if (!nom) return { ok: false, erreur: 'Indiquer la taille, par exemple « 6 m² ».' };
    if (montant === null) return { ok: false, erreur: 'Prix invalide. Exemples acceptés : 89 ou 89,50.' };
    // « 6 m² », « 6m2 », « 6,5 m² » : la surface se déduit du nom.
    const surface = /^\s*(\d+(?:[.,]\d+)?)\s*m/i.exec(nom)?.[1];
    const { data, error } = await client
      .from('categorie_box')
      .insert({ nom, surface_m2: surface ? Number(surface.replace(',', '.')) : null })
      .select('id')
      .single();
    if (error || !data) return { ok: false, erreur: error?.message ?? 'La taille n’a pas pu être créée.' };
    categorie_id = (data as { id: string }).id;
    const { error: erreurTarif } = await client
      .from('tarif')
      .insert({ categorie_id, montant_mensuel_cents: montant, applicable_du: aujourdhuiIso() });
    if (erreurTarif) return { ok: false, erreur: erreurTarif.message };
  }

  // 3. Les box.
  const prefixe = texte(form.get('prefixe'), 20);
  const etage = texte(form.get('etage'), 60) || null;
  const nombre = Number(form.get('nombre'));
  const du = Number(form.get('du'));
  if (!prefixe) return { ok: false, erreur: 'Indiquer le début du code, par exemple « A- ».' };
  if (!Number.isInteger(nombre) || nombre < 1) return { ok: false, erreur: 'Indiquer combien de box ajouter.' };
  if (nombre > 300) return { ok: false, erreur: 'Plus de 300 box d’un coup : découper en plusieurs fois.' };
  if (!Number.isInteger(du) || du < 0) return { ok: false, erreur: 'Numéro de départ invalide.' };

  const au = du + nombre - 1;
  const largeur = Math.max(2, String(au).length);
  const lignes = Array.from({ length: nombre }, (_, i) => ({
    site_id,
    categorie_id,
    code: `${prefixe}${String(du + i).padStart(largeur, '0')}`,
    etage,
  }));

  const { error } = await client.from('box').insert(lignes);
  if (error) {
    if (error.code === '23505') {
      return { ok: false, erreur: 'Un de ces codes existe déjà. Aucun box n’a été créé : changez le début du code ou le numéro de départ.' };
    }
    return { ok: false, erreur: error.message };
  }

  revalidatePath('/parametrage');
  revalidatePath('/');
  return {
    ok: true,
    message: `${lignes.length} box ajouté${lignes.length > 1 ? 's' : ''} : ${lignes[0]!.code}${lignes.length > 1 ? ` → ${lignes[lignes.length - 1]!.code}` : ''}.`,
  };
}

/** Nouveau prix d'une taille, dès aujourd'hui. Les contrats signés gardent le leur. */
export async function changerPrix(_precedent: Resultat | null, form: FormData): Promise<Resultat> {
  const categorie_id = texte(form.get('categorie_id'), 40);
  const prix = texte(form.get('prix'), 20);
  const montant = versCentimes(prix);
  if (!categorie_id) return { ok: false, erreur: 'Taille introuvable.' };
  if (montant === null) return { ok: false, erreur: 'Prix invalide. Exemples acceptés : 89 ou 89,50.' };

  // Deuxième changement le même jour : on corrige le prix du jour au lieu
  // d'empiler deux tarifs ouverts à la même date.
  const client = await serveur();
  const aujourdhui = aujourdhuiIso();
  const { data: corriges } = await client
    .from('tarif')
    .update({ montant_mensuel_cents: montant })
    .eq('categorie_id', categorie_id)
    .eq('applicable_du', aujourdhui)
    .is('applicable_au', null)
    .select('id');
  if (corriges?.length) {
    revalidatePath('/parametrage');
    return { ok: true, message: 'Prix mis à jour.' };
  }

  const f = new FormData();
  f.set('categorie_id', categorie_id);
  f.set('montant', prix);
  f.set('applicable_du', aujourdhui);
  const r = await creerTarif(null, f);
  return r.ok ? { ok: true, message: 'Prix mis à jour.' } : r;
}
