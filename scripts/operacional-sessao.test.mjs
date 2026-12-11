import test from "node:test";
import assert from "node:assert/strict";
import { criarSessaoApp, lerSessaoApp, sessaoAppValida, limparSessaoApp } from "../src/lib/autcom-app-session.server.ts";

const id="a1234567-1234-4123-8123-123456789012";
const hash="a".repeat(64), segredo="segredo-de-teste-independente";

test("sessão persiste, não contém senha nem hash e pode ser renovada",()=>{
  const cookie=criarSessaoApp(id,hash,segredo);
  assert.match(cookie,/HttpOnly; Secure; SameSite=Strict; Max-Age=34560000/);
  assert.ok(!cookie.includes(hash));
  const sessao=lerSessaoApp(cookie.split(";")[0]);
  assert.equal(sessao.employeeId,id);
  assert.equal(sessaoAppValida(sessao,hash,segredo),true);
  assert.equal(sessaoAppValida(sessao,"b".repeat(64),segredo),false);
  assert.equal(sessaoAppValida(sessao,hash,"outro segredo"),false);
  assert.equal(sessaoAppValida({...sessao,employeeId:"b"+id.slice(1)},hash,segredo),false);
  assert.equal(sessaoAppValida({...sessao,assinatura:"x".repeat(43)},hash,segredo),false);
});
test("cookie vazio ou inválido não permite sessão, e saída apaga o cookie",()=>{
  assert.equal(lerSessaoApp("outra=1"),null);
  assert.equal(lerSessaoApp(limparSessaoApp()),null);
  assert.match(limparSessaoApp(),/Max-Age=0/);
});
