/* =========================================================
   Flamby English Academy — painel de métricas (/adm/metricas/)
   Os números vêm da função metricas_resumo (supabase/setup.sql), que só responde
   a logins liberados em metricas_acessos. Quem registra é o metricas.js do site.
   ========================================================= */

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];


const CLIQUES = {
  whatsapp: "WhatsApp", aula: "Opções de aula", duvida: "Perguntas frequentes", instagram: "Instagram", facebook: "Facebook",
  avaliacoes_google: "Avaliações no Google", email: "E-mail", telefone: "Telefone", download: "Downloads (PDF)", link_externo: "Outros links",
};

const MSG_SESSAO = "Seu login expirou ou não tem acesso às métricas. Por segurança, ele dura no máximo 20 minutos. Entre novamente.";
let db;
let dias = 30;
let pedido = 0;
let timerSessao = null;
let timerDados = null;

function show(view) {
  ["config", "login", "app"].forEach((v) => { $(`#view-${v}`).hidden = v !== view; });
}

function erroAmigavel(err) {
  const m = String(err?.message || err);
  if (/Invalid login credentials/i.test(m)) return "E-mail ou senha incorretos.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Sem conexão com o servidor. Verifique a internet.";
  if (/schema cache|does not exist/i.test(m)) return "As métricas ainda não existem no banco. Rode supabase/setup.sql no SQL Editor do Supabase.";
  return m;
}

/* ---------- Login ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !window.supabase) { show("config"); return; }
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const btn = f.querySelector("button");
    const erro = $("#login-error");
    erro.hidden = true;
    btn.disabled = true;
    const { data, error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
    btn.disabled = false;
    if (error) { erro.textContent = erroAmigavel(error); erro.hidden = false; return; }
    f.reset();
    entrar(data.session);
  });

  $("#logout").addEventListener("click", () => sair());
  $("#atualizar").addEventListener("click", () => carregar());
  document.querySelectorAll("[data-dias]").forEach((b) => b.addEventListener("click", () => {
    dias = Number(b.dataset.dias);
    document.querySelectorAll("[data-dias]").forEach((t) => t.setAttribute("aria-pressed", t === b));
    carregar();
  }));

  // Navegadores da equipe: metricas.js não registra nada quando esta marca existe.
  const naoContar = $("#nao-contar");
  try { naoContar.checked = localStorage.getItem("fl_nao_contar") === "1"; } catch { /* sem localStorage */ }
  naoContar.addEventListener("change", () => {
    try { naoContar.checked ? localStorage.setItem("fl_nao_contar", "1") : localStorage.removeItem("fl_nao_contar"); } catch { /* ignora */ }
  });

  ligarTooltip();

  const { data } = await db.auth.getSession();
  data.session ? entrar(data.session) : show("login");
});

async function entrar(session) {
  const { data: expira, error } = await db.rpc("sessao_expira_em");
  if (error) { sair(erroAmigavel(error)); return; }
  if (!expira || new Date(expira) <= new Date()) { sair(MSG_SESSAO); return; }
  $("#user-email").textContent = session.user.email;
  show("app");
  iniciarContador(new Date(expira).getTime());
  clearInterval(timerDados);
  timerDados = setInterval(() => { if (document.visibilityState === "visible") carregar(true); }, 60000);
  carregar();
}

async function sair(msg) {
  clearInterval(timerSessao);
  clearInterval(timerDados);
  pedido++; // ignora respostas que ainda estejam chegando
  $("#conteudo").hidden = true;
  show("login");
  const erro = $("#login-error");
  erro.textContent = msg || "";
  erro.hidden = !msg;
  await db.auth.signOut({ scope: "local" });
}

