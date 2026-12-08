'use client';

import Link from 'next/link';
import { useRef } from 'react';
import { PAIEMENTS, type Alerte } from '@/lib/paiement';

/**
 * Les alertes de paiement, dans l'outil : une cloche avec le nombre de clients
 * à suivre, qui ouvre la liste. Fenêtre native (`popover`) : elle se ferme d'un
 * clic à côté ou avec Échap, sans code pour cela.
 */
export default function Cloche({ id, alertes }: { id: string; alertes: Alerte[] }) {
  const panneau = useRef<HTMLDivElement>(null);
  const n = alertes.length;
  const enRetard = alertes.filter((a) => a.etat !== 'proche').length;

  return (
    <>
      <button
        type="button"
        className="cloche"
        popoverTarget={id}
        aria-label={n ? `Alertes : ${n} client${n > 1 ? 's' : ''} à suivre` : 'Alertes : rien à signaler'}
      >
        <i className={`ph${n ? '-fill' : ''} ph-bell`} aria-hidden="true" />
        {n > 0 && <span className={`cloche-compte${enRetard ? '' : ' cloche-compte-proche'}`}>{n}</span>}
      </button>

      <div id={id} popover="auto" ref={panneau} className="cloche-panneau">
        <p className="cloche-titre">Alertes</p>
        {n === 0 ? (
          <p className="cloche-vide">Tous les clients sont à jour.</p>
        ) : (
          <ul className="cloche-liste">
            {alertes.map((a) => (
              <li key={a.clientId} data-etat={a.etat}>
                <Link
                  href={`/echeances?client=${a.clientId}`}
                  onClick={() => panneau.current?.hidePopover()}
                >
                  <i
                    className={`ph-fill ${PAIEMENTS[a.etat].icone}`}
                    role="img"
                    aria-label={PAIEMENTS[a.etat].libelle}
                  />
                  <span className="cloche-nom">{a.nom}</span>
                  <span className="cloche-texte">{a.texte}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
