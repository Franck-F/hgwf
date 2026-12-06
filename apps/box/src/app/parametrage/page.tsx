/**
 * Parc : c'est ici que l'équipe déclare son entrepôt elle-même — local,
 * tailles, tarifs, box. Aucune de ces valeurs n'est écrite dans le code.
 *
 * L'ordre des sections suit les dépendances : un box a besoin d'un local et
 * d'une taille, une taille a besoin d'exister avant d'avoir un tarif. Chaque
 * section montre d'abord ce qui existe ; l'ajout reste dans un dépliant,
 * ouvert d'office tant que la section est vide.
 */
import Link from 'next/link';
import { serveur } from '@/lib/supabase-serveur';
import Cadre from '@/composants/Cadre';
import FormulaireAction from '@/composants/FormulaireAction';
import AssistantParc from '@/composants/AssistantParc';
import { creerBox, creerCategorie, creerSite, creerTarif } from './actions';
import { dateCourte, euros, pluriel } from '@/lib/charte';
import { aujourdhuiIso } from '@/lib/echeances';
import { geminiConfigure } from '@/lib/gemini';

export const dynamic = 'force-dynamic';

type Site = { id: string; nom: string; adresse: string; ville: string | null };
type Categorie = { id: string; nom: string; surface_m2: number | null; volume_m3: number | null };
type Tarif = {
  id: string;
  categorie_id: string;
  montant_mensuel_cents: number;
  applicable_du: string;
  applicable_au: string | null;
};
type BoxLigne = { id: string; code: string; categorie_id: string; site_id: string; etage: string | null; statut: string };

