import { test } from "node:test";
import assert from "node:assert/strict";
import { interpretarPrecos,compactarPrecos,decodificarPrecos } from "../src/lib/impacto-precos.ts";

test("importador normaliza coluna móvel, acentos, milhar, casas decimais e códigos repetidos",()=>{
  const entrada="Cód.Item;Nova coluna;Descrição;Novo Pr. Venda 1;\r\n123;x;\"A;B\";1.234,5678;\r\n00123;y;C;1234,5678;\r\n1;;Z;0;";
  const {precos,duplicados}=interpretarPrecos(decodificarPrecos(Uint8Array.from(Buffer.from(entrada,"latin1")).buffer));
  assert.equal(duplicados,1);
  assert.equal(precos.get("00123"),1234.5678);
  assert.equal(precos.get("00001"),0);
  assert.deepEqual(interpretarPrecos(compactarPrecos(precos)).precos,precos);
});
test("recusa base errada, duplicatas conflitantes, valores negativos e excesso de precisão",()=>{
  assert.throws(()=>interpretarPrecos("Código;Custo\n1;35"));
  for (const linha of ["1;2\n00001;3","4;-5","9;1,22222","ABC;30"]) {
    assert.throws(()=>interpretarPrecos("Código;Novo Pr. Venda 1\n"+linha));
  }
});
