import type { Metadata, Viewport } from 'next';
// Les icônes Phosphor viennent du paquet npm, pas d'un CDN : un outil
// d'exploitation ne doit pas dépendre d'unpkg pour afficher sa navigation.
// Trait régulier partout, plein pour l'onglet sélectionné, comme sur iOS.
import '@phosphor-icons/web/regular';
import '@phosphor-icons/web/fill';
import './global.css';

export const metadata: Metadata = {
  title: 'Box de stockage — HGWF',
  description: 'Gestion des box de stockage HGWF Cargo.',
  // Outil interne : jamais dans un moteur de recherche.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  // La barre du navigateur prend la couleur du fond, en clair comme en sombre.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f2f2f7' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
  viewportFit: 'cover',
};

// Police système (SF Pro sur Apple, Segoe UI sur Windows) : rien à
// télécharger, et le rendu est celui que l'appareil sait le mieux faire.
export default function RacineLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
