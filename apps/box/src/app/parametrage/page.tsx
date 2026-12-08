/**
 * Parc : l'équipe y déclare son entrepôt elle-même. Un seul formulaire,
 * « Ajouter des box », suffit : il crée au besoin le local et la taille avec
 * son prix. Au-dessus, ce qui existe déjà, taille par taille, avec son prix
 * modifiable sur la ligne.
 */
import { serveur } from '@/lib/supabase-serveur';
import Cadre from '@/composants/Cadre';
import FormulaireAction from '@/composants/FormulaireAction';
import AssistantParc from '@/composants/AssistantParc';
import AjoutBox from '@/composants/AjoutBox';
import ChangerPrix from '@/composants/ChangerPrix';
import { creerSite } from './actions';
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

  const boxParTaille = new Map<string, BoxLigne[]>();
  for (const b of lesBox) boxParTaille.set(b.categorie_id, [...(boxParTaille.get(b.categorie_id) ?? []), b]);

  const tailles = lesCategories.map((c) => ({
    id: c.id,
    nom: c.nom,
    prixCents: prix.get(c.id) ?? null,
    codes: (boxParTaille.get(c.id) ?? []).map((b) => b.code),
  }));

  return (
    <Cadre actif="/parametrage">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Parc</h1>
          {lesBox.length ? (
            <p className="sous-titre">
              {pluriel(lesBox.length, 'box', 'box')} · {pluriel(lesCategories.length, 'taille')}
            </p>
          ) : null}
        </div>
      </header>

      {lesCategories.length > 0 ? (
        <section className="section" aria-labelledby="titre-tailles">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-tailles">
              Vos box
            </h2>
          </div>
          <ul className="liste">
            {tailles.map((t) => {
              const siens = boxParTaille.get(t.id) ?? [];
              const maintenance = siens.filter((b) => b.statut === 'maintenance').length;
              return (
                <li className="rangee rangee-avec-action" key={t.id}>
                  <span>
                    <span className="rangee-titre">{t.nom}</span>
                    <span className="rangee-detail">
                      {siens.length ? `${pluriel(siens.length, 'box', 'box')} · ${plages(t.codes)}` : 'Aucun box'}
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
        </section>
      ) : null}

      <section className="section">
        <AjoutBox sites={lesSites.map((s) => ({ id: s.id, nom: s.nom }))} tailles={tailles} codes={lesBox.map((b) => b.code)} />
      </section>

      {lesBox.length === 0 ? (
        <section className="section">
          <AssistantParc disponible={geminiConfigure()} />
        </section>
      ) : null}

      {lesSites.length > 0 ? (
        <section className="section" aria-labelledby="titre-local">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-local">
              {lesSites.length > 1 ? 'Locaux' : 'Local'}
            </h2>
          </div>
          <ul className="liste">
            {lesSites.map((s) => (
              <li className="rangee" key={s.id}>
                <span>
                  <span className="rangee-titre">{s.nom}</span>
                  <span className="rangee-detail">{[s.adresse, s.ville].filter(Boolean).join(', ')}</span>
                </span>
                <span className="rangee-fin">
                  <span className="rangee-valeur">
                    {pluriel(lesBox.filter((b) => b.site_id === s.id).length, 'box', 'box')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <details className="depliant depliant-ajout">
            <summary>
              <span className="depliant-icone depliant-icone-douce" aria-hidden="true">
                <i className="ph ph-plus" />
              </span>
              <span>Ajouter un autre local</span>
              <i className="ph ph-caret-right chevron-depliant" aria-hidden="true" />
            </summary>
            <div className="depliant-corps">
              <FormulaireAction
                action={creerSite}
                bouton="Ajouter le local"
                champs={[
                  { nom: 'nom', libelle: 'Nom du local', obligatoire: true, colonnes: 2 },
                  { nom: 'adresse', libelle: 'Adresse', type: 'adresse', obligatoire: true, colonnes: 2 },
                  { nom: 'code_postal', libelle: 'Code postal' },
                  { nom: 'ville', libelle: 'Ville' },
                ]}
              />
            </div>
          </details>
        </section>
      ) : null}
    </Cadre>
  );
}
