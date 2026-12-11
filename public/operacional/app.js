const el = id => document.getElementById(id);
let rotina = "", pedido = null, intervalo = null, pendente = null, direitos = {};
let confirmando = false, enviando = false, carregandoUltimo = false, acompanhando = false;
let aba = "operacoes";

const labels = { NA_FILA: "Na fila", ENVIADO: "Aguardando ERP", EXECUTANDO: "Executando", CONCLUIDA: "Concluído", SEM_ALTERACAO: "Sem alteração", FALHA: "Falha", INCERTO: "Conferência necessária", CANCELADO: "Cancelado", CONFERIDO_MANUALMENTE: "Conferido manualmente" };
const ativos = ["NA_FILA", "ENVIADO", "EXECUTANDO"];

async function api(body, chave) {
  const resposta = await fetch("/api/autcom-app", {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(chave && { Authorization: "Bearer " + chave }) },
    body: JSON.stringify(body), cache: "no-store"
  });
  const dados = await resposta.json();
  if (!resposta.ok) {
    const erro = new Error(dados.erro || "Serviço indisponível");
    erro.status = resposta.status;
    throw erro;
  }
  return dados;
}

// A confirmação é parte da interface, compatível com o WebView Android.
function confirmarNaTela(titulo, mensagem, aceitar) {
  if (confirmando) return Promise.resolve(false);
  confirmando = true;
  const foco = document.activeElement;
  const modal = el("confirmacao");
  el("confirmacaoTitulo").textContent = titulo;
  el("confirmacaoTexto").textContent = mensagem;
  el("aceitarConfirmacao").textContent = aceitar;
  modal.hidden = false;
  el("cancelarConfirmacao").focus();
  return new Promise(resolve => {
    function fechar(ok) {
      modal.hidden = true;
      el("cancelarConfirmacao").onclick = null;
      el("aceitarConfirmacao").onclick = null;
      document.removeEventListener("keydown", tecla);
      confirmando = false;
      foco?.focus();
      resolve(ok);
    }
    function tecla(e) { if (e.key === "Escape") { e.preventDefault(); fechar(false); } }
    el("cancelarConfirmacao").onclick = () => fechar(false);
    el("aceitarConfirmacao").onclick = () => fechar(true);
    document.addEventListener("keydown", tecla);
  });
}

