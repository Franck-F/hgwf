import { PAIEMENTS, type EtatPaiement } from '@/lib/paiement';

/**
 * État de paiement d'un client, d'un contrat ou d'un box : la même pastille
 * partout, avec sa couleur, son icône et son libellé.
 */
export default function PastillePaiement({ etat, mini = false }: { etat: EtatPaiement; mini?: boolean }) {
  const p = PAIEMENTS[etat];
  return (
    <span className={`pastille pastille-paiement ${p.classe}${mini ? ' pastille-mini' : ''}`}>
      <i className={`ph-fill ${p.icone}`} aria-hidden="true" />
      {p.libelle}
    </span>
  );
}
