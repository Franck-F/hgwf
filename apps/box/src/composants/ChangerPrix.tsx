'use client';

/** Changer le prix d'une taille, sur sa ligne : un champ, un bouton. */
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { changerPrix } from '@/app/parametrage/actions';

function Enregistrer() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton bouton-petit" disabled={pending}>
      {pending ? '…' : 'Enregistrer'}
    </button>
  );
}

export default function ChangerPrix({ categorieId, nom, prixCents }: { categorieId: string; nom: string; prixCents: number | null }) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, envoyer] = useActionState(changerPrix, null);

  useEffect(() => {
    if (resultat?.ok) setOuvert(false);
  }, [resultat]);

  if (!ouvert) {
    return (
      <button
        type="button"
        className="bouton-texte"
        onClick={() => setOuvert(true)}
        aria-label={`${prixCents === null ? 'Fixer' : 'Changer'} le prix de la taille ${nom}`}
      >
        {prixCents === null ? 'Fixer le prix' : 'Changer le prix'}
      </button>
    );
  }

  return (
    <form action={envoyer} className="changer-prix">
      <input type="hidden" name="categorie_id" value={categorieId} />
      <label>
        <span className="masque">Nouveau prix par mois pour {nom}</span>
        <input
          className="champ champ-compact"
          name="prix"
          inputMode="decimal"
          required
          autoFocus
          placeholder="€ / mois"
          defaultValue={prixCents !== null ? (prixCents / 100).toFixed(2).replace('.', ',') : ''}
        />
      </label>
      <Enregistrer />
      <button type="button" className="bouton bouton-discret bouton-petit" onClick={() => setOuvert(false)}>
        Annuler
      </button>
      {resultat && !resultat.ok ? (
        <span role="alert" className="retour retour-erreur">
          {resultat.erreur}
        </span>
      ) : null}
    </form>
  );
}
