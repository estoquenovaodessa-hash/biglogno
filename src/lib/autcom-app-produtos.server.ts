type Pedido = { rotina: string; codigo: string; resultado?: { consultas?: {status: string}[] } | null };
type Produto = { codigo: string; descricao: string | null; endereco: string | null };

// Os códigos vêm exclusivamente dos pedidos do funcionário, nunca do corpo da requisição.
export async function completarSaldos<T extends Pedido>(
  pedidos: T[], buscar: (codigos: string[]) => Promise<Produto[]>
) {
  const elegivel = (p: T) => p.rotina === "consulta_saldo" && /^\d{1,12}$/.test(p.codigo)
    && Array.isArray(p.resultado?.consultas) && p.resultado.consultas.some(c => c?.status === "CADASTRADO");
  const codigos = [...new Set(pedidos.filter(elegivel).map(p => p.codigo))];
  if (!codigos.length) return pedidos;
  try {
    const produtos = new Map((await buscar(codigos)).map(p => [p.codigo, p]));
    return pedidos.map(p => {
      if (!elegivel(p)) return p;
      const item = produtos.get(p.codigo);
      return {...p, produto: {descricao: item?.descricao ?? null, endereco: item?.endereco ?? null}};
    });
  } catch {
    // Uma falha no cadastro não deve impedir o retorno do saldo já lido.
    console.warn("BigLogNO App: cadastro de produtos indisponível");
    return pedidos;
  }
}
