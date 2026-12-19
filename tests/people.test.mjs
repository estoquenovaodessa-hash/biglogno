import { progressBySkill } from "../src/lib/people.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canManage,
  peopleRoster,
  visibleInPeople,
  createEntry,
  entrySchema,
  checkBatch,
  parseImport,
  questionnaire,
  summary,
  trajectory,
  saveSchema,
} from "../src/lib/people.ts";

const id = crypto.randomUUID(),
  staff = [{ id, active: true }];
const meet = {
  ...createEntry("Reunião", id),
  day: "2026-12-18",
  sector: "Estoque",
  draft: false,
};
test("exige sessão gestora e perfil gestor ativo", () => {
  const actor = { active: true, role: "GESTOR" };
  assert.ok(canManage("gestor", actor));
  assert.ok(!canManage("operador", actor));
  assert.ok(!canManage("gestor", { ...actor, active: false }));
  assert.ok(!canManage("gestor", { ...actor, role: "OPERADOR" }));
  assert.ok(!canManage("gestor"));
});
test("importação preserva a pergunta original e respostas em branco sem adivinhar identidades", () => {
  const respostas = questionnaire(true);
  assert.equal(respostas.length, 19);
  const [old] = parseImport({
    reunioes: [
      {
        colaborador: "A",
        setor: "Estoque",
        data: meet.day,
        concluida: true,
        respostas,
      },
    ],
  });
  assert.deepEqual(old.entry.answers, respostas);
  assert.equal(old.entry.employee, "");
  assert.ok(!entrySchema.safeParse(old.entry).success);
  assert.ok(entrySchema.safeParse({ ...old.entry, employee: id }).success);
  assert.throws(() => parseImport({ reunioes: [{ respostas: [] }] }));
});
test("backup v1 mantém a ordem dos cinco blocos de respostas", () => {
  const [row] = parseImport({
    version: 1,
    records: [
      {
        name: "A",
        sector: "Estoque",
        date: meet.day,
        done: false,
        answers: { "4-3": "fim" },
      },
    ],
  });
  assert.equal(row.entry.answers[18].resposta, "fim");
  assert.equal(row.entry.draft, true);
});
test("bloqueia duplicidade por pessoa e dia, inclusive no próprio lote, e perfis inativos", () => {
  assert.ok(checkBatch([meet, meet], staff));
  assert.ok(checkBatch([meet], staff, [meet]));
  assert.ok(checkBatch([meet], [{ id, active: false }]));
  assert.equal(checkBatch([meet], staff), "");
  assert.ok(
    !saveSchema.safeParse({
      version: null,
      manager: id,
      entries: [meet, createEntry("Clima")],
    }).success,
  );
});
test("distingue conversa, acordo, rascunho, prazo vencido e retorno realizado", () => {
  const row = { ...meet, action: "a", support: "b", due: "2027-01-10" };
  const stats = summary(
    [
      meet,
      row,
      { ...row, draft: true },
      { ...row, closed: true },
      { ...row, due: "2027-01-11" },
    ],
    "2027-01-11",
  );
  assert.equal(stats.meetings.length, 4);
  assert.equal(stats.agreed, 3);
  assert.equal(stats.late.length, 1);
  assert.equal(stats.tasks.length, 2);
});
test("plano só fecha com etapas e resultado", () => {
  const p = {
    ...createEntry("PDI", id),
    title: "Teste",
    notes: "Critério",
    day: "2026-12-01",
    due: "2026-12-20",
    closed: true,
    steps: [{ label: "Etapa", done: false }],
  };
  assert.ok(!entrySchema.safeParse(p).success);
  p.steps[0].done = true;
  assert.ok(!entrySchema.safeParse(p).success);
  assert.ok(entrySchema.safeParse({ ...p, result: "Verificado" }).success);
  assert.ok(
    !entrySchema.safeParse({ ...p, closed: false, due: "2026-11-01" }).success,
  );
});
test("avaliação requer evidência e só compara a mesma pessoa e competência", () => {
  const a = {
    ...createEntry("Avaliação", id),
    title: "Teste",
    skill: "Autcom",
    score: 3,
    day: "2026-12-01",
  };
  assert.ok(!entrySchema.safeParse(a).success);
  assert.ok(entrySchema.safeParse({ ...a, notes: "Evidência" }).success);
  assert.deepEqual(
    trajectory(
      [
        a,
        { ...a, employee: "outro" },
        { ...a, skill: "Estoque" },
        { ...a, score: 4, day: "2026-12-02" },
      ],
      id,
      "Autcom",
    ).map((r) => r.score),
    [4, 3],
  );
});
test("diário do líder fica sem vínculo individual e admite somente um registro por data", () => {
  const v = { ...createEntry("Diário", id), notes: "Reflexão de teste" };
  assert.equal(v.employee, "");
  assert.ok(entrySchema.safeParse(v).success);
  assert.ok(checkBatch([v], staff, [{ ...v, id: crypto.randomUUID() }]));
});
test("evolução não mistura pessoas nem conta reavaliação no mesmo dia", () => {
  const a = {
    ...createEntry("Avaliação", id),
    skill: "Autcom",
    score: 2,
    day: "2026-12-01",
  };
  const b = { ...a, score: 4, day: "2026-12-15" };
  assert.deepEqual(progressBySkill([a, b, b, { ...b, employee: "outro" }]), [
    { skill: "Autcom", up: 1, steady: 0, down: 0, total: 1 },
  ]);
});