function aviso(erro) {
  el("erro").textContent = erro?.message || "";
  el("erro").hidden = !erro;
}
function linha(parent, texto, classe) {
  const item = document.createElement("div");
  item.textContent = texto;
  if (classe) item.className = classe;
  parent.append(item);
  return item;
}
function grupo(parent, classe) {
  const div = document.createElement("div");
  div.className = classe;
  parent.append(div);
  return div;
}
function metric(parent, label, valor, classe = "") {
  const m = grupo(parent, "metric");
  linha(m, label, "metric-label");
  linha(m, valor, "metric-value " + classe);
}
function classeSaldo(saldo) {
  const n = Number(String(saldo).replace(",", "."));
  return Number.isFinite(n) ? n > 0 ? "positive" : "zero" : "";
}
function mostrar(p, parent) {
  const item = grupo(parent, "item");
  const head = grupo(item, "item-head");
  const info = grupo(head, "item-info");
  const ajuste = p.rotina === "a" || /\sa\d/i.test(p.comando || "");
  linha(info, ajuste ? "Ajuste de estoque" : "Consulta de saldo", "item-type");
  linha(info, p.codigo || (p.comando || "").split(/\s/)[0] || "Produto", "item-code");
  const status = ["CONCLUIDA", "SEM_ALTERACAO", "CONFERIDO_MANUALMENTE"].includes(p.status) ? " ok" :
    ["FALHA", "INCERTO", "CANCELADO"].includes(p.status) ? " bad" : "";
  linha(head, labels[p.status] || p.status, "status" + status);

  const r = p.resultado || {};
  if (Array.isArray(r.consultas)) {
    for (const c of r.consultas) {
      if (c.status === "CADASTRADO") {
        const metrics = grupo(item, "metrics");
        metric(metrics, "Saldo no ERP", c.saldo + " un.", classeSaldo(c.saldo));
        const nota = (c.contagem || "Data indisponível").replace(/^\[|\]$/g, "");
        linha(item, nota.charAt(0).toUpperCase() + nota.slice(1), /^contado\s+\d/i.test(nota) ? "count-note counted" : "count-note");
      } else linha(item, "Item não cadastrado", "item-detail");
    }
  } else if (r.saldo_anterior !== undefined) {
    const metrics = grupo(item, "metrics");
    metric(metrics, "Saldo anterior", r.saldo_anterior + " un.");
    metric(metrics, "Saldo após ajuste", r.saldo_estimado + " un.", classeSaldo(r.saldo_estimado));
  } else if (r.item_nao_cadastrado) {
    linha(item, "Item não cadastrado", "item-detail");
  } else if (ajuste) {
    const alvo = /\sa([\d.,]+)/i.exec(p.comando || "")?.[1];
    if (alvo !== undefined) metric(grupo(item, "metrics"), "Quantidade solicitada", alvo + " un.");
  }
  if (p.status === "INCERTO") linha(item, "Confira o ERP antes de reenviar o comando.", "item-detail");
  if (p.detalhe && !["CONCLUIDA", "SEM_ALTERACAO"].includes(p.status)) linha(item, p.detalhe, "item-detail");
  if (p.criado_em) linha(item, new Date(p.criado_em).toLocaleString("pt-BR"), "item-time");
}
function mostrarUltimo(p) {
  el("resultado").replaceChildren();
  if (p) mostrar(p, el("resultado"));
  else linha(el("resultado"), "Nenhuma solicitação realizada.", "empty");
}
function limparForm() {
  el("formPanel").hidden = true;
  el("consulta").classList.remove("selected");
  el("ajuste").classList.remove("selected");
  el("codigo").value = "";
  el("qtd").value = "";
}
function atualizarBotoes() {
  const ocupado = Boolean(enviando || carregandoUltimo || pendente);
  el("consulta").disabled = ocupado;
  el("ajuste").disabled = ocupado;
  el("enviar").disabled = Boolean(enviando || carregandoUltimo);
  el("fecharForm").disabled = Boolean(pendente || enviando);
  el("codigo").disabled = Boolean(pendente || enviando);
  el("qtd").disabled = Boolean(pendente || enviando);
}
function atualizarAcompanhamento(p) {
  mostrarUltimo(p);
  if (p && ativos.includes(p.status)) {
    pedido = p.id;
    if (!intervalo) intervalo = setInterval(() => acompanhar().catch(aviso), 3000);
  } else {
    clearInterval(intervalo);
    intervalo = null;
    pedido = null;
  }
  atualizarBotoes();
}
async function historico() {
  if (!direitos.autcomHistorico) return;
  const r = await api({ acao: "historico" });
  const lista = el("historico");
  lista.replaceChildren();
  if (!r.pedidos.length) linha(lista, "Nenhuma operação registrada.", "empty panel");
  else r.pedidos.forEach(p => mostrar(p, lista));
}
async function trocarAba(destino) {
  if (destino === "registros" && !direitos.autcomHistorico) return;
  aba = destino;
  const registros = aba === "registros";
  el("telaOperacoes").hidden = registros;
  el("historicoPanel").hidden = !registros;
  el("abaOperacoes").classList.toggle("selected", !registros);
  el("abaRegistros").classList.toggle("selected", registros);
  el("abaOperacoes").setAttribute("aria-current", registros ? "false" : "page");
  el("abaRegistros").setAttribute("aria-current", registros ? "page" : "false");
  aviso();
  if (registros) await historico();
}
async function acompanhar() {
  if (!pedido || acompanhando) return;
  acompanhando = true;
  const id = pedido;
  try {
    const r = await api({ acao: "pedido", id });
    if (pedido !== id) return;
    const p = r.pedidos[0];
    if (!p) return;
    atualizarAcompanhamento(p);
    if (aba === "registros") await historico();
  } finally { acompanhando = false; }
}
async function carregarUltimo() {
  if (carregandoUltimo || enviando || pendente) return;
  if (pedido) return acompanhar();
  carregandoUltimo = true;
  atualizarBotoes();
  try {
    const r = await api({ acao: "ultimo" });
    atualizarAcompanhamento(r.pedidos[0] || null);
  } finally {
    carregandoUltimo = false;
    atualizarBotoes();
  }
}

