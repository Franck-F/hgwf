/**
 * Fiches clients.
 *
 * Le type — particulier ou société — n'est pas cosmétique : une société
 * déclenche l'obligation de facturation électronique au 1er septembre 2027,
 * un particulier non. L'écran le rappelle là où la décision se prend.
 *
 * La liste passe d'abord ; la création reste à un clic, dans un dépliant.
 *
 * Chaque fiche porte l'état de paiement du client (le pire de ses loyers) :
 * les clients en retard remontent en tête, et les compteurs filtrent la liste.
 */
import Link from 'next/link';
import Cadre from '@/composants/Cadre';
import FormulaireAction from '@/composants/FormulaireAction';
import AssistantClients from '@/composants/AssistantClients';
import { chargerParc } from '@/lib/parc';
import { situationContrat } from '@/lib/etats';
import { aujourdhuiIso } from '@/lib/echeances';
import { serveur } from '@/lib/supabase-serveur';
import { euros, pluriel } from '@/lib/charte';
import { geminiConfigure } from '@/lib/gemini';
import { chargerLoyers, suivisDuParc } from '@/lib/suivi';
import { ORDRE_PAIEMENTS, PAIEMENTS, estEtatPaiement, phrasePaiement, type EtatPaiement } from '@/lib/paiement';
import PastillePaiement from '@/composants/PastillePaiement';
import { creerClient } from './actions';

export const dynamic = 'force-dynamic';

type Client = {
  id: string;
  type: string;
  nom: string;
  raison_sociale: string | null;
  email: string | null;
  telephone: string | null;
  ville: string | null;
  cree_le: string;
};

function initiales(nom: string): string {
  const mots = nom.replace(/[^\p{L}\s-]/gu, ' ').split(/[\s-]+/).filter(Boolean);
  return ((mots[0]?.[0] ?? '') + (mots[1]?.[0] ?? '')).toUpperCase() || '?';
}

