'use client';

/**
 * Enregistrement d'une sortie.
 *
 * Le bouton n'agit jamais du premier clic : il ouvre d'abord la date et
 * demande confirmation. Une sortie enregistrée par erreur libère un box qui
 * est encore occupé — et c'est le genre de faute qu'on découvre en louant
 * deux fois le même emplacement.
 *
 * La date peut être future : un préavis reçu aujourd'hui se saisit
 * aujourd'hui, et le box n'apparaît libre qu'à partir du jour dit.
 */
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { enregistrerSortie } from '@/app/contrats/actions';

function Bouton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton bouton-petit" disabled={pending}>
      {pending ? 'Enregistrement…' : 'Confirmer la sortie'}
    </button>
  );
}

export default function SortieContrat({
  contratId,
  reference,
  codeBox,
  debut,
  finPrevue,
  aujourdhui,
}: {
  contratId: string;
  reference: string;
  codeBox: string;
  debut: string;
  finPrevue: string | null;
  aujourdhui: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, agir] = useActionState(enregistrerSortie, null);

  if (resultat?.ok) {
    return (
      <p role="status" className="retour retour-ok">
        <i className="ph-fill ph-check-circle" aria-hidden="true" /> {resultat.message}
      </p>
    );
  }

  if (!ouvert) {
    return (
      <button type="button" className="bouton-texte" onClick={() => setOuvert(true)}>
        <i className="ph ph-sign-out" aria-hidden="true" /> Enregistrer la sortie
      </button>
    );
  }

  const parDefaut = finPrevue && finPrevue > debut ? finPrevue : aujourdhui < debut ? debut : aujourdhui;

  return (
    <form action={agir} className="sortie-formulaire">
      <input type="hidden" name="contrat_id" value={contratId} />
      <label>
        <span className="etiquette">
          Date de sortie du box {codeBox} ({reference})
        </span>
        <input className="champ champ-compact" type="date" name="fin_effective" required min={debut} defaultValue={parDefaut} />
      </label>
      <p className="aide">Le box redevient libre ce jour-là. Une date future est possible (préavis reçu).</p>
      <div className="barre-actions">
        <Bouton />
        <button type="button" className="bouton bouton-discret bouton-petit" onClick={() => setOuvert(false)}>
          Annuler
        </button>
        {resultat && !resultat.ok ? (
          <span role="alert" className="retour retour-erreur">
            {resultat.erreur}
          </span>
        ) : null}
      </div>
    </form>
  );
}