function iniciarContador(fim) {
  clearInterval(timerSessao);
  const tick = () => {
    const s = Math.ceil((fim - Date.now()) / 1000);
    if (s <= 0) { sair(MSG_SESSAO); return; }
    $("#sessao-tempo").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  timerSessao = setInterval(tick, 1000);
  tick();
}

/* ---------- Dados ---------- */
async function carregar(silencioso = false) {
  const meu = ++pedido;
  if (!silencioso) $("#status").textContent = "Carregando…";
  const { data, error } = await db.rpc("metricas_resumo", { p_dias: dias });
  if (meu !== pedido) return; // o período mudou enquanto carregava
  if (error) {
    if (/permission denied|JWT/i.test(error.message)) sair(MSG_SESSAO);
    else $("#status").textContent = erroAmigavel(error);
    return;
  }
  render(data);
}

const duracao = (s) => {
  if (!s) return "—";
  const m = Math.floor(s / 60);
  return m ? `${m} min ${String(Math.round(s % 60)).padStart(2, "0")} s` : `${Math.round(s)} s`;
};
const textoPeriodo = () => (dias === 1 ? "ontem" : `os ${dias} dias anteriores`);

function variacao(atual, anterior, menorMelhor = false) {
  if (anterior == null || !anterior) return "";
  const v = Math.round(((atual - anterior) / anterior) * 100);
  if (!v) return `<span class="mt-var">= <small>vs. ${textoPeriodo()}</small></span>`;
  const bom = menorMelhor ? v < 0 : v > 0;
  return `<span class="mt-var ${bom ? "mt-var-bom" : "mt-var-ruim"}">${v > 0 ? "▲" : "▼"} ${Math.abs(v)}% <small>vs. ${textoPeriodo()}</small></span>`;
}

function kpi(rotulo, valor, extra = "", dica = "") {
  return `<div class="mt-kpi"${dica ? ` title="${esc(dica)}"` : ""}><span>${rotulo}</span><strong>${valor}</strong>${extra}</div>`;
}

function render(d) {
  const a = d.atual || {};
  const ant = d.anterior || {};
  $("#conteudo").hidden = false;
  $("#status").textContent = a.visualizacoes ? ""
    : dias === 1 ? "Nenhuma visita registrada hoje ainda." : "Nenhuma visita registrada neste período ainda.";

  $("#agora").innerHTML = `
    <span class="mt-ponto${d.agora ? " mt-ponto-ativo" : ""}" aria-hidden="true"></span>
    <strong>${num(d.agora)}</strong> ${d.agora === 1 ? "pessoa" : "pessoas"} no site agora <small>(últimos 5 minutos)</small>`;

  const totalNR = d.novos + d.recorrentes;
  const taxa = (x) => (x.sessoes ? (100 * x.contatos) / x.sessoes : 0);
  $("#kpis").innerHTML = [
    kpi("Visitantes", num(a.visitantes), variacao(a.visitantes, ant.visitantes), "Pessoas diferentes (cada navegador conta uma vez)"),
    kpi("Visitas", num(a.sessoes), variacao(a.sessoes, ant.sessoes), "Uma visita termina depois de 30 minutos sem atividade"),
    kpi("Foram para o WhatsApp", num(a.contatos), variacao(a.contatos, ant.contatos), "Visitas com clique em algum botão do WhatsApp (não garante que a mensagem foi enviada)"),
    kpi("Taxa de contato", a.sessoes ? `${taxa(a).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—", variacao(taxa(a), taxa(ant)), "Visitas que clicaram no WhatsApp ÷ total de visitas"),
    kpi("Tempo médio", duracao(a.tempo_medio_s), variacao(a.tempo_medio_s, ant.tempo_medio_s), "Com a página aberta e visível"),
    kpi("Rolagem média", a.rolagem_media != null ? `${a.rolagem_media}%` : "—", variacao(a.rolagem_media, ant.rolagem_media), "Até onde as pessoas descem na página"),
    kpi("Novos visitantes", totalNR ? `${pct(d.novos, totalNR)}%` : "—", totalNR ? `<span class="mt-var">${num(d.novos)} ${d.novos === 1 ? "novo" : "novos"} · ${num(d.recorrentes)} ${d.recorrentes === 1 ? "voltou" : "voltaram"}</span>` : ""),
  ].join("");

  const horas = d.por_hora.map((h) => ({ valor: h.visualizacoes, rotulo: `${h.hora}h`, dica: `${h.hora}h às ${h.hora}h59: ${num(h.visualizacoes)} acessos` }));
  if (dias === 1) {
    $("#grafico-titulo").textContent = "Acessos por hora (hoje)";
    $("#grafico-legenda").textContent = "Horário de Brasília";
    colunas($("#grafico"), horas, 3);
  } else {
    $("#grafico-titulo").textContent = "Visitantes por dia";
    $("#grafico-legenda").textContent = "Passe o mouse (ou toque) numa barra para ver os números do dia";
    colunas($("#grafico"), d.por_dia.map((x) => {
      const dt = new Date(`${x.dia}T12:00:00`);
      const curto = `${dt.getDate()}/${MESES[dt.getMonth()]}`;
      return { valor: x.visitantes, rotulo: dias <= 7 ? `${SEMANA[dt.getDay()]} ${dt.getDate()}` : curto,
        dica: `${SEMANA[dt.getDay()]}, ${curto}: ${num(x.visitantes)} visitantes · ${num(x.visualizacoes)} acessos` };
    }), dias <= 7 ? 1 : dias <= 30 ? 5 : 14);
    colunas($("#horas"), horas, 6);
  }
  $("#card-horas").hidden = dias === 1;

  const f = d.funil;
  barras($("#funil"), [
    { nome: "Visitaram o site", valor: f.sessoes },
    { nome: "Viram pelo menos metade da página", valor: f.metade },
    { nome: "Clicaram no WhatsApp", valor: f.whatsapp },
  ].map((x) => ({ ...x, extra: `${pct(x.valor, f.sessoes)}%` })), "visitas", true);

  barras($("#origens"), d.origens.map((o) => ({ nome: o.origem, valor: o.sessoes, dica: `${num(o.sessoes)} visitas · ${num(o.visitantes)} visitantes` })), "visitas");
  const cliques = (nome, x) => ({ nome, valor: x.cliques, dica: `${nome}: ${num(x.cliques)} cliques em ${num(x.sessoes)} visitas` });
  const detalhes = (alvo) => d.detalhes.filter((x) => x.alvo === alvo).map((x) => cliques(x.nome, x));
  barras($("#botoes"), detalhes("whatsapp"), "cliques");
  barras($("#aulas"), detalhes("aula"), "cliques");
  barras($("#duvidas"), detalhes("duvida"), "cliques");
  barras($("#cliques"), d.cliques.map((c) => cliques(CLIQUES[c.alvo] || c.alvo, c)), "cliques");
  barras($("#cidades"), d.cidades.map((c) => ({ nome: `${c.cidade}${c.estado ? ` – ${c.estado}` : ""}${c.pais && c.pais !== "BR" ? ` (${c.pais})` : ""}`, valor: c.visitantes })), "visitantes");
  ["dispositivos", "sistemas", "navegadores"].forEach((k) =>
    barras($(`#${k}`), d[k].map((x) => ({ nome: x.nome, valor: x.visitantes })), "visitantes"));

  $("#card-campanhas").hidden = !d.campanhas.length;
  barras($("#campanhas"), d.campanhas.map((c) => ({ nome: c.fonte ? `${c.campanha} (${c.fonte})` : c.campanha, valor: c.sessoes })), "visitas");
}

const vazioTexto = () => "Sem dados no período.";

/* Barras horizontais: uma linha por item, valor escrito ao lado (o comprimento é só apoio visual). */
function barras(el, itens, unidade, relativoAoPrimeiro = false, semDados = "") {
  if (!itens.length || !itens.some((i) => i.valor)) {
    el.innerHTML = `<p class="mt-vazio">${esc(semDados || vazioTexto())}</p>`;
    return;
  }
  const max = relativoAoPrimeiro ? itens[0].valor || 1 : Math.max(...itens.map((i) => i.valor || 0), 1);
  el.innerHTML = itens.map((i) => `
    <div class="mt-barra" tabindex="0" data-dica="${esc(i.dica || `${num(i.valor)} ${unidade}`)}">
      <span class="mt-barra-nome">${esc(i.nome)}</span>
      <span class="mt-barra-valor">${num(i.valor)}${i.extra ? ` <small>${esc(i.extra)}</small>` : ""}</span>
      <span class="mt-barra-trilho"><span style="width:${Math.max(i.valor ? 2 : 0, (100 * (i.valor || 0)) / max)}%"></span></span>
    </div>`).join("");
}

/* Colunas verticais (série única). Rótulo do eixo a cada `passo` colunas; o número exato fica na dica. */
function colunas(el, itens, passo) {
  const max = Math.max(...itens.map((i) => i.valor), 1);
  const topo = escalaTopo(max);
  el.style.setProperty("--n", itens.length);
  el.innerHTML = `
    <div class="mt-eixo" aria-hidden="true"><span>${num(topo)}</span><span>${num(topo / 2)}</span><span>0</span></div>
    <div class="mt-plot">
      ${itens.map((i, k) => `
        <div class="mt-col" tabindex="0" data-dica="${esc(i.dica)}" aria-label="${esc(i.dica)}">
          <span class="mt-col-barra" style="height:${(100 * i.valor) / topo}%"></span>
          <span class="mt-col-rotulo">${k % passo === 0 || k === itens.length - 1 ? esc(i.rotulo) : ""}</span>
        </div>`).join("")}
    </div>`;
}

// Topo da escala "redondo" (2, 4, 6, 8, 10, 20…, sempre par), para os números do eixo ficarem limpos.
function escalaTopo(max) {
  const p = max < 10 ? 1 : 10 ** Math.floor(Math.log10(max));
  return [2, 4, 6, 8, 10].map((m) => m * p).find((v) => v >= max);
}

/* Dica ao passar o mouse ou focar com o teclado (toque também mostra). */
function ligarTooltip() {
  const tip = $("#tooltip");
  const mostrar = (alvo) => {
    tip.textContent = alvo.dataset.dica;
    tip.hidden = false;
    const r = alvo.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const x = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - 8);
    const y = r.top - t.height - 8 < 8 ? r.bottom + 8 : r.top - t.height - 8;
    tip.style.left = `${x + window.scrollX}px`;
    tip.style.top = `${y + window.scrollY}px`;
  };
  const esconder = () => { tip.hidden = true; };
  document.addEventListener("pointerover", (e) => { const a = e.target.closest("[data-dica]"); a ? mostrar(a) : esconder(); });
  document.addEventListener("focusin", (e) => { const a = e.target.closest("[data-dica]"); if (a) mostrar(a); });
  document.addEventListener("focusout", esconder);
  window.addEventListener("scroll", esconder, { passive: true });
}
