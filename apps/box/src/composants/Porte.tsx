import Link from 'next/link';
import type { BoxDispo } from '@/lib/parc';
import { ETATS, etatCourt, phraseEtat } from '@/lib/etats';

/**
 * Une porte de box sur le plan du parc : le rideau prend la couleur de l'état,
 * le code est écrit dessus, et l'état est redit en toutes lettres avec une
 * icône, pour qui ne distingue pas les couleurs.
 */
export default function Porte({ box, date, aujourdhui }: { box: BoxDispo; date: string; aujourdhui: string }) {
  const etat = ETATS[box.dispo.etat];
  const href = date === aujourdhui ? `/box/${box.id}` : `/box/${box.id}?date=${date}`;
  return (
    <Link
      href={href}
      className={`porte etat-${box.dispo.etat}`}
      aria-label={`Box ${box.code}, ${box.categorie_nom}. ${phraseEtat(box.dispo, date, box.statut)}`}
    >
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
