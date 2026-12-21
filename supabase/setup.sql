-- =========================================================
-- Flamby English Academy — métricas de acesso do site
-- Rode este arquivo inteiro no SQL Editor de um projeto Supabase PRÓPRIO da Flamby.
-- Pode ser rodado de novo sem perder dados.
-- =========================================================

-- 1) Quem acessa o painel --------------------------------------------------
-- Crie o login em Authentication → Users → Add user e depois libere o acesso:
--   insert into public.metricas_acessos (user_id)
--   select id from auth.users where email = 'pessoa@exemplo.com'
--   on conflict do nothing;
-- Tirar acesso:
--   delete from public.metricas_acessos
--   where user_id = (select id from auth.users where email = 'pessoa@exemplo.com');
create table if not exists public.metricas_acessos (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.metricas_acessos enable row level security;
revoke all on table public.metricas_acessos from anon, authenticated;

-- Cada login vale no máximo 20 minutos. Para mudar, altere o intervalo e rode de novo.
create or replace function public.sessao_expira_em()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select s.created_at + interval '20 minutes'
  from auth.sessions s
  where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
$$;

-- Login dentro do prazo E com acesso liberado.
create or replace function public.tem_acesso_metricas()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.sessao_expira_em() > now(), false)
     and exists (select 1 from public.metricas_acessos a where a.user_id = auth.uid())
$$;

revoke all on function public.sessao_expira_em()    from public, anon;
revoke all on function public.tem_acesso_metricas() from public, anon;
grant execute on function public.sessao_expira_em()    to authenticated;
grant execute on function public.tem_acesso_metricas() to authenticated;

-- 2) Eventos ---------------------------------------------------------------
-- Cada página vista e cada clique importante viram uma linha.
-- Anônimo: sem IP, nome ou e-mail. "visitante" é um código aleatório guardado no navegador,
-- "sessao" muda depois de 30 minutos sem atividade.
create table if not exists public.metricas_eventos (
  id           uuid primary key,
  criado_em    timestamptz not null default now(),
  visto_em     timestamptz,                -- última vez que a página mandou o tempo de leitura
  tipo         text not null check (tipo in ('pagina', 'clique')),
  visitante    text not null,
  sessao       text not null,
  pagina       text not null,              -- ex.: /
  origem       text,                       -- de onde a sessão veio: Instagram, Google, WhatsApp, Direto…
  referencia   text,                       -- site de onde veio (quando é externo)
  utm_source   text,
  utm_medium   text,
  utm_campaign text,
  dispositivo  text,                       -- Celular, Tablet, Computador
  navegador    text,
  sistema      text,
  cidade       text,
  estado       text,
  pais         text,
  alvo         text,                       -- cliques: whatsapp, aula, duvida, instagram…
  detalhe      text,                       -- cliques: qual botão, qual aula, qual dúvida…
  duracao_s    integer,                    -- páginas: segundos com a página aberta e visível
  rolagem      smallint                    -- páginas: quanto da página foi rolada (%)
);
create index if not exists metricas_eventos_criado on public.metricas_eventos (criado_em);
create index if not exists metricas_eventos_visitante on public.metricas_eventos (visitante, criado_em);

-- Ninguém lê nem altera a tabela pela API: só pelas funções abaixo.
alter table public.metricas_eventos enable row level security;
revoke all on table public.metricas_eventos from anon, authenticated;

create or replace function public.metrica_txt(p jsonb, k text, n integer)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(btrim(regexp_replace(coalesce(p ->> k, ''), '[[:cntrl:]]', '', 'g')), n), '')
$$;

create or replace function public.metrica_int(p jsonb, k text, maximo integer)
returns integer language sql immutable set search_path = '' as $$
  select case when coalesce(p ->> k, '') ~ '^[0-9]{1,7}$' then least((p ->> k)::integer, maximo) else 0 end
$$;

