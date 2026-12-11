import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { autenticarBot } from "./consulta-zona-segura.server";
import { aplicarAjusteEstoqueJson, parseAjusteEstoqueJson } from "./zona-segura-robo-json";

const eventoSchema = z.object({
  id_operacao: z.string().uuid(), id_registro: z.string().max(64),
  codigo: z.string().regex(/^\d{1,12}$/), empresa: z.literal("002"), comando: z.literal("a"),
  registrado_em_utc: z.string().datetime({ offset: true }), data: z.string().date(),
  saldo_anterior: z.string().max(48), saldo_solicitado: z.string().max(48), saldo_atual: z.string().max(48),
  status: z.enum(["correto", "divergente"]), ajuste_realizado: z.boolean(),
  confirmacao_erp: z.enum(["gravacao_confirmada", "sem_movimentacao"]),
}).passthrough();

export async function receberAjuste(request: Request, token: string | undefined) {
  const erro = autenticarBot(request, token);
  if (erro) return erro;
  const invalido = () => Response.json({ erro: "Evento de ajuste inválido" }, { status: 422 });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  if (Number(request.headers.get("content-length")) > 4096) return new Response(null, { status: 413 });
  let evento, relatorio;
  try {
    const texto = await request.text();
    if (texto.length > 4096) return new Response(null, { status: 413 });
    evento = eventoSchema.parse(JSON.parse(texto));
    if (evento.id_registro !== evento.id_operacao + ":" + (evento.codigo.replace(/^0+/, "") || "0")) return invalido();
    relatorio = parseAjusteEstoqueJson(JSON.stringify({ versao: 1, rotina: "ajuste_estoque",
      data: evento.data, total_registros: 1, registros: [evento] }));
    const r = relatorio.registros[0];
    const mudou = r.saldoAnterior !== r.saldoSolicitado;
    if (r.saldoAtual !== r.saldoSolicitado || mudou !== r.ajusteRealizado ||
        mudou !== (r.status === "divergente") || mudou !== (evento.confirmacao_erp === "gravacao_confirmada"))
      return invalido();
  } catch { return invalido(); }

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: SupabaseClient = supabaseAdmin;
    const codigo = relatorio.registros[0].codigo;
    const { data: ctx, error } = await db.rpc("autcom_contexto", { p_codigo: codigo });
    if (error || !ctx) throw new Error("contexto");
    const agora = new Date();
    const eventoUTC = new Date(evento.registrado_em_utc).toISOString();
    const resultado = aplicarAjusteEstoqueJson(relatorio, ctx.zona ? [ctx.zona] : [], {},
      { registros: ctx.endereco ? { [codigo]: ctx.endereco } : {}, atualizadoEm: "" }, [],
      { iso: agora.toISOString(), hora: agora.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" }) },
      { id: evento.id_registro, instante: eventoUTC });
    const { data, error: falha } = await db.rpc("autcom_gravar", {
      p_evento: evento, p_codigo: codigo, p_anterior: ctx.zona,
      p_zona: resultado.ignorados ? null : resultado.zonaSegura[0],
      p_conf: resultado.conferencia[codigo] ?? null,
    });
    if (falha || data !== "recebido") throw new Error("gravação");
    return Response.json({ recebido: evento.id_registro });
  } catch { return Response.json({ erro: "Gravação indisponível" }, { status: 503 }); }
}
