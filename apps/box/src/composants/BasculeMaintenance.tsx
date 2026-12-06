'use client';

/**
 * Mettre un box en maintenance, ou le remettre en service.
 *
 * Deux temps, comme sur iOS pour une action qui retire quelque chose de la
 * vente : le bouton ouvre le motif, la confirmation agit.
 */
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { basculerMaintenance } from '@/app/box/actions';

function Confirmer({ libelle }: { libelle: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton" disabled={pending}>
      {pending ? 'Enregistrement…' : libelle}
    </button>
  );
}

export default function BasculeMaintenance({
  boxId,
  code,
  enMaintenance,
}: {
  boxId: string;
  code: string;
  enMaintenance: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, agir] = useActionState(basculerMaintenance, null);

  if (resultat?.ok) {
    return (
      <p role="status" className="retour retour-ok">
        <i className="ph-fill ph-check-circle" aria-hidden="true" /> {resultat.message}
      </p>
    );
  }

  if (!ouvert) {
    return (
      <button type="button" className="bouton bouton-gris" onClick={() => setOuvert(true)}>
        <i className={`ph ${enMaintenance ? 'ph-check-circle' : 'ph-wrench'}`} aria-hidden="true" />
        {enMaintenance ? 'Remettre en service' : 'Mettre en maintenance'}
      </button>
    );
  }

  return (
    <form action={agir} className="carte carte-formulaire">
      <input type="hidden" name="box_id" value={boxId} />
      <p className="carte-titre">
        {enMaintenance ? `Remettre le box ${code} en service ?` : `Mettre le box ${code} en maintenance ?`}
      </p>
      <p className="aide">
        {enMaintenance
          ? 'Il redeviendra proposé à la location.'
          : 'Il ne sera plus proposé à la location. Les contrats en cours ne changent pas.'}
      </p>
      <label className="champ-groupe">
        <span className="etiquette">Motif (facultatif)</span>
        <input
          className="champ"
          name="motif"
          maxLength={300}
          placeholder={enMaintenance ? 'Porte réparée' : 'Porte à régler, fuite…'}
        />
      </label>
      <div className="barre-actions">
        <Confirmer libelle={enMaintenance ? 'Remettre en service' : 'Mettre en maintenance'} />
        <button type="button" className="bouton bouton-discret" onClick={() => setOuvert(false)}>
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
