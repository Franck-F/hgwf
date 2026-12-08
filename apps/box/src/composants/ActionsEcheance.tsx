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
import { annulerEcheance, marquerPayee, retirerTranche } from '@/app/echeances/actions';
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

/** « 79,00 » : le format que l'on retape au clavier, sans symbole. */
function saisieEuros(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function EncaisserEcheance({
  echeanceId,
  resteCents,
  tranchesActives,
}: {
  echeanceId: string;
  /** Reste à régler : montant proposé par défaut. */
  resteCents: number;
  /** Faux tant que la base n'accepte pas les tranches : règlement en totalité seulement. */
  tranchesActives: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [resultat, agir] = useActionState(marquerPayee, null);

  if (resultat?.ok) return <Fait texte={resultat.message ?? 'Encaissé'} />;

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
        {tranchesActives ? (
          <label>
            <span className="etiquette">Montant reçu (€)</span>
            <input
              className="champ"
              name="montant"
              inputMode="decimal"
              required
              defaultValue={saisieEuros(resteCents)}
              aria-describedby={`aide-montant-${echeanceId}`}
            />
          </label>
        ) : null}
        <label>
          <span className="etiquette">Payé le</span>
          <input className="champ" type="date" name="paye_le" required defaultValue={aujourdhuiIso()} max={aujourdhuiIso()} />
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
      {tranchesActives ? (
        <p className="aide" id={`aide-montant-${echeanceId}`}>
          Reste à régler : {saisieEuros(resteCents)} €. Un montant plus petit enregistre une tranche ; le loyer reste dû
          pour la différence.
        </p>
      ) : null}
      <div className="barre-actions">
        <Soumettre libelle="Enregistrer le règlement" />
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

/** Retirer une tranche saisie par erreur : deux temps, comme toute suppression. */
export function RetirerTranche({ trancheId, libelle }: { trancheId: string; libelle: string }) {
  const [confirme, setConfirme] = useState(false);
  const [resultat, agir] = useActionState(retirerTranche, null);

  if (resultat?.ok) return <Fait texte="Tranche retirée" />;

  if (!confirme) {
    return (
      <button
        type="button"
        className="bouton-texte bouton-texte-discret"
        onClick={() => setConfirme(true)}
        aria-label={`Retirer la tranche ${libelle}`}
      >
        Retirer
      </button>
    );
  }

  return (
    <form action={agir} className="tranche-confirmation">
      <input type="hidden" name="tranche_id" value={trancheId} />
      <Soumettre libelle={`Retirer ${libelle}`} classe="bouton bouton-destructif bouton-petit" />
      <button type="button" className="bouton bouton-discret bouton-petit" onClick={() => setConfirme(false)}>
        Garder
      </button>
      {resultat && !resultat.ok ? (
        <span role="alert" className="retour retour-erreur">
          {resultat.erreur}
        </span>
      ) : null}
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
