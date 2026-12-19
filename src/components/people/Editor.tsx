import { useState } from "react";
import { Check, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  areas,
  checkBatch,
  displayDate,
  entrySchema,
  isPlan,
  isTeam,
  levels,
  parseImport,
  skills,
  type Entry,
  type Person,
} from "@/lib/people";

export const selectStyle =
  "h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm font-normal text-foreground";
export const labelStyle = "grid min-w-0 gap-1.5 text-sm font-semibold";
type Props = {
  staff: Person[];
  save: (rows: Entry[]) => void;
  error: (message: string) => void;
};
function Member({
  staff,
  value,
  onChange,
  disabled = false,
}: {
  staff: Person[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label="Colaborador"
      className={selectStyle}
      required
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Selecione o colaborador</option>
      {staff
        .filter((p) => p.active || p.id === value)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.job}
          </option>
        ))}
    </select>
  );
}
export function ImportForm({
  staff,
  existing,
  save,
  error,
}: Props & { existing: Entry[] }) {
  const [batch, setBatch] = useState<ReturnType<typeof parseImport>>([]);
  const [review, setReview] = useState(false);
  const entries = batch.map((b) => b.entry);
  const problem = checkBatch(entries, staff, existing);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Selecione o JSON de análise ou o backup da ferramenta One-on-One. O
        arquivo fica neste navegador até a confirmação. Só os registros
        selecionados serão enviados.
      </p>
      <Input
        aria-label="Arquivo de reuniões"
        type="file"
        accept=".json,application/json"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          setReview(false);
          setBatch([]);
          error("");
          if (!file) return;
          try {
            if (file.size > 2000000) throw Error();
            setBatch(parseImport(JSON.parse(await file.text())));
          } catch {
            error(
              "Arquivo inválido. Use um JSON de até 2 MB com 1 a 50 reuniões e 19 perguntas por roteiro.",
            );
          }
        }}
      />
      {batch.map(({ label, entry }, i) => (
        <div
          key={entry.id}
          className="grid min-w-0 gap-2 rounded-lg border bg-card p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <b className="break-all">{label}</b>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBatch(batch.filter((_, j) => i !== j));
                setReview(false);
              }}
            >
              Ignorar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {entry.sector} · {displayDate(entry.day)} ·{" "}
            {entry.answers.filter((a) => a.resposta.trim()).length}/19 respostas
          </p>
          <Member
            staff={staff}
            value={entry.employee}
            onChange={(employee) => {
              setBatch(
                batch.map((b, j) =>
                  i === j ? { ...b, entry: { ...entry, employee } } : b,
                ),
              );
              setReview(false);
            }}
          />
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-primary">
              Conferir respostas e acordos
            </summary>
            {entry.answers.map((a, k) => (
              <p className="mt-2 whitespace-pre-wrap break-words" key={k}>
                <b>{a.pergunta}</b>
                <br />
                {a.resposta || "Sem resposta"}
              </p>
            ))}
            <p className="mt-2">Colaborador · {entry.action || "—"}</p>
            <p>Gestor · {entry.support || "—"}</p>
            <p>Retorno · {displayDate(entry.due)}</p>
            <p>Observações · {entry.notes || "—"}</p>
          </details>
        </div>
      ))}
      {!!batch.length && (
        <>
          {problem ? (
            <p className="text-sm text-muted-foreground">{problem}</p>
          ) : (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={review}
                onChange={(e) => setReview(e.target.checked)}
              />
              Conferi os vínculos e o conteúdo. Autorizo salvar no histórico
              deste perfil de gestão.
            </label>
          )}
          <Button disabled={!!problem || !review} onClick={() => save(entries)}>
            <Upload />
            Importar reuniões ({batch.length})
          </Button>
        </>
      )}
    </div>
  );
}

