-- Phase 2 bis : un loyer se règle en une ou plusieurs tranches.
--
-- Une tranche (« règlement ») est une somme reçue pour un loyer donné, à une
-- date donnée. Le loyer reste dû tant que le total de ses tranches n'atteint
-- pas son montant ; il passe à « payé » à la tranche qui le solde.
--
-- Trois règles tenues par la base, pas par l'interface :
--   1. une tranche ne se pose que sur un loyer encore dû, et ne dépasse
--      jamais le reste à régler (pas de trop-perçu silencieux) ;
--   2. la tranche qui solde le loyer le passe à « payé », avec sa date et son
--      moyen de paiement ; une tranche retirée le repasse à « dû » ;
--   3. une tranche ne se modifie pas : une erreur de saisie se retire, puis se
--      ressaisit. Le retrait est tracé dans le journal par l'application.
--
-- Les loyers déjà marqués « payés » avant cette migration n'ont aucune tranche :
-- ils restent payés en totalité, rien n'est à reprendre.
--
-- À appliquer dans Supabase (SQL Editor) sur le projet hgwf-box. L'application
-- fonctionne sans : elle accepte alors seulement un règlement en une fois.

create table public.reglement (
  id uuid primary key default gen_random_uuid(),
  echeance_id uuid not null references public.echeance(id),
  montant_cents integer not null check (montant_cents > 0),
  paye_le date not null,
  moyen_paiement text,
  note text,
  cree_le timestamptz not null default now()
);

comment on table public.reglement is
  'Somme reçue pour un loyer. Un loyer peut en recevoir plusieurs ; il est payé quand leur total atteint son montant.';

create index on public.reglement (echeance_id, paye_le);

-- 1. Avant d'enregistrer une tranche : loyer dû, et pas plus que le reste.
--    Le verrou sur la ligne du loyer sérialise deux saisies simultanées : sans
--    lui, deux tranches de 50 € sur un reste de 79 € passeraient toutes deux.
create or replace function public.reglement_controle() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_statut text;
  v_montant integer;
  v_deja integer;
begin
  select statut, montant_cents into v_statut, v_montant
    from public.echeance
   where id = new.echeance_id
     for update;

  if not found then
    raise exception 'Loyer introuvable.';
  end if;
  if v_statut = 'payee' then
    raise exception 'Ce loyer est déjà entièrement réglé.';
  end if;
  if v_statut = 'annulee' then
    raise exception 'Ce loyer a été annulé : il ne reçoit plus de règlement.';
  end if;

  select coalesce(sum(montant_cents), 0) into v_deja
    from public.reglement
   where echeance_id = new.echeance_id;

  if v_deja + new.montant_cents > v_montant then
    raise exception 'La somme dépasse le reste à régler (% €).',
      to_char((v_montant - v_deja) / 100.0, 'FM999999990.00');
  end if;

  return new;
end;
$$;

revoke all on function public.reglement_controle() from public, anon, authenticated;

create trigger reglement_avant_insertion
  before insert on public.reglement
  for each row execute function public.reglement_controle();

-- 2. Après une tranche ou un retrait : le statut du loyer suit le total reçu.
create or replace function public.reglement_solde() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := coalesce(new.echeance_id, old.echeance_id);
  v_montant integer;
  v_statut text;
  v_total integer;
begin
  select montant_cents, statut into v_montant, v_statut
    from public.echeance
   where id = v_id;

  select coalesce(sum(montant_cents), 0) into v_total
    from public.reglement
   where echeance_id = v_id;

  if tg_op = 'INSERT' and v_statut = 'due' and v_total >= v_montant then
    update public.echeance
       set statut = 'payee',
           paye_le = new.paye_le,
           moyen_paiement = coalesce(new.moyen_paiement, moyen_paiement)
     where id = v_id;
  elsif tg_op = 'DELETE' and v_statut = 'payee' and v_total < v_montant then
    update public.echeance
       set statut = 'due',
           paye_le = null
     where id = v_id;
  end if;

  return null;
end;
$$;

revoke all on function public.reglement_solde() from public, anon, authenticated;

create trigger reglement_apres
  after insert or delete on public.reglement
  for each row execute function public.reglement_solde();

-- 3. Une tranche ne se réécrit pas.
create or replace function public.reglement_immuable() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'Une tranche ne se modifie pas : retirez-la, puis saisissez-la à nouveau.';
end;
$$;

revoke all on function public.reglement_immuable() from public, anon, authenticated;

create trigger reglement_pas_de_reecriture
  before update on public.reglement
  for each row execute function public.reglement_immuable();

-- Même ouverture que les autres tables : l'équipe authentifiée, personne d'autre.
-- Pas de politique de modification : le déclencheur la refuse de toute façon.
alter table public.reglement enable row level security;

create policy "equipe lecture" on public.reglement
  for select to authenticated using (true);
create policy "equipe ecriture" on public.reglement
  for insert to authenticated with check (true);
create policy "equipe retrait" on public.reglement
  for delete to authenticated using (true);
