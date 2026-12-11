import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const script=readFileSync(new URL("../public/operacional/app.js",import.meta.url),"utf8");

function app(ultimo = null, direitoHistorico = true) {
  const nodes=new Map();
  const node=()=>({hidden:true,value:"",textContent:"",disabled:false,children:[],focus(){},
    classList:{remove(){},toggle(){}},setAttribute(){},append(item){this.children.push(item)},replaceChildren(){this.children=[]}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
  const chamadas=[];
  let pedido;
  const context={
    document:{getElementById:get,createElement:node,addEventListener(){},removeEventListener(){}},
    crypto:{randomUUID}, clearInterval(){},setInterval(){return 1;},
    fetch:async (url,opts)=>{
      const body=JSON.parse(opts.body);
      chamadas.push(body);
      let resp={};
      if(body.acao==="entrar")resp={nome:"Operador",direitos:{autcomSaldo:true,autcomAjuste:true,autcomHistorico:direitoHistorico}};
      if(body.acao==="ultimo")resp={pedidos:ultimo?[ultimo]:[]};
      if(body.acao==="historico")resp={pedidos:ultimo?[ultimo]:[]};
      if(body.acao==="enviar"){pedido=body;resp={id:body.id,status:"NA_FILA",comando:body.codigo}}
      if(body.acao==="pedido")resp={pedidos:[{id:pedido?.id||ultimo.id,codigo:pedido?.codigo||ultimo.codigo,rotina:pedido?.rotina||ultimo.rotina,comando:pedido?.codigo||ultimo.comando,status:"CONCLUIDA"}]};
      return {ok:true,json:async()=>resp};
    }
    // Sem window.confirm, como acontece no WebView sem WebChromeClient.
  };
  runInNewContext(script,context);
  const submit={preventDefault(){}};
  return {get,chamadas,submit};
}

test("ajuste exibe confirmação no Android e envia só depois da aprovação explícita",async()=>{
  const {get,chamadas,submit}=app();
  await get("loginForm").onsubmit(submit);
  get("ajuste").onclick();
  get("codigo").value="46719";
  get("qtd").value="3";
  const cancelado=get("pedidoForm").onsubmit(submit);
  assert.equal(get("confirmacao").hidden,false);
  assert.match(get("confirmacaoTexto").textContent,/46719.*3 un/);
  assert.equal(chamadas.filter(c=>c.acao==="enviar").length,0);
  get("cancelarConfirmacao").onclick();
  await cancelado;
  assert.equal(chamadas.filter(c=>c.acao==="enviar").length,0);

  const confirmado=get("pedidoForm").onsubmit(submit);
  get("aceitarConfirmacao").onclick();
  await confirmado;
  const enviados=chamadas.filter(c=>c.acao==="enviar");
  assert.equal(enviados.length,1);
  assert.equal(enviados[0].rotina,"a");
  assert.equal(enviados[0].quantidade,"3");
  assert.equal(get("confirmacao").hidden,true);
  assert.equal(get("enviar").disabled,false);
});

test("consulta permanece direta, sem pedir confirmação",async()=>{
  const {get,chamadas,submit}=app();
  await get("loginForm").onsubmit(submit);
  get("consulta").onclick();
  get("codigo").value="46719";
  await get("pedidoForm").onsubmit(submit);
  const enviados=chamadas.filter(c=>c.acao==="enviar");
  assert.equal(enviados.length,1);
  assert.equal(enviados[0].rotina,"consulta_saldo");
  assert.equal(get("confirmacao").hidden,true);
});

function texto(n) { return [n.textContent,...n.children.map(texto)].join(" "); }

test("a última solicitação permanece ao entrar e só é substituída após novo envio",async()=>{
  const antigo={id:"anterior",codigo:"15230",rotina:"consulta_saldo",comando:"15230 - 1",status:"CONCLUIDA"};
  const {get,chamadas,submit}=app(antigo);
  await get("loginForm").onsubmit(submit);
  assert.match(texto(get("resultado")),/15230/);
  assert.equal(get("historicoPanel").hidden,true);
  assert.equal(chamadas.filter(c=>c.acao==="historico").length,0);
  get("ajuste").onclick();
  get("codigo").value="46719"; get("qtd").value="3";
  const cancelar=get("pedidoForm").onsubmit(submit);
  get("cancelarConfirmacao").onclick(); await cancelar;
  assert.match(texto(get("resultado")),/15230/);
  const confirmar=get("pedidoForm").onsubmit(submit);
  get("aceitarConfirmacao").onclick(); await confirmar;
  assert.match(texto(get("resultado")),/46719/);
  assert.doesNotMatch(texto(get("resultado")),/15230/);
  assert.equal(get("formPanel").hidden,true);
  await get("abaRegistros").onclick();
  assert.equal(get("telaOperacoes").hidden,true);
  assert.equal(get("historicoPanel").hidden,false);
  assert.match(texto(get("historico")),/15230/);
  await get("abaOperacoes").onclick();
  assert.equal(get("historicoPanel").hidden,true);
  assert.match(texto(get("resultado")),/46719/);
});

test("sem direito de histórico, a última solicitação continua acessível e registros não aparecem",async()=>{
  const {get,chamadas,submit}=app({id:"anterior",codigo:"46719",rotina:"consulta_saldo",status:"CONCLUIDA"},false);
  await get("loginForm").onsubmit(submit);
  assert.equal(get("abaRegistros").hidden,true);
  assert.match(texto(get("resultado")),/46719/);
  await get("abaRegistros").onclick();
  assert.equal(chamadas.filter(c=>c.acao==="historico").length,0);
});

test("retoma uma solicitação que estava em andamento antes de reabrir o app",async()=>{
  const {get,submit}=app({id:"anterior",codigo:"46719",rotina:"a",comando:"46719 a3",status:"EXECUTANDO"});
  await get("loginForm").onsubmit(submit);
  assert.equal(get("consulta").disabled,true);
  assert.match(texto(get("resultado")),/Executando/);
  await get("atualizarUltimo").onclick();
  assert.equal(get("consulta").disabled,false);
  assert.match(texto(get("resultado")),/Concluído/);
});
