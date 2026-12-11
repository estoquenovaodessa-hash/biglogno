import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/autcom-contagens")({
  server: { handlers: {
    PUT: async ({ request }) => {
      const { receberAjuste } = await import("@/lib/receber-ajuste.server");
      return receberAjuste(request, process.env.AUTCOM_CONTAGENS_TOKEN);
    },
    POST: async ({ request }) => {
      const { responderConsulta } = await import("@/lib/consulta-zona-segura.server");
      return responderConsulta(request, process.env.AUTCOM_CONTAGENS_TOKEN, async chave => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("app_state")
          .select("value").eq("key", chave).maybeSingle();
        if (error) throw error;
        return data?.value ?? null;
      });
    },
  } },
});
