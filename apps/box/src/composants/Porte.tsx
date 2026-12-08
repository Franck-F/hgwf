import Link from 'next/link';
import type { BoxDispo } from '@/lib/parc';
import { ETATS, etatCourt, phraseEtat } from '@/lib/etats';
import { PAIEMENTS, type EtatPaiement } from '@/lib/paiement';

/**
 * Une porte de box sur le plan du parc : le rideau prend la couleur de l'état,
 * le code est écrit dessus, et l'état est redit en toutes lettres avec une
 * icône, pour qui ne distingue pas les couleurs.
 *
 * Un box occupé dont le loyer pose question (échéance proche, retard) porte en
 * plus une marque ronde dans son coin, redite dans l'étiquette lue à voix haute.
 */
export default function Porte({
  box,
  date,
  aujourdhui,
  paiement,
}: {
  box: BoxDispo;
  date: string;
  aujourdhui: string;
  paiement?: { etat: EtatPaiement; phrase: string };
}) {
  const etat = ETATS[box.dispo.etat];
  const marque =
    paiement && (paiement.etat === 'retard' || paiement.etat === 'retard_grave' || paiement.etat === 'proche')
      ? PAIEMENTS[paiement.etat]
      : null;
  const href = date === aujourdhui ? `/box/${box.id}` : `/box/${box.id}?date=${date}`;
  return (
    <Link
      href={href}
      className={`porte etat-${box.dispo.etat}`}
      aria-label={`Box ${box.code}, ${box.categorie_nom}. ${phraseEtat(box.dispo, date, box.statut)}${
        marque && paiement ? ` Loyer : ${marque.libelle.toLowerCase()}, ${paiement.phrase}.` : ''
      }`}
      title={marque && paiement ? `${marque.libelle} — ${paiement.phrase}` : undefined}
    >
      {marque ? (
        <span className={`porte-paiement ${marque.classe}`} aria-hidden="true">
          <i className={`ph ${marque.icone === 'ph-clock-countdown' ? 'ph-clock' : 'ph-exclamation-mark'}`} />
        </span>
      ) : null}
      <span className="porte-rideau" aria-hidden="true" />
      <span className="porte-corps">
        <span className="porte-code">{box.code}</span>
        <span className="porte-gabarit">{box.categorie_nom}</span>
        <span className="porte-etat">
          <i className={`ph-fill ${etat.icone}`} aria-hidden="true" />
          {etatCourt(box.dispo)}
        </span>
      </span>
    </Link>
  );
}