export function Editor({
  initial,
  editing,
  staff,
  save,
  error,
}: Props & { initial: Entry; editing: boolean }) {
  const [v, set] = useState(initial);
  const k = v.kind,
    meeting = k === "Reunião",
    plan = isPlan(k),
    evaluation = k === "Avaliação",
    climate = k === "Clima";
  const update = (changes: Partial<Entry>) => set({ ...v, ...changes });
  const area = (
    field: "notes" | "support" | "action" | "result",
    label: string,
    placeholder = "",
  ) => (
    <label className={labelStyle}>
      {label}
      <Textarea
        className="min-h-20 font-normal"
        maxLength={4000}
        value={v[field]}
        placeholder={placeholder}
        onChange={(e) => update({ [field]: e.target.value })}
      />
    </label>
  );
  function submit() {
    const parsed = entrySchema.safeParse(v);
    if (!parsed.success)
      return error(parsed.error.issues[0]?.message || "Confira os campos.");
    if (
      meeting &&
      !v.draft &&
      v.answers.some((a) => !a.resposta.trim()) &&
      !confirm("Concluir a reunião mesmo com respostas em branco?")
    )
      return;
    save([parsed.data]);
  }
  return (
    <form
      className="grid min-w-0 gap-4"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {climate && (
        <p className="rounded-lg bg-muted p-3 text-sm">
          Registre somente temas coletivos e ações propostas. Evite nomes, falas
          identificáveis e recortes que revelem a autoria.
        </p>
      )}
      {!isTeam(k) && (
        <label className={labelStyle}>
          Colaborador
          <Member
            staff={staff}
            disabled={editing}
            value={v.employee}
            onChange={(employee) => update({ employee })}
          />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelStyle}>
          Data
          <Input
            type="date"
            required
            disabled={editing && (meeting || k === "Diário")}
            value={v.day}
            onChange={(e) => update({ day: e.target.value })}
          />
        </label>
        {meeting ? (
          <label className={labelStyle}>
            Setor
            <select
              required
              className={selectStyle}
              value={v.sector}
              onChange={(e) =>
                update({ sector: e.target.value as Entry["sector"] })
              }
            >
              <option value="">Escolha o setor</option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        ) : (
          <label className={labelStyle}>
            {plan ? "Prazo" : "Revisão prevista"}
            <Input
              type="date"
              required={plan}
              min={v.day}
              value={v.due}
              onChange={(e) => update({ due: e.target.value })}
            />
          </label>
        )}
      </div>
      <label className={labelStyle}>
        {plan
          ? "Objetivo"
          : evaluation
            ? "Situação avaliada"
            : k === "Treinamento"
              ? "Tema do treinamento"
              : "Assunto"}
        <Input
          required
          maxLength={160}
          value={v.title}
          onChange={(e) => update({ title: e.target.value })}
        />
      </label>
      {meeting && (
        <div>
          <p className="mb-2 text-sm text-muted-foreground">
            {v.answers.filter((a) => a.resposta.trim()).length} de 19 respostas
            · As perguntas são opcionais.
          </p>
          {Array.from(new Set(v.answers.map((a) => a.tema))).map((tema, i) => (
            <details key={tema} className="mb-2 rounded-lg border bg-card p-3">
              <summary className="cursor-pointer text-sm font-bold text-primary">
                {i + 1}. {tema}
              </summary>
              {v.answers.map((a, j) =>
                a.tema === tema ? (
                  <label key={j} className={"mt-4 " + labelStyle}>
                    {a.pergunta}
                    <Textarea
                      maxLength={4000}
                      className="font-normal"
                      value={a.resposta}
                      onChange={(e) =>
                        update({
                          answers: v.answers.map((r, n) =>
                            j === n ? { ...r, resposta: e.target.value } : r,
                          ),
                        })
                      }
                    />
                  </label>
                ) : null,
              )}
            </details>
          ))}
        </div>
      )}
      {evaluation && (
        <>
          <label className={labelStyle}>
            Competência
            <select
              className={selectStyle}
              required
              aria-label="Competência"
              value={v.skill}
              onChange={(e) => update({ skill: e.target.value })}
            >
              <option value="">Selecione</option>
              {skills.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className={labelStyle}>
            Nível observado
            <select
              className={selectStyle}
              required
              aria-label="Nível observado"
              value={v.score || ""}
              onChange={(e) => update({ score: Number(e.target.value) })}
            >
              <option value="">Selecione</option>
              {levels.map((l, i) => (
                <option value={i + 1} key={l}>
                  {i + 1} · {l}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {k === "Diário" && (
        <div className="grid gap-3 rounded-lg border p-4">
          <b>Práticas de hoje</b>
          <p className="text-sm text-muted-foreground">
            Marque o que realizou. Uma prática em branco não indica falha.
          </p>
          {v.steps.map((s, i) => (
            <label key={s.label} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={s.done}
                onChange={() =>
                  update({
                    steps: v.steps.map((x, j) =>
                      j === i ? { ...x, done: !x.done } : x,
                    ),
                  })
                }
              />
              {s.label}
            </label>
          ))}
        </div>
      )}
      {area(
        "notes",
        k === "Diário"
          ? "O que aprendi ao orientar a equipe hoje?"
          : meeting
            ? "Observações do gestor"
            : plan
              ? "Como saberemos que o objetivo foi alcançado?"
              : evaluation
                ? "Evidência observada"
                : k === "Feedback"
                  ? "Comportamento observado e impacto"
                  : climate
                    ? "Síntese coletiva"
                    : k === "Reconhecimento"
                      ? "Contribuição e impacto"
                      : "Conteúdo e prática prevista",
      )}
      {plan && (
        <div className="grid gap-2 rounded-lg border bg-card p-3">
          <b className="text-sm">
            Etapas · {v.steps.filter((s) => s.done).length}/{v.steps.length}
          </b>
          {v.steps.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                className="size-4 shrink-0"
                aria-label={"Concluir etapa " + (i + 1)}
                type="checkbox"
                checked={s.done}
                onChange={() =>
                  update({
                    steps: v.steps.map((x, j) =>
                      j === i ? { ...x, done: !x.done } : x,
                    ),
                  })
                }
              />
              <Input
                required
                maxLength={250}
                aria-label={"Etapa " + (i + 1)}
                placeholder="Descreva uma ação concreta"
                value={s.label}
                onChange={(e) =>
                  update({
                    steps: v.steps.map((x, j) =>
                      j === i ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remover etapa"
                onClick={() =>
                  update({ steps: v.steps.filter((_, j) => j !== i) })
                }
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={v.steps.length >= 30}
            onClick={() =>
              update({ steps: [...v.steps, { label: "", done: false }] })
            }
          >
            <Plus />
            Adicionar etapa
          </Button>
        </div>
      )}
      {k === "Feedback" && area("support", "Perspectiva do colaborador")}
      {area(
        "action",
        meeting
          ? "Compromisso do colaborador"
          : k === "Diário"
            ? "O que farei diferente amanhã?"
            : k === "Liderança"
              ? "O que vou mudar na minha rotina?"
              : "Ação combinada",
      )}
      {(meeting || k === "PDI") && area("support", "Compromisso do líder")}
      {meeting && (
        <>
          <label className={labelStyle}>
            Próxima conversa
            <Input
              type="date"
              min={v.day}
              value={v.due}
              onChange={(e) => update({ due: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!v.draft}
              onChange={() => update({ draft: !v.draft, closed: false })}
            />
            Reunião concluída
          </label>
        </>
      )}
      {!v.draft &&
        (v.due ||
          plan ||
          k === "Treinamento" ||
          k === "Feedback" ||
          climate) && (
          <>
            {area("result", "Resultado do acompanhamento")}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.closed}
                onChange={() => update({ closed: !v.closed })}
              />
              {plan
                ? "Encerrar plano"
                : k === "Treinamento"
                  ? "Treinamento concluído"
                  : "Acompanhamento realizado"}
            </label>
          </>
        )}
      <Button type="submit">
        <Check />
        {v.draft ? "Salvar rascunho" : "Salvar registro"}
      </Button>
    </form>
  );
}