async function entrar(chave, automatico = false) {
  el("entrar").disabled = true;
  el("entrar").textContent = automatico ? "Verificando acesso…" : "Entrando…";
  aviso();
  try {
    // Somente o primeiro login envia a senha. A sessão HttpOnly é persistente.
    const r = await api({ acao: "entrar" }, chave);
    direitos = r.direitos;
    el("senha").value = "";
    el("nome").textContent = "Olá, " + r.nome;
    el("login").hidden = true;
    el("operacoes").hidden = false;
    el("sair").hidden = false;
    el("navegacao").hidden = false;
    el("consulta").hidden = !direitos.autcomSaldo;
    el("ajuste").hidden = !direitos.autcomAjuste;
    el("abaRegistros").hidden = !direitos.autcomHistorico;
    await trocarAba("operacoes");
    await carregarUltimo();
  } catch (e) {
    // Um aparelho ainda sem sessão abre normalmente a tela de login.
    if (!automatico || (e.status !== 401 && e.status !== 403)) aviso(e);
  } finally {
    el("senha").value = "";
    el("entrar").disabled = false;
    el("entrar").textContent = "Entrar";
  }
}
el("loginForm").onsubmit = async e => {
  e.preventDefault();
  if (el("entrar").disabled) return;
  await entrar(el("senha").value.trim());
};
function escolher(r) {
  if (pendente || enviando || confirmando || carregandoUltimo) return;
  if (rotina !== r || el("formPanel").hidden) limparForm();
  rotina = r;
  el("formPanel").hidden = false;
  el("rotulo").textContent = r === "a" ? "Ajustar estoque" : "Consultar saldo";
  el("qtdBox").hidden = r !== "a";
  el("qtd").required = r === "a";
  el("consulta").classList.toggle("selected", r === "consulta_saldo");
  el("ajuste").classList.toggle("selected", r === "a");
  el("codigo").focus();
}
el("consulta").onclick = () => escolher("consulta_saldo");
el("ajuste").onclick = () => escolher("a");
el("fecharForm").onclick = () => { if (!pendente && !enviando) limparForm(); };

el("pedidoForm").onsubmit = async e => {
  e.preventDefault();
  if (enviando || confirmando || carregandoUltimo) return;
  aviso();
  if (!pendente) {
    const codigo = el("codigo").value;
    const quantidade = el("qtd").value;
    const operacao = rotina;
    if (operacao === "a" && !await confirmarNaTela("Confirmar ajuste de estoque",
      "Produto " + codigo + " · quantidade física contada: " + quantidade + " un. O Autcom ajustará o estoque para esse saldo.",
      "Confirmar ajuste")) return;
    pendente = { acao: "enviar", id: crypto.randomUUID(), rotina: operacao, codigo, ...(operacao === "a" ? { quantidade } : {}) };
  }
  enviando = true;
  atualizarBotoes();
  el("enviar").textContent = "Enviando…";
  try {
    const r = await api(pendente);
    const recebido = { ...r, rotina: pendente.rotina, codigo: pendente.codigo, status: r.status || "NA_FILA" };
    pendente = null;
    el("enviar").textContent = "Enviar ao Autcom";
    limparForm();
    // Substitui a solicitação anterior somente após o servidor aceitar a nova.
    atualizarAcompanhamento(recebido);
    // Não bloqueia o próximo envio enquanto o ERP processa a fila.
    if (pedido) void acompanhar().catch(aviso);
  } catch (e) {
    aviso(e);
    if (pendente) el("enviar").textContent = "Tentar enviar o mesmo pedido";
  } finally {
    enviando = false;
    atualizarBotoes();
  }
};

el("abaOperacoes").onclick = () => trocarAba("operacoes").catch(aviso);
el("abaRegistros").onclick = () => trocarAba("registros").catch(aviso);
el("atualizarUltimo").onclick = () => carregarUltimo().catch(aviso);
el("recarregar").onclick = () => historico().catch(aviso);
el("sair").onclick = async () => {
  if (confirmando || enviando) return;
  if ((pedido || pendente) && !await confirmarNaTela("Sair do aplicativo", "Há solicitação sem confirmação final. Sair não cancela a operação.", "Sair")) return;
  try {
    await api({ acao: "sair" });
    location.reload();
  } catch (e) { aviso(e); }
};

// Verifica a sessão gravada no aparelho antes de solicitar a senha.
void entrar(undefined, true);