export default async function Parametrage() {
  const client = await serveur();

  const [sites, categories, tarifs, box] = await Promise.all([
    client.from('site').select('id, nom, adresse, ville').is('archive_le', null).order('nom'),
    client
      .from('categorie_box')
      .select('id, nom, surface_m2, volume_m3')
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
  const lesBox = (box.data ?? []) as BoxLigne[];

  const optionsSites = lesSites.map((s) => ({ valeur: s.id, libelle: s.nom }));
  const optionsCategories = lesCategories.map((c) => ({ valeur: c.id, libelle: c.nom }));
  const aujourdhui = aujourdhuiIso();

  // Tarif courant par taille : le plus récent encore ouvert.
  const tarifCourant = new Map<string, Tarif>();
  for (const t of lesTarifs) {
    if (!tarifCourant.has(t.categorie_id) && !t.applicable_au) tarifCourant.set(t.categorie_id, t);
  }
  const anciensTarifs = lesTarifs.filter((t) => t.applicable_au);

  const compteParCategorie = new Map<string, number>();
  for (const b of lesBox) {
    compteParCategorie.set(b.categorie_id, (compteParCategorie.get(b.categorie_id) ?? 0) + 1);
  }

  // Box regroupés par local et étage, avec la plage de codes : « A-01 → A-10 ».
  const zones = new Map<string, { site: string; etage: string | null; codes: string[]; maintenance: number }>();
  for (const b of lesBox) {
    if (b.statut === 'retire') continue;
    const cle = `${b.site_id}|${b.etage ?? ''}`;
    const zone = zones.get(cle) ?? {
      site: lesSites.find((s) => s.id === b.site_id)?.nom ?? 'Local',
      etage: b.etage,
      codes: [],
      maintenance: 0,
    };
    zone.codes.push(b.code);
    if (b.statut === 'maintenance') zone.maintenance += 1;
    zones.set(cle, zone);
  }
  const lesZones = [...zones.values()].map((z) => ({
    ...z,
    codes: z.codes.sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })),
  }));

  const sansTarif = lesCategories.filter((c) => !tarifCourant.has(c.id));

  return (
    <Cadre actif="/parametrage">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Parc</h1>
          <p className="sous-titre">
            Locaux, tailles, tarifs et box, à déclarer dans cet ordre. Qui occupe quoi se lit dans{' '}
            <Link href="/">Disponibilité</Link>.
          </p>
        </div>
      </header>

      <AssistantParc disponible={geminiConfigure()} />

      <Section numero={1} titre="Locaux" note="Un second local pourra s’ajouter plus tard : la structure le prévoit.">
        <ul className="liste">
          {lesSites.length === 0 ? (
            <li className="liste-vide">Aucun local déclaré.</li>
          ) : (
            lesSites.map((s) => (
              <li className="rangee" key={s.id}>
                <span>
                  <span className="rangee-titre">{s.nom}</span>
                  <span className="rangee-detail">{[s.adresse, s.ville].filter(Boolean).join(', ')}</span>
                </span>
              </li>
            ))
          )}
        </ul>
        <Ajout titre="Ajouter un local" ouvert={lesSites.length === 0}>
          <FormulaireAction
            action={creerSite}
            bouton="Ajouter le local"
            champs={[
              { nom: 'nom', libelle: 'Nom du local', obligatoire: true, colonnes: 2 },
              {
                nom: 'adresse',
                libelle: 'Adresse',
                type: 'adresse',
                obligatoire: true,
                colonnes: 2,
                aide: 'Tapez le début, choisissez dans la liste : code postal et ville se remplissent seuls.',
              },
              { nom: 'code_postal', libelle: 'Code postal' },
              { nom: 'ville', libelle: 'Ville' },
              { nom: 'horaires', libelle: 'Horaires d’accès', aide: 'Ex. : lundi au vendredi, 9h-18h', colonnes: 2 },
            ]}
          />
        </Ajout>
      </Section>

      <Section
        numero={2}
        titre="Tailles et tarifs"
        note="Une ligne par taille vendue. C’est la taille qui porte le loyer, jamais le box lui-même."
      >
        <ul className="liste">
          {lesCategories.length === 0 ? (
            <li className="liste-vide">Aucune taille déclarée.</li>
          ) : (
            lesCategories.map((c) => {
              const t = tarifCourant.get(c.id);
              const mesures = [c.surface_m2 ? `${c.surface_m2} m²` : null, c.volume_m3 ? `${c.volume_m3} m³` : null]
                .filter(Boolean)
                .join(' · ');
              return (
                <li className="rangee" key={c.id}>
                  <span>
                    <span className="rangee-titre">{c.nom}</span>
                    <span className="rangee-detail">
                      {[mesures || null, pluriel(compteParCategorie.get(c.id) ?? 0, 'box', 'box')]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="rangee-fin rangee-fin-pile">
                    {t ? (
                      <>
                        <span className="rangee-valeur">{euros(t.montant_mensuel_cents)} / mois</span>
                        <span className="rangee-detail">depuis le {dateCourte(t.applicable_du)}</span>
                      </>
                    ) : (
                      <span className="pastille etat-erreur">Sans tarif</span>
                    )}
                  </span>
                </li>
              );
            })
          )}
        </ul>
        {sansTarif.length > 0 ? (
          <p className="aide">
            {sansTarif.map((c) => c.nom).join(', ')} : sans tarif, le loyer devra être saisi à la main à chaque
            contrat.
          </p>
        ) : null}

        <Ajout titre="Ajouter une taille" ouvert={lesCategories.length === 0}>
          <FormulaireAction
            action={creerCategorie}
            bouton="Ajouter la taille"
            champs={[
              { nom: 'nom', libelle: 'Nom', obligatoire: true, aide: 'Ex. : 6 m²' },
              { nom: 'surface_m2', libelle: 'Surface (m²)', type: 'number', pas: '0.01' },
              { nom: 'volume_m3', libelle: 'Volume (m³)', type: 'number', pas: '0.01' },
              { nom: 'description', libelle: 'À quoi ça correspond', aide: 'Ex. : deux pièces', colonnes: 2 },
            ]}
          />
        </Ajout>

        {lesCategories.length > 0 ? (
          <Ajout
            titre="Changer un tarif"
            note="L’ancien prix est clôturé la veille et conservé : les contrats déjà signés gardent le leur."
            ouvert={sansTarif.length > 0}
          >
            <FormulaireAction
              action={creerTarif}
              bouton="Enregistrer le tarif"
              champs={[
                { nom: 'categorie_id', libelle: 'Taille', type: 'select', obligatoire: true, options: optionsCategories },
                { nom: 'montant', libelle: 'Loyer mensuel (€)', obligatoire: true, aide: 'Ex. : 89 ou 89,50' },
                { nom: 'applicable_du', libelle: 'À partir du', type: 'date', obligatoire: true, defaut: aujourdhui },
              ]}
            />
            {anciensTarifs.length > 0 ? (
              <>
                <p className="parcours-sous-titre">Historique</p>
                <ul className="liste liste-encastree">
                  {anciensTarifs.map((t) => (
                    <li className="rangee" key={t.id}>
                      <span>
                        <span className="rangee-titre">
                          {lesCategories.find((c) => c.id === t.categorie_id)?.nom ?? '—'}
                        </span>
                        <span className="rangee-detail">
                          du {dateCourte(t.applicable_du)} au {dateCourte(t.applicable_au)}
                        </span>
                      </span>
                      <span className="rangee-valeur">{euros(t.montant_mensuel_cents)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </Ajout>
        ) : null}
      </Section>

      <Section
        numero={3}
        titre="Box"
        note="Le code est celui écrit sur la porte : c’est la référence que le client donne au téléphone."
      >
        <ul className="liste">
          {lesZones.length === 0 ? (
            <li className="liste-vide">Aucun box déclaré.</li>
          ) : (
            lesZones.map((z) => (
              <li key={`${z.site}-${z.etage}`}>
                <Link className="rangee" href="/">
                  <span>
                    <span className="rangee-titre">{[z.site, z.etage].filter(Boolean).join(' · ')}</span>
                    <span className="rangee-detail">
                      {z.codes.length > 1 ? `${z.codes[0]} → ${z.codes[z.codes.length - 1]}` : z.codes[0]}
                      {z.maintenance ? ` · ${z.maintenance} en maintenance` : ''}
                    </span>
                  </span>
                  <span className="rangee-fin">
                    <span className="rangee-valeur">{pluriel(z.codes.length, 'box', 'box')}</span>
                    <i className="ph ph-caret-right chevron" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))
          )}
        </ul>

        {lesSites.length === 0 || lesCategories.length === 0 ? (
          <p className="aide">Déclarez d’abord un local et une taille.</p>
        ) : (
          <Ajout
            titre="Ajouter une série de box"
            note="Un préfixe et une plage de numéros suffisent : A- de 1 à 12 crée A-01 à A-12."
            ouvert={lesBox.length === 0}
          >
            <FormulaireAction
              action={creerBox}
              bouton="Créer la série"
              champs={[
                { nom: 'site_id', libelle: 'Local', type: 'select', obligatoire: true, options: optionsSites },
                { nom: 'categorie_id', libelle: 'Taille', type: 'select', obligatoire: true, options: optionsCategories },
                { nom: 'prefixe', libelle: 'Préfixe du code', obligatoire: true, aide: 'Ex. : A-' },
                { nom: 'du', libelle: 'Du numéro', type: 'number', obligatoire: true, defaut: '1' },
                { nom: 'au', libelle: 'Au numéro', type: 'number', obligatoire: true, defaut: '12' },
                { nom: 'etage', libelle: 'Étage ou zone', aide: 'Ex. : rez-de-chaussée' },
              ]}
            />
          </Ajout>
        )}
      </Section>
    </Cadre>
  );
}

/* ── Petits blocs de présentation ───────────────────────────────────────── */

function Section({
  numero,
  titre,
  note,
  children,
}: {
  numero: number;
  titre: string;
  note: string;
  children: React.ReactNode;
}) {
  const id = `section-${numero}`;
  return (
    <section className="section" aria-labelledby={id}>
      <div className="section-entete section-entete-pile">
        <h2 className="parcours-titre" id={id}>
          <span className="parcours-numero">{numero}</span>
          {titre}
        </h2>
        <p className="section-note">{note}</p>
      </div>
      {children}
    </section>
  );
}

function Ajout({
  titre,
  note,
  ouvert,
  children,
}: {
  titre: string;
  note?: string;
  ouvert: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="depliant depliant-ajout" open={ouvert || undefined}>
      <summary>
        <span className="depliant-icone depliant-icone-douce" aria-hidden="true">
          <i className="ph ph-plus" />
        </span>
        <span>
          {titre}
          {note ? <span className="depliant-note">{note}</span> : null}
        </span>
        <i className="ph ph-caret-right chevron-depliant" aria-hidden="true" />
      </summary>
      <div className="depliant-corps">{children}</div>
    </details>
  );
}