-- Registra um evento (só o servidor chama, por api/metrica.js). tipo: 'pagina' (nova página vista), 'clique' ou
-- 'tempo' (atualiza o tempo de leitura e a rolagem de uma página já registrada).
create or replace function public.metrica_registrar(p jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id   uuid;
  v_tipo text := p ->> 'tipo';
  v_vis  text := p ->> 'visitante';
  v_ses  text := p ->> 'sessao';
begin
  if coalesce(p ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$' then return; end if;
  v_id := (p ->> 'id')::uuid;
  if coalesce(v_vis, '') !~ '^[A-Za-z0-9-]{8,40}$' or coalesce(v_ses, '') !~ '^[A-Za-z0-9-]{8,40}$' then return; end if;

  if v_tipo = 'tempo' then
    update public.metricas_eventos
       set duracao_s = greatest(coalesce(duracao_s, 0), public.metrica_int(p, 'duracao_s', 3600)),
           rolagem   = greatest(coalesce(rolagem, 0), public.metrica_int(p, 'rolagem', 100)),
           visto_em  = now()
     where id = v_id and tipo = 'pagina' and visitante = v_vis and criado_em > now() - interval '12 hours';
    return;
  end if;
  if v_tipo not in ('pagina', 'clique') or public.metrica_txt(p, 'pagina', 200) is null then return; end if;

  insert into public.metricas_eventos (id, tipo, visitante, sessao, pagina, origem, referencia,
    utm_source, utm_medium, utm_campaign, dispositivo, navegador, sistema, cidade, estado, pais, alvo, detalhe)
  values (v_id, v_tipo, v_vis, v_ses,
    public.metrica_txt(p, 'pagina', 200),       public.metrica_txt(p, 'origem', 60),
    public.metrica_txt(p, 'referencia', 120),   public.metrica_txt(p, 'utm_source', 80),
    public.metrica_txt(p, 'utm_medium', 80),    public.metrica_txt(p, 'utm_campaign', 120),
    public.metrica_txt(p, 'dispositivo', 20),   public.metrica_txt(p, 'navegador', 40),
    public.metrica_txt(p, 'sistema', 40),       public.metrica_txt(p, 'cidade', 80),
    public.metrica_txt(p, 'estado', 40),        public.metrica_txt(p, 'pais', 8),
    public.metrica_txt(p, 'alvo', 40),          public.metrica_txt(p, 'detalhe', 200))
  on conflict (id) do nothing;
end $$;

-- 3) Resumo para o painel (/adm/metricas/): últimos p_dias dias, contando hoje ---
create or replace function public.metricas_resumo(p_dias integer)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  v_dias    integer := least(greatest(coalesce(p_dias, 30), 1), 366);
  v_hoje    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ini     timestamptz := ((v_hoje - (v_dias - 1))::timestamp) at time zone 'America/Sao_Paulo';
  v_ini_ant timestamptz := ((v_hoje - (2 * v_dias - 1))::timestamp) at time zone 'America/Sao_Paulo';
  r json;
begin
  if not public.tem_acesso_metricas() then
    raise exception 'permission denied: sem acesso às métricas ou sessão expirada';
  end if;

  with ev as (select * from public.metricas_eventos where criado_em >= v_ini),
  pv as (select * from ev where tipo = 'pagina'),
  ck as (select * from ev where tipo = 'clique'),
  tot as (
    select case when criado_em >= v_ini then 'atual' else 'anterior' end as periodo,
           count(*)                  filter (where tipo = 'pagina') as visualizacoes,
           count(distinct visitante) filter (where tipo = 'pagina') as visitantes,
           count(distinct sessao)    filter (where tipo = 'pagina') as sessoes,
           round(avg(duracao_s)      filter (where tipo = 'pagina' and duracao_s > 0)) as tempo_medio_s,
           round(avg(rolagem)        filter (where tipo = 'pagina' and rolagem > 0)) as rolagem_media,
           count(distinct sessao)    filter (where alvo = 'whatsapp') as contatos
    from public.metricas_eventos where criado_em >= v_ini_ant group by 1),
  primeiro as (
    select e.visitante, min(e.criado_em) as p
    from public.metricas_eventos e
    where e.tipo = 'pagina' and e.visitante in (select visitante from pv)
    group by e.visitante)
  select json_build_object(
    'dias', v_dias,
    'hoje', v_hoje,
    'atual',    (select row_to_json(t) from tot t where periodo = 'atual'),
    'anterior', (select row_to_json(t) from tot t where periodo = 'anterior'),
    'novos',       (select count(*) from primeiro where p >= v_ini),
    'recorrentes', (select count(*) from primeiro where p < v_ini),
    'agora', (select count(distinct visitante) from public.metricas_eventos
              where tipo = 'pagina' and coalesce(visto_em, criado_em) > now() - interval '5 minutes'),
    'por_dia', (select json_agg(json_build_object('dia', d.dia, 'visualizacoes', coalesce(x.v, 0), 'visitantes', coalesce(x.u, 0)) order by d.dia)
                from (select g::date as dia from generate_series(v_hoje - (v_dias - 1), v_hoje, interval '1 day') g) d
                left join (select (criado_em at time zone 'America/Sao_Paulo')::date as dia, count(*) as v, count(distinct visitante) as u
                           from pv group by 1) x on x.dia = d.dia),
    'por_hora', (select json_agg(json_build_object('hora', h.hora, 'visualizacoes', coalesce(x.v, 0)) order by h.hora)
                 from generate_series(0, 23) as h(hora)
                 left join (select extract(hour from criado_em at time zone 'America/Sao_Paulo')::integer as hora, count(*) as v
                            from pv group by 1) x on x.hora = h.hora),
    'origens', coalesce((select json_agg(x) from (
        select coalesce(origem, 'Direto') as origem, count(distinct sessao) as sessoes, count(distinct visitante) as visitantes
        from pv group by 1 order by 2 desc) x), '[]'),
    'campanhas', coalesce((select json_agg(x) from (
        select utm_campaign as campanha, coalesce(utm_source, '') as fonte, count(distinct sessao) as sessoes
        from pv where utm_campaign is not null group by 1, 2 order by 3 desc limit 15) x), '[]'),
    'dispositivos', coalesce((select json_agg(x) from (
        select coalesce(dispositivo, 'Outro') as nome, count(distinct visitante) as visitantes from pv group by 1 order by 2 desc) x), '[]'),
    'navegadores', coalesce((select json_agg(x) from (
        select coalesce(navegador, 'Outro') as nome, count(distinct visitante) as visitantes from pv group by 1 order by 2 desc limit 8) x), '[]'),
    'sistemas', coalesce((select json_agg(x) from (
        select coalesce(sistema, 'Outro') as nome, count(distinct visitante) as visitantes from pv group by 1 order by 2 desc limit 8) x), '[]'),
    'cidades', coalesce((select json_agg(x) from (
        select cidade, coalesce(estado, '') as estado, coalesce(pais, '') as pais, count(distinct visitante) as visitantes
        from pv where cidade is not null group by 1, 2, 3 order by 4 desc limit 20) x), '[]'),
    'cliques', coalesce((select json_agg(x) from (
        select alvo, count(*) as cliques, count(distinct sessao) as sessoes from ck group by alvo order by 2 desc) x), '[]'),
    -- Detalhes dos cliques: de qual botão saiu o WhatsApp, qual aula e qual dúvida interessam mais
    'detalhes', coalesce((select json_agg(x) from (
        select alvo, detalhe as nome, count(*) as cliques, count(distinct sessao) as sessoes
        from ck where alvo in ('whatsapp', 'aula', 'duvida') and detalhe is not null
        group by 1, 2 order by 3 desc limit 60) x), '[]'),
    'funil', json_build_object(
        'sessoes',  (select count(distinct sessao) from pv),
        'metade',   (select count(distinct sessao) from pv where rolagem >= 50),
        'whatsapp', (select count(distinct sessao) from ck where alvo = 'whatsapp'))
  ) into r;
  return r;
end $$;

revoke all on function public.metrica_txt(jsonb, text, integer)  from public, anon, authenticated;
revoke all on function public.metrica_int(jsonb, text, integer)  from public, anon, authenticated;
revoke all on function public.metrica_registrar(jsonb)           from public, anon, authenticated;
revoke all on function public.metricas_resumo(integer)           from public, anon;
grant execute on function public.metrica_registrar(jsonb)  to service_role;
grant execute on function public.metricas_resumo(integer)  to authenticated;

notify pgrst, 'reload schema';
