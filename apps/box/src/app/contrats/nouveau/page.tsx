/**
 * Nouveau contrat, en partant de la question du client au téléphone :
 * « à partir de quand ? ». La date choisie, seuls les box libres sur toute la
 * période sont proposés, avec leur prix ; on choisit ensuite le client et on
 * ajuste les conditions.
 */
import Link from 'next/link';
import Cadre from '@/composants/Cadre';
import NouveauContrat, { type BoxChoix } from '@/composants/NouveauContrat';
import { chargerParc, nomClient } from '@/lib/parc';
import { estHorsService } from '@/lib/disponibilite';
import { aujourdhuiIso } from '@/lib/echeances';
import { serveur } from '@/lib/supabase-serveur';

export const dynamic = 'force-dynamic';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function PageNouveauContrat({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const lire = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
  const aujourdhui = aujourdhuiIso();
  const debutLu = lire(sp.debut);
  const debut = debutLu && DATE.test(debutLu) ? debutLu : aujourdhui;

  const [parc, client] = await Promise.all([chargerParc(), serveur()]);
  const { data: clientsData } = await client
    .from('client')
    .select('id, nom, raison_sociale, type')
    .is('archive_le', null)
    .order('nom');

  const clients = ((clientsData ?? []) as { id: string; nom: string; raison_sociale: string | null; type: string }[])
    .map((c) => ({ id: c.id, nom: nomClient(c) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  // Un seul local : l'étage suffit à situer le box sur sa porte.
  const plusieursSites = new Set(parc.box.map((b) => b.site_id)).size > 1;
  const box: BoxChoix[] = parc.box.map((b) => ({
    id: b.id,
    code: b.code,
    lieu: [plusieursSites ? b.site_nom : null, b.etage].filter(Boolean).join(' · '),
    categorie_id: b.categorie_id,
    categorie_nom: b.categorie_nom,
    tarif_cents: b.tarif_cents,
    horsService: estHorsService(b),
    contrats: (parc.contratsParBox.get(b.id) ?? []).map((c) => ({
      id: c.id,
      box_id: c.box_id,
      debut: c.debut,
      fin: c.fin,
    })),
  }));

  const boxLu = lire(sp.box);
  const clientLu = lire(sp.client);

  return (
    <Cadre actif="/contrats">
      <Link className="fil" href="/contrats">
        <i className="ph ph-caret-left" aria-hidden="true" />
        Contrats
      </Link>
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Nouveau contrat</h1>
          <p className="sous-titre">La date d’abord : seuls les box libres sur toute la période vous sont proposés.</p>
        </div>
      </header>

      {box.length === 0 ? (
        <div className="vide">
          <i className="ph ph-warehouse vide-icone" aria-hidden="true" />
          <h2 className="vide-titre">Aucun box déclaré</h2>
          <p className="vide-texte">Ajoutez les box de l’entrepôt avant de créer un contrat.</p>
          <Link className="bouton bouton-grand" href="/parametrage">
            Déclarer le parc
          </Link>
        </div>
      ) : (
        <NouveauContrat
          box={box}
          categories={parc.categories.map((c) => ({ id: c.id, nom: c.nom }))}
          clients={clients}
          aujourdhui={aujourdhui}
          debutInitial={debut}
          boxInitial={box.some((b) => b.id === boxLu) ? boxLu : undefined}
          clientInitial={clients.some((c) => c.id === clientLu) ? clientLu : undefined}
        />
      )}
    </Cadre>
  );
}
