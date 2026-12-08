'use client';

/**
 * La carte « Coordonnées » de la fiche client, modifiable sur place : un clic
 * sur « Modifier » remplace la lecture par le formulaire, déjà rempli.
 */
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { modifierClient } from '@/app/clients/actions';
import ChampAdresse from './ChampAdresse';

export type ClientModifiable = {
  id: string;
  type: string;
  nom: string;
  raison_sociale: string | null;
  siret: string | null;
  email: string | null;
  telephone: string | null;
  adresse: string | null;
  code_postal: string | null;
  ville: string | null;
  note: string | null;
};

function Enregistrer() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton" disabled={pending}>
      {pending ? 'Enregistrement…' : 'Enregistrer'}
    </button>
  );
}

export default function ModifierClient({
  client,
  children,
}: {
  client: ClientModifiable;
  /** Les coordonnées en lecture. */
  children: React.ReactNode;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [type, setType] = useState(client.type);
  const [resultat, envoyer] = useActionState(modifierClient, null);

  useEffect(() => {
    if (resultat?.ok) setOuvert(false);
  }, [resultat]);

  if (!ouvert) {
    return (
      <section className="carte" aria-labelledby="titre-coordonnees">
        <div className="entete-carte">
          <h2 className="carte-titre" id="titre-coordonnees">
            Coordonnées
          </h2>
          <button type="button" className="bouton-texte" onClick={() => setOuvert(true)}>
            <i className="ph ph-pencil-simple" aria-hidden="true" /> Modifier
          </button>
        </div>
        {resultat?.ok ? (
          <p role="status" className="retour retour-ok">
            <i className="ph-fill ph-check-circle" aria-hidden="true" /> {resultat.message}
          </p>
        ) : null}
        {children}
      </section>
    );
  }

  const champ = (nom: keyof ClientModifiable, libelle: string, options: { type?: string; obligatoire?: boolean; large?: boolean } = {}) => (
    <label className={options.large ? 'champ-large' : undefined}>
      <span className="etiquette">
        {libelle}
        {options.obligatoire ? <span className="obligatoire"> *</span> : null}
      </span>
      <input
        className="champ"
        name={nom}
        type={options.type ?? 'text'}
        required={options.obligatoire}
        defaultValue={client[nom] ?? ''}
      />
    </label>
  );

  return (
    <form action={envoyer} className="carte fiche-modifier" aria-labelledby="titre-modifier">
      <input type="hidden" name="client_id" value={client.id} />
      <h2 className="carte-titre" id="titre-modifier">
        Coordonnées
      </h2>
      <div className="grille-fiche">
        <label>
          <span className="etiquette">Type</span>
          <select className="champ" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="particulier">Particulier</option>
            <option value="societe">Société</option>
          </select>
        </label>
        {champ('nom', type === 'societe' ? 'Contact (nom et prénom)' : 'Nom et prénom', { obligatoire: true })}
        {type === 'societe' ? (
          <>
            {champ('raison_sociale', 'Raison sociale', { obligatoire: true })}
            {champ('siret', 'SIRET')}
          </>
        ) : null}
        {champ('email', 'E-mail', { type: 'email' })}
        {champ('telephone', 'Téléphone', { type: 'tel' })}
        <div className="champ-large">
          <ChampAdresse nom="adresse" libelle="Adresse" defaut={client.adresse ?? ''} />
        </div>
        {champ('code_postal', 'Code postal')}
        {champ('ville', 'Ville')}
        <label className="champ-large">
          <span className="etiquette">Note interne</span>
          <textarea className="champ" name="note" rows={2} defaultValue={client.note ?? ''} maxLength={500} />
        </label>
      </div>
      <div className="barre-actions">
        <Enregistrer />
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
