import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPeopleGate, unlockPeople } from "@/lib/people.functions";
import { passwordIssue } from "@/lib/people-access";

export function PeopleGate({
  manager,
  onOpen,
}: {
  manager: string;
  onOpen: (ticket: string) => void;
}) {
  const stateFn = useServerFn(getPeopleGate),
    unlock = useServerFn(unlockPeople);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [show, setShow] = useState(false);
  const state = useQuery({
    queryKey: ["people-gate", manager],
    queryFn: async () => {
      const result = await stateFn();
      if (result.manager !== manager) throw Error();
      return result.mode;
    },
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const setup = state.data === "create";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    const issue = passwordIssue(password);
    if (issue) return setMessage(issue);
    if (setup && password !== fields.get("repeat"))
      return setMessage("As senhas não coincidem.");
    setMessage("");
    setBusy(true);
    try {
      const response = await unlock({
        data: {
          manager,
          password,
          activation: setup
            ? String(fields.get("activation") ?? "").trim()
            : null,
        },
      });
      if (response.ticket) {
        form.reset();
        onOpen(response.ticket);
        return;
      }
      setMessage(response.error ?? "Acesso não autorizado.");
    } catch {
      setMessage(
        "Não foi possível confirmar o acesso. Atualize a tela antes de tentar novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  const refresh = (
    <Button
      variant="outline"
      type="button"
      disabled={busy}
      onClick={() => {
        setMessage("");
        setShow(false);
        void state.refetch();
      }}
    >
      Atualizar
    </Button>
  );
  return (
    <div className="mx-auto my-6 w-full max-w-md overflow-hidden rounded-xl border bg-card shadow-sm sm:my-12">
      <div className="h-1 bg-brand-gold" />
      <div className="grid gap-5 p-5 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-accent p-3 text-primary">
            <LockKeyhole className="size-6" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              BigLogNo People
            </p>
            <h2>{setup ? "Crie a senha do People" : "Acesso restrito"}</h2>
          </div>
        </div>
        {state.isPending ? (
          <p role="status">Verificando acesso…</p>
        ) : state.isError ? (
          <>
            <p role="alert">Não foi possível verificar a proteção do módulo.</p>
            {refresh}
          </>
        ) : state.data === "wait" ? (
          <>
            <p>
              O gestor Caique Neves ainda precisa criar a senha do People no
              primeiro acesso.
            </p>
            {refresh}
          </>
        ) : (
          <form className="grid gap-4" onSubmit={submit}>
            <p className="text-sm text-muted-foreground">
              {setup
                ? "Caique, use o código de ativação uma única vez. Depois, entre com a senha que escolher aqui."
                : "Digite a senha do People para consultar o histórico e registrar acompanhamentos."}
            </p>
            <input
              type="hidden"
              name="username"
              value="BigLogNo People"
              autoComplete="username"
            />
            {setup && (
              <label className="grid gap-1 text-sm font-semibold">
                Código de ativação
                <Input
                  required
                  name="activation"
                  type="password"
                  autoComplete="one-time-code"
                  maxLength={128}
                />
              </label>
            )}
            <div className="grid gap-1">
              <label htmlFor="people-key" className="text-sm font-semibold">
                {setup ? "Nova senha" : "Senha do People"}
              </label>
              <div className="relative">
                <Input
                  id="people-key"
                  required
                  name="password"
                  className="pr-12"
                  type={show ? "text" : "password"}
                  maxLength={72}
                  autoComplete={setup ? "new-password" : "current-password"}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShow(!show)}
                  className="absolute right-0 top-0"
                >
                  {show ? <EyeOff /> : <Eye />}
                </Button>
              </div>
              {setup && (
                <p className="text-xs text-muted-foreground">
                  Use pelo menos 12 caracteres e escolha uma senha diferente da
                  senha geral.
                </p>
              )}
            </div>
            {setup && (
              <label className="grid gap-1 text-sm font-semibold">
                Confirme a senha
                <Input
                  required
                  name="repeat"
                  type="password"
                  autoComplete="new-password"
                  maxLength={72}
                />
              </label>
            )}
            {message && (
              <p
                role="alert"
                className="text-sm font-semibold text-destructive"
              >
                {message}
              </p>
            )}
            <Button disabled={busy} type="submit">
              <ShieldCheck />
              {busy
                ? "Verificando…"
                : setup
                  ? "Criar senha e entrar"
                  : "Entrar no People"}
            </Button>
            {message && refresh}
          </form>
        )}
        <p className="border-t pt-4 text-xs text-muted-foreground">
          A senha será solicitada a cada abertura do módulo. O acesso expira em
          uma hora.
        </p>
      </div>
    </div>
  );
}
