// Pure calculation: potential availability, never realized revenue.
export function calcularImpacto(antes, depois, preco) {
  if (![antes, depois].every(v => typeof v === "number" && Number.isFinite(v))) return null;
  const anterior = Math.max(0, antes), atual = Math.max(0, depois);
  const recuperadas = Math.max(0, atual - anterior);
  const eliminadas = Math.max(0, anterior - atual);
  const precificado = typeof preco === "number" && Number.isFinite(preco) && preco > 0;
  return {
    recuperadas, eliminadas, reativado: antes <= 0 && depois > 0,
    valorRecuperado: precificado ? recuperadas * preco : null,
    valorEliminado: precificado ? eliminadas * preco : null,
    precificado
  };
}
