/**
 * Parc : l'équipe y déclare ses entrepôts elle-même. Chaque entrepôt a ses
 * box, la page aussi : un bloc par entrepôt, avec ses box taille par taille,
 * leur prix modifiable sur la ligne, et son « Ajouter des box ». Un nouvel
 * entrepôt se crée avec ses premières box, dans le même formulaire.
 */
import { serveur } from '@/lib/supabase-serveur';
import Cadre from '@/composants/Cadre';
import AssistantParc from '@/composants/AssistantParc';
import AjoutBox from '@/composants/AjoutBox';
import ChangerPrix from '@/composants/ChangerPrix';
import { euros, pluriel } from '@/lib/charte';
import { geminiConfigure } from '@/lib/gemini';

export const dynamic = 'force-dynamic';

type Site = { id: string; nom: string; adresse: string; ville: string | null };
type Categorie = { id: string; nom: string; surface_m2: number | null };
type Tarif = {
  id: string;
  categorie_id: string;
  montant_mensuel_cents: number;
  applicable_du: string;
  applicable_au: string | null;
};
type BoxLigne = { id: string; code: string; categorie_id: string; site_id: string; etage: string | null; statut: string };

const trier = (codes: string[]) => [...codes].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));

/** « A-01 → A-12, B-01 → B-04 » : les codes d'une taille, par début de code. */
function plages(codes: string[]): string {
  const parPrefixe = new Map<string, string[]>();
  for (const c of trier(codes)) {
    const p = /^(.*?)\d+$/.exec(c)?.[1] ?? c;
    parPrefixe.set(p, [...(parPrefixe.get(p) ?? []), c]);
  }
  return [...parPrefixe.values()]
    .map((l) => (l.length > 1 ? `${l[0]} → ${l[l.length - 1]}` : l[0]))
    .join(', ');
}

export default async function Parametrage() {
  const client = await serveur();

  const [sites, categories, tarifs, box] = await Promise.all([
    client.from('site').select('id, nom, adresse, ville').is('archive_le', null).order('nom'),
    client
      .from('categorie_box')
      .select('id, nom, surface_m2')
      .is('archive_le', null)
      .order('surface_m2', { nullsFirst: false }),
    client
      .from('tarif')
      .select('id, categorie_id, montant_mensuel_cents, applicable_du, applicable_au')
      .order('applicable_du', { ascending: false }),
    client.from('box').select('id, code, categorie_id, site_id, etage, statut').is('archive_le', null),
  ]);

  const lesSites = (sites.data ?? []) as Site[];
  const lesCategories = (categories.data ?? []) as Categorie[];
  const lesTarifs = (tarifs.data ?? []) as Tarif[];
  const lesBox = ((box.data ?? []) as BoxLigne[]).filter((b) => b.statut !== 'retire');

  // Prix courant par taille : le plus récent encore ouvert.
  const prix = new Map<string, number>();
  for (const t of lesTarifs) {
    if (!prix.has(t.categorie_id) && !t.applicable_au) prix.set(t.categorie_id, t.montant_mensuel_cents);
  }

  // Les box sont dans un entrepôt : la page se lit entrepôt par entrepôt,
  // chacun avec ses tailles, leurs prix, et son propre « Ajouter des box ».
  const locaux = lesSites.map((site) => {
    const siens = lesBox.filter((b) => b.site_id === site.id);
    const tailles = lesCategories.map((c) => ({
      id: c.id,
      nom: c.nom,
      prixCents: prix.get(c.id) ?? null,
      box: siens.filter((b) => b.categorie_id === c.id),
    }));
    return { site, nombre: siens.length, codes: siens.map((b) => b.code), tailles };
  });

  // Pour un nouvel entrepôt : toutes les tailles, aucun code encore pris.
  const taillesVierges = lesCategories.map((c) => ({
    id: c.id,
    nom: c.nom,
    prixCents: prix.get(c.id) ?? null,
    codes: [] as string[],
  }));

  return (
    <Cadre actif="/parametrage">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Parc</h1>
          {lesSites.length ? (
            <p className="sous-titre">
              {pluriel(lesBox.length, 'box', 'box')} · {pluriel(lesSites.length, 'entrepôt')}
            </p>
          ) : null}
        </div>
      </header>

      {locaux.map(({ site, nombre, codes, tailles }) => (
        <section className="section local-bloc" aria-labelledby={`local-${site.id}`} key={site.id}>
          <div className="section-entete section-entete-pile">
            <h2 className="section-titre" id={`local-${site.id}`}>
              {site.nom}
            </h2>
            <p className="local-adresse">
              <i className="ph ph-map-pin" aria-hidden="true" />
              {[site.adresse, site.ville].filter(Boolean).join(', ')}
              {nombre ? ` · ${pluriel(nombre, 'box', 'box')}` : ''}
            </p>
          </div>

          {nombre ? (
            <ul className="liste">
              {tailles
                .filter((t) => t.box.length)
                .map((t) => {
                  const maintenance = t.box.filter((b) => b.statut === 'maintenance').length;
                  return (
                    <li className="rangee rangee-avec-action" key={t.id}>
                      <span>
                        <span className="rangee-titre">{t.nom}</span>
                        <span className="rangee-detail">
                          {pluriel(t.box.length, 'box', 'box')} · {plages(t.box.map((b) => b.code))}
                          {maintenance ? ` · ${maintenance} en maintenance` : ''}
                        </span>
                      </span>
                      <span className="rangee-fin rangee-fin-pile">
                        {t.prixCents !== null ? (
                          <span className="rangee-valeur">{euros(t.prixCents)} / mois</span>
                        ) : (
                          <span className="pastille etat-erreur">Sans prix</span>
                        )}
                        <ChangerPrix categorieId={t.id} nom={t.nom} prixCents={t.prixCents} />
                      </span>
                    </li>
                  );
                })}
            </ul>
          ) : null}

          <details className="depliant depliant-ajout" open={nombre === 0}>
            <summary>
              <span className="depliant-icone depliant-icone-douce" aria-hidden="true">
                <i className="ph ph-plus" />
              </span>
              <span>Ajouter des box</span>
              <i className="ph ph-caret-right chevron-depliant" aria-hidden="true" />
            </summary>
            <div className="depliant-corps">
              <AjoutBox
                siteId={site.id}
                tailles={tailles.map((t) => ({ id: t.id, nom: t.nom, prixCents: t.prixCents, codes: t.box.map((b) => b.code) }))}
                codes={codes}
              />
            </div>
          </details>
        </section>
      ))}

      {lesSites.length === 0 ? (
        <>
          <section className="section">
            <div className="carte">
              <h2 className="carte-titre">Votre entrepôt et ses box</h2>
              <AjoutBox siteId={null} tailles={taillesVierges} codes={[]} />
            </div>
          </section>
          <section className="section">
            <AssistantParc disponible={geminiConfigure()} />
          </section>
        </>
      ) : (
        <section className="section">
          <details className="depliant depliant-ajout">
            <summary>
              <span className="depliant-icone depliant-icone-douce" aria-hidden="true">
                <i className="ph ph-buildings" />
              </span>
              <span>Ajouter un entrepôt</span>
              <i className="ph ph-caret-right chevron-depliant" aria-hidden="true" />
            </summary>
            <div className="depliant-corps">
              <AjoutBox siteId={null} tailles={taillesVierges} codes={[]} />
            </div>
          </details>
        </section>
      )}
    </Cadre>
  );
}
