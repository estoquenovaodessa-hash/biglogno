import { z } from "zod";

export const kinds = [
  "Reunião",
  "Feedback",
  "Reconhecimento",
  "PDI",
  "Avaliação",
  "Treinamento",
  "Liderança",
  "Diário",
  "Clima",
] as const;
export type Kind = (typeof kinds)[number];
export const areas = [
  "Recebimento",
  "Conferência",
  "Expedição",
  "Estoque",
  "Outro",
] as const;
export const skills = [
  ...areas.slice(0, 4),
  "Autcom",
  "Comunicação",
  "Organização",
  "Autonomia",
  "Colaboração",
  "Resolução de problemas",
];
export const habits = [
  "Deixei claras as prioridades e o resultado esperado.",
  "Perguntei o que a pessoa já tentou antes de assumir a tarefa.",
  "Reservei tempo para ouvir dúvidas.",
  "Dei uma orientação em particular ou reconheci uma contribuição.",
  "Retomei os acordos que estavam sob minha responsabilidade.",
];
export const levels = [
  "Precisa de orientação constante",
  "Em desenvolvimento",
  "Atende às expectativas",
  "Supera as expectativas",
  "Ensina os colegas",
];
export const questions = [
  [
    "Uma conversa sobre você",
    "Como você tem se sentido no trabalho ultimamente?",
    "Como você descreveria seu ano de trabalho em uma palavra?",
    "O que você gostaria que eu entendesse melhor sobre seu dia a dia?",
  ],
  [
    "Olhando para 2026",
    "De que momento ou conquista você mais se orgulha?",
    "Qual foi seu maior desafio e como lidou com ele?",
    "O que você aprendeu sobre si mesmo neste ano?",
    "Se pudesse voltar ao início do ano, o que faria diferente?",
  ],
  [
    "Nossa equipe, nossa liderança",
    "Em quais momentos você se sentiu apoiado pela equipe?",
    "O que dificulta seu trabalho no dia a dia?",
    "Você se sente à vontade para pedir ajuda ou apresentar ideias?",
    "O que eu poderia fazer diferente como seu líder?",
  ],
  [
    "2027 • Um novo ciclo",
    "O que você gostaria de aprender ou aperfeiçoar?",
    "Como você se sente diante de mudanças na forma de trabalhar?",
    "Que apoio ajudaria você a assumir novas responsabilidades?",
    "Como podemos construir uma equipe ainda melhor?",
  ],
  [
    "Da reflexão à ação",
    "Qual será sua principal prioridade de desenvolvimento?",
    "Qual primeiro passo você pode dar?",
    "Que compromisso você espera de mim como líder?",
    "Quando podemos conversar novamente sobre sua evolução?",
  ],
];
export function questionnaire(legacy = false) {
  return questions.flatMap(([tema, ...list], i) =>
    list.map((q, j) => ({
      tema,
      pergunta:
        legacy && i === 0 && j === 0
          ? "Como você chega a esta conversa?"
          : legacy && i === 0 && j === 2
            ? "O que gostaria que eu compreendesse melhor sobre sua experiência?"
            : q,
      resposta: "",
    })),
  );
}
export function today() {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
}
export const displayDate = (v: string) =>
  v ? v.split("-").reverse().join("/") : "Sem data";
const date = z.string().date();
const note = z.string().max(4000);
const answer = z
  .object({
    tema: z.string().min(1).max(120),
    pergunta: z.string().min(1).max(320),
    resposta: note,
  })
  .strict();
const base = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(kinds),
    employee: z.union([z.string().uuid(), z.literal("")]),
    day: date,
    title: z.string().trim().min(1, "Informe o assunto.").max(160),
    sector: z.enum(areas).or(z.literal("")),
    due: date.or(z.literal("")),
    closed: z.boolean(),
    draft: z.boolean(),
    notes: note,
    action: note,
    support: note,
    answers: z.array(answer).max(19),
    score: z.number().int().min(0).max(5),
    skill: z.string().max(100),
    steps: z
      .array(
        z.object({
          label: z
            .string()
            .trim()
            .min(1, "Preencha ou remova a etapa vazia.")
            .max(250),
          done: z.boolean(),
        }),
      )
      .max(30),
    result: note,
  })
  .strict();
export const isTeam = (k: Kind) =>
  k === "Clima" || k === "Liderança" || k === "Diário";
