'use client';

/**
 * Encaisser ou annuler un loyer.
 *
 * Aucune des deux n'agit du premier clic. L'encaissement demande la date, et
 * l'annulation exige un motif écrit : un loyer annulé sans raison lisible
 * devient, six mois plus tard, un trou que personne ne sait expliquer.
 */
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { annulerEcheance, marquerPayee } from '@/app/echeances/actions';
import { aujourdhuiIso } from '@/lib/echeances';

function Soumettre({ libelle, classe = 'bouton bouton-petit' }: { libelle: string; classe?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={classe} disabled={pending}>
      {pending ? 'Enregistrement…' : libelle}
    </button>
  );
}

function Fait({ texte }: { texte: string }) {
  return (
    <span role="status" className="retour retour-ok">
      <i className="ph-fill ph-check-circle" aria-hidden="true" /> {texte}
    </span>
  );
}

export function EncaisserEcheance({ echeanceId }: { echeanceId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, agir] = useActionState(marquerPayee, null);

  if (resultat?.ok) return <Fait texte="Encaissé" />;

  if (!ouvert) {
    return (
      <button type="button" className="bouton bouton-gris bouton-petit" onClick={() => setOuvert(true)}>
        <i className="ph ph-check" aria-hidden="true" /> Encaisser
      </button>
    );
  }

  return (
    <form action={agir} className="sortie-formulaire">
      <input type="hidden" name="echeance_id" value={echeanceId} />
      <div className="grille-champs">
        <label>
          <span className="etiquette">Payé le</span>
          <input className="champ" type="date" name="paye_le" required defaultValue={aujourdhuiIso()} />
        </label>
        <label>
          <span className="etiquette">Moyen de paiement</span>
          <select className="champ" name="moyen_paiement" defaultValue="">
            <option value="">Non précisé</option>
            <option>Prélèvement</option>
            <option>Virement</option>
            <option>Carte</option>
            <option>Chèque</option>
            <option>Espèces</option>
          </select>
        </label>
      </div>
      <div className="barre-actions">
        <Soumettre libelle="Confirmer l’encaissement" />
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

export function AnnulerEcheance({ echeanceId }: { echeanceId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, agir] = useActionState(annulerEcheance, null);

  if (resultat?.ok) return <Fait texte="Loyer annulé" />;

  if (!ouvert) {
    return (
      <button type="button" className="bouton-texte bouton-texte-discret" onClick={() => setOuvert(true)}>
        Annuler ce loyer…
      </button>
    );
  }

  return (
    <form action={agir} className="sortie-formulaire">
      <input type="hidden" name="echeance_id" value={echeanceId} />
      <label>
        <span className="etiquette">Motif de l’annulation (obligatoire)</span>
        <input className="champ" name="motif" required maxLength={200} placeholder="Geste commercial, erreur de saisie…" />
      </label>
      <div className="barre-actions">
        <Soumettre libelle="Annuler le loyer" classe="bouton bouton-destructif bouton-petit" />
        <button type="button" className="bouton bouton-discret bouton-petit" onClick={() => setOuvert(false)}>
          Revenir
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

export function LancerRelances({
  action,
  nombreEnRetard,
}: {
  action: () => Promise<{
    ok: boolean;
    envoyees: number;
    echecs: number;
    sansAdresse: number;
    message: string;
  }>;
  nombreEnRetard: number;
}) {
  const [resultat, agir] = useActionState(async () => action(), null);
  const [confirme, setConfirme] = useState(false);

  if (resultat) {
    return (
      <span role="status" className={`retour ${resultat.ok ? 'retour-ok' : 'retour-erreur'}`}>
        {resultat.message}
      </span>
    );
  }

  // Un envoi d'e-mails ne se déclenche pas d'un clic distrait : ceux qui
  // partent ne se rattrapent pas.
  if (!confirme) {
    return (
      <button
        type="button"
        className="bouton bouton-gris"
        onClick={() => setConfirme(true)}
        disabled={nombreEnRetard === 0}
      >
        <i className="ph ph-paper-plane-tilt" aria-hidden="true" /> Relancer les retards
        {nombreEnRetard > 0 ? ` (${nombreEnRetard})` : ''}
      </button>
    );
  }

  return (
    <form action={agir} className="sortie-formulaire">
      <p className="aide">
        Un e-mail partira pour chaque loyer en retard jamais relancé ({nombreEnRetard}). Un e-mail envoyé ne se
        rattrape pas.
      </p>
      <div className="barre-actions">
        <Soumettre libelle="Envoyer les relances" />
        <button type="button" className="bouton bouton-discret bouton-petit" onClick={() => setConfirme(false)}>
          Annuler
        </button>
      </div>
    </form>
  );
}

export function GenererEcheances({
  action,
}: {
  action: () => Promise<{ ok: boolean; message?: string; erreur?: string }>;
}) {
  const [resultat, agir] = useActionState(async () => action(), null);
  return (
    <form action={agir} className="barre-actions barre-actions-nue">
      <Soumettre libelle="Générer les loyers manquants" classe="bouton" />
      {resultat ? (
        <span role="status" className={`retour ${resultat.ok ? 'retour-ok' : 'retour-erreur'}`}>
          {resultat.ok ? resultat.message : resultat.erreur}
        </span>
      ) : null}
    </form>
  );
}
