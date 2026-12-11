type Registro = Record<string, unknown>;
type LerEstado = (chave: "zona-segura" | "conferencia") => Promise<unknown>;
type Contagem = { contado: boolean; data: string | null };

function objeto(value: unknown): value is Registro {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function diaDoRegistro(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const iso = value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(iso + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

const diaSP = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});

function diaDoInstante(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const instante = new Date(value);
  return Number.isFinite(instante.getTime()) ? diaSP.format(instante) : null;
}

const chave = (codigo: string) => codigo.replace(/^0+(?=\d)/, "");

export async function consultarContagens(codigos: string[], ler: LerEstado) {
  const zona = await ler("zona-segura");
  const datas = new Map<string, Contagem>(codigos.map(c => [chave(c), { contado: false, data: null }]));
  let conferencias: unknown;
  if (!Array.isArray(zona) && !(objeto(zona) && zona.__monitorAbcCleared === true) && zona !== null)
    throw new Error("Zona Segura inválida");

  for (const row of Array.isArray(zona) ? zona : []) {
    if (!objeto(row) || typeof row.codigo !== "string") continue;
    const id = chave(row.codigo.trim());
    const anterior = datas.get(id);
    if (!anterior) continue;
    let data = diaDoRegistro(row.dataCorrecao);
    if (row.acaoRealizada === "Ajuste informado pelo robô" ||
        row.acaoRealizada === "Conferido pelo robô (sem ajuste)") {
      // O relatório tem data própria. O dia de ENTRADA vem da importação.
      const robo = row.ajusteEstoqueRobo;
      data = objeto(robo) ? diaDoInstante(robo.registradoNaZonaEm) : null;
      if (!data) {
        // Importações antigas gravavam o instante na conferência associada.
        if (conferencias === undefined) conferencias = await ler("conferencia");
        const conf = objeto(conferencias) ? conferencias[row.codigo] : null;
        if (objeto(conf) && typeof row.observacao === "string" && row.observacao.startsWith("Robô ajuste_estoque ·") &&
            conf.observacao === row.observacao && conf.motivo === row.status)
          data = diaDoInstante(conf.atualizadoEm);
      }
    }
    // Pode haver códigos legados equivalentes com preenchimentos diferentes.
    const ultima = data && anterior.data ? (data > anterior.data ? data : anterior.data) : data ?? anterior.data;
    datas.set(id, { contado: true, data: ultima });
  }
  return Object.fromEntries(codigos.map(c => [c, datas.get(chave(c))!]));
}

function resposta(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function autenticarBot(request: Request, token: string | undefined) {
  if (!token || !/^[a-f0-9]{64}$/i.test(token))
    return resposta({ erro: "Integração indisponível" }, 503);
  const recebido = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!recebido) return resposta({ erro: "Não autorizado" }, 401);
  let diferenca = 0;
  for (let i = 0; i < token.length; i++) diferenca |= token.charCodeAt(i) ^ recebido.charCodeAt(i);
  if (diferenca) return resposta({ erro: "Não autorizado" }, 401);

  return null;
}

export async function responderConsulta(request: Request, token: string | undefined, ler: LerEstado) {
  const erro = autenticarBot(request, token);
  if (erro) return erro;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return resposta({ erro: "Formato inválido" }, 415);
  if (Number(request.headers.get("content-length")) > 2048)
    return resposta({ erro: "Pedido grande demais" }, 413);
  let pedido: unknown;
  try {
    const texto = await request.text();
    if (texto.length > 2048) return resposta({ erro: "Pedido grande demais" }, 413);
    pedido = JSON.parse(texto);
  } catch { return resposta({ erro: "JSON inválido" }, 400); }
  if (!objeto(pedido) || pedido.empresa !== "002" || !Array.isArray(pedido.codigos) ||
      !pedido.codigos.length || pedido.codigos.length > 30 ||
      !pedido.codigos.every(c => typeof c === "string" && /^\d{1,12}$/.test(c)))
    return resposta({ erro: "Empresa ou códigos inválidos" }, 400);
  try {
    return resposta({ empresa: "002", contagens: await consultarContagens(pedido.codigos, ler) });
  } catch { return resposta({ erro: "Histórico indisponível" }, 503); }
}
