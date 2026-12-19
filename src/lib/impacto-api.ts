import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Registro, Cobertura } from "./impacto-painel";

async function bancoGestor(): Promise<SupabaseClient> {
  const { requireAccess } = await import("./access.server");
  if (await requireAccess() !== "gestor") throw new Error("Acesso exclusivo da gestão.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const atualizarPrecos = createServerFn({method:"POST"})
  .inputValidator(z.object({ csv:z.string().min(1).max(3200000) }))
  .handler(async ({data}) => {
    const db = await bancoGestor();
    const { interpretarPrecos } = await import("./impacto-precos");
    const { precos } = interpretarPrecos(data.csv);
    const {data: total,error} = await db.rpc("impacto_importar",{p_precos:Object.fromEntries(precos)});
    if (error || total!==precos.size) throw new Error("Não foi possível confirmar a importação.");
    return precos.size;
  });

export const carregarImpacto = createServerFn({method:"POST"}).handler(async () => {
  const db = await bancoGestor();
  const {data,error}=await db.rpc("impacto_cobertura");
  if(error || !data) throw new Error("Cobertura indisponível.");
  const registros:Registro[]=[];
  // Ordem de inclusão estável: uma operação atrasada não desloca as anteriores.
  for (let inicio=0;;) {
    const pagina=await db.from("impacto_contagens")
      .select("codigo,descricao,endereco,ocorrido_em,saldo_anterior,saldo_atual,preco,valor_recuperado,valor_eliminado,estimado")
      .neq("codigo","52274") // produto de homologação do Autcom
      .order("registrado_em").order("codigo").order("assinatura").range(inicio,inicio+499);
    if(pagina.error || !pagina.data) throw new Error("Histórico indisponível.");
    registros.push(...pagina.data);
    if(pagina.data.length<500) break;
    inicio+=pagina.data.length;
  }
  return { cobertura:data as Cobertura, registros };
});
