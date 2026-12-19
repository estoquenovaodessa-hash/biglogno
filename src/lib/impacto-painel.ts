export type Cobertura = {total:number; pares:number; produtos:number; semPreco:number; atualizacao:string|null};
export type Registro = {
  codigo:string; descricao:string; endereco:string; ocorrido_em:string; saldo_anterior:number;
  saldo_atual:number; preco:number|null; valor_recuperado:number|null; valor_eliminado:number|null; estimado:boolean;
};
export type Painel = { cobertura:Cobertura; registros:Registro[] };
const calendario = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
export const diaSP=(data:string|Date)=>calendario.format(new Date(data));
export const dataBR=(dia:string)=>dia.split("-").reverse().join("/");
export const moeda=(valor:number|null)=>valor===null?"—":valor.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
export const numero=(n:number)=>n.toLocaleString("pt-BR",{maximumFractionDigits:4});
export const percentual=(n:number,d:number)=>d?(100*n/d).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%":"—";
export function inicioSemana(dia:string){
  const d=new Date(dia+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
export function resumir(registros:Registro[],inicio:string,fim:string,todas:boolean,periodo:string){
  const ordenados=registros.map(r=>({...r,dia:diaSP(r.ocorrido_em)}))
    .filter(r=>(!inicio||r.dia>=inicio)&&(!fim||r.dia<=fim))
    .sort((a,b)=>Date.parse(b.ocorrido_em)-Date.parse(a.ocorrido_em));
  const vistos=new Set<string>(),positivos=new Set<string>(),reativos=new Set<string>();
  const serie=new Map<string,number>();
  let recuperado=0,eliminado=0,reativado=0,semPreco=0,estimados=0;
  const linhas=ordenados.filter(r=>{
    if(!todas&&vistos.has(r.codigo)) return false;
    vistos.add(r.codigo); return true;
  }).map(r=>{
    const delta=Math.max(0,r.saldo_atual)-Math.max(0,r.saldo_anterior);
    const voltou=r.saldo_anterior<=0&&r.saldo_atual>0;
    const valor=r.valor_recuperado??0;
    if(delta>0) positivos.add(r.codigo);
    if(voltou){reativos.add(r.codigo);reativado+=valor;}
    if(!r.preco) semPreco++;
    if(r.estimado) estimados++;
    recuperado+=valor;
    eliminado+=r.valor_eliminado??0;
    const chave=periodo==="mes"?r.dia.slice(0,7):periodo==="semana"?inicioSemana(r.dia):r.dia;
    serie.set(chave,(serie.get(chave)??0)+valor);
    const situacao=voltou?"Reativado":delta>0?"Recuperado":delta<0?"Fictício":"Sem impacto";
    return {...r,delta,situacao,valor:delta<0?r.valor_eliminado:r.valor_recuperado};
  });
  return {linhas,recuperado,eliminado,reativado,semPreco,estimados,produtos:positivos.size,reativos:reativos.size,
    serie:Array.from(serie).sort(([a],[b])=>a.localeCompare(b)).map(([dia,valor])=>({dia,valor}))};
}
export type Resumo=ReturnType<typeof resumir>;