export const isPlan = (k: Kind) => k === "Liderança" || k === "PDI";
export const entrySchema = base.superRefine((v, c) => {
  function fail(message: string) {
    c.addIssue({ code: "custom", message });
  }
  if (isTeam(v.kind) ? v.employee !== "" : !v.employee)
    fail("Confira o vínculo com o colaborador.");
  if (v.due && v.due < v.day)
    fail("O retorno deve ser na data do registro ou depois.");
  if (
    v.kind === "Diário" &&
    (!v.notes.trim() ||
      v.steps.length !== habits.length ||
      v.steps.some((s, i) => s.label !== habits[i]))
  )
    fail("Registre uma reflexão sobre o dia.");
  if (v.kind === "Reunião") {
    if (v.answers.length !== 19 || !v.sector)
      fail("Confira o setor e o roteiro de 19 perguntas.");
  } else if (v.answers.length || v.draft) fail("Roteiro exclusivo de reunião.");
  if (
    v.kind === "Avaliação" &&
    (!v.score || !skills.includes(v.skill) || !v.notes.trim())
  )
    fail(
      "Escolha a competência e o nível e descreva uma evidência observável.",
    );
  if (isPlan(v.kind) && (!v.steps.length || !v.due || !v.notes.trim()))
    fail("Defina um indicador de sucesso, ao menos uma etapa e um prazo.");
  if (
    isPlan(v.kind) &&
    v.closed &&
    (!v.result.trim() || v.steps.some((s) => !s.done))
  )
    fail("Para encerrar, conclua as etapas e registre o resultado.");
  if (v.kind === "Feedback" && (!v.notes.trim() || !v.action.trim()))
    fail("Registre o comportamento observado e o acordo.");
  if (v.kind !== "Avaliação" && (v.score || v.skill))
    fail("Notas são exclusivas de avaliações.");
  if (v.kind === "Clima" && !v.notes.trim())
    fail("Registre uma síntese coletiva.");
});
export type Entry = z.infer<typeof base>;
export type Person = { id: string; name: string; job: string; active: boolean };
// Vinculação ao People é independente da permissão para acessar a BigLogNo.
// Cadastros antigos podem não ter emblema. Não use o emblema visual padrão.
export function peopleRoster(
  employees: (Person & { badge?: string })[],
  managerId: string,
): Person[] {
  const excluded =
    /\b(?:vendedor(?:a|es|as)?|tele\s*vendas?|vendas|gerentes?|diretor(?:a|es|as)?|diretoria)\b/;
  return employees
    .filter((p) => {
      if (p.id === managerId || p.badge === "VENDEDOR") return false;
      const title = p.job.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      return !excluded.test(title);
    })
    .map(({ id, name, job, active }) => ({ id, name, job, active }));
}

export function visibleInPeople(entry: Entry, members: ReadonlySet<string>) {
  return isTeam(entry.kind) || members.has(entry.employee);
}

export type Saved = { entry: Entry; version: string };
export function createEntry(kind: Kind, employee = ""): Entry {
  return {
    id: crypto.randomUUID(),
    kind,
    employee: isTeam(kind) ? "" : employee,
    day: today(),
    title:
      kind === "Diário"
        ? "Diário de liderança"
        : kind === "Reunião"
          ? "Conversa individual"
          : "",
    sector: "",
    due: "",
    closed: false,
    draft: kind === "Reunião",
    notes: "",
    action: "",
    support: "",
    answers: kind === "Reunião" ? questionnaire() : [],
    score: 0,
    skill: "",
    steps:
      kind === "Diário"
        ? habits.map((label) => ({ label, done: false }))
        : isPlan(kind)
          ? [{ label: "", done: false }]
          : [],
    result: "",
  };
}
export function recordId(e: Entry) {
  return e.kind === "Diário"
    ? "diario:" + e.day
    : e.kind === "Reunião"
      ? e.employee + ":" + e.day
      : e.id;
}
export function summary(rows: Entry[], day = today()) {
  const meetings = rows.filter((e) => e.kind === "Reunião" && !e.draft);
  const plans = rows.filter((e) => e.kind === "PDI");
  const tasks = rows
    .filter((e) => !e.closed && !e.draft && e.due)
    .sort((a, b) => a.due.localeCompare(b.due));
  return {
    meetings,
    plans,
    tasks,
    late: tasks.filter((e) => e.due < day),
    covered: new Set(meetings.map((e) => e.employee)).size,
    agreed: meetings.filter((e) => e.action.trim() && e.support.trim() && e.due)
      .length,
    active: plans.filter((e) => !e.closed).length,
  };
}
export function trajectory(rows: Entry[], id: string, skill: string) {
  return rows
    .filter(
      (e) => e.employee === id && e.kind === "Avaliação" && e.skill === skill,
    )
    .sort((a, b) => b.day.localeCompare(a.day));
}
export const saveSchema = z
  .object({
    manager: z.string().uuid(),
    version: z.string().datetime({ offset: true }).nullable(),
    entries: z.array(entrySchema).min(1).max(50),
  })
  .strict()
  .refine(
    (v) =>
      v.entries.length === 1 ||
      (!v.version && v.entries.every((e) => e.kind === "Reunião")),
  );