import { validGrant, passwordIssue } from "../src/lib/people-access.ts";
test("a autorização do People exige perfil, ticket da abertura e prazo válido", () => {
  const ticket = crypto.randomUUID();
  const active = { ticket, manager: id, expires: 123 };
  assert.ok(validGrant(active, id, ticket, 122));
  assert.ok(!validGrant(undefined, id, ticket, 122));
  assert.ok(!validGrant(active, crypto.randomUUID(), ticket, 122));
  assert.ok(!validGrant(active, id, crypto.randomUUID(), 122));
  assert.ok(!validGrant(active, id, ticket, 123));
});
test("os limites da senha valem também para espaços e caracteres multibyte", () => {
  assert.ok(passwordIssue("curta"));
  assert.ok(passwordIssue(" ".repeat(20)));
  assert.ok(passwordIssue("é".repeat(37)));
  assert.ok(passwordIssue("palavra de teste\0mais"));
  assert.equal(passwordIssue("uma frase de teste"), "");
});

test("People separa liderança e vendas da logística sem alterar o cadastro", () => {
  const member = (job, badge) => ({
    id: crypto.randomUUID(),
    name: "Teste",
    job,
    badge,
    active: true,
  });
  const leader = member("Analista de Logística", "GESTOR");
  const team = [
    member("Assistente de Logistica", "AUXILIAR LOG"),
    member("Estoquista"),
    member("Conferente"),
    member("Auxiliar de Expedição"),
    member("Entregador", "ENTREGADOR"),
    member("Entregador"),
  ];
  const outside = [
    leader,
    member("VENDEDOR"),
    member("vendedora interna"),
    member("Comercial", "VENDEDOR"),
    member("Televendas"),
    member("Tele Vendas"),
    member("Gerente de loja", "GESTOR"),
    member("diretor"),
    member("Diretora comercial"),
    member("Gerente", "AUXILIAR LOG"),
  ];
  const source = [...team, ...outside];
  const original = structuredClone(source);
  const roster = peopleRoster(source, leader.id);
  assert.deepEqual(
    roster.map((p) => p.id),
    team.map((p) => p.id),
  );
  assert.deepEqual(source, original);
  for (const p of outside)
    assert.ok(checkBatch([{ ...meet, employee: p.id }], roster));
  assert.equal(
    checkBatch(
      team.map((p) => ({ ...meet, employee: p.id })),
      roster,
    ),
    "",
  );
});
test("os indicadores só recebem reuniões da equipe e preservam o diário e os planos de liderança", () => {
  const entries = [
    meet,
    { ...meet, employee: crypto.randomUUID() },
    createEntry("Diário"),
    createEntry("Liderança"),
    createEntry("Clima"),
  ];
  const members = new Set([id]);
  const visible = entries.filter((e) => visibleInPeople(e, members));
  assert.deepEqual(
    visible.map((e) => e.kind),
    ["Reunião", "Diário", "Liderança", "Clima"],
  );
  assert.equal(summary(visible).covered, 1);
});
