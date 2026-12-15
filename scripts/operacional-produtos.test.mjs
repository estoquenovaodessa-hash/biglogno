import test from "node:test";
import assert from "node:assert/strict";
import { completarSaldos } from "../src/lib/autcom-app-produtos.server.ts";
const consulta={rotina:"consulta_saldo", codigo:"00475", resultado:{consultas:[
  {codigo:"00475", status:"CADASTRADO", saldo:"1", contagem:"contado 10/12/2026"}
]}};
test("busca única no histórico, não entrega outros campos e mantém o resultado do ERP",async()=>{
  const ajuste={...consulta,rotina:"a"};
  let chamadas=0;
  const lista=await completarSaldos([consulta,ajuste,consulta],async codigos=>{
    chamadas++;
    assert.deepEqual(codigos,["00475"]);
    return [{codigo:"00475",descricao:"ARRUELA",endereco:"AR04D5",extra:"interno"}];
  });
  assert.equal(chamadas,1);
  assert.deepEqual(lista[0].produto,{descricao:"ARRUELA",endereco:"AR04D5"});
  assert.equal(lista[0].resultado,consulta.resultado);
  assert.equal(lista[1],ajuste);
  assert.deepEqual(lista[0],lista[2]);
});
test("pedido em fila e item não cadastrado não consultam o cadastro",async()=>{
  let chamadas=0;
  await completarSaldos([{...consulta,resultado:null},{...consulta,resultado:{consultas:[{status:"NAO_CADASTRADO"}]}}],async()=>{chamadas++;return []});
  assert.equal(chamadas,0);
});
test("cadastro ausente e falha de rede não apagam o saldo",async()=>{
  const [a]=await completarSaldos([consulta],async()=>[]);
  assert.deepEqual(a.produto,{descricao:null,endereco:null});
  assert.equal(a.resultado,consulta.resultado);
  const [b]=await completarSaldos([consulta],async()=>{throw Error("timeout")});
  assert.equal(b,consulta);
});
