import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const script=readFileSync(new URL("../public/operacional/app.js",import.meta.url),"utf8");

async function app(ultimo = null, direitoHistorico = true, sessaoGravada = false, statusPedido = "CONCLUIDA", vivo=null) {
  const nodes=new Map();
  const node=()=>({hidden:true,value:"",textContent:"",disabled:false,children:[],focus(){},
    classList:{remove(){},toggle(){}},setAttribute(){},append(item){this.children.push(item)},replaceChildren(){this.children=[]}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
  const chamadas=[];
  let pedido;
  let cookie = sessaoGravada;
  let recarregou = false;
  const authHeaders = [];
  const timers=new Map(), eventos={};
  let n=0;
  const context={
    AbortController, setTimeout(fn,ms){timers.set(++n,{fn,ms});return n;},
    clearTimeout(id){timers.delete(id);},
    ...(vivo && {ReadableStream,TextDecoder}),
    document:{getElementById:get,createElement:node,addEventListener(nome,fn){eventos[nome]=fn;},removeEventListener(){}},
    crypto:{randomUUID}, clearInterval(){},setInterval(){return 1;},
    location:{reload(){recarregou=true}},
    fetch:async (url,opts)=>{
      const body=JSON.parse(opts.body);
      chamadas.push(body);
      authHeaders.push(opts.headers.Authorization);
      if(body.acao==="saude_ao_vivo")return vivo(opts);
      let resp={};
      if(body.acao==="entrar"){
        if(!cookie && !opts.headers.Authorization) return {ok:false,status:401,json:async()=>({erro:"Acesso inválido"})};
        cookie=true;
        resp={nome:"Operador",direitos:{autcomSaldo:true,autcomAjuste:true,autcomHistorico:direitoHistorico,autcomPedidoMatriz:true}};
      }
      if(body.acao==="repetir"){pedido={...ultimo,id:randomUUID()};resp={...pedido,status:"NA_FILA"};}
      if(body.acao==="saude")resp={estado:{fila:"ativa",autcom:"logado",whatsapp:"conectado",sincronizado:true,ocupado:false,pendentes:0},validade:45000};
      if(body.acao==="sair"){cookie=false;resp={ok:true}}
      if(body.acao==="ultimo")resp={pedidos:ultimo?[ultimo]:[]};
      if(body.acao==="historico")resp={pedidos:ultimo?[ultimo]:[]};
      if(body.acao==="enviar"){pedido=body;resp={id:body.id,status:"NA_FILA",comando:body.codigo}}
      if(body.acao==="pedido")resp={pedidos:[{id:pedido?.id||ultimo.id,codigo:pedido?.codigo||ultimo.codigo,rotina:pedido?.rotina||ultimo.rotina,comando:pedido?.codigo||ultimo.comando,status:statusPedido}]};
      return {ok:true,json:async()=>resp};
    }
    // Sem window.confirm, como acontece no WebView sem WebChromeClient.
  };
  runInNewContext(script,context);
  const submit={preventDefault(){}};
  // Deixa o teste de restauração automática terminar antes de interagir.
  await new Promise(resolve=>setImmediate(resolve));
  get("senha").value="senha-teste";
  return {get,chamadas,submit,authHeaders,timers,eventos,doc:context.document,session:()=>cookie,recarregou:()=>recarregou};
}

test("ajuste exibe confirmação no Android e envia só depois da aprovação explícita",async()=>{
  const {get,chamadas,submit}=await app();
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
  const {get,chamadas,submit}=await app();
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
  const {get,chamadas,submit}=await app(antigo);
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
  assert.equal(get("formPanel").hidden,false);
  await get("abaRegistros").onclick();
  assert.equal(get("telaOperacoes").hidden,true);
  assert.equal(get("historicoPanel").hidden,false);
  assert.match(texto(get("historico")),/15230/);
  await get("abaOperacoes").onclick();
  assert.equal(get("historicoPanel").hidden,true);
  assert.match(texto(get("resultado")),/46719/);
});

test("sem direito de histórico, a última solicitação continua acessível e registros não aparecem",async()=>{
  const {get,chamadas,submit}=await app({id:"anterior",codigo:"46719",rotina:"consulta_saldo",status:"CONCLUIDA"},false);
  await get("loginForm").onsubmit(submit);
  assert.equal(get("abaRegistros").hidden,true);
  assert.match(texto(get("resultado")),/46719/);
  await get("abaRegistros").onclick();
  assert.equal(chamadas.filter(c=>c.acao==="historico").length,0);
});

test("retoma uma solicitação que estava em andamento antes de reabrir o app",async()=>{
  const {get,submit}=await app({id:"anterior",codigo:"46719",rotina:"a",comando:"46719 a3",status:"EXECUTANDO"});
  await get("loginForm").onsubmit(submit);
  assert.equal(get("consulta").disabled,false);
  assert.match(texto(get("resultado")),/Executando/);
  await get("atualizarUltimo").onclick();
  assert.equal(get("consulta").disabled,false);
  assert.match(texto(get("resultado")),/Concluído/);
});

test("restaura a sessão do aparelho sem pedir senha e permite sair",async()=>{
  const {get,chamadas,authHeaders,session,recarregou}=await app(null,true,true);
  assert.equal(get("operacoes").hidden,false);
  assert.equal(get("login").hidden,true);
  assert.equal(authHeaders.every(v=>v===undefined),true);
  assert.equal(chamadas.some(c=>c.acao==="ultimo"),true);
  await get("sair").onclick();
  assert.equal(session(),false);
  assert.equal(recarregou(),true);
});

test("primeiro login envia senha uma vez, demais chamadas usam sessão",async()=>{
  const {get,submit,chamadas,authHeaders,session}=await app();
  await get("loginForm").onsubmit(submit);
  assert.equal(session(),true);
  assert.equal(get("senha").value,"");
  assert.equal(authHeaders.filter(Boolean).length,1);
  get("consulta").onclick(); get("codigo").value="46719";
  await get("pedidoForm").onsubmit(submit);
  assert.equal(authHeaders.filter(Boolean).length,1);
  assert.equal(chamadas.some(c=>c.acao==="enviar"),true);
});

test("aceita três ajustes consecutivos mesmo com o primeiro executando e mantém o último",async()=>{
  const {get,chamadas,submit}=await app(null,true,false,"EXECUTANDO");
  await get("loginForm").onsubmit(submit);
  get("ajuste").onclick();
  for (const codigo of ["46719","15230","52274"]) {
    assert.equal(get("formPanel").hidden,false);
    assert.equal(get("menuOperacoes").hidden,true);
    assert.equal(get("codigo").value,"");
    assert.equal(get("qtd").value,"");
    assert.equal(get("enviar").disabled,false);
    get("codigo").value=codigo; get("qtd").value="3";
    const confirmar=get("pedidoForm").onsubmit(submit);
    get("aceitarConfirmacao").onclick(); await confirmar;
    assert.match(texto(get("resultado")),new RegExp(codigo));
  }
  const enviados=chamadas.filter(c=>c.acao==="enviar");
  assert.equal(enviados.length,3);
  assert.equal(new Set(enviados.map(c=>c.id)).size,3);
  assert.doesNotMatch(texto(get("resultado")),/46719|15230/);
});


test("pedido matriz aceita múltiplos produtos em uma única solicitação",async()=>{
  const {get,chamadas,submit}=await app();
  await get("loginForm").onsubmit(submit);
  assert.equal(get("matriz").hidden,false);
  get("matriz").onclick();
  get("codigo").value="46719";get("qtd").value="3";
  get("adicionar").onclick();
  const row=get("extras").children[0];
  row.children[0].children[0].children[0].value="52274";
  row.children[1].children[0].children[0].value="2";
  const enviar=get("pedidoForm").onsubmit(submit);
  assert.match(get("confirmacaoTexto").textContent,/46719.*3 un/);
  assert.match(get("confirmacaoTexto").textContent,/52274.*2 un/);
  assert.equal(chamadas.filter(c=>c.acao==="enviar").length,0);
  get("aceitarConfirmacao").onclick(); await enviar;
  const pedidos=chamadas.filter(c=>c.acao==="enviar");
  assert.equal(pedidos.length,1);
  assert.equal(pedidos[0].rotina,"pedido_matriz");
  assert.deepEqual(pedidos[0].itens,[{codigo:"46719",quantidade:"3"},{codigo:"52274",quantidade:"2"}]);
});

test("a senha volta a ficar oculta após entrar e o formulário fecha sem enviar",async()=>{
  const {get,chamadas,submit}=await app();
  assert.equal(get("senha").type,"password");
  get("mostrarSenha").onclick();
  assert.equal(get("senha").type,"text");
  await get("loginForm").onsubmit(submit);
  assert.equal(get("senha").type,"password");
  assert.equal(get("senha").value,"");
  for(const acao of ["consulta","ajuste","matriz"]){
    get(acao).onclick();
    assert.equal(get("menuOperacoes").hidden,true);
    assert.equal(get("formPanel").hidden,false);
    get("fecharForm").onclick();
    assert.equal(get("menuOperacoes").hidden,false);
    assert.equal(get("formPanel").hidden,true);
  }
  assert.equal(chamadas.some(c=>c.acao==="enviar"),false);
});

test("consulta mostra saldo e última contagem juntos e distingue ausência de indisponibilidade",async()=>{
  for(const [contagem,esperado] of [["[contado 23/10/2026]","23/10/2026"],["[sem contagem]","Sem contagem"],[null,"Data indisponível"]]){
    const {get,submit}=await app({rotina:"consulta_saldo",codigo:"46719",status:"CONCLUIDA",
      resultado:{consultas:[{status:"CADASTRADO",saldo:3,contagem}]}});
    await get("loginForm").onsubmit(submit);
    const painel=get("resultado").children[0].children.find(n=>n.className==="metrics");
    assert.deepEqual(painel.children.map(m=>m.children[1].textContent),["3 un.",esperado]);
  }
});

test("saldo mostra os quatro campos no último pedido e em Registros, sem HTML", async () => {
  const {get,submit}=await app({rotina:"consulta_saldo",codigo:"46719",status:"CONCLUIDA",
    produto:{descricao:"CONTATOR <A>",endereco:"AR09F3"},
    resultado:{consultas:[{status:"CADASTRADO",saldo:"0",contagem:"contado 23/10/2026"}]}});
  await get("loginForm").onsubmit(submit);
  await get("abaRegistros").onclick();
  const textos = n => [n.textContent,...n.children.flatMap(textos)];
  for (const id of ["resultado","historico"]) {
    const valores=textos(get(id));
    for (const t of ["CONTATOR <A>","AR09F3","0 un.","23/10/2026"]) assert.ok(valores.includes(t), t);
  }
});

test("repetir reenvia apenas o ID original, exige confirmação e não apaga um ajuste em digitação",async()=>{
  const ultimo={id:randomUUID(),rotina:"a",comando:"00475 a3",codigo:"00475",status:"FALHA"};
  const {get,chamadas,submit}=await app(ultimo);
  await get("loginForm").onsubmit(submit);
  assert.equal(get("saudeTitulo").textContent,"Bot pronto para operar");
  get("ajuste").onclick();
  get("codigo").value="22222";
  const botao=get("resultado").children[0].children.at(-1);
  assert.equal(botao.textContent,"Tentar novamente");
  const cancelar=botao.onclick();
  get("cancelarConfirmacao").onclick();
  await cancelar;
  assert.equal(chamadas.filter(c=>c.acao==="repetir").length,0);
  const confirmar=botao.onclick();
  get("aceitarConfirmacao").onclick();
  await confirmar;
  assert.deepEqual(chamadas.filter(c=>c.acao==="repetir"),[{acao:"repetir",id:ultimo.id}]);
  assert.equal(get("codigo").value,"22222");
});
test("não oferece repetição em status incerto, em execução, concluído ou já repetido",async()=>{
  for(const status of ["INCERTO","EXECUTANDO","CONCLUIDA","FALHA"]){
    const {get,submit}=await app({id:randomUUID(),codigo:"46719",rotina:"a",status,repetido:status==="FALHA"});
    await get("loginForm").onsubmit(submit);
    assert.doesNotMatch(texto(get("resultado")),/Tentar novamente/);
  }
});

import { acompanharSinal, amostra } from "../src/lib/autcom-sinal.server.ts";
const ciclo=()=>new Promise(r=>setImmediate(r));
const linha=(whatsapp="conectado",ms=0)=>({estado:{fila:"ativa",autcom:"logado",whatsapp,
  sincronizado:true,ocupado:false,pendentes:0},atualizado_em:new Date(Date.now()+ms).toISOString()});

test("sinal chega sem polling, descarta foto antiga e encerra ao ocultar a tela",async()=>{
  const inicial=linha("conectado",-2000);
  let evento, encerrar, cancelados=0;
  function vivo({signal}){
    return acompanharSinal(signal,async()=>inicial,s=>s,(emitir,pronto,fechar)=>{
      evento=emitir;encerrar=fechar;pronto();
      return ()=>cancelados++;
    });
  }
  const {get,doc,eventos,chamadas,timers}=await app(null,true,true,"CONCLUIDA",vivo);
  assert.equal(get("saudeTitulo").textContent,"Bot pronto para operar");
  evento(linha("desconectado",-1000));
  evento(inicial);
  await ciclo();
  assert.equal(get("saudeNota").textContent,"WhatsApp: Desconectado");
  evento(linha());
  await ciclo();
  assert.equal(get("saudeTitulo").textContent,"Bot pronto para operar");
  assert.equal(chamadas.filter(c=>c.acao==="saude").length,0);
  doc.hidden=true;
  eventos.visibilitychange();
  assert.equal(cancelados,1);
  doc.hidden=false;
  eventos.visibilitychange();
  await ciclo();
  assert.equal(chamadas.filter(c=>c.acao==="saude_ao_vivo").length,2);
  encerrar();
  await ciclo();
  const reserva=[...timers.values()].find(t=>t.ms===0);
  assert.ok(reserva);
  await reserva.fn();
  assert.equal(chamadas.filter(c=>c.acao==="saude").length,1);
  assert.ok([...timers.values()].some(t=>t.ms===2000));
});

test("sinal vencido nunca indica pronto, inclusive se a conexão ficar aberta",async()=>{
  const atrasado=amostra(linha("conectado",-19000),s=>s);
  assert.equal(atrasado.validade,0);
  assert.equal(atrasado.estado,null);
  const {timers,get}=await app(null,true,true);
  const expirar=[...timers.values()].find(t=>t.ms>17000 && t.ms<=18000);
  expirar.fn();
  assert.equal(get("saudeTitulo").textContent,"Bot sem sinal");
});

test("recebe SSE fragmentado, ignora resposta velha e não tenta outra vez sem autorização",async()=>{
  let emissor,negado=false;
  const vivo=()=>negado ? new Response(null,{status:403}) : new Response(new ReadableStream({
    start(c){emissor=c;}
  }),{headers:{"content-type":"text/event-stream"}});
  const {get,timers}=await app(null,true,true,"CONCLUIDA",vivo);
  const pacote=x=>"data: "+JSON.stringify(amostra(x,s=>s))+"\n\n";
  const msg=pacote(linha("qr"))+pacote(linha("conectado",-7000));
  emissor.enqueue(new TextEncoder().encode(msg.slice(0,20)));
  emissor.enqueue(new TextEncoder().encode(msg.slice(20)));
  await ciclo();
  assert.equal(get("saudeNota").textContent,"WhatsApp: Aguardando QR");
  negado=true;
  await get("atualizarSaude").onclick();
  assert.equal(get("saudeTitulo").textContent,"Status indisponível");
  assert.equal(timers.size,0);
});
