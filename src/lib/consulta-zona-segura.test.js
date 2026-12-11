import test from "node:test";
import assert from "node:assert/strict";
import { responderConsulta } from "./consulta-zona-segura.server.ts";

const token = "1".repeat(64);
function consultar(codigos, ler, auth = token, empresa = "002") {
  const req = new Request("https://example.test/api/autcom-contagens", {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + auth },
    body: JSON.stringify({ empresa, codigos }),
  });
  return responderConsulta(req, token, ler);
}

test("retorna só a data da Zona dos itens pedidos, com zeros, reconferências e data brasileira", async () => {
  const res = await consultar(["00475", "24982", "00100"], async () => [
    { codigo: "475", dataCorrecao: "2026-09-20" },
    { codigo: "00475", dataCorrecao: "2026-09-23" },
    { codigo: "24982", dataCorrecao: "26/09/2026", dataImportacaoOriginal: "2024-01-01" },
    { codigo: "123", dataCorrecao: "2026-01-01" },
  ]);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).contagens, {
    "00475": { contado: true, data: "2026-09-23" },
    "24982": { contado: true, data: "2026-09-26" },
    "00100": { contado: false, data: null },
  });
});

test("importação tardia usa o instante de entrada em São Paulo; legado só com conferência associada", async () => {
  const robo = { dataCorrecao: "2026-09-15", acaoRealizada: "Ajuste informado pelo robô",
    status: "Divergente", observacao: "Robô ajuste_estoque · Saldo anterior: 3" };
  const res = await consultar(["1", "2", "3"], async chave => chave === "zona-segura" ? [
    { ...robo, codigo: "1", ajusteEstoqueRobo: { registradoNaZonaEm: "2026-09-27T01:10:00Z" } },
    { ...robo, codigo: "2" }, { ...robo, codigo: "3" },
  ] : { "2": { motivo: robo.status, observacao: robo.observacao, atualizadoEm: "2026-09-24T12:00:00Z" } });
  assert.deepEqual((await res.json()).contagens, {
    1: { contado: true, data: "2026-09-26" }, 2: { contado: true, data: "2026-09-24" },
    3: { contado: true, data: null },
  });
});

test("retém a indisponibilidade da fonte e rejeita consultas não autorizadas", async () => {
  let leituras = 0;
  const falha = async () => { leituras++; throw Error("offline"); };
  assert.equal((await consultar(["1"], falha, "outro")).status, 401);
  assert.equal((await consultar(["1"], falha, token, "001")).status, 400);
  assert.equal((await consultar(Array(31).fill("1"), falha)).status, 400);
  assert.equal(leituras, 0);
  assert.equal((await consultar(["1"], falha)).status, 503);
  assert.equal((await consultar(["1"], async () => ({}))).status, 503);
  for (const vazio of [[], { __monitorAbcCleared: true }, null]) {
    const res = await consultar(["1"], async () => vazio);
    assert.deepEqual((await res.json()).contagens["1"], { contado: false, data: null });
  }
});
