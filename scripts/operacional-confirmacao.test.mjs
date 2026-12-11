import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const script=readFileSync(new URL("../public/operacional/app.js",import.meta.url),"utf8");

function app() {
  const nodes=new Map();
  const node=()=>({hidden:true,value:"",textContent:"",disabled:false,focus(){},append(){},replaceChildren(){}});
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
      if(body.acao==="entrar")resp={nome:"Operador",direitos:{autcomSaldo:true,autcomAjuste:true,autcomHistorico:false}};
      if(body.acao==="enviar"){pedido=body;resp={id:body.id}}
      if(body.acao==="pedido")resp={pedidos:[{id:pedido.id,comando:pedido.codigo,status:"CONCLUIDA"}]};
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
