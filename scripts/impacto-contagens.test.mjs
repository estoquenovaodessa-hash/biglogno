import test from "node:test";
import assert from "node:assert/strict";
import { calcularImpacto } from "../src/lib/impacto-contagens.mjs";
test("reativação",()=>assert.deepEqual(calcularImpacto(0,2,10),{recuperadas:2,eliminadas:0,reativado:true,valorRecuperado:20,valorEliminado:0,precificado:true}));
test("saldo negativo não é disponibilidade",()=>assert.equal(calcularImpacto(-5,2,10).valorRecuperado,20));
test("regularização sem disponibilidade",()=>assert.equal(calcularImpacto(-5,0,10).valorRecuperado,0));
test("eliminação de disponibilidade fictícia",()=>assert.equal(calcularImpacto(5,-2,10).valorEliminado,50));
test("preço ausente ou zerado",()=>{assert.equal(calcularImpacto(0,2,null).valorRecuperado,null);assert.equal(calcularImpacto(0,2,0).precificado,false)});
test("saldo ausente não equivale a zero",()=>assert.equal(calcularImpacto(null,2,10),null));
