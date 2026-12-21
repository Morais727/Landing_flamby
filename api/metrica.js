// Registra uma visita ou clique do site (usado por metricas.js).
// POST { id, tipo: "pagina" | "clique" | "tempo", visitante, sessao, pagina, ... }
// Acrescenta a cidade/estado/país aproximados que a Vercel informa nos cabeçalhos (sem guardar o IP)
// e grava pela função metrica_registrar do Supabase (supabase/setup.sql), que valida tudo.
// Variáveis de ambiente: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (secreta, nunca no código).

const ROBO = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp\/|vercel/i;
const cabecalho = (req, nome) => {
  const v = req.headers[nome];
  try { return v ? decodeURIComponent(String(v)) : undefined; } catch { return String(v); }
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (ROBO.test(String(req.headers["user-agent"] || ""))) return res.status(204).end();

  let corpo;
  try { corpo = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { corpo = null; } // JSON inválido
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return res.status(400).end();

  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const chave = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !chave) {
    console.warn("[metrica] SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurada: nada foi registrado");
    return res.status(204).end(); // não atrapalha o site
  }

  const p = { ...corpo };
  delete p.cidade; delete p.estado; delete p.pais; // a localização só vem da Vercel
  if (p.tipo !== "tempo") {
    p.cidade = cabecalho(req, "x-vercel-ip-city");
    p.estado = cabecalho(req, "x-vercel-ip-country-region");
    p.pais = cabecalho(req, "x-vercel-ip-country");
  }

  try {
    const r = await fetch(`${url}/rest/v1/rpc/metrica_registrar`, {
      method: "POST",
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (!r.ok) console.error("[metrica]", r.status, await r.text().catch(() => ""));
  } catch (e) {
    console.error("[metrica]", e);
  }
  res.status(204).end();
}
