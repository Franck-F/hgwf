/**
 * Mode démo, pour le développement local uniquement.
 *
 * Il remplace la base par un parc fictif et ouvre l'application sans
 * connexion, pour voir les écrans pleins sans toucher aux vraies données ni
 * à un vrai compte. Deux verrous, et les deux sont nécessaires :
 *   - `next dev` (NODE_ENV = development) : un build de production, donc
 *     Vercel, ne peut jamais l'activer ;
 *   - `BOX_DEMO=1` posé à la main dans le terminal.
 *
 * Lancer : `BOX_DEMO=1 pnpm --filter box dev`, puis http://localhost:3002.
 *
 * Rien n'est jamais écrit : toute écriture répond par une erreur lisible.
 * Les noms sont manifestement fictifs, pour qu'aucune capture d'écran ne
 * passe pour un vrai client (voir le commit 9ae6f01).
 */
import { ajouterJours } from './disponibilite';
import { aujourdhuiIso, echeancesDuContrat } from './echeances';

export const modeDemo = process.env.NODE_ENV === 'development' && process.env.BOX_DEMO === '1';

type Ligne = Record<string, unknown>;

const REFUS = { message: 'Mode démo : rien n’est enregistré.', code: 'demo' };

/** Parc fictif, daté par rapport au jour où on le regarde, pour rester parlant. */
function jeuDeDonnees(): Record<string, Ligne[]> {
  const j = (n: number) => ajouterJours(aujourdhuiIso(), n);

  const site = { id: 'site-1', nom: 'Entrepôt démo', adresse: '0 rue de l’Exemple', code_postal: '00000', ville: 'Ville démo', horaires: 'Du lundi au samedi, 8 h – 19 h', archive_le: null };
  const gabarits = [
    { id: 'cat-2', nom: '2 m²', surface_m2: 2, volume_m3: 5, description: 'Quelques cartons, un vélo', archive_le: null },
    { id: 'cat-4', nom: '4 m²', surface_m2: 4, volume_m3: 10, description: 'Un studio', archive_le: null },
    { id: 'cat-8', nom: '8 m²', surface_m2: 8, volume_m3: 20, description: 'Un trois-pièces', archive_le: null },
  ];
  const tarifs = [
    { id: 't-2', categorie_id: 'cat-2', montant_mensuel_cents: 4900, applicable_du: j(-300), applicable_au: null },
    { id: 't-4', categorie_id: 'cat-4', montant_mensuel_cents: 7900, applicable_du: j(-300), applicable_au: null },
    { id: 't-8', categorie_id: 'cat-8', montant_mensuel_cents: 12900, applicable_du: j(-300), applicable_au: null },
    { id: 't-8a', categorie_id: 'cat-8', montant_mensuel_cents: 11900, applicable_du: j(-700), applicable_au: j(-301) },
  ];

  const box: Ligne[] = [];
  const serie = (prefixe: string, n: number, cat: (typeof gabarits)[number], etage: string) => {
    for (let i = 1; i <= n; i += 1) {
      const code = `${prefixe}${String(i).padStart(2, '0')}`;
      box.push({ id: `box-${code}`, site_id: site.id, categorie_id: cat.id, code, etage, statut: 'disponible', note: null, archive_le: null, site: { nom: site.nom }, categorie_box: { nom: cat.nom, surface_m2: cat.surface_m2 } });
    }
  };
  serie('A-', 10, gabarits[0]!, 'Rez-de-chaussée');
  serie('B-', 8, gabarits[1]!, 'Rez-de-chaussée');
  serie('C-', 6, gabarits[2]!, 'Étage 1');
  const maintenance = box.find((b) => b.code === 'C-06');
  if (maintenance) maintenance.statut = 'maintenance';

  const clients = [
    { id: 'cl-1', type: 'particulier', nom: 'Client démo Alpha', raison_sociale: null, email: 'alpha@exemple.test', telephone: '00 00 00 00 01', adresse: '1 rue de la Démo', code_postal: '00000', ville: 'Ville démo', note: 'Préfère être appelé le matin.', cree_le: j(-280), archive_le: null },
    { id: 'cl-2', type: 'particulier', nom: 'Client démo Bravo', raison_sociale: null, email: 'bravo@exemple.test', telephone: null, ville: 'Ville démo', cree_le: j(-200), archive_le: null },
    { id: 'cl-3', type: 'societe', nom: 'Contact démo', raison_sociale: 'Société Démo SARL', siret: '00000000000000', email: 'societe@exemple.test', telephone: '00 00 00 00 03', adresse: '2 avenue de la Démo', code_postal: '00000', ville: 'Ville démo', cree_le: j(-150), archive_le: null },
    { id: 'cl-4', type: 'particulier', nom: 'Client démo Delta', raison_sociale: null, email: null, telephone: '00 00 00 00 04', ville: null, cree_le: j(-90), archive_le: null },
    { id: 'cl-5', type: 'particulier', nom: 'Client démo Écho', raison_sociale: null, email: 'echo@exemple.test', telephone: null, ville: 'Ville démo', cree_le: j(-20), archive_le: null },
    { id: 'cl-6', type: 'particulier', nom: 'Client démo Foxtrot', raison_sociale: null, email: 'foxtrot@exemple.test', telephone: null, ville: null, cree_le: j(-5), archive_le: null },
  ];

  // [box, client, début, fin effective, fin prévue, statut, loyer]
  const plan: [string, string, number, number | null, number | null, string, number][] = [
    ['A-01', 'cl-1', -260, null, null, 'actif', 4900],
    ['A-02', 'cl-2', -180, 12, null, 'termine', 4900],
    ['A-04', 'cl-4', -80, null, 95, 'actif', 4500],
    ['A-07', 'cl-5', 6, null, null, 'actif', 4900],
    ['B-01', 'cl-3', -140, null, null, 'actif', 7900],
    ['B-02', 'cl-3', -140, null, null, 'actif', 7900],
    ['B-03', 'cl-1', -400, -120, null, 'termine', 7900],
    ['B-05', 'cl-6', -3, null, 40, 'actif', 7900],
    ['B-06', 'cl-2', 45, null, null, 'actif', 7900],
    ['C-01', 'cl-4', -60, 21, null, 'termine', 12900],
    ['C-02', 'cl-5', -15, null, null, 'actif', 12900],
  ];
  const contrats = plan.map(([code, clientId, debut, finEff, finPrevue, statut, loyer], i) => {
    const b = box.find((x) => x.code === code)!;
    const cl = clients.find((x) => x.id === clientId)!;
    return {
      id: `k-${i + 1}`,
      reference: `BOX-DEMO-${String(i + 1).padStart(2, '0')}`,
      client_id: clientId,
      box_id: b.id,
      debut: j(debut),
      fin_effective: finEff === null ? null : j(finEff),
      fin_prevue: finPrevue === null ? null : j(finPrevue),
      preavis_jours: 30,
      loyer_mensuel_cents: loyer,
      depot_garantie_cents: loyer,
      statut,
      note: null,
      cree_le: j(debut - 2),
      client: { nom: cl.nom, raison_sociale: cl.raison_sociale, type: cl.type, email: cl.email, telephone: cl.telephone },
      box: { code, categorie_box: b.categorie_box },
    };
  });
  for (const k of contrats) {
    const b = box.find((x) => x.id === k.box_id)!;
    if (b.statut !== 'maintenance' && k.debut <= j(0) && (!k.fin_effective || k.fin_effective > j(0))) b.statut = 'occupe';
  }

  // Loyers de toute la durée des contrats, réglés sauf exceptions choisies pour
  // montrer chaque état de paiement : à jour, payé en retard, tranche reçue,
  // échéance proche, en retard, retard important.
  const premierDuMois = `${j(0).slice(0, 7)}-01`;
  const decalerMois = (debut: string, n: number) => {
    const [a, m] = debut.split('-').map(Number);
    const total = (a ?? 2026) * 12 + ((m ?? 1) - 1) + n;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
  };
  const moisPrecedent = decalerMois(premierDuMois, -1);
  const moisAvant = decalerMois(premierDuMois, -2);
  const finMois = (debut: string) => {
    const [a, m] = debut.split('-').map(Number);
    return `${debut.slice(0, 8)}${new Date(Date.UTC(a ?? 2026, m ?? 1, 0)).getUTCDate()}`;
  };
  const horodatage = (iso: string) => `${iso}T07:00:00Z`;

  // [contrat, mois, statut, relancé le, tranche reçue (centimes)]
  // [contrat, mois, jours de retard au paiement] : réglés, mais après l'échéance.
  const tardifs: [string, string, number][] = [
    ['k-1', decalerMois(premierDuMois, -4), 9],
    ['k-5', decalerMois(premierDuMois, -3), 16],
    ['k-3', moisAvant, 4],
  ];

  const exceptions: [string, string, 'due', string | null, number][] = [
    ['k-2', moisPrecedent, 'due', j(-3), 0], // en retard, relancé
    ['k-5', moisAvant, 'due', ajouterJours(finMois(moisAvant), 5), 0], // retard important
    ['k-5', moisPrecedent, 'due', null, 0],
    ['k-3', moisPrecedent, 'due', null, 2500], // en retard, une tranche reçue
    ['k-11', premierDuMois, 'due', null, 5000], // à jour, acompte sur le mois en cours
  ];

  const echeances: Ligne[] = [];
  const reglements: Ligne[] = [];
  for (const k of contrats) {
    if (k.debut >= premierDuMois) continue;
    const periodes = echeancesDuContrat({
      debut: k.debut,
      fin: k.fin_effective,
      loyerMensuelCents: k.loyer_mensuel_cents,
      jusquA: finMois(premierDuMois),
    });
    for (const p of periodes) {
      const debut = `${p.periode_debut.slice(0, 7)}-01`;
      const exception = exceptions.find(([id, mois]) => id === k.id && mois === debut);
      const tardif = tardifs.find(([id, mois]) => id === k.id && mois === debut);
      const statut = exception ? 'due' : debut === premierDuMois && k.id !== 'k-1' ? 'due' : 'payee';
      const id = `e-${k.id}-${debut}`;
      echeances.push({
        id,
        contrat_id: k.id,
        ...p,
        statut,
        relance_envoyee_le: exception?.[3] ? horodatage(exception[3]) : tardif ? horodatage(ajouterJours(p.periode_fin, 5)) : null,
        paye_le: statut !== 'payee' ? null : tardif ? ajouterJours(p.periode_fin, tardif[2]) : ajouterJours(p.periode_debut, 3),
        moyen_paiement: statut === 'payee' ? 'Virement' : null,
        note: null,
        cree_le: debut,
        contrat: { reference: k.reference, client_id: k.client_id, box_id: k.box_id, client: k.client, box: { code: k.box.code } },
      });
      if (exception?.[4]) {
        reglements.push({ id: `r-${id}`, echeance_id: id, montant_cents: exception[4], paye_le: ajouterJours(debut, 4), moyen_paiement: 'Espèces' });
      }
    }
  }

  // Échéance proche : le premier loyer d'un contrat récent, à régler sous 5 jours.
  const recent = contrats.find((k) => k.id === 'k-8');
  if (recent) {
    echeances.push({
      id: 'e-k-8-entree',
      contrat_id: recent.id,
      periode_debut: recent.debut,
      periode_fin: j(5),
      montant_cents: recent.loyer_mensuel_cents,
      jours_factures: 9,
      jours_periode: 30,
      statut: 'due',
      relance_envoyee_le: null,
      paye_le: null,
      moyen_paiement: null,
      note: null,
      cree_le: recent.debut,
      contrat: { reference: recent.reference, client_id: recent.client_id, box_id: recent.box_id, client: recent.client, box: { code: recent.box.code } },
    });
  }

  const mouvements: Ligne[] = contrats.flatMap((k, i) => {
    const liste: Ligne[] = [];
    if (k.debut <= j(0)) liste.push({ id: i * 2 + 1, survenu_le: `${k.debut}T09:00:00Z`, type: 'entree', box_id: k.box_id, contrat_id: k.id, client_id: k.client_id, auteur: null, detail: `Entrée dans le box ${k.box.code} — contrat ${k.reference}` });
    if (k.fin_effective) liste.push({ id: i * 2 + 2, survenu_le: `${j(-2)}T10:00:00Z`, type: 'sortie', box_id: k.box_id, contrat_id: k.id, client_id: k.client_id, auteur: null, detail: `Sortie programmée du box ${k.box.code} — contrat ${k.reference}` });
    return liste;
  });
  mouvements.push({ id: 999, survenu_le: `${j(-1)}T15:00:00Z`, type: 'maintenance', box_id: 'box-C-06', contrat_id: null, client_id: null, auteur: null, detail: 'Box C-06 mis en maintenance — porte à régler' });

  return {
    site: [site],
    categorie_box: gabarits,
    tarif: tarifs,
    box,
    client: clients,
    contrat: contrats,
    echeance: echeances,
    reglement: reglements,
    mouvement: mouvements,
  };
}

