const el = id => document.getElementById(id);
let rotina = "", pedido = null, intervalo = null, pendente = null, direitos = {};
let confirmando = false, enviando = false, carregandoUltimo = false, acompanhando = false;
let aba = "operacoes";
let extras = [];

const labels = { NA_FILA: "Na fila", ENVIADO: "Aguardando ERP", EXECUTANDO: "Executando", CONCLUIDA: "Concluído", SEM_ALTERACAO: "Sem alteração", FALHA: "Falha", INCERTO: "Conferência necessária", CANCELADO: "Cancelado", CONFERIDO_MANUALMENTE: "Conferido manualmente" };
const ativos = ["NA_FILA", "ENVIADO", "EXECUTANDO"];

async function api(body, chave, signal) {
  const resposta = await fetch("/api/autcom-app", {
    method: "POST", signal, credentials: "same-origin",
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
  if (erro) el("erro").scrollIntoView?.({block:"nearest"});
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
function desenharSaude(dados, erro=false) {
  const s=dados?.estado;
  const fila={ativa:"Ativa",pausada:"Pausada",conferencia:"Conferir ERP",indisponivel:"Indisponível"};
  const erp={logado:"Logado",login:"Em login",aguardando:"Aviso aberto",sem_resposta:"Sem resposta",ausente:"Não confirmado"};
  const wa={conectado:"Conectado",conectando:"Conectando",qr:"Aguardando QR",desconectado:"Desconectado"};
  const lista=el("servicos");
  lista.replaceChildren();
  const servico=(nome,valor,ok)=>{
    const row=grupo(lista,"health-line");
    for(const texto of [nome,valor]){
      const span=document.createElement("span");
      span.textContent=texto;
      row.append(span);
      if(ok && texto===valor) span.className="healthy";
    }
  };
  servico("WhatsApp",wa[s?.whatsapp]||"Sem sinal",s?.whatsapp==="conectado");
  servico("Autcom · 002",erp[s?.autcom]||"Sem sinal",s?.autcom==="logado");
  servico("BigLogNo",s ? s.sincronizado ? "Sincronizado":"Pendente":"Sem sinal",s?.sincronizado);
  servico("Fila de execução",fila[s?.fila]||"Sem sinal",s?.fila==="ativa");
  const falhas=[];
  if(s){
    if(s.fila!=="ativa") falhas.push("Fila: "+fila[s.fila]);
    if(s.autcom!=="logado") falhas.push("Autcom: "+erp[s.autcom]);
    if(!s.sincronizado) falhas.push("BigLog pendente");
    if(s.whatsapp!=="conectado") falhas.push("WhatsApp: "+wa[s.whatsapp]);
  }
  const ocupado=s?.ocupado || s?.pendentes>0;
  const titulo=!s ? erro ? "Status indisponível" : "Bot sem sinal" :
    falhas.length ? "Bot requer atenção" : ocupado ? "Bot em operação" : "Bot pronto para operar";
  el("saude").setAttribute("data-tone", !s?"bad":falhas.length?"warn":"ok");
  el("saudeTitulo").textContent=titulo;
  el("saudeNota").textContent=!s ? erro?"Não foi possível consultar o BigLogNo":"Sem comunicação recente com o computador" :
    falhas.length ? falhas.join(" · ") : ocupado ? s.pendentes+" na fila" : "WhatsApp, Autcom e BigLog conectados";
  el("horaSinal").textContent=dados?.atualizado_em ? "Último sinal: "+new Date(dados.atualizado_em).toLocaleString("pt-BR") : "Sem sinal confirmado";
}
let canalSaude, proximaLeitura, expirarSinal, ultimoInstante=0, ultimoSinal, validadeSinal=0;
function pararSaude(){
  clearTimeout(proximaLeitura);
  canalSaude?.abort();
  canalSaude=null;
}
function semSinal(erro=false){
  clearTimeout(expirarSinal);
  validadeSinal=0;
  desenharSaude(ultimoSinal ? {...ultimoSinal,estado:null} : null,erro);
}
function receberSinal(dados){
  const instante=Date.parse(dados.atualizado_em)||0;
  // Uma foto atrasada ou repetida nunca renova um sinal antigo.
  if(instante && instante<ultimoInstante) return;
  const restante=Math.min(18000,Math.max(0,Number(dados.validade)||0));
  const ate=Date.now()+restante;
  validadeSinal=instante && instante===ultimoInstante && validadeSinal ? Math.min(ate,validadeSinal) : ate;
  ultimoInstante=instante;
  ultimoSinal=dados;
  clearTimeout(expirarSinal);
  if(!dados.estado || validadeSinal<=Date.now()) return semSinal();
  desenharSaude(dados);
  expirarSinal=setTimeout(()=>semSinal(),validadeSinal-Date.now());
}

async function saude(reservaAte=0){
  pararSaude();
  if(document.hidden || el("operacoes").hidden) return;
  if(ultimoSinal && Date.now()>=validadeSinal) semSinal();
  const controle=new AbortController();
  canalSaude=controle;
  const aoVivo=Date.now()>=reservaAte && typeof ReadableStream!=="undefined" && typeof TextDecoder!=="undefined";
  let atraso=2000, alarme, leitor, reabrir=true;
  controle.signal.addEventListener("abort",()=>clearTimeout(alarme),{once:true});
  function prazo(ms){
    clearTimeout(alarme);
    alarme=setTimeout(()=>controle.abort(),ms);
  }
  try{
    prazo(5000);
    if(!aoVivo){
      const dados=await api({acao:"saude"},undefined,controle.signal);
      if(canalSaude===controle) receberSinal(dados);
      return;
    }
    const r=await fetch("/api/autcom-app",{method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
      body:JSON.stringify({acao:"saude_ao_vivo"}),signal:controle.signal});
    if(!r.ok) throw Object.assign(new Error("Sinal indisponível"),{status:r.status});
    if(!r.body?.getReader || !r.headers.get("content-type")?.includes("text/event-stream")) throw new Error();
    leitor=r.body.getReader();
    const decoder=new TextDecoder();
    let parcial="";
    while(canalSaude===controle){
      const {value,done}=await leitor.read();
      if(done) throw new Error();
      parcial+=decoder.decode(value,{stream:true});
      const blocos=parcial.split("\n\n");
      parcial=blocos.pop();
      if(parcial.length>8192) throw new Error();
      for(const bloco of blocos){
        if(canalSaude!==controle) return;
        if(!bloco.startsWith("data: ")) continue;
        const dados=JSON.parse(bloco.slice(6));
        if(dados.renovar){ atraso=0; return; }
        receberSinal(dados);
        prazo(10000);
      }
    }
  }catch(e){
    if(canalSaude!==controle) return;
    if(e.status===401 || e.status===403){
      semSinal(true);
      reabrir=false;
    }else if(aoVivo){
      // Rede com buffering ou sem streaming: consulta curta até poder reconectar.
      reservaAte=Date.now()+20000;
      atraso=0;
    }else{
      semSinal(true);
    }
  }finally{
    clearTimeout(alarme);
    leitor?.cancel().catch(()=>{});
    if(canalSaude===controle){
      canalSaude=null;
      if(reabrir && !document.hidden) proximaLeitura=setTimeout(()=>saude(reservaAte),atraso);
    }
  }
}
el("atualizarSaude").onclick=()=>saude();
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) pararSaude();
  else void saude();
});
globalThis.addEventListener?.("offline",()=>{
  if(!el("operacoes").hidden){pararSaude();semSinal(true);}
});
globalThis.addEventListener?.("online",()=>saude());
async function repetir(p,botao){
  if(p.status!=="FALHA" || pendente || confirmando || enviando || carregandoUltimo || botao.disabled) return;
  const resumo=p.rotina==="pedido_matriz"?JSON.parse(p.comando).map(i=>i.codigo+" · "+i.quantidade+" un.").join("\n"):
    p.rotina==="a"?"Ajustar "+p.codigo+" para "+p.comando.split(/\s+a/i)[1]+" un.":"Consultar "+p.codigo;
  if(!await confirmarNaTela("Tentar novamente?",resumo+"\nO bot vai fechar as telas reconhecidas da tentativa anterior e reiniciar a rotina.","Tentar novamente")) return;
  botao.disabled=true;
  enviando=true;
  atualizarBotoes();
  aviso();
  try{
    const novo=await api({acao:"repetir",id:p.id});
    await trocarAba("operacoes");
    atualizarAcompanhamento(novo);
    el("atual").scrollIntoView?.({block:"nearest"});
    if(pedido) void acompanhar().catch(aviso);
  } catch(e) { aviso(e); botao.disabled=false; }
  finally { enviando=false; atualizarBotoes(); }
}
function mostrar(p, parent) {
  const item = grupo(parent, "item");
  const head = grupo(item, "item-head");
  const info = grupo(head, "item-info");
  const ajuste = p.rotina === "a" || /\sa\d/i.test(p.comando || "");
  const matriz = p.rotina === "pedido_matriz";
  linha(info, matriz ? "Pedido matriz" : ajuste ? "Ajuste de estoque" : "Consulta de saldo", "item-type");
  linha(info, matriz ? "Matriz · Cliente 1" : p.codigo || (p.comando || "").split(/\s/)[0] || "Produto", "item-code");
  const status = ["CONCLUIDA", "SEM_ALTERACAO", "CONFERIDO_MANUALMENTE"].includes(p.status) ? " ok" :
    ["FALHA", "INCERTO", "CANCELADO"].includes(p.status) ? " bad" : "";
  linha(head, labels[p.status] || p.status, "status" + status);

  const r = p.resultado || {};
  if (matriz) {
    try {
      const produtos = JSON.parse(p.comando);
      const lista = grupo(item, "order-list");
      for (const i of produtos) {
        linha(lista, i.codigo);
        linha(lista, i.quantidade + " un.");
      }
    } catch { /* o primeiro retorno da fila pode vir sem o comando */ }
    if (r.documento) metric(grupo(item, "metrics"), "Número do pedido", r.documento);
  } else if (Array.isArray(r.consultas)) {
    for (const c of r.consultas) {
      if (c.status === "CADASTRADO") {
        if (direitos.autcomSaldo && p.rotina === "consulta_saldo") {
          const descricao = p.produto?.descricao?.trim();
          const endereco = p.produto?.endereco?.trim();
          linha(item, descricao || (p.produto ? "Descrição não cadastrada" : "Descrição indisponível"),
                descricao ? "product-name" : "product-name muted");
          const local = grupo(item, "product-place");
          linha(local, "Endereço", "muted");
          linha(local, endereco || (p.produto ? "Não cadastrado" : "Indisponível"),
                endereco ? "product-address" : "muted");
        }
        const metrics = grupo(item, "metrics");
        metric(metrics, "Saldo no ERP", c.saldo + " un.", classeSaldo(c.saldo));
        const nota = (c.contagem || "Data indisponível").replace(/^\[|\]$/g, "");
        const data = /^contado\s+(\d{2}\/\d{2}\/\d{4})$/i.exec(nota);
        metric(metrics, "Última contagem", data ? data[1] : nota.charAt(0).toUpperCase() + nota.slice(1), data ? "count-date" : "count-note");
      } else linha(item, "Item não cadastrado", "item-detail");
    }
  } else if (r.saldo_anterior !== undefined) {
    const metrics = grupo(item, "metrics");
    metric(metrics, "Saldo anterior", r.saldo_anterior + " un.");
    metric(metrics, "Saldo após ajuste", r.saldo_estimado + " un.", classeSaldo(r.saldo_estimado));
  } else if (r.item_inativo) {
    linha(item, "Item " + r.item_inativo + " está inativo.", "item-error");
  } else if (r.item_nao_cadastrado) {
    linha(item, "Item não cadastrado", "item-detail");
  } else if (ajuste) {
    const alvo = /\sa([\d.,]+)/i.exec(p.comando || "")?.[1];
    if (alvo !== undefined) metric(grupo(item, "metrics"), "Quantidade solicitada", alvo + " un.");
  }
  if (p.status === "INCERTO") linha(item, "Confira o ERP antes de reenviar o comando.", "item-detail");
  if (p.detalhe && !r.item_inativo && !["CONCLUIDA", "SEM_ALTERACAO"].includes(p.status)) linha(item, p.detalhe, status === " bad" ? "item-error" : "item-detail");
  if (p.criado_em) linha(item, new Date(p.criado_em).toLocaleString("pt-BR"), "item-time");
  const permitido=matriz?direitos.autcomPedidoMatriz:ajuste?direitos.autcomAjuste:direitos.autcomSaldo;
  if (p.status==="FALHA" && p.id && permitido) {
    if(p.repetido) linha(item,"Nova tentativa já solicitada.","item-time");
    else {
      const b=document.createElement("button");
      b.type="button"; b.className="secondary retry"; b.textContent="Tentar novamente";
      b.onclick=()=>repetir(p,b).catch(aviso);
      item.append(b);
    }
  }
}
function mostrarUltimo(p) {
  el("resultado").replaceChildren();
  if (p) mostrar(p, el("resultado"));
  else linha(el("resultado"), "Nenhuma solicitação realizada.", "empty");
}
function limparForm() {
  el("formPanel").hidden = true;
  el("menuOperacoes").hidden = false;
  el("consulta").classList.remove("selected");
  el("ajuste").classList.remove("selected");
  el("matriz").classList.remove("selected");
  extras = []; el("extras").replaceChildren();
  el("codigo").value = "";
  el("qtd").value = "";
}
function atualizarBotoes() {
  const ocupado = Boolean(enviando || carregandoUltimo || pendente);
  el("consulta").disabled = ocupado;
  el("ajuste").disabled = ocupado;
  el("matriz").disabled = ocupado;
  el("adicionar").disabled = Boolean(pendente || enviando || extras.length >= 29);
  for (const item of extras) for (const n of [item.codigo,item.quantidade,item.remover]) n.disabled=Boolean(pendente || enviando);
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
  document.scrollingElement?.scrollTo(0, 0);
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
    el("matriz").hidden = !direitos.autcomPedidoMatriz;
    el("abaRegistros").hidden = !direitos.autcomHistorico;
    await trocarAba("operacoes");
    void saude();
    await carregarUltimo();
  } catch (e) {
    // Um aparelho ainda sem sessão abre normalmente a tela de login.
    if (!automatico || (e.status !== 401 && e.status !== 403)) aviso(e);
  } finally {
    el("senha").value = "";
    exibirSenha(false);
    el("entrar").disabled = false;
    el("entrar").textContent = "Entrar";
  }
}
function exibirSenha(visivel) {
  el("senha").type = visivel ? "text" : "password";
  el("mostrarSenha").setAttribute("aria-pressed", String(visivel));
  el("mostrarSenha").setAttribute("aria-label", visivel ? "Ocultar senha" : "Mostrar senha");
}
el("mostrarSenha").onclick = () => exibirSenha(el("senha").type === "password");
el("loginForm").onsubmit = async e => {
  e.preventDefault();
  if (el("entrar").disabled) return;
  await entrar(el("senha").value.trim());
};
function escolher(r) {
  if (pendente || enviando || confirmando || carregandoUltimo) return;
  if (rotina !== r || el("formPanel").hidden) limparForm();
  rotina = r;
  el("menuOperacoes").hidden = true;
  el("formPanel").hidden = false;
  el("pedidoForm").classList.toggle("matrix", r === "pedido_matriz");
  el("rotulo").textContent = r === "pedido_matriz" ? "Fazer pedido matriz" : r === "a" ? "Ajustar estoque" : "Consultar saldo";
  el("qtdLabel").textContent = r === "pedido_matriz" ? "Quantidade" : "Quantidade física contada";
  el("extras").hidden = el("adicionar").hidden = r !== "pedido_matriz";
  el("matriz").classList.toggle("selected", r === "pedido_matriz");
  el("qtdBox").hidden = r === "consulta_saldo";
  el("qtd").required = r !== "consulta_saldo";
  el("consulta").classList.toggle("selected", r === "consulta_saldo");
  el("ajuste").classList.toggle("selected", r === "a");
  el("codigo").focus();
}
el("consulta").onclick = () => escolher("consulta_saldo");
el("ajuste").onclick = () => escolher("a");
el("matriz").onclick = () => escolher("pedido_matriz");
el("adicionar").onclick = () => {
  if (extras.length >= 29 || pendente || enviando || confirmando) return;
  const row = grupo(el("extras"), "order-row");
  const make = (label, pattern, inputmode) => {
    const wrap = grupo(row, "order-field");
    const cap = document.createElement("label"); cap.textContent = label;
    const input = document.createElement("input"); input.required = true; input.pattern = pattern; input.inputMode = inputmode;
    cap.append(input); wrap.append(cap); return input;
  };
  const codigo=make("Código", "[0-9]{1,12}", "numeric");
  const quantidade=make("Quantidade", "[0-9]{1,6}([.,][0-9]{1,3})?", "decimal");
  const remover=document.createElement("button"); remover.type="button"; remover.className="text-button"; remover.textContent="×"; remover.setAttribute("aria-label", "Remover produto"); row.append(remover);
  const item={codigo,quantidade,remover}; extras.push(item);
  remover.onclick=()=>{if(pendente || enviando || confirmando)return; extras=extras.filter(i=>i!==item); row.remove(); atualizarBotoes();};
  atualizarBotoes(); codigo.focus();
};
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
    if (operacao === "pedido_matriz") {
      const itens = [{codigo,quantidade}, ...extras.map(i=>({codigo:i.codigo.value,quantidade:i.quantidade.value}))];
      if (itens.some(i=>!/^\d{1,12}$/.test(i.codigo) || Number(i.codigo)<=0 || !/^\d{1,6}([.,]\d{1,3})?$/.test(i.quantidade) || !(Number(i.quantidade.replace(",","."))>0 && Number(i.quantidade.replace(",","."))<=100000)) || new Set(itens.map(i=>Number(i.codigo))).size!==itens.length) {
        aviso(new Error("Informe códigos diferentes e quantidades positivas (até 100.000).")); return;
      }
      if (!await confirmarNaTela("Confirmar pedido matriz", itens.map(i=>i.codigo+" · "+i.quantidade+" un.").join("\n")+"\nEmitir um único pedido no ERP para o cliente 1?", "Emitir pedido")) return;
      pendente={acao:"enviar",id:crypto.randomUUID(),rotina:operacao,itens};
    } else pendente = { acao: "enviar", id: crypto.randomUUID(), rotina: operacao, codigo, ...(operacao === "a" ? { quantidade } : {}) };
  }
  enviando = true;
  atualizarBotoes();
  el("enviar").textContent = "Enviando…";
  try {
    const r = await api(pendente);
    const recebido = { ...r, rotina: pendente.rotina, codigo: pendente.codigo || pendente.itens?.[0]?.codigo, status: r.status || "NA_FILA" };
    pendente = null;
    el("enviar").textContent = "Enviar ao Autcom";
    if (recebido.rotina==="a") {
      el("codigo").value="";
      el("qtd").value="";
    } else limparForm();
    // Substitui a solicitação anterior somente após o servidor aceitar a nova.
    atualizarAcompanhamento(recebido);
    if (recebido.rotina!=="a") el("atual").scrollIntoView?.({block:"nearest"});
    // Não bloqueia o próximo envio enquanto o ERP processa a fila.
    if (pedido) void acompanhar().catch(aviso);
  } catch (e) {
    aviso(e);
    if (pendente) el("enviar").textContent = "Tentar enviar o mesmo pedido";
  } finally {
    enviando = false;
    atualizarBotoes();
    if (!pendente && rotina==="a" && aba==="operacoes") el("codigo").focus();
  }
};

el("abaOperacoes").onclick = () => trocarAba("operacoes").catch(aviso);
el("abaRegistros").onclick = () => trocarAba("registros").catch(aviso);
async function atualizar(botao, buscar) {
  if (botao.disabled) return;
  botao.disabled = true;
  botao.setAttribute("aria-busy","true");
  try { aviso(); await buscar(); } catch (erro) { aviso(erro); }
  finally { botao.disabled = false; botao.setAttribute("aria-busy","false"); }
}
el("atualizarUltimo").onclick = () => atualizar(el("atualizarUltimo"), carregarUltimo);
el("recarregar").onclick = () => atualizar(el("recarregar"), historico);
el("sair").onclick = async () => {
  if (confirmando || enviando) return;
  if ((pedido || pendente) && !await confirmarNaTela("Sair do aplicativo", "Há solicitação sem confirmação final. Sair não cancela a operação.", "Sair")) return;
  try {
    await api({ acao: "sair" });
    pararSaude();
    clearTimeout(expirarSinal);
    location.reload();
  } catch (e) { aviso(e); }
};

// Verifica a sessão gravada no aparelho antes de solicitar a senha.
void entrar(undefined, true);
