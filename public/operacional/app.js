const el=id=>document.getElementById(id);
let senha="", rotina="", pedido=null, intervalo=null, pendente=null, direitos={}, confirmando=false, enviando=false;
const labels={NA_FILA:"Na fila",ENVIADO:"Aguardando ERP",EXECUTANDO:"Executando",CONCLUIDA:"Concluído",SEM_ALTERACAO:"Sem alteração",FALHA:"Falha",INCERTO:"Conferência necessária — não repita",CANCELADO:"Cancelado",CONFERIDO_MANUALMENTE:"Conferido manualmente"};
const ativos=["NA_FILA","ENVIADO","EXECUTANDO"];
async function api(body) {
  const resposta=await fetch("/api/autcom-app",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+senha},body:JSON.stringify(body),cache:"no-store"});
  const dados=await resposta.json();
  if(!resposta.ok) throw new Error(dados.erro||"Serviço indisponível");
  return dados;
}
// A confirmação fica dentro da página: WebViews Android podem suprimir
// window.confirm quando não há WebChromeClient configurado.
function confirmarNaTela(titulo, mensagem, aceitar) {
  if(confirmando)return Promise.resolve(false);
  confirmando=true;
  const foco=document.activeElement;
  const modal=el("confirmacao");
  el("confirmacaoTitulo").textContent=titulo;
  el("confirmacaoTexto").textContent=mensagem;
  el("aceitarConfirmacao").textContent=aceitar;
  modal.hidden=false;
  el("cancelarConfirmacao").focus();
  return new Promise(resolve=>{
    function fechar(ok){
      modal.hidden=true;
      el("cancelarConfirmacao").onclick=null;
      el("aceitarConfirmacao").onclick=null;
      document.removeEventListener("keydown",tecla);
      confirmando=false;
      foco?.focus();
      resolve(ok);
    }
    function tecla(e){if(e.key==="Escape"){e.preventDefault();fechar(false)}}
    el("cancelarConfirmacao").onclick=()=>fechar(false);
    el("aceitarConfirmacao").onclick=()=>fechar(true);
    document.addEventListener("keydown",tecla);
  });
}
function aviso(e){el("erro").textContent=e?.message||""}
function linha(parent,texto,classe){const item=document.createElement("div");item.textContent=texto;if(classe)item.className=classe;parent.append(item)}
function mostrar(p,parent){
  const item=document.createElement("div");item.className="item";parent.append(item);
  linha(item,p.comando);linha(item,labels[p.status]||p.status,["CONCLUIDA","SEM_ALTERACAO"].includes(p.status)?"status ok":["FALHA","INCERTO","CANCELADO"].includes(p.status)?"status bad":"status");
  const r=p.resultado||{};
  if(r.consultas)for(const c of r.consultas){linha(item,c.codigo+" · "+(c.status==="CADASTRADO"?c.saldo+" un.":"Não cadastrado"),"saldo");linha(item,c.contagem||"Data indisponível")}
  else if(r.saldo_anterior!==undefined){linha(item,"Saldo anterior: "+r.saldo_anterior);linha(item,"Saldo após ajuste: "+r.saldo_estimado)}
  else if(r.item_nao_cadastrado)linha(item,"Item não cadastrado");
  if(p.detalhe&&!["CONCLUIDA","SEM_ALTERACAO"].includes(p.status))linha(item,p.detalhe);
  if(p.criado_em)linha(item,new Date(p.criado_em).toLocaleString("pt-BR"),"eyebrow");
}
async function historico(){if(!direitos.autcomHistorico)return;const r=await api({acao:"historico"});el("historico").replaceChildren();if(!r.pedidos.length)linha(el("historico"),"Nenhuma operação");r.pedidos.forEach(p=>mostrar(p,el("historico")))}
async function acompanhar(){
  if(!pedido)return;
  const r=await api({acao:"pedido",id:pedido});
  const p=r.pedidos[0];if(!p)return;
  el("atual").hidden=false;el("resultado").replaceChildren();mostrar(p,el("resultado"));
  if(!ativos.includes(p.status)){clearInterval(intervalo);intervalo=null;pedido=null;el("enviar").disabled=false;await historico()}
}
el("loginForm").onsubmit=async e=>{e.preventDefault();aviso();senha=el("senha").value.trim();try{const r=await api({acao:"entrar"});direitos=r.direitos;el("senha").value="";el("nome").textContent="Olá, "+r.nome;el("login").hidden=true;el("operacoes").hidden=false;el("sair").hidden=false;el("consulta").hidden=!direitos.autcomSaldo;el("ajuste").hidden=!direitos.autcomAjuste;el("historicoPanel").hidden=!direitos.autcomHistorico;await historico()}catch(e){senha="";aviso(e)}}
function escolher(r){if(pedido||pendente||enviando||confirmando)return;rotina=r;el("formPanel").hidden=false;el("rotulo").textContent=r==="a"?"Ajustar estoque":"Consultar saldo";el("qtdBox").hidden=r!=="a";el("qtd").required=r==="a";el("codigo").focus()}
el("consulta").onclick=()=>escolher("consulta_saldo");el("ajuste").onclick=()=>escolher("a");
el("pedidoForm").onsubmit=async e=>{e.preventDefault();if(pedido||enviando||confirmando)return;aviso();const codigo=el("codigo").value,quantidade=el("qtd").value;
 if(!pendente){
   if(rotina==="a"&&!await confirmarNaTela("Confirmar ajuste de estoque","Produto "+codigo+" · quantidade física contada: "+quantidade+" un. O Autcom ajustará o estoque para esse saldo.","Confirmar ajuste"))return;
   pendente={acao:"enviar",id:crypto.randomUUID(),rotina,codigo,...(rotina==="a"?{quantidade}:{})};
 }
 enviando=true;
 el("enviar").disabled=true;
 el("enviar").textContent="Enviando…";
 try{const r=await api(pendente);pedido=r.id;pendente=null;el("enviar").textContent="Enviar ao Autcom";await acompanhar();if(pedido)intervalo=setInterval(()=>acompanhar().catch(aviso),3000)}
 catch(e){aviso(e);if(pendente){el("enviar").textContent="Tentar enviar o mesmo pedido";el("enviar").disabled=false}else if(pedido&&!intervalo)intervalo=setInterval(()=>acompanhar().catch(aviso),3000)}
 finally{enviando=false}
};
el("recarregar").onclick=()=>historico().catch(aviso);
el("sair").onclick=async()=>{if(confirmando||enviando)return;if((pedido||pendente)&&!await confirmarNaTela("Sair do aplicativo","Há uma solicitação sem confirmação final. Sair não cancela a operação.","Sair"))return;location.reload()};
