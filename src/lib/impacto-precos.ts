import Papa from "papaparse";

export function decodificarPrecos(buffer: ArrayBuffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { return new TextDecoder("windows-1252").decode(buffer); }
}

export function interpretarPrecos(csv: string) {
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), { delimiter: ";", skipEmptyLines: "greedy" });
  if (parsed.errors.length) throw new Error("Arquivo CSV inválido.");
  const [header, ...rows] = parsed.data;
  const campos = header?.map(c => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.\s_]/g,""));
  const coluna = campos?.indexOf("novoprvenda1");
  if (!campos || !["coditem","codigo","cod"].includes(campos[0]) || coluna < 1 || coluna !== campos.lastIndexOf("novoprvenda1"))
    throw new Error("Use Cód.Item na coluna A e uma coluna Novo Pr. Venda 1, separadas por ponto e vírgula.");
  const precos = new Map<string, number>();
  let duplicados = 0;
  for (const [i,row] of rows.entries()) {
    const raw = row[0]?.trim() ?? "";
    const valor = row[coluna]?.trim() ?? "";
    if (!/^\d{1,12}$/.test(raw) || !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,4})?$/.test(valor))
      throw new Error("Código ou preço inválido na linha " + (i+2));
    const codigo = raw.replace(/^0+(?=\d)/, "").padStart(5, "0");
    const preco = Number(valor.replace(/\./g,"").replace(",", "."));
    if (!Number.isFinite(preco) || preco >= 1e9) throw new Error("Preço inválido: " + codigo);
    if (precos.has(codigo)) {
      if (precos.get(codigo) !== preco) throw new Error("Preços conflitantes: " + codigo);
      duplicados++;
    }
    precos.set(codigo, preco);
  }
  if (!precos.size || precos.size > 100000) throw new Error("Informe de 1 a 100.000 produtos.");
  return { precos, duplicados };
}

// A função de servidor lê novamente a versão reduzida, sem descrições comerciais.
export function compactarPrecos(precos: Map<string, number>) {
  return ["Cód.Item;Novo Pr. Venda 1", ...Array.from(precos, ([k,v]) => k+";"+String(v).replace(".",","))].join("\n");
}
