'use client';

/**
 * Formulaire de nouveau contrat, en quatre groupes qui suivent la
 * conversation : quand, quel box, pour qui, à quelles conditions.
 *
 * Les box proposés sont recalculés à chaque changement de date, à partir des
 * mêmes règles que l'écran Disponibilité (lib/disponibilite.ts). La base
 * garde le dernier mot : si deux personnes louent le même box au même
 * moment, la contrainte d'exclusion refuse le second contrat.
 */
import Link from 'next/link';
import { useActionState, useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { creerContrat } from '@/app/contrats/actions';
import {
  libreSurPeriode,
  premierJourLibre,
  type ContratPourCalcul,
} from '@/lib/disponibilite';
import { dateCourte, euros } from '@/lib/charte';

export type BoxChoix = {
  id: string;
  code: string;
  lieu: string;
  categorie_id: string;
  categorie_nom: string;
  tarif_cents: number | null;
  horsService: boolean;
  contrats: ContratPourCalcul[];
};

/** 7900 → « 79 », 7950 → « 79,50 » : ce qu'on taperait au clavier. */
function centimesEnSaisie(cents: number | null): string {
  if (cents === null) return '';
  const texte = (cents / 100).toFixed(2).replace('.', ',');
  return texte.endsWith(',00') ? texte.slice(0, -3) : texte;
}

function Envoyer({ pret }: { pret: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton bouton-grand" disabled={pending || !pret}>
      {pending ? 'Création…' : 'Créer le contrat'}
    </button>
  );
}

export default function NouveauContrat({
  box,
  categories,
  clients,
  aujourdhui,
  debutInitial,
  boxInitial,
  clientInitial,
}: {
  box: BoxChoix[];
  categories: { id: string; nom: string }[];
  clients: { id: string; nom: string }[];
  aujourdhui: string;
  debutInitial: string;
  boxInitial?: string;
  clientInitial?: string;
}) {
  const [resultat, envoyer] = useActionState(creerContrat, null);
  const [debut, setDebut] = useState(debutInitial);
  const [avecFin, setAvecFin] = useState(false);
  const [fin, setFin] = useState('');
  const [taille, setTaille] = useState<string | null>(
    boxInitial ? (box.find((b) => b.id === boxInitial)?.categorie_id ?? null) : null,
  );
  const [boxId, setBoxId] = useState<string | undefined>(boxInitial);
  const [clientId, setClientId] = useState(clientInitial ?? '');
  const [loyer, setLoyer] = useState(centimesEnSaisie(box.find((b) => b.id === boxInitial)?.tarif_cents ?? null));
  const [loyerTouche, setLoyerTouche] = useState(false);

  const finPeriode = avecFin && fin ? fin : null;
  const finIncoherente = avecFin && fin !== '' && fin <= debut;

  const libres = useMemo(
    () => box.filter((b) => !b.horsService && libreSurPeriode(b.contrats, debut, finPeriode)),
    [box, debut, finPeriode],
  );
  const proposes = taille ? libres.filter((b) => b.categorie_id === taille) : libres;
  const choisi = box.find((b) => b.id === boxId);
  const choisiLibre = choisi ? libres.some((b) => b.id === choisi.id) : false;

  const parTaille = categories
    .map((c) => ({ ...c, box: proposes.filter((b) => b.categorie_id === c.id) }))
    .filter((g) => g.box.length > 0);

  function choisir(b: BoxChoix) {
    setBoxId(b.id);
    if (!loyerTouche) setLoyer(centimesEnSaisie(b.tarif_cents));
  }

  if (resultat?.ok) {
    return (
      <div className="vide">
        <i className="ph-fill ph-check-circle vide-icone vide-icone-ok" aria-hidden="true" />
        <h2 className="vide-titre">Contrat créé</h2>
        <p className="vide-texte" role="status">
          {resultat.message}
        </p>
        <div className="barre-actions barre-centree">
          {choisi ? (
            <Link className="bouton" href={`/box/${choisi.id}`}>
              Voir le box {choisi.code}
            </Link>
          ) : null}
          <Link className="bouton bouton-gris" href="/">
            Disponibilité
          </Link>
          <a className="bouton bouton-discret" href="/contrats/nouveau">
            Nouveau contrat
          </a>
        </div>
      </div>
    );
  }

  const pret = Boolean(choisi && choisiLibre && clientId && loyer && !finIncoherente);

  return (
    <form action={envoyer} className="parcours">
      <input type="hidden" name="box_id" value={choisiLibre ? (boxId ?? '') : ''} />
      <input type="hidden" name="fin_prevue" value={finPeriode ?? ''} />

      <section className="parcours-groupe" aria-labelledby="g-quand">
        <h2 className="parcours-titre" id="g-quand">
          <span className="parcours-numero">1</span> Quand ?
        </h2>
        <div className="carte">
          <div className="grille-champs">
            <label>
              <span className="etiquette">Date d’entrée</span>
              <input
                className="champ"
                type="date"
                name="debut"
                required
                value={debut}
                onChange={(e) => e.target.value && setDebut(e.target.value)}
              />
            </label>
            <div>
              <span className="etiquette" id="duree">
                Durée
              </span>
              <div className="segments" role="group" aria-labelledby="duree">
                <button type="button" aria-pressed={!avecFin} onClick={() => setAvecFin(false)}>
                  Sans date de fin
                </button>
                <button type="button" aria-pressed={avecFin} onClick={() => setAvecFin(true)}>
                  Jusqu’au…
                </button>
              </div>
            </div>
            {avecFin ? (
              <label>
                <span className="etiquette">Fin prévue</span>
                <input
                  className="champ"
                  type="date"
                  min={debut}
                  value={fin}
                  aria-invalid={finIncoherente || undefined}
                  onChange={(e) => setFin(e.target.value)}
                />
                {finIncoherente ? (
                  <span className="aide aide-erreur">La fin doit venir après l’entrée.</span>
                ) : (
                  <span className="aide">Le box redevient libre ce jour-là.</span>
                )}
              </label>
            ) : null}
          </div>
          {debut < aujourdhui ? (
            <p className="aide">Date passée : le contrat est saisi après coup, les loyers partent de cette date.</p>
          ) : null}
        </div>
      </section>

      <section className="parcours-groupe" aria-labelledby="g-box">
        <div className="parcours-entete">
          <h2 className="parcours-titre" id="g-box">
            <span className="parcours-numero">2</span> Quel box ?
          </h2>
          <span className="parcours-note" role="status">
            {libres.length === 0
              ? 'Aucun box libre sur cette période'
              : `${libres.length} box libre${libres.length > 1 ? 's' : ''} ${
                  finPeriode ? `du ${dateCourte(debut)} au ${dateCourte(finPeriode)}` : `à partir du ${dateCourte(debut)}`
                }`}
          </span>
        </div>

        {choisi && !choisiLibre ? (
          <div className="encart encart-alerte" role="alert">
            <i className="ph-fill ph-warning-circle" aria-hidden="true" />
            <span>
              Le box {choisi.code}{' '}
              {choisi.horsService
                ? 'est en maintenance.'
                : (() => {
                    const libreLe = premierJourLibre(choisi.contrats, debut);
                    return libreLe ? (
                      <>
                        n’est pas libre sur cette période. Il l’est à partir du {dateCourte(libreLe)}{' '}
                        <button type="button" className="bouton-lien" onClick={() => setDebut(libreLe)}>
                          Commencer le {dateCourte(libreLe)}
                        </button>
                      </>
                    ) : (
                      'est loué sans date de fin.'
                    );
                  })()}
            </span>
          </div>
        ) : null}

        {categories.length > 1 ? (
          <div className="segments segments-defilants" role="group" aria-label="Taille">
            <button type="button" aria-pressed={taille === null} onClick={() => setTaille(null)}>
              Toutes les tailles
            </button>
            {categories.map((c) => {
              const n = libres.filter((b) => b.categorie_id === c.id).length;
              return (
                <button key={c.id} type="button" aria-pressed={taille === c.id} onClick={() => setTaille(c.id)}>
                  {c.nom}
                  <span className="compte-seg">{n}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {parTaille.length === 0 ? (
          <div className="liste">
            <p className="liste-vide">
              Aucun box {taille ? 'de cette taille ' : ''}n’est libre sur toute la période. Essayez une autre date
              {taille ? ' ou une autre taille' : ''}.
            </p>
          </div>
        ) : (
          <fieldset className="choix-box-groupes">
            <legend className="masque">Box libres</legend>
            {parTaille.map((g) => (
              <div className="zone" key={g.id}>
                <h3 className="zone-titre">
                  {g.nom}
                  <span>
                    · {g.box[0]?.tarif_cents != null ? `${euros(g.box[0].tarif_cents)} / mois` : 'sans tarif'}
                  </span>
                </h3>
                <div className="plan">
                  {g.box.map((b) => (
                    <label className="choix-box" key={b.id}>
                      <input
                        type="radio"
                        name="choix_box"
                        className="masque"
                        value={b.id}
                        checked={boxId === b.id}
                        onChange={() => choisir(b)}
                      />
                      <span className="porte etat-libre">
                        <span className="porte-rideau" aria-hidden="true" />
                        <span className="porte-corps">
                          <span className="porte-code">{b.code}</span>
                          <span className="porte-gabarit">{b.lieu || b.categorie_nom}</span>
                          <span className="porte-etat">
                            <i className={boxId === b.id ? 'ph-fill ph-check-circle' : 'ph ph-circle'} aria-hidden="true" />
                            {boxId === b.id ? 'Choisi' : 'Libre'}
                          </span>
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}
      </section>

      <section className="parcours-groupe" aria-labelledby="g-client">
        <h2 className="parcours-titre" id="g-client">
          <span className="parcours-numero">3</span> Pour qui ?
        </h2>
        <div className="carte">
          {clients.length === 0 ? (
            <p className="aide">
              Aucun client enregistré. <Link href="/clients">Créer le client</Link>, puis revenez ici.
            </p>
          ) : (
            <label>
              <span className="etiquette">Client</span>
              <select
                className="champ"
                name="client_id"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="" disabled>
                  Choisir un client…
                </option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom}
                  </option>
                ))}
              </select>
              <span className="aide">
                Pas dans la liste ? <Link href="/clients">Ajouter un client</Link>.
              </span>
            </label>
          )}
        </div>
      </section>

      <section className="parcours-groupe" aria-labelledby="g-conditions">
        <h2 className="parcours-titre" id="g-conditions">
          <span className="parcours-numero">4</span> Conditions
        </h2>
        <div className="carte">
          <div className="grille-champs">
            <label>
              <span className="etiquette">Loyer mensuel (€)</span>
              <input
                className="champ"
                name="loyer"
                inputMode="decimal"
                required
                value={loyer}
                onChange={(e) => {
                  setLoyer(e.target.value);
                  setLoyerTouche(true);
                }}
              />
              <span className="aide">
                {choisi?.tarif_cents != null
                  ? `Tarif ${choisi.categorie_nom} : ${euros(choisi.tarif_cents)}. Modifiable pour un geste commercial.`
                  : 'Repris du tarif de la taille choisie.'}
              </span>
            </label>
            <label>
              <span className="etiquette">Dépôt de garantie (€)</span>
              <input className="champ" name="depot" inputMode="decimal" placeholder="0" />
              <span className="aide">Laisser vide si aucun.</span>
            </label>
            <label>
              <span className="etiquette">Préavis (jours)</span>
              <input className="champ" name="preavis_jours" type="number" min={0} max={365} defaultValue={30} required />
            </label>
          </div>
          <label className="champ-groupe">
            <span className="etiquette">Note interne</span>
            <input className="champ" name="note" maxLength={500} placeholder="Facultatif" />
          </label>
        </div>
      </section>

      <div className="recap" aria-live="polite">
        <p className="recap-texte">
          {choisi && choisiLibre ? (
            <>
              <strong>Box {choisi.code}</strong> ({choisi.categorie_nom}) à partir du {dateCourte(debut)}
              {finPeriode ? ` jusqu’au ${dateCourte(finPeriode)}` : ''}
              {clientId ? ` pour ${clients.find((c) => c.id === clientId)?.nom}` : ''}
              {loyer ? `, ${loyer} € / mois.` : ''}
            </>
          ) : (
            'Choisissez un box libre, puis le client.'
          )}
        </p>
        <Envoyer pret={pret} />
      </div>
      {resultat && !resultat.ok ? (
        <p role="alert" className="retour retour-erreur recap-erreur">
          {resultat.erreur}
        </p>
      ) : null}
    </form>
  );
}
