import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAccess, accessSession } from "./access.server";
import { employeeListSchema } from "./employees";
import {
  canManage,
  checkBatch,
  recordId,
  entrySchema,
  type saveSchema,
  type Saved,
} from "./people";
import type { z } from "zod";

async function context() {
  const role = await requireAccess();
  const id = (await accessSession()).data.employeeId;
  if (role !== "gestor" || !id) throw new Error("Acesso exclusivo da gestão.");
  const { data, error } = await supabaseAdmin
    .from("app_state")
    .select("value")
    .eq("key", "employees")
    .single();
  const parsed = employeeListSchema.safeParse(data?.value);
  if (
    error ||
    !parsed.success ||
    !canManage(
      role,
      parsed.data.find((p) => p.id === id),
    )
  )
    throw new Error("Perfil de gestão indisponível.");
  const staff = parsed.data.map(({ id, name, job, active }) => ({
    id,
    name,
    job,
    active,
  }));
  return { staff, manager: id, prefix: "people:v1:" + id + ":" };
}
export async function readPeople() {
  const { staff, manager, prefix } = await context();
  const records: Saved[] = [];
  // Keyset pagination also works with server-side row limits below the requested page size.
  let after = prefix;
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("app_state")
      .select("key,value,updated_at")
      .like("key", prefix + "%")
      .gt("key", after)
      .order("key")
      .limit(100);
    if (error || !data) throw new Error("Falha ao consultar o histórico.");
    if (!data.length) break;
    for (const row of data) {
      const parsed = entrySchema.safeParse(row.value);
      if (!parsed.success || prefix + recordId(parsed.data) !== row.key)
        throw new Error("Registro inconsistente no histórico.");
      records.push({ entry: parsed.data, version: row.updated_at });
    }
    after = data[data.length - 1].key;
  }
  return { staff, manager, records };
}
export async function savePeople(input: z.infer<typeof saveSchema>) {
  const { staff, manager, prefix } = await context();
  if (input.manager !== manager)
    throw new Error("Perfil alterado. Reabra o módulo.");
  const issue = checkBatch(input.entries, staff);
  if (issue) throw new Error(issue);
  const table = supabaseAdmin.from("app_state");
  const rows = input.entries.map((value) => ({
    key: prefix + recordId(value),
    value,
    updated_at: new Date().toISOString(),
  }));
  // An import is one insert. A conflicting meeting rejects the entire batch.
  const request = input.version
    ? table
        .update(rows[0])
        .eq("key", rows[0].key)
        .eq("updated_at", input.version)
        .eq("value->>id", rows[0].value.id)
        .eq("value->>employee", rows[0].value.employee)
        .eq("value->>kind", rows[0].value.kind)
    : table.insert(rows);
  const { data, error } = await request.select("key,updated_at");
  if (error || data?.length !== rows.length)
    throw new Error(
      "Não foi possível salvar. Confira se o histórico mudou em outra aba.",
    );
  return rows.map((r) => ({
    entry: r.value,
    version: data.find((d) => d.key === r.key)!.updated_at,
  }));
}
