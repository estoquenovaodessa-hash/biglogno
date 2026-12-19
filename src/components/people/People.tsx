import { PeopleGate } from "./PeopleGate";
import { lifetime } from "@/lib/people-access";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  CalendarCheck,
  ChevronRight,
  Compass,
  FileDown,
  GraduationCap,
  Import,
  LayoutDashboard,
  LockKeyhole,
  MessagesSquare,
  Plus,
  RefreshCw,
  Target,
  UsersRound,
  ChartNoAxesCombined,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { loadPeople, writePeople, lockPeople } from "@/lib/people.functions";
import {
  checkBatch,
  createEntry,
  displayDate,
  entrySchema,
  isPlan,
  isTeam,
  kinds,
  levels,
  recordId,
  skills,
  habits,
  summary,
  today,
  trajectory,
  progressBySkill,
  type Entry,
  type Kind,
  type Person,
  type Saved,
} from "@/lib/people";
import { Editor, ImportForm, selectStyle } from "./Editor";

const sections = [
  ["Visão geral", LayoutDashboard],
  ["Equipe", UsersRound],
  ["Conversas", MessagesSquare],
  ["PDIs", Target],
  ["Competências", GraduationCap],
  ["Minha liderança", Compass],
  ["Clima", ChartNoAxesCombined],
] as const;
type Section = (typeof sections)[number][0];
const panel = "min-w-0 rounded-xl border bg-card p-4 shadow-sm sm:p-5";
const muted = "text-sm text-muted-foreground";
const group: Record<Section, Kind[]> = {
  "Visão geral": [...kinds],
  Equipe: [...kinds].filter((k) => !isTeam(k)),
  Conversas: ["Reunião", "Feedback", "Reconhecimento"],
  PDIs: ["PDI"],
  Competências: ["Avaliação", "Treinamento"],
  "Minha liderança": ["Liderança", "Diário"],
  Clima: ["Clima"],
};
export default function People({ manager }: { manager: string }) {
  const [ticket, setTicket] = useState("");
  const lock = useServerFn(lockPeople);
  const close = () => {
    setTicket("");
    if (ticket) void lock({ data: { ticket } }).catch(() => {});
  };
  useEffect(() => {
    if (!ticket) return;
    const clear = () => setTicket("");
    const timer = setTimeout(clear, lifetime - 1000);
    window.addEventListener("pagehide", clear);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", clear);
    };
  }, [ticket]);
  if (!ticket) return <PeopleGate manager={manager} onOpen={setTicket} />;
  return <Unlocked manager={manager} ticket={ticket} close={close} />;
}
function Unlocked({
  manager,
  ticket,
  close,
}: {
  manager: string;
  ticket: string;
  close: () => void;
}) {
  const load = useServerFn(loadPeople);
  const query = useQuery({
    queryKey: ["people", manager],
    queryFn: async () => {
      const result = await load({ data: { ticket } });
      if (result.manager !== manager) throw Error();
      return result;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (query.isError)
    return (
      <div className={panel} role="alert">
        Não foi possível carregar o histórico. Verifique o perfil e a conexão.{" "}
        <Button variant="outline" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
        <Button variant="outline" onClick={close}>
          Voltar ao acesso
        </Button>
      </div>
    );
  if (!query.data)
    return <p role="status">Carregando o histórico de desenvolvimento…</p>;
  return (
    <Workspace
      ticket={ticket}
      close={close}
      key={query.dataUpdatedAt}
      manager={manager}
      managerName={query.data.managerName}
      staff={query.data.staff}
      initial={query.data.records}
      reload={() => void query.refetch()}
    />
  );
}
function Workspace({
  ticket,
  close,
  manager,
  managerName,
  staff,
  initial,
  reload,
}: {
  manager: string;
  managerName: string;
  staff: Person[];
  initial: Saved[];
  ticket: string;
  close: () => void;
  reload: () => void;
}) {
  const write = useServerFn(writePeople);
  const [records, setRecords] = useState(initial);
  const [section, setSection] = useState<Section>("Visão geral");
  const [id, setId] = useState("");
  const [month, setMonth] = useState("");
  const [modal, setModal] = useState<"import" | "choose" | Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const day = today();
  const all = records
    .slice()
    .sort((a, b) => b.version.localeCompare(a.version))
    .map((r) => r.entry)
    .sort((a, b) => b.day.localeCompare(a.day));
  const people = staff
    .filter((p) => p.active || all.some((e) => e.employee === p.id))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const person = (key: string) => people.find((p) => p.id === key);
  const name = (e: Entry) =>
    e.kind === "Clima"
      ? "Equipe"
      : e.kind === "Liderança" || e.kind === "Diário"
        ? "Minha liderança"
        : (person(e.employee)?.name ?? "Cadastro removido");
  const scope = all.filter(
    (e) => (!id || e.employee === id) && e.day.startsWith(month),
  );
  const visible = scope.filter((e) => group[section].includes(e.kind));
  const stats = summary(scope, day);
  const progress = progressBySkill(scope);
  const current =
    typeof modal === "object" && modal
      ? records.find(
          (r) =>
            recordId(r.entry) === recordId(modal) && r.entry.id === modal.id,
        )
      : undefined;
  const open = (value: typeof modal) => {
    setError("");
    setModal(value);
  };
  function navigate(next: Section, key = "") {
    setId(key);
    setSearch("");
    setSection(next);
  }
  const add = (k: Kind) => open(createEntry(k, id));
  async function save(entries: Entry[]) {
    if (busy) return;
    const issue = checkBatch(
      entries,
      staff,
      all.filter((e) => e.id !== current?.entry.id),
    );
    if (issue) return setError(issue);
    if (!entries.every((e) => entrySchema.safeParse(e).success))
      return setError(
        "Revise as datas, os campos e os vínculos antes de salvar.",
      );
    setBusy(true);
    setError("");
    try {
      const result = await write({
        data: {
          proof: { ticket },
          change: { manager, version: current?.version ?? null, entries },
        },
      });
      setRecords([
        ...result,
        ...records.filter(
          (r) => !result.some((d) => recordId(d.entry) === recordId(r.entry)),
        ),
      ]);
      if (entries.some((e) => !e.day.startsWith(month))) setMonth("");
      if (modal === "import") {
        navigate("Conversas");
      } else if (
        !group[section].includes(entries[0].kind) ||
        (id && entries[0].employee !== id)
      ) {
        navigate(
          isTeam(entries[0].kind)
            ? entries[0].kind === "Clima"
              ? "Clima"
              : "Minha liderança"
            : "Equipe",
          entries[0].employee,
        );
      }
      open(null);
      toast.success(
        entries.length === 1 ? "Registro salvo." : "Reuniões importadas.",
      );
    } catch {
      setError(
        "Gravação não confirmada. Verifique a conexão ou se houve alteração em outra aba. Atualize o histórico antes de tentar novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  const history = (items: Entry[], empty: string) => (
    <div className="divide-y">
      {!items.length && <p className={"py-4 " + muted}>{empty}</p>}
      {items.map((e) => (
        <button
          type="button"
          key={e.id}
          onClick={() => open(e)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-md py-3 text-left hover:bg-accent sm:px-2"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-muted-foreground">
              {displayDate(e.day)} · {e.kind}
              {e.sector ? " · " + e.sector : ""}
            </span>
            <span className="block break-words font-bold">{e.title}</span>
            <span className={muted}>
              {name(e)}
              {e.score ? " · " + e.skill + " · " + e.score + "/5" : ""}
            </span>
            {isPlan(e.kind) && (
              <span className="mt-1 block text-xs text-muted-foreground">
                {e.steps.filter((s) => s.done).length} de {e.steps.length}{" "}
                etapas concluídas
              </span>
            )}
          </span>
          <span
            className={
              "max-w-28 text-right text-xs font-semibold " +
              (!e.draft && !e.closed && e.due && e.due < day
                ? "text-destructive"
                : "text-primary")
            }
          >
            {e.draft
              ? "Rascunho"
              : e.closed
                ? "Finalizado"
                : e.due
                  ? (e.due < day ? "Em atraso · " : "Até ") + displayDate(e.due)
                  : e.kind === "Reunião"
                    ? "Sem retorno marcado"
                    : "Ver registro"}
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
  const dashboard = section === "Visão geral";
  const matrix = section === "Competências" || (section === "Equipe" && id);
  const teamView = section === "Minha liderança" || section === "Clima";
  const active = people.filter((p) => p.active);
  const options = dashboard || section === "Equipe" ? kinds : group[section];
  const headers: Record<Section, string> = {
    "Visão geral": "Atividade recente",
    Equipe: "Histórico individual",
    Conversas: "Reuniões, feedbacks e reconhecimentos",
    PDIs: "Planos de desenvolvimento individual",
    Competências: "Avaliações e treinamentos",
    "Minha liderança": "Planos e diário da liderança",
    Clima: "Percepções coletivas",
  };
  const actions: Record<Kind, string> = {
    Reunião: "Reunião individual",
    PDI: "Plano de desenvolvimento",
    Avaliação: "Avaliação de competência",
    Liderança: "Plano de liderança",
    Diário: "Diário do líder",
    Clima: "Síntese de clima",
    Feedback: "Feedback",
    Treinamento: "Treinamento",
    Reconhecimento: "Reconhecimento",
  };
  const priorities = stats.meetings.filter(
    (e) => !e.closed && (!e.support.trim() || !e.action.trim() || !e.due),
  );
  const journal = scope.filter((e) => e.kind === "Diário");
  const monthly = scope.filter(
    (e) => e.kind === "Treinamento" && e.closed,
  ).length;
  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <LockKeyhole className="size-4" />
          Histórico do perfil de gestão · {managerName}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={close}>
            <LockKeyhole />
            Bloquear
          </Button>
          <Button
            variant="ghost"
            aria-label="Atualizar histórico"
            title="Atualizar histórico"
            onClick={reload}
          >
            <RefreshCw />
          </Button>
          <Button variant="outline" onClick={() => open("import")}>
            <Import />
            Importar reuniões
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const { report } = await import("@/lib/people-report");
                report(visible, section, month, person(id)?.name);
              } catch {
                toast.error("Falha ao gerar o PDF.");
              }
            }}
          >
            <FileDown />
            PDF
          </Button>
          <Button
            onClick={() =>
              options.length === 1 ? add(options[0]) : open("choose")
            }
          >
            <Plus />
            Novo registro
          </Button>
        </div>
      </div>
      <nav
        aria-label="Desenvolvimento de pessoas"
        className="flex flex-wrap gap-1 rounded-lg border bg-card p-1"
      >
        {sections.map(([label, Icon]) => (
          <Button
            key={label}
            size="sm"
            variant={section === label ? "default" : "ghost"}
            aria-pressed={section === label}
            onClick={() => navigate(label)}
            className="grow"
          >
            <Icon />
            {label}
          </Button>
        ))}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>{dashboard ? "Desenvolvimento da equipe" : section}</h2>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!teamView && (
            <select
              className={selectStyle + " sm:w-60 sm:max-w-60"}
              aria-label="Filtrar por colaborador"
              value={id}
              onChange={(e) => setId(e.target.value)}
            >
              <option value="">Toda a equipe</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.active ? "" : " (inativo)"}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Mês
            <Input
              aria-label="Mês de registro"
              title="Mês de registro"
              className="w-44"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          {month && (
            <Button variant="ghost" onClick={() => setMonth("")}>
              Todos os meses
            </Button>
          )}
        </div>
      </div>
      {dashboard && (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {(
              [
                [
                  "Reuniões concluídas",
                  stats.meetings.length,
                  stats.covered + " pessoas ouvidas",
                  MessagesSquare,
                  "Conversas",
                ],
                [
                  "PDIs em aberto",
                  stats.active,
                  stats.plans.length + " planos no período",
                  Target,
                  "PDIs",
                ],
                [
                  "Treinamentos concluídos",
                  monthly,
                  "Ver competências",
                  GraduationCap,
                  "Competências",
                ],
                [
                  "Retornos em atraso",
                  stats.late.length,
                  stats.tasks.length + " com prazo em aberto",
                  CalendarCheck,
                  "Visão geral",
                ],
              ] as const
            ).map(([label, count, sub, Icon, next]) => (
              <button
                key={label}
                className={
                  panel + " cursor-pointer text-left hover:border-primary"
                }
                onClick={() =>
                  next === "Visão geral"
                    ? document
                        .getElementById("agenda-people")
                        ?.scrollIntoView({ behavior: "smooth" })
                    : navigate(next, id)
                }
              >
                <div className="flex items-center justify-between gap-1 text-sm font-semibold">
                  {label}
                  <Icon className="size-5 shrink-0 text-primary" />
                </div>
                <b
                  className={
                    "my-2 block text-3xl tabular-nums " +
                    (label === "Retornos em atraso" && count
                      ? "text-destructive"
                      : "text-primary")
                  }
                >
                  {count}
                </b>
                <span className={muted}>{sub}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
            <div id="agenda-people" className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2>Agenda de retornos</h2>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => add("Reunião")}
                >
                  <Plus />
                  Reunião
                </Button>
              </div>
              {stats.tasks.length ? (
                history(stats.tasks, "")
              ) : (
                <div className="grid justify-items-center gap-3 py-8 text-center">
                  <CalendarCheck className="size-9 text-primary" />
                  <b>Nenhum retorno em aberto</b>
                  <p className={muted}>
                    Defina uma data de acompanhamento ao registrar a conversa ou
                    o plano.
                  </p>
                </div>
              )}
            </div>
            <div className={panel}>
              <h2>Acordos das reuniões</h2>
              <p className={"mt-1 " + muted}>
                Compromissos das duas partes e data de retorno.
              </p>
              <div className="my-4 flex items-center gap-4">
                <span className="text-2xl font-bold tabular-nums">
                  {stats.agreed}/{stats.meetings.length}
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{
                      width:
                        (100 * stats.agreed) / (stats.meetings.length || 1) +
                        "%",
                    }}
                  />
                </div>
              </div>
              {priorities.length ? (
                <>
                  <b className="text-sm">A combinar</b>
                  {history(priorities, "")}
                </>
              ) : stats.meetings.length ? (
                <p className={muted}>
                  Sem acordos pendentes nas conversas abertas.
                </p>
              ) : (
                <Button variant="secondary" onClick={() => open("import")}>
                  Trazer reuniões anteriores
                  <ArrowRight />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
      {section === "Equipe" && !id && (
        <div className={panel}>
          <p className="mb-3 font-semibold">
            Equipe de logística · {active.length}{" "}
            {active.length === 1 ? "integrante ativo" : "integrantes ativos"}
          </p>
          <Input
            type="search"
            placeholder="Buscar por nome ou função"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {people
              .filter((p) =>
                (p.name + " " + p.job)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((p) => {
                const data = summary(
                  scope.filter((e) => e.employee === p.id),
                  day,
                );
                return (
                  <button
                    key={p.id}
                    className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border p-3 text-left hover:bg-accent"
                    onClick={() => setId(p.id)}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-primary">
                      {p.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block break-words">{p.name}</b>
                      <span className={muted}>
                        {p.job}
                        {p.active ? "" : " · Inativo"}
                      </span>
                      <span className="mt-1 block text-xs font-semibold text-primary">
                        {data.meetings.length} reuniões · {data.active} PDIs
                        abertos
                      </span>
                    </span>
                    <ChevronRight className="size-4" />
                  </button>
                );
              })}
          </div>
          <p className={"mt-4 " + muted}>
            Para incluir ou editar pessoas, use Cadastro de Funcionários no menu
            principal.
          </p>
        </div>
      )}
      {section === "Equipe" && id && (
        <div className={panel}>
          <h2>{person(id)?.name}</h2>
          <p className={muted}>
            {person(id)?.job} · {stats.meetings.length} reuniões concluídas ·{" "}
            {stats.active} PDIs abertos
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => add("PDI")}>Criar PDI</Button>
            <Button variant="outline" onClick={() => add("Feedback")}>
              Registrar feedback
            </Button>
            <Button variant="ghost" onClick={() => setId("")}>
              Voltar à equipe
            </Button>
          </div>
        </div>
      )}
      {section === "Minha liderança" && (
        <>
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2>Diário do líder</h2>
              <Button
                variant="outline"
                onClick={() =>
                  open(
                    all.find((e) => e.kind === "Diário" && e.day === day) ??
                      createEntry("Diário"),
                  )
                }
              >
                Refletir sobre hoje
              </Button>
            </div>
            <p className={muted}>
              Frequência das práticas nos {journal.length} dias registrados no
              período.
            </p>
            {journal.length > 0 &&
              habits.map((label, i) => {
                const count = journal.filter((e) => e.steps[i].done).length;
                return (
                  <div
                    key={label}
                    className="mt-4 grid gap-2 sm:grid-cols-[1fr_28%_4rem] items-center text-sm"
                  >
                    <span>{label}</span>
                    <div className="h-2 rounded-full overflow-hidden bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{ width: (100 * count) / journal.length + "%" }}
                      />
                    </div>
                    <b>
                      {count}/{journal.length}
                    </b>
                  </div>
                );
              })}
          </div>
          <div className={panel}>
            <h2>Compromissos que assumi</h2>
            <p className={muted}>
              Revise o apoio combinado e registre o resultado na conversa de
              origem.
            </p>
            {stats.meetings
              .filter((e) => e.support.trim())
              .map((e) => (
                <button
                  key={e.id}
                  className="mt-3 block w-full cursor-pointer rounded-lg border p-3 text-left hover:bg-accent"
                  onClick={() => open(e)}
                >
                  <b>
                    {name(e)} · {e.closed ? "Acompanhado" : displayDate(e.due)}
                  </b>
                  <span className="mt-1 block whitespace-pre-wrap break-words">
                    {e.support}
                  </span>
                </button>
              ))}
            {!stats.meetings.some((e) => e.support.trim()) && (
              <p className="mt-4 text-sm">
                Nenhum compromisso do líder registrado nas reuniões deste
                período.
              </p>
            )}
          </div>
        </>
      )}
      {(matrix || (dashboard && progress.length > 0)) && (
        <div className={panel}>
          <h2>Evolução por competência</h2>
          <p className={muted}>
            Comparação das duas datas de avaliação mais recentes de cada pessoa
            no período.
          </p>
          {!progress.length && (
            <p className="mt-3 text-sm">
              Registre avaliações da mesma competência em duas datas diferentes
              para comparar.
            </p>
          )}
          {progress.map((row) => (
            <div
              className="mt-4 grid items-center gap-2 sm:grid-cols-[10rem_1fr]"
              key={row.skill}
            >
              <b className="text-sm">{row.skill}</b>
              <div>
                <div
                  className="flex h-2 overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <span
                    className="bg-success"
                    style={{ width: (100 * row.up) / row.total + "%" }}
                  />
                  <span
                    className="bg-primary"
                    style={{ width: (100 * row.steady) / row.total + "%" }}
                  />
                  <span
                    className="bg-warning"
                    style={{ width: (100 * row.down) / row.total + "%" }}
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Avanço {row.up} · Mesmo nível {row.steady} · Redução{" "}
                  {row.down}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      {matrix && (
        <div className={panel}>
          <h2>Matriz de competências</h2>
          <p className={muted}>
            Nível mais recente de 1 a 5 e variação em pontos desde a avaliação
            anterior no período. Traço indica ausência de avaliação.
          </p>
          <div className="mt-3 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-accent px-3 text-left">
                    Pessoa
                  </th>
                  {skills.map((s) => (
                    <th className="px-3" key={s}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(id ? people.filter((p) => p.id === id) : active).map((p) => (
                  <tr key={p.id}>
                    <th className="sticky left-0 min-w-32 bg-card px-3 text-left">
                      {p.name}
                    </th>
                    {skills.map((s) => {
                      const series = trajectory(scope, p.id, s);
                      const a = series[0],
                        b = series.find((x) => x.day < a.day);
                      const diff = b ? a.score - b.score : 0;
                      return (
                        <td key={s} className="border-b text-center">
                          {a ? (
                            <button
                              title={levels[a.score - 1]}
                              className="cursor-pointer rounded-md bg-accent px-2 py-1 font-bold"
                              onClick={() => open(a)}
                            >
                              {a.score}
                              {b && (
                                <small className="ml-1">
                                  {diff > 0 ? "+" : ""}
                                  {diff}
                                </small>
                              )}
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {!(section === "Equipe" && !id) && (
        <div className={panel}>
          <h2>{headers[section]}</h2>
          {history(
            dashboard ? visible.slice(0, 8) : visible,
            "Nenhum registro neste período. Use Novo registro para começar.",
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        O mês filtra pela data do registro. O People exige perfil de gestão e
        senha própria. Bloqueie o módulo ao se afastar.
      </p>
      <Dialog
        open={!!modal}
        onOpenChange={(v) => {
          if (
            !v &&
            !busy &&
            (modal === "choose" || confirm("Fechar sem salvar as alterações?"))
          )
            open(null);
        }}
      >
        <DialogContent
          className="max-h-[92dvh] w-[96vw] max-w-2xl gap-3 overflow-y-auto p-4 sm:p-6"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle>
            {modal === "import"
              ? "Importar reuniões"
              : modal === "choose"
                ? "Novo registro"
                : modal
                  ? actions[modal.kind]
                  : ""}
          </DialogTitle>
          <DialogDescription>
            Uso restrito à gestão. Mantenha a senha do People em sigilo.
            Registre apenas informações profissionais necessárias.
          </DialogDescription>
          {error && (
            <p
              role="alert"
              className="sticky top-0 z-10 rounded-lg border bg-card p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <fieldset disabled={busy} className="min-w-0">
            {modal === "choose" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {options.map((k) => (
                  <Button
                    key={k}
                    className="justify-start"
                    variant="outline"
                    onClick={() => add(k)}
                  >
                    {actions[k]}
                  </Button>
                ))}
              </div>
            ) : modal === "import" ? (
              <ImportForm
                staff={staff}
                existing={all}
                save={save}
                error={setError}
              />
            ) : modal ? (
              <Editor
                key={modal.id}
                initial={modal}
                editing={!!current}
                staff={staff}
                save={save}
                error={setError}
              />
            ) : null}
          </fieldset>
          {busy && <p role="status">Salvando…</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
