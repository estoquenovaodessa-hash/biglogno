import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const gerarAcessoAutcom = createServerFn({method:"POST"})
  .inputValidator(z.object({id:z.string().uuid()}))
  .handler(async ({data})=>{
    const { requireAccess } = await import("./access.server");
    if (await requireAccess() !== "gestor") throw new Error("Somente gestores.");
    const { emitirAcesso } = await import("./autcom-app.server");
    return {codigo:await emitirAcesso(data.id)};
  });

export const historicoAutcomGestor = createServerFn({method:"GET"}).handler(async ()=>{
  const { requireAccess } = await import("./access.server");
  if(await requireAccess() !== "gestor") throw new Error("Somente gestores.");
  const { listarHistorico } = await import("./autcom-app.server");
  return listarHistorico();
});
