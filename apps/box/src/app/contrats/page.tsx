/**
 * Contrats de location : qui est dans quel box, depuis quand, jusqu'à quand.
 *
 * L'état affiché vient des dates, pas du statut enregistré : un contrat signé
 * pour le mois prochain est « à venir », une sortie annoncée reste « en
 * cours » jusqu'au jour dit. La création se fait sur sa propre page
 * (/contrats/nouveau), qui part de la question « quand ? ».
 */
import Link from 'next/link';
import Cadre from '@/composants/Cadre';
import SortieContrat from '@/composants/SortieContrat';
import { chargerParc, type ContratParc } from '@/lib/parc';
import { SITUATIONS, situationContrat, type SituationContrat } from '@/lib/etats';
import { aujourdhuiIso } from '@/lib/echeances';
import { dateCourte, euros, pluriel } from '@/lib/charte';
import { serveur } from '@/lib/supabase-serveur';
import { chargerLoyers, suivisDuParc } from '@/lib/suivi';
import { phrasePaiement } from '@/lib/paiement';
import PastillePaiement from '@/composants/PastillePaiement';

export const dynamic = 'force-dynamic';

const FILTRES = [
  { cle: 'en_cours', libelle: 'En cours' },
  { cle: 'a_venir', libelle: 'À venir' },
  { cle: 'termine', libelle: 'Terminés' },
  { cle: 'tous', libelle: 'Tous' },
] as const;

type Filtre = (typeof FILTRES)[number]['cle'];

function dansFiltre(s: SituationContrat, f: Filtre): boolean {
  if (f === 'tous') return true;
  if (f === 'en_cours') return s === 'en_cours' || s === 'sortie_prevue';
  return s === f;
}

function periode(c: ContratParc, s: SituationContrat): string {
  if (s === 'a_venir') return `Entrée le ${dateCourte(c.debut)}${c.fin ? `, jusqu’au ${dateCourte(c.fin)}` : ''}`;
  if (s === 'en_cours') return `Depuis le ${dateCourte(c.debut)}`;
  if (s === 'sortie_prevue') return `Depuis le ${dateCourte(c.debut)}, sortie le ${dateCourte(c.fin)}`;
  return `Du ${dateCourte(c.debut)} au ${dateCourte(c.fin)}`;
}

export default async function Contrats({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const lu = typeof sp.voir === 'string' ? sp.voir : 'en_cours';
  const filtre: Filtre = FILTRES.some((f) => f.cle === lu) ? (lu as Filtre) : 'en_cours';

  const parc = await chargerParc();
  const aujourdhui = aujourdhuiIso();
  const { loyers: loyersDus } = await chargerLoyers(await serveur());
  const { parContrat } = suivisDuParc(parc, loyersDus, aujourdhui);

  const avecSituation = parc.contrats.map((c) => ({ c, s: situationContrat(c, aujourdhui) }));
  const enCours = avecSituation.filter(({ s }) => s === 'en_cours' || s === 'sortie_prevue');
  const loyers = enCours.reduce((n, { c }) => n + c.loyer_mensuel_cents, 0);
  const depots = enCours.reduce((n, { c }) => n + c.depot_garantie_cents, 0);

  const compte: Record<Filtre, number> = {
    en_cours: enCours.length,
    a_venir: avecSituation.filter(({ s }) => s === 'a_venir').length,
    termine: avecSituation.filter(({ s }) => s === 'termine').length,
    tous: avecSituation.length,
  };

  const visibles = avecSituation
    .filter(({ s }) => dansFiltre(s, filtre))
    .sort((x, y) => {
      // À venir : le plus proche d'abord. Le reste : le plus récent d'abord.
      if (filtre === 'a_venir') return x.c.debut < y.c.debut ? -1 : 1;
      return x.c.debut < y.c.debut ? 1 : -1;
    });

  return (
    <Cadre actif="/contrats">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Contrats</h1>
          <p className="sous-titre">
            {pluriel(enCours.length, 'contrat en cours', 'contrats en cours')} · {euros(loyers)} de loyers par mois
            {depots > 0 ? ` · ${euros(depots)} de dépôts détenus` : ''}
          </p>
        </div>
        <div className="actions-page">
          <Link className="bouton" href="/contrats/nouveau">
            <i className="ph ph-plus" aria-hidden="true" />
            Nouveau contrat
          </Link>
        </div>
      </header>

      <nav className="segments segments-defilants" aria-label="Contrats affichés">
        {FILTRES.map((f) => (
          <Link
            key={f.cle}
            href={f.cle === 'en_cours' ? '/contrats' : `/contrats?voir=${f.cle}`}
            aria-current={filtre === f.cle ? 'page' : undefined}
          >
            {f.libelle}
            <span className="compte-seg">{compte[f.cle]}</span>
          </Link>
        ))}
      </nav>

      {parc.contrats.length === 0 ? (
        <div className="vide">
          <i className="ph ph-file-text vide-icone" aria-hidden="true" />
          <h2 className="vide-titre">Aucun contrat</h2>
          <p className="vide-texte">
            Un contrat relie un client à un box pour une période. Commencez par la date d’entrée : seuls les box
            libres à ce moment-là vous seront proposés.
          </p>
          <Link className="bouton bouton-grand" href="/contrats/nouveau">
            Créer le premier contrat
          </Link>
        </div>
      ) : (
        <ul className="liste">
          {visibles.length === 0 ? (
            <li className="liste-vide">Aucun contrat dans cette catégorie.</li>
          ) : (
            visibles.map(({ c, s }) => {
              const box = parc.codes.get(c.box_id);
              const sortiePossible = c.statut === 'actif' && c.fin_effective === null && s !== 'termine';
              const paiement = parContrat.get(c.id);
              // Un contrat terminé et soldé n'a plus rien à dire sur le paiement.
              const montrerPaiement =
                paiement && paiement.etat !== 'sans_loyer' && !(s === 'termine' && paiement.etat === 'a_jour');
              return (
                <li
                  className="rangee rangee-contrat"
                  key={c.id}
                  data-paiement={montrerPaiement ? paiement.etat : undefined}
                >
                  <span>
                    <span className="rangee-titre">{c.client_nom}</span>
                    <span className="rangee-detail">
                      <Link href={`/box/${c.box_id}`}>Box {box?.code ?? '?'}</Link>
                      {box ? ` · ${box.categorie_nom}` : ''} · {periode(c, s)}
                    </span>
                    <span className="rangee-detail tabulaire">
                      {c.reference} · préavis {c.preavis_jours} j
                      {c.depot_garantie_cents > 0 ? ` · dépôt ${euros(c.depot_garantie_cents)}` : ''}
                    </span>
                    {montrerPaiement ? (
                      <span className="rangee-paiement">
                        <PastillePaiement etat={paiement.etat} mini />
                        <span>{phrasePaiement(paiement, aujourdhui)}</span>
                        <Link href={`/echeances?voir=tous&client=${c.client_id}`}>Loyers</Link>
                      </span>
                    ) : null}
                  </span>
                  <span className="rangee-fin rangee-fin-pile">
                    <span className="rangee-valeur">{euros(c.loyer_mensuel_cents)} / mois</span>
                    <span className={`pastille ${SITUATIONS[s].classe}`}>{SITUATIONS[s].libelle}</span>
                  </span>
                  {sortiePossible ? (
                    <div className="rangee-pied">
                      <SortieContrat
                        contratId={c.id}
                        reference={c.reference}
                        codeBox={box?.code ?? '?'}
                        debut={c.debut}
                        finPrevue={c.fin_prevue}
                        aujourdhui={aujourdhui}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      )}
    </Cadre>
  );
}
