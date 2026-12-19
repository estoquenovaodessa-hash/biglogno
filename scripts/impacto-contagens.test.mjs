import test from "node:test";
import assert from "node:assert/strict";
import { calcularImpacto } from "../src/lib/impacto-contagens.mjs";
test("reativação",()=>assert.deepEqual(calcularImpacto(0,2,10),{recuperadas:2,eliminadas:0,reativado:true,valorRecuperado:20,valorEliminado:0,precificado:true}));
test("saldo negativo não é disponibilidade",()=>assert.equal(calcularImpacto(-5,2,10).valorRecuperado,20));
test("regularização sem disponibilidade",()=>assert.equal(calcularImpacto(-5,0,10).valorRecuperado,0));
test("eliminação de disponibilidade fictícia",()=>assert.equal(calcularImpacto(5,-2,10).valorEliminado,50));
test("preço ausente ou zerado",()=>{assert.equal(calcularImpacto(0,2,null).valorRecuperado,null);assert.equal(calcularImpacto(0,2,0).precificado,false)});
test("saldo ausente não equivale a zero",()=>assert.equal(calcularImpacto(null,2,10),null));

import {resumir, diaSP,inicioSemana} from "../src/lib/impacto-painel.ts";
const base={codigo:"00001",saldo_anterior:-1,saldo_atual:2,preco:5,valor_recuperado:10,valor_eliminado:0,ocorrido_em:"2026-12-01T02:59:00Z",estimado:true};
const depois={...base,saldo_anterior:2,saldo_atual:3,valor_recuperado:5,ocorrido_em:"2026-12-01T03:00:00Z"};
test("São Paulo e segunda-feira como início da semana",()=>{
  assert.equal(diaSP(base.ocorrido_em),"2026-11-30");
  assert.equal(inicioSemana("2026-12-06"),"2026-11-30");
});
test("última por produto é posterior ao filtro inclusivo",()=>{
  const rs=[base,depois];
  assert.equal(resumir(rs,"","",false,"dia").recuperado,5);
  assert.equal(resumir(rs,"2026-11-30","2026-11-30",false,"dia").reativado,10);
  const tudo=resumir(rs,"","",true,"semana");
  assert.equal(tudo.produtos,1);
  assert.deepEqual(tudo.serie,[{dia:"2026-11-30",valor:15}]);
});
test("sem preço indica cobertura, não inventa valor",()=>{
  const r=resumir([{...base,preco:null,valor_recuperado:null}],"","",false,"dia");
  assert.equal(r.reativos,1);assert.equal(r.semPreco,1);assert.equal(r.linhas[0].valor,null);
});