function normaliser(t: string): string {
  return t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export default async function Clients({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const recherche = typeof sp.q === 'string' ? sp.q.trim().slice(0, 80) : '';
  const paiementLu = typeof sp.paiement === 'string' ? sp.paiement : undefined;
  const paiementFiltre = estEtatPaiement(paiementLu) ? paiementLu : undefined;

  const [client, parc] = await Promise.all([serveur(), chargerParc()]);
  const { data } = await client
    .from('client')
    .select('id, type, nom, raison_sociale, email, telephone, ville, cree_le')
    .is('archive_le', null)
    .order('nom');
  const clients = (data ?? []) as Client[];
  const aujourdhui = aujourdhuiIso();
  const { loyers } = await chargerLoyers(client);
  const { parClient } = suivisDuParc(parc, loyers, aujourdhui);
  const etatDe = (id: string): EtatPaiement => parClient.get(id)?.etat ?? 'sans_loyer';

  // Contrats en cours ou à venir, par client, d'après leurs dates.
  const suivis = new Map<string, { box: { id: string; code: string; avenir: boolean }[]; loyer: number }>();
  for (const c of parc.contrats) {
    const s = situationContrat(c, aujourdhui);
    if (s === 'termine') continue;
    const suivi = suivis.get(c.client_id) ?? { box: [], loyer: 0 };
    suivi.box.push({ id: c.box_id, code: parc.codes.get(c.box_id)?.code ?? '?', avenir: s === 'a_venir' });
    if (s !== 'a_venir') suivi.loyer += c.loyer_mensuel_cents;
    suivis.set(c.client_id, suivi);
  }

  const affiche = (c: Client) => (c.type === 'societe' ? (c.raison_sociale ?? c.nom) : c.nom);
  const cle = normaliser(recherche);
  const trouves = cle
    ? clients.filter((c) =>
        normaliser([affiche(c), c.nom, c.email, c.telephone, c.ville].filter(Boolean).join(' ')).includes(cle),
      )
    : clients;
  // Les plus en retard d'abord, puis par nom : le suivi se lit de haut en bas.
  const visibles = (paiementFiltre ? trouves.filter((c) => etatDe(c.id) === paiementFiltre) : trouves).sort(
    (a, b) =>
      ORDRE_PAIEMENTS.indexOf(etatDe(a.id)) - ORDRE_PAIEMENTS.indexOf(etatDe(b.id)) ||
      affiche(a).localeCompare(affiche(b), 'fr'),
  );

  const compteParEtat = Object.fromEntries(ORDRE_PAIEMENTS.map((e) => [e, 0])) as Record<EtatPaiement, number>;
  const resteParEtat = Object.fromEntries(ORDRE_PAIEMENTS.map((e) => [e, 0])) as Record<EtatPaiement, number>;
  for (const c of clients) {
    const s = parClient.get(c.id);
    const e = etatDe(c.id);
    compteParEtat[e] += 1;
    resteParEtat[e] += e === 'proche' ? (s?.procheCents ?? 0) : (s?.retardCents ?? 0);
  }
  const lienPaiement = (e: EtatPaiement | undefined) => {
    const q = new URLSearchParams();
    if (recherche) q.set('q', recherche);
    if (e) q.set('paiement', e);
    const t = q.toString();
    return t ? `/clients?${t}` : '/clients';
  };
  const DETAIL_PAIEMENT: Record<EtatPaiement, (n: number, cents: number) => string> = {
    retard_grave: (_n, cents) => (cents ? `${euros(cents)} dus depuis plus de 30 j` : 'plus de 30 jours'),
    retard: (_n, cents) => (cents ? `${euros(cents)} échus impayés` : 'loyer échu impayé'),
    proche: (_n, cents) => (cents ? `${euros(cents)} à régler sous 7 j` : 'échéance sous 7 jours'),
    a_jour: () => 'rien d’échu impayé',
    sans_loyer: () => 'aucun box en cours',
  };

  const avecContrat = clients.filter((c) => suivis.has(c.id)).length;
  const societes = clients.filter((c) => c.type === 'societe').length;

  return (
    <Cadre actif="/clients">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Clients</h1>
          <p className="sous-titre">
            {pluriel(clients.length, 'fiche')} · {avecContrat} avec un box · {pluriel(societes, 'société')}
          </p>
        </div>
      </header>

      {clients.length > 0 ? (
        <section className="section" aria-label="Paiements">
          <div className="chiffres">
            {ORDRE_PAIEMENTS.filter(
              (e) => e === 'a_jour' || e === 'retard' || e === 'proche' || compteParEtat[e] > 0,
            ).map((e) => {
              const choisi = paiementFiltre === e;
              const probleme = e !== 'a_jour' && e !== 'sans_loyer' && compteParEtat[e] > 0;
              return (
                <Link
                  key={e}
                  className="chiffre chiffre-alerte"
                  href={lienPaiement(choisi ? undefined : e)}
                  aria-current={choisi ? 'true' : undefined}
                  title={choisi ? 'Afficher tous les clients' : `N’afficher que : ${PAIEMENTS[e].libelle.toLowerCase()}`}
                  style={probleme ? ({ '--couleur-chiffre': PAIEMENTS[e].couleur } as React.CSSProperties) : undefined}
                >
                  <span className="chiffre-tete">
                    <span className="chiffre-point" style={{ background: PAIEMENTS[e].couleur }} aria-hidden="true" />
                    {PAIEMENTS[e].pluriel}
                  </span>
                  <span className="chiffre-valeur">{compteParEtat[e]}</span>
                  <span className="chiffre-detail">{DETAIL_PAIEMENT[e](compteParEtat[e], resteParEtat[e])}</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <details className="depliant" id="nouveau">
        <summary>
          <span className="depliant-icone" aria-hidden="true">
            <i className="ph ph-user-plus" />
          </span>
          <span>
            Nouveau client
            <span className="depliant-note">Une société doit porter une raison sociale ; son SIRET servira à facturer.</span>
          </span>
          <i className="ph ph-caret-right chevron-depliant" aria-hidden="true" />
        </summary>
        <div className="depliant-corps">
          <FormulaireAction
            action={creerClient}
            bouton="Créer la fiche"
            champs={[
              {
                nom: 'type',
                libelle: 'Type',
                type: 'select',
                obligatoire: true,
                options: [
                  { valeur: 'particulier', libelle: 'Particulier' },
                  { valeur: 'societe', libelle: 'Société' },
                ],
              },
              { nom: 'nom', libelle: 'Nom et prénom', obligatoire: true, colonnes: 2 },
              { nom: 'raison_sociale', libelle: 'Raison sociale', aide: 'Sociétés uniquement' },
              { nom: 'siret', libelle: 'SIRET', aide: '14 chiffres' },
              { nom: 'email', libelle: 'E-mail', colonnes: 2 },
              { nom: 'telephone', libelle: 'Téléphone' },
              {
                nom: 'adresse',
                libelle: 'Adresse',
                type: 'adresse',
                colonnes: 2,
                aide: 'Tapez le début, choisissez dans la liste.',
              },
              { nom: 'code_postal', libelle: 'Code postal' },
              { nom: 'ville', libelle: 'Ville' },
              { nom: 'note', libelle: 'Note interne', colonnes: 2, aide: 'Jamais visible du client.' },
            ]}
          />
        </div>
      </details>

      <AssistantClients disponible={geminiConfigure()} />

      <section className="section" aria-labelledby="titre-fiches">
        <div className="section-entete">
          <h2 className="section-titre" id="titre-fiches">
            Fiches
            {paiementFiltre ? ` · ${PAIEMENTS[paiementFiltre].libelle}` : ''}
            {recherche || paiementFiltre ? (
              <span className="section-compte">{pluriel(visibles.length, 'résultat')}</span>
            ) : null}
          </h2>
          {clients.length > 0 ? (
            <form className="recherche" action="/clients" method="get" role="search">
              {paiementFiltre ? <input type="hidden" name="paiement" value={paiementFiltre} /> : null}
              <i className="ph ph-magnifying-glass" aria-hidden="true" />
              <label className="masque" htmlFor="q">
                Rechercher un client
              </label>
              <input
                id="q"
                className="champ"
                type="search"
                name="q"
                defaultValue={recherche}
                placeholder="Nom, e-mail, téléphone, ville"
              />
            </form>
          ) : null}
        </div>

        {clients.length === 0 ? (
          <div className="vide">
            <i className="ph ph-users vide-icone" aria-hidden="true" />
            <h3 className="vide-titre">Aucun client</h3>
            <p className="vide-texte">
              Créez une fiche avec « Nouveau client » ci-dessus, ou collez un fichier existant dans la saisie en texte
              libre.
            </p>
          </div>
        ) : (
          <ul className="liste">
            {visibles.length === 0 ? (
              <li className="liste-vide">
                {recherche
                  ? `Aucun client ne correspond à « ${recherche} »${paiementFiltre ? ' dans ce filtre' : ''}. `
                  : `Aucun client « ${PAIEMENTS[paiementFiltre ?? 'a_jour'].libelle.toLowerCase()} ». `}
                <Link href="/clients">Tout afficher</Link>
              </li>
            ) : (
              visibles.map((c) => {
                const suivi = suivis.get(c.id);
                const contact = [c.email, c.telephone, c.ville].filter(Boolean).join(' · ');
                const paiement = parClient.get(c.id);
                const etat = etatDe(c.id);
                return (
                  <li
                    className="rangee rangee-avec-icone"
                    key={c.id}
                    id={c.id}
                    data-paiement={etat === 'sans_loyer' ? undefined : etat}
                  >
                    <span className="rangee-debut">
                      <span className={`avatar${c.type === 'societe' ? ' avatar-societe' : ''}`} aria-hidden="true">
                        {c.type === 'societe' ? <i className="ph ph-buildings" /> : initiales(c.nom)}
                      </span>
                      <span>
                        <span className="rangee-titre">
                          {affiche(c)}
                          {c.type === 'societe' ? <span className="pastille pastille-nue pastille-mini">Société</span> : null}
                        </span>
                        <span className="rangee-detail">
                          {c.type === 'societe' && c.raison_sociale ? `Contact : ${c.nom}` : null}
                          {c.type === 'societe' && c.raison_sociale && contact ? ' · ' : null}
                          {contact || (c.type === 'societe' && c.raison_sociale ? '' : 'Aucun moyen de contact')}
                        </span>
                        {suivi ? (
                          <span className="rangee-box">
                            {suivi.box.map((b) => (
                              <Link
                                key={`${b.id}-${b.avenir}`}
                                className={`pastille pastille-nue ${b.avenir ? 'etat-reserve' : 'etat-teinte'}`}
                                href={`/box/${b.id}`}
                                title={b.avenir ? 'Contrat à venir' : 'Contrat en cours'}
                              >
                                {b.code}
                                {b.avenir ? ' (à venir)' : ''}
                              </Link>
                            ))}
                          </span>
                        ) : null}
                        {paiement && etat !== 'sans_loyer' ? (
                          <span className="rangee-paiement">
                            <PastillePaiement etat={etat} mini />
                            <span>{phrasePaiement(paiement, aujourdhui)}</span>
                            <Link href={`/echeances?voir=tous&client=${c.id}`}>Ses loyers</Link>
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="rangee-fin rangee-fin-pile">
                      {suivi && suivi.loyer > 0 ? (
                        <span className="rangee-valeur">{euros(suivi.loyer)} / mois</span>
                      ) : null}
                      <Link className="bouton-texte" href={`/contrats/nouveau?client=${c.id}`}>
                        Louer un box
                      </Link>
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </section>
    </Cadre>
  );
}
