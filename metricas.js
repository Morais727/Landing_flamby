/* =========================================================
   Flamby English Academy — métricas de acesso (anônimas)
   Registra as visitas, o tempo na página, a rolagem e os cliques importantes
   (WhatsApp, aulas, dúvidas, Instagram…). Sem cookies, sem IP, sem nome:
   o visitante é só um código aleatório guardado neste navegador.
   Envia para /api/metrica, que acrescenta a cidade e grava no Supabase.
   Para medir um botão novo: data-metrica="nome" data-metrica-detalhe="qual".
   Painel: /adm/metricas/ (lá também dá para não contar um navegador da equipe).
   ========================================================= */
(() => {
  const SESSAO_MINUTOS = 30;
  const ua = navigator.userAgent || "";
  if (navigator.webdriver || /bot|crawl|spider|slurp|headless|lighthouse/i.test(ua)) return;
  if (["", "localhost", "127.0.0.1"].includes(location.hostname)) return; // teste no computador não conta

  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* navegação privada */ } };
  if (ler("fl_nao_contar") === "1") return;

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

  function enviar(dados) {
    fetch("/api/metrica", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dados), keepalive: true }).catch(() => {});
  }

  /* ---------- Quem é (anônimo) ---------- */
  let visitante = ler("fl_visitante");
  if (!visitante) { visitante = uuid(); gravar("fl_visitante", visitante); }

  // Página normalizada: sem .html, index e parâmetros
  const pagina = location.pathname.replace(/index\.html$/, "").replace(/\.html$/, "").replace(/(.)\/$/, "$1") || "/";

  /* ---------- De onde veio ---------- */
  const params = new URLSearchParams(location.search);
  const utm = { source: params.get("utm_source"), medium: params.get("utm_medium"), campaign: params.get("utm_campaign") };
  let refHost = "";
  try { refHost = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch { /* inválido */ }
  const externo = refHost && refHost !== location.hostname.replace(/^www\./, "");

  const FONTES = [
    [/instagram|^ig$/, "Instagram"], [/facebook|^fb$/, "Facebook"], [/whats|^wa$|^zap/, "WhatsApp"],
    [/google/, "Google"], [/bing/, "Bing"], [/yahoo/, "Yahoo"], [/duckduckgo/, "DuckDuckGo"],
    [/tiktok/, "TikTok"], [/youtube|youtu\.be/, "YouTube"], [/^t\.co$|twitter|^x\.com$/, "X (Twitter)"],
    [/linktr\.ee|linktree/, "Linktree"], [/threads/, "Threads"], [/telegram|^t\.me$/, "Telegram"],
  ];
  const nomeFonte = (s) => {
    const v = String(s).toLowerCase();
    const f = FONTES.find(([re]) => re.test(v));
    return f ? f[1] : v.charAt(0).toUpperCase() + v.slice(1);
  };
  function origemAtual() {
    if (utm.source) return nomeFonte(utm.source);
    if (externo) return nomeFonte(refHost);
    if (/Instagram/.test(ua)) return "Instagram";     // navegador dentro do app do Instagram
    if (/FBAN|FBAV|FB_IAB/.test(ua)) return "Facebook";
    return "Direto";
  }

  /* ---------- Sessão: termina após 30 min sem atividade ---------- */
  let sessao;
  try { sessao = JSON.parse(ler("fl_sessao") || "null"); } catch { sessao = null; }
  const agora = Date.now();
  if (!sessao || agora - sessao.ultimo > SESSAO_MINUTOS * 60000 || utm.source || externo) {
    sessao = { id: uuid(), origem: origemAtual(), referencia: externo ? refHost : null,
      utm_source: utm.source, utm_medium: utm.medium, utm_campaign: utm.campaign };
  }
  const tocar = () => { sessao.ultimo = Date.now(); gravar("fl_sessao", JSON.stringify(sessao)); };
  tocar();

  /* ---------- Aparelho ---------- */
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const dispositivo = /iPad|Tablet/.test(ua) || touchMac || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "Tablet"
    : /Mobi|iPhone|iPod|Android/.test(ua) ? "Celular" : "Computador";
  const navegador = /Instagram/.test(ua) ? "Instagram (app)" : /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook (app)"
    : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera"
    : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Outro";
  const sistema = /iPhone|iPad|iPod/.test(ua) || touchMac ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /CrOS/.test(ua) ? "ChromeOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Outro";

  const base = () => ({ visitante, sessao: sessao.id, pagina });

  /* ---------- Página vista ---------- */
  const idPagina = uuid();
  enviar({ ...base(), id: idPagina, tipo: "pagina", origem: sessao.origem, referencia: sessao.referencia,
    utm_source: sessao.utm_source, utm_medium: sessao.utm_medium, utm_campaign: sessao.utm_campaign,
    dispositivo, navegador, sistema });

  /* ---------- Tempo de leitura e rolagem ---------- */
  let visivelDesde = document.visibilityState === "visible" ? Date.now() : 0;
  let tempoMs = 0;
  let rolagem = 0;
  let enviado = "";
  const medirRolagem = () => {
    const alto = document.documentElement.scrollHeight;
    if (alto > 0) rolagem = Math.max(rolagem, Math.min(100, Math.round(((window.scrollY + window.innerHeight) / alto) * 100)));
  };
  window.addEventListener("scroll", medirRolagem, { passive: true });
  window.addEventListener("load", medirRolagem);

  function enviarTempo() {
    const total = Math.round((tempoMs + (visivelDesde ? Date.now() - visivelDesde : 0)) / 1000);
    const chave = `${total}/${rolagem}`;
    if (total < 1 || chave === enviado || total > 3600) return;
    enviado = chave;
    enviar({ ...base(), id: idPagina, tipo: "tempo", duracao_s: total, rolagem });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (visivelDesde) { tempoMs += Date.now() - visivelDesde; visivelDesde = 0; }
      enviarTempo();
    } else {
      visivelDesde = Date.now();
      tocar();
    }
  });
  window.addEventListener("pagehide", enviarTempo);
  // Enquanto a página está aberta, atualiza a cada minuto (mostra "agora no site" e não perde o tempo se o celular fechar o app).
  setInterval(() => { if (document.visibilityState === "visible") { enviarTempo(); tocar(); } }, 60000);

  /* ---------- Cliques importantes ---------- */
  function clique(alvo, detalhe) {
    tocar();
    enviar({ ...base(), id: uuid(), tipo: "clique", alvo, detalhe: detalhe || null });
  }

  const LINKS = [
    [/wa\.me|whatsapp\.com/, "whatsapp"], [/instagram\.com/, "instagram"], [/facebook\.com|fb\.com/, "facebook"],
    [/google\.[^/]+\/(search|maps)|maps\.app\.goo\.gl/, "avaliacoes_google"],
  ];

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-metrica], a[href]");
    if (!el) return;
    if (el.tagName === "SUMMARY" && el.parentElement.open) return; // fechando a dúvida: não conta
    if (el.dataset.metrica) return clique(el.dataset.metrica, el.dataset.metricaDetalhe);

    const href = el.getAttribute("href") || "";
    if (href.startsWith("#") || href.startsWith("javascript:")) return;
    if (href.startsWith("mailto:")) return clique("email");
    if (href.startsWith("tel:")) return clique("telefone");
    let url;
    try { url = new URL(href, location.href); } catch { return; }
    if (/\.pdf$/i.test(url.pathname)) return clique("download", decodeURIComponent(url.pathname.split("/").pop()));
    if (url.hostname === location.hostname) return; // navegação interna já conta como página vista
    const tipo = LINKS.find(([re]) => re.test(url.href));
    if (tipo) return clique(tipo[1]);
    clique("link_externo", url.hostname.replace(/^www\./, ""));
  }, true);
})();
