import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const script=readFileSync(new URL("../public/operacional/tema.js",import.meta.url),"utf8");
const chave="biglogno-operacional-tema";
function iniciar(storage=new Map(), prefersDark=false, indisponivel=false){
  const nodes=new Map();
  const node=()=>({hidden:false,attrs:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,v){this[k]=v}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
  const raiz={dataset:{}}, eventos={};
  const meta=node();
  runInNewContext(script,{
    document:{documentElement:raiz,querySelector:()=>meta,getElementById:get,addEventListener(k,v){eventos[k]=v}},
    localStorage:{getItem(k){if(indisponivel)throw Error("storage");return storage.get(k)},setItem(k,v){if(indisponivel)throw Error("storage");storage.set(k,v)}},
    matchMedia:()=>({matches:prefersDark}),
  });
  eventos.DOMContentLoaded();
  return {raiz,meta,get};
}
test("alternar temas e lembrar a escolha ao reabrir o app",()=>{
  const armazenamento=new Map();
  let tela=iniciar(armazenamento);
  assert.equal(tela.raiz.dataset.theme,"light");
  tela.get("tema").click();
  assert.equal(tela.raiz.dataset.theme,"dark");
  assert.equal(armazenamento.get(chave),"dark");
  assert.equal(tela.get("iconeSol").hidden,false);
  assert.equal(tela.get("tema").attrs["aria-pressed"],"true");
  assert.equal(tela.meta.attrs.content,"#101925");
  tela=iniciar(armazenamento,false);
  assert.equal(tela.raiz.dataset.theme,"dark");
  tela.get("tema").click();
  assert.equal(tela.raiz.dataset.theme,"light");
  assert.equal(armazenamento.get(chave),"light");
  assert.equal(iniciar(armazenamento,true).raiz.dataset.theme,"light");
});
test("primeiro acesso segue o dispositivo e storage indisponível não impede alternância",()=>{
  const tela=iniciar(new Map(),true,true);
  assert.equal(tela.raiz.dataset.theme,"dark");
  tela.get("tema").click();
  assert.equal(tela.raiz.dataset.theme,"light");
});