export function canManage(
  role: string,
  actor?: { active: boolean; role: string },
) {
  return role === "gestor" && !!actor?.active && actor.role === "GESTOR";
}
export function checkBatch(
  rows: Entry[],
  staff: Person[],
  existing: Entry[] = [],
) {
  const ids = new Set(existing.map(recordId));
  for (const e of rows) {
    if (!isTeam(e.kind) && !staff.some((p) => p.id === e.employee && p.active))
      return "Selecione um funcionário ativo para cada registro.";
    if (e.kind === "Diário" && ids.has(recordId(e)))
      return "Já há uma reflexão para esta data. Abra o diário salvo.";
    if (ids.has(recordId(e)))
      return "Já existe uma reunião dessa pessoa nesta data. Confira o histórico e os vínculos.";
    ids.add(recordId(e));
  }
  return "";
}
const legacy = z.object({
  colaborador: z.string().trim().min(1).max(120),
  setor: z.enum(areas),
  data: date,
  concluida: z.boolean(),
  respostas: z.array(answer).length(19),
  compromisso_colaborador: note.optional(),
  compromisso_lider: note.optional(),
  acompanhamento: date.or(z.literal("")).optional(),
  observacoes: note.optional(),
});
const backup = z.object({
  name: legacy.shape.colaborador,
  sector: z.enum(areas),
  date,
  done: z.boolean(),
  answers: z.record(z.string(), note),
  employee: note.optional(),
  leader: note.optional(),
  follow: legacy.shape.acompanhamento,
  notes: note.optional(),
});
export function parseImport(input: unknown) {
  const raw = z
    .union([
      z.object({ reunioes: z.array(legacy).min(1).max(50) }),
      z.object({
        version: z.literal(1),
        records: z.array(backup).min(1).max(50),
      }),
    ])
    .parse(input);
  const list =
    "reunioes" in raw
      ? raw.reunioes
      : raw.records.map((r) => {
          const roteiro = questionnaire(true);
          let n = 0;
          for (const [i, section] of questions.entries())
            for (let j = 0; j < section.length - 1; j++)
              roteiro[n++].resposta = r.answers[i + "-" + j] ?? "";
          return {
            colaborador: r.name,
            setor: r.sector,
            data: r.date,
            concluida: r.done,
            respostas: roteiro,
            compromisso_colaborador: r.employee,
            compromisso_lider: r.leader,
            acompanhamento: r.follow,
            observacoes: r.notes,
          };
        });
  return list.map((r) => ({
    label: r.colaborador,
    entry: {
      ...createEntry("Reunião"),
      sector: r.setor,
      day: r.data,
      draft: !r.concluida,
      answers: r.respostas,
      action: r.compromisso_colaborador ?? "",
      support: r.compromisso_lider ?? "",
      due: r.acompanhamento ?? "",
      notes: r.observacoes ?? "",
    },
  }));
}

// Compare each person only with their own prior observation in the same skill.
export function progressBySkill(entries: Entry[]) {
  const pairs = new Map<string, Entry[]>();
  for (const e of entries) {
    if (e.kind !== "Avaliação") continue;
    const key = e.employee + ":" + e.skill;
    const pair = pairs.get(key) ?? [];
    pair.push(e);
    pairs.set(key, pair);
  }
  return skills
    .map((skill) => {
      let up = 0,
        steady = 0,
        down = 0;
      for (const pair of pairs.values()) {
        if (pair[0].skill !== skill) continue;
        pair.sort((a, b) => b.day.localeCompare(a.day));
        const now = pair[0],
          before = pair.find((r) => r.day < now.day);
        if (!before) continue;
        if (now.score > before.score) up++;
        else if (now.score === before.score) steady++;
        else down++;
      }
      return { skill, up, steady, down, total: up + steady + down };
    })
    .filter((r) => r.total > 0);
}
