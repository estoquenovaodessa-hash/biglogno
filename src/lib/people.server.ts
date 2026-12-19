import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lifetime, passwordIssue, validGrant } from "./people-access";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAccess, accessSession } from "./access.server";
import { employeeListSchema } from "./employees";
import {
  canManage,
  checkBatch,
  peopleRoster,
  visibleInPeople,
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
  const profile = parsed.data?.find((p) => p.id === id);
  if (error || !parsed.success || !profile || !canManage(role, profile))
    throw new Error("Perfil de gestão indisponível.");
  const staff = peopleRoster(parsed.data, id);
  return {
    staff,
    manager: id,
    managerName: profile.name,
    prefix: "people:v1:" + id + ":",
  };
}
export async function readPeople(ticket: string) {
  const { staff, manager, managerName, prefix } =
    await protectedContext(ticket);
  const members = new Set(staff.map((p) => p.id));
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
      if (!visibleInPeople(parsed.data, members)) continue;
      records.push({ entry: parsed.data, version: row.updated_at });
    }
    after = data[data.length - 1].key;
  }
  return { staff, manager, managerName, records };
}
export async function savePeople(
  input: z.infer<typeof saveSchema>,
  ticket: string,
) {
  const { staff, manager, prefix } = await protectedContext(ticket);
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

// Access requires both the current HttpOnly session and a per-opening ticket.
// The ticket lives only in the mounted panel, never in URLs or local storage.
const db = supabaseAdmin as unknown as SupabaseClient;
async function gate(manager: string) {
  const { data, error } = await db
    .from("people_access")
    .select("owner_id,activated_at")
    .eq("singleton", true)
    .single();
  if (error || !data) throw new Error("Proteção do People indisponível.");
  if (data.activated_at) return "password" as const;
  return data.owner_id === manager ? ("create" as const) : ("wait" as const);
}
export async function gateState() {
  const { manager } = await context();
  return { manager, mode: await gate(manager) };
}
export async function authorizePeople({
  manager,
  password,
  activation,
}: {
  manager: string;
  password: string;
  activation: string | null;
}) {
  const actor = await context();
  if (actor.manager !== manager) throw new Error("Perfil alterado.");
  const mode = await gate(manager);
  if (mode === "wait" || (mode === "create") !== (activation !== null))
    return { error: "O acesso mudou. Atualize a tela." } as const;
  const issue = passwordIssue(password);
  if (issue) return { error: issue } as const;
  if (
    mode === "create" &&
    [
      process.env.GESTOR_PASSWORD,
      process.env.OPERADOR_PASSWORD,
      activation,
    ].includes(password)
  )
    return { error: "Escolha uma senha exclusiva para o People." } as const;
  const { data, error } = await db.rpc("verify_people_access", {
    actor: manager,
    candidate: password,
    setup_digest:
      activation === null
        ? null
        : createHash("sha256").update(activation).digest("hex"),
  });
  if (error) throw new Error("Não foi possível validar o acesso.");
  if (data !== "ok") {
    const message =
      data === "limited"
        ? "Limite de tentativas atingido. Aguarde 15 minutos."
        : data === "invalid"
          ? activation === null
            ? "Senha incorreta."
            : "Código de ativação inválido."
          : "Atualize a tela e verifique o perfil selecionado.";
    return { error: message } as const;
  }
  const grant = {
    manager,
    ticket: randomUUID(),
    expires: Date.now() + lifetime,
  };
  const session = await accessSession();
  await session.update({ people: grant });
  return { ticket: grant.ticket } as const;
}
export async function revoke(ticket: string) {
  const session = await accessSession();
  if (session.data.people?.ticket === ticket)
    await session.update({ people: undefined });
}
async function protectedContext(ticket: string) {
  const actor = await context();
  const session = await accessSession();
  if (!validGrant(session.data.people, actor.manager, ticket, Date.now()))
    throw new Error("Desbloqueie o People novamente.");
  return actor;
}
