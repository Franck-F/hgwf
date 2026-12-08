/**
 * Lecture du parc pour les écrans : box, tailles, tarifs en cours et contrats,
 * en une passe. La disponibilité se calcule ensuite, en mémoire, pour la date
 * demandée (voir lib/disponibilite.ts) : le parc d'un entrepôt tient en
 * quelques centaines de lignes, et une seule lecture garde tous les écrans
 * d'accord entre eux.
 */
import 'server-only';
import { serveur } from './supabase-serveur';
import {
  disponibilite,
  estHorsService,
  type ContratPourCalcul,
  type Disponibilite,
} from './disponibilite';

export type BoxParc = {
  id: string;
  code: string;
  etage: string | null;
  statut: string;
  note: string | null;
  site_id: string;
  site_nom: string;
  categorie_id: string;
  categorie_nom: string;
  surface_m2: number | null;
  /** Loyer mensuel du tarif en cours de sa taille, en centimes. */
  tarif_cents: number | null;
};

export type ContratParc = ContratPourCalcul & {
  reference: string;
  client_id: string;
  client_nom: string;
  statut: string;
  fin_effective: string | null;
  fin_prevue: string | null;
  loyer_mensuel_cents: number;
  depot_garantie_cents: number;
  preavis_jours: number;
};

export type Categorie = {
  id: string;
  nom: string;
  surface_m2: number | null;
  tarif_cents: number | null;
};

export type Parc = {
  box: BoxParc[];
  categories: Categorie[];
  contrats: ContratParc[];
  contratsParBox: Map<string, ContratParc[]>;
  /** Tous les box, retirés compris : pour nommer le box d'un ancien contrat. */
  codes: Map<string, { code: string; categorie_nom: string }>;
  sites: number;
  tarifs: number;
};

type ClientJoint = { nom: string; raison_sociale: string | null; type: string } | null;

export function nomClient(c: ClientJoint): string {
  if (!c) return 'Client inconnu';
  return c.type === 'societe' ? (c.raison_sociale ?? c.nom) : c.nom;
}

export async function chargerParc(): Promise<Parc> {
  const client = await serveur();

  const [boxRep, catRep, tarifRep, contratRep, siteRep] = await Promise.all([
    client
      .from('box')
      .select('id, code, etage, statut, note, site_id, categorie_id, site(nom), categorie_box(nom, surface_m2)')
      .is('archive_le', null)
      .order('code'),
    client
      .from('categorie_box')
      .select('id, nom, surface_m2')
      .is('archive_le', null)
      .order('surface_m2', { nullsFirst: false }),
    client
      .from('tarif')
      .select('categorie_id, montant_mensuel_cents, applicable_du, applicable_au')
      .is('applicable_au', null)
      .order('applicable_du', { ascending: false }),
    client
      .from('contrat')
      .select(
        'id, reference, client_id, box_id, debut, fin_prevue, fin_effective, statut, loyer_mensuel_cents, depot_garantie_cents, preavis_jours, client(nom, raison_sociale, type)',
      )
      .order('debut'),
    client.from('site').select('id').is('archive_le', null),
  ]);

  const tarifParCategorie = new Map<string, number>();
  for (const t of (tarifRep.data ?? []) as { categorie_id: string; montant_mensuel_cents: number }[]) {
    if (!tarifParCategorie.has(t.categorie_id)) tarifParCategorie.set(t.categorie_id, t.montant_mensuel_cents);
  }

  type BoxBrut = {
    id: string;
    code: string;
    etage: string | null;
    statut: string;
    note: string | null;
    site_id: string;
    categorie_id: string;
    site: { nom: string } | null;
    categorie_box: { nom: string; surface_m2: number | null } | null;
  };

  const bruts = (boxRep.data ?? []) as unknown as BoxBrut[];
  const codes = new Map(
    bruts.map((b) => [b.id, { code: b.code, categorie_nom: b.categorie_box?.nom ?? 'Taille inconnue' }]),
  );

  const box: BoxParc[] = bruts
    // Un box retiré du parc n'est plus proposé nulle part ; il garde son
    // historique, consultable depuis le paramétrage.
    .filter((b) => b.statut !== 'retire')
    .map((b) => ({
      id: b.id,
      code: b.code,
      etage: b.etage,
      statut: b.statut,
      note: b.note,
      site_id: b.site_id,
      site_nom: b.site?.nom ?? 'Entrepôt',
      categorie_id: b.categorie_id,
      categorie_nom: b.categorie_box?.nom ?? 'Taille inconnue',
      surface_m2: b.categorie_box?.surface_m2 ?? null,
      tarif_cents: tarifParCategorie.get(b.categorie_id) ?? null,
    }))
    .sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));

  type ContratBrut = Omit<ContratParc, 'fin' | 'client_nom'> & { client: ClientJoint };

  const contrats: ContratParc[] = ((contratRep.data ?? []) as unknown as ContratBrut[]).map((c) => ({
    ...c,
    // Même règle que la contrainte d'exclusion de la base.
    fin: c.fin_effective ?? c.fin_prevue ?? null,
    client_nom: nomClient(c.client),
  }));

  const contratsParBox = new Map<string, ContratParc[]>();
  for (const c of contrats) {
    const liste = contratsParBox.get(c.box_id) ?? [];
    liste.push(c);
    contratsParBox.set(c.box_id, liste);
  }

  const categories: Categorie[] = ((catRep.data ?? []) as { id: string; nom: string; surface_m2: number | null }[]).map(
    (c) => ({ ...c, tarif_cents: tarifParCategorie.get(c.id) ?? null }),
  );

  return {
    box,
    categories,
    contrats,
    contratsParBox,
    codes,
    sites: (siteRep.data ?? []).length,
    tarifs: tarifParCategorie.size,
  };
}

export type BoxDispo = BoxParc & { dispo: Disponibilite; contrats: ContratParc[] };

/** Chaque box avec sa disponibilité à la date donnée. */
export function etatDuParc(parc: Parc, date: string): BoxDispo[] {
  return parc.box.map((b) => {
    const contrats = parc.contratsParBox.get(b.id) ?? [];
    return { ...b, contrats, dispo: disponibilite(b, contrats, date) };
  });
}

/** Le contrat en cours d'un box, avec le nom du client (pour les libellés). */
export function contratParId(liste: ContratParc[], id: string | undefined): ContratParc | undefined {
  return id ? liste.find((c) => c.id === id) : undefined;
}

export { estHorsService };