/** Requête factice : assez de PostgREST pour les lectures des écrans, aucune écriture. */
class Requete implements PromiseLike<{ data: unknown; error: unknown; count: number | null }> {
  private filtres: ((l: Ligne) => boolean)[] = [];
  private tri: { col: string; asc: boolean }[] = [];
  private max: number | null = null;
  private tete = false;
  private ecriture = false;

  constructor(private lignes: Ligne[]) {}

  select(_colonnes?: string, options?: { head?: boolean; count?: string }) {
    if (options?.head) this.tete = true;
    return this;
  }
  is(col: string, val: null) {
    this.filtres.push((l) => (l[col] ?? null) === val);
    return this;
  }
  eq(col: string, val: unknown) {
    this.filtres.push((l) => l[col] === val);
    return this;
  }
  neq(col: string, val: unknown) {
    this.filtres.push((l) => l[col] !== val);
    return this;
  }
  lt(col: string, val: string) {
    this.filtres.push((l) => String(l[col] ?? '') < val);
    return this;
  }
  lte(col: string, val: string) {
    this.filtres.push((l) => String(l[col] ?? '') <= val);
    return this;
  }
  gt(col: string, val: string) {
    this.filtres.push((l) => String(l[col] ?? '') > val);
    return this;
  }
  gte(col: string, val: string) {
    this.filtres.push((l) => String(l[col] ?? '') >= val);
    return this;
  }
  in(col: string, vals: unknown[]) {
    this.filtres.push((l) => vals.includes(l[col]));
    return this;
  }
  not(col: string, _op: 'is', _val: null) {
    this.filtres.push((l) => (l[col] ?? null) !== null);
    return this;
  }
  order(col: string, options?: { ascending?: boolean }) {
    this.tri.push({ col, asc: options?.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  insert() {
    this.ecriture = true;
    return this;
  }
  update() {
    this.ecriture = true;
    return this;
  }
  upsert() {
    this.ecriture = true;
    return this;
  }
  delete() {
    this.ecriture = true;
    return this;
  }

  private resultat() {
    if (this.ecriture) return { data: null, error: REFUS, count: null };
    let rows = this.lignes.filter((l) => this.filtres.every((f) => f(l)));
    for (const { col, asc } of [...this.tri].reverse()) {
      rows = [...rows].sort((a, b) => {
        const x = a[col] ?? '';
        const y = b[col] ?? '';
        return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
      });
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    return { data: this.tete ? null : rows, error: null, count: rows.length };
  }

  maybeSingle() {
    const r = this.resultat();
    return Promise.resolve({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data });
  }
  single() {
    return this.maybeSingle();
  }
  then<A = { data: unknown; error: unknown; count: number | null }, B = never>(
    ok?: ((v: { data: unknown; error: unknown; count: number | null }) => A | PromiseLike<A>) | null,
    ko?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.resultat()).then(ok, ko);
  }
}

export function clientDemo() {
  const donnees = jeuDeDonnees();
  return {
    from: (table: string) => new Requete(donnees[table] ?? []),
    auth: {
      getUser: async () => ({ data: { user: { id: 'demo', email: 'demo@exemple.test' } }, error: null }),
      signOut: async () => ({ error: null }),
    },
  };
}
