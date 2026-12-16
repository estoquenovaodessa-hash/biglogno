import Papa from "papaparse";

export function interpretarPrecos(csv: string) {
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), { delimiter: ";", skipEmptyLines: "greedy" });
  if (parsed.errors.length) throw new Error("CSV inválido.");
  const [header, ...rows] = parsed.data;
  if (!header || header[2]?.trim() !== "Novo Pr. Venda 1") throw new Error("Coluna de preço não encontrada.");
  const precos = new Map<string, number>();
  let duplicados = 0;
  for (const row of rows) {
    const raw = row[0]?.trim() ?? "";
    const valor = row[2]?.trim() ?? "";
    if (!/^\d{1,12}$/.test(raw) || !/^\d+(?:,\d+)?$/.test(valor)) throw new Error("Código ou preço inválido: " + raw);
    const codigo = raw.replace(/^0+(?=\d)/, "").padStart(5, "0");
    const preco = Number(valor.replace(",", "."));
    if (!Number.isFinite(preco) || preco < 0) throw new Error("Preço inválido: " + codigo);
    if (precos.has(codigo)) {
      if (precos.get(codigo) !== preco) throw new Error("Preços conflitantes: " + codigo);
      duplicados++;
    }
    precos.set(codigo, preco);
  }
  if (!precos.size) throw new Error("Base vazia.");
  return { registros: Array.from(precos, ([codigo, preco]) => ({ codigo, preco })), duplicados };
}
