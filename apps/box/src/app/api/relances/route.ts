/**
 * Tâche du matin (vercel.json, 7 h UTC), dans cet ordre :
 *   1. génère les loyers manquants — un mois qui commence crée ses loyers sans
 *      que personne ait à y penser ;
 *   2. relance les clients dont un loyer est en retard (une fois par loyer) ;
 *   3. envoie à l'équipe le point des loyers, s'il y a du nouveau.
 *
 * Même code que les boutons de l'écran : un envoi manuel et un envoi
 * automatique qui divergeraient, ce serait deux comportements à vérifier au
 * lieu d'un.
 *
 * Protégée par un secret partagé. Sans `CRON_SECRET` posé, la route refuse
 * tout : une route d'envoi ouverte est une route d'envoi pour n'importe qui.
 *
 * Les tâches planifiées Vercel appellent en GET et posent d'elles-mêmes
 * l'en-tête `Authorization: Bearer $CRON_SECRET`. POST reste ouvert pour un
 * déclenchement manuel depuis un terminal.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { relancerImpayes } from '@/lib/relances';
import { genererLoyersManquants } from '@/lib/generation';
import { envoyerPointDuJour } from '@/lib/point-loyers';

export const dynamic = 'force-dynamic';

async function executer(requete: NextRequest) {
  const attendu = process.env.CRON_SECRET;
  if (!attendu) {
    return NextResponse.json({ ok: false, erreur: 'CRON_SECRET absent' }, { status: 503 });
  }
  if (requete.headers.get('authorization') !== `Bearer ${attendu}`) {
    return NextResponse.json({ ok: false, erreur: 'non autorisé' }, { status: 401 });
  }

  // Pas de session utilisateur ici : la clé de service traverse la sécurité au
  // niveau des lignes. Elle ne sort jamais du serveur.
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cle) {
    return NextResponse.json({ ok: false, erreur: 'clé de service absente' }, { status: 503 });
  }

  const sanity = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, cle, {
    auth: { persistSession: false },
  });

  // Chaque étape rend son bilan ; l'échec de l'une n'empêche pas les suivantes.
  // Sans génération, les relances et le point portent sur ce qui existe déjà.
  const generation = await genererLoyersManquants(sanity);
  const relances = await relancerImpayes(sanity);
  const point = await envoyerPointDuJour(sanity, relances);

  const ok = generation.ok && relances.ok;
  return NextResponse.json({ ok, generation, relances, point }, { status: ok ? 200 : 500 });
}

export const GET = executer;
export const POST = executer;
