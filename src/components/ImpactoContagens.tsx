import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, ArrowDownRight, Boxes, CircleCheck, FileDown, Upload, RefreshCw, ChevronRight, ChevronLeft, Search } from "lucide-react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, AreaChart, Area } from "recharts";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { atualizarPrecos, carregarImpacto } from "@/lib/impacto-api";
import { moeda, numero, percentual, dataBR, diaSP, resumir, type Painel } from "@/lib/impacto-painel";
import "./impacto.css";

const compacto = new Intl.NumberFormat("pt-BR",{notation:"compact",maximumFractionDigits:1});
const normal = (s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const tooltip = {background:"var(--ic-card)",border:"1px solid var(--ic-line)",borderRadius:10,color:"var(--ic-text)",fontSize:13};
const eixo = {axisLine:false,tickLine:false,tick:{fill:"var(--ic-muted)",fontSize:11}};
const dataCurta=(s:string)=>dataBR(s).slice(0,s.length===7?7:5);

export default function ImpactoContagens(){
  const {zonaSegura,enderecoBase,theme}=useStore();
  const carregar=useServerFn(carregarImpacto);
  const enviar=useServerFn(atualizarPrecos);
  const [dados,setDados]=useState<Painel>();
  const [erro,setErro]=useState(false);
  const [versao,refresh]=useState(0);
  const [ocupado,setOcupado]=useState(true);
  const [importando,setImportando]=useState(false);
  const [exportando,setExportando]=useState(false);
  const [inicio,de]=useState(""),[fim,ate]=useState("");
  const [todas,setTodas]=useState(false);
  const [periodo,setPeriodo]=useState("dia");
  const [busca,setBusca]=useState(""),[tipo,setTipo]=useState("");
  const [ordem,setOrdem]=useState("valor");
  const [pag,pagina]=useState(0);
  const arquivo=useRef<HTMLInputElement>(null);
  const ler=useRef(carregar);
  ler.current=carregar;
  const atualizar=()=>refresh(n=>n+1);
  useEffect(()=>{
    let ativo=true;
    setOcupado(true);
    ler.current().then(d=>{if(ativo){setDados(d);setErro(false);}})
      .catch(()=>{if(ativo){setErro(true);setDados(undefined);}})
      .finally(()=>{if(ativo)setOcupado(false);});
    const id=setInterval(()=>{if(!document.hidden)atualizar();},90000);
    return ()=>{ativo=false; clearInterval(id);};
  },[versao,zonaSegura]);
  async function importar(file:File){
    setImportando(true);
    try {
      if(file.size>12000000) throw new Error("O limite é 12 MB.");
      const {decodificarPrecos,interpretarPrecos,compactarPrecos}=await import("@/lib/impacto-precos");
      const {precos,duplicados}=interpretarPrecos(decodificarPrecos(await file.arrayBuffer()));
      const zeros=Array.from(precos.values()).filter(v=>v===0).length;
      if(!window.confirm("Atualizar "+numero(precos.size)+" produtos?\n"+duplicados+" repetições ignoradas. "+zeros+" preços zerados, sem valor financeiro.\nOs novos preços valem apenas para os próximos registros. Os códigos ausentes não serão alterados.")) return;
      const n=await enviar({data:{csv:compactarPrecos(precos)}});
      toast.success(numero(n)+" preços processados.");
      atualizar();
    }catch(e){toast.error(e instanceof Error?e.message:"Não foi possível importar a base.");}
    finally{setImportando(false);}
  }

  const resumo=useMemo(()=>{
    const zona=new Map(zonaSegura.map(z=>[z.codigo,z]));
    const linhas=(dados?.registros??[]).map(r=>{
      const base=enderecoBase.registros[r.codigo],z=zona.get(r.codigo);
      return {...r,descricao:base?.descricao||z?.descricao||r.descricao||"Sem descrição",
        endereco:base?.endereco||z?.endereco||r.endereco||"—"};
    });
    return resumir(linhas,inicio,fim,todas,periodo);
  },[dados,zonaSegura,enderecoBase,inicio,fim,todas,periodo]);
  const lista=useMemo(()=>{
    const termo=normal(busca.trim());
    return resumo.linhas.filter(r=>(!tipo||r.situacao===tipo||(tipo==="Sem preço"&&!r.preco))&&
      normal([r.codigo,r.descricao,r.endereco].join(" ")).includes(termo))
      .sort((a,b)=>ordem==="dia"?Date.parse(b.ocorrido_em)-Date.parse(a.ocorrido_em):
        ordem==="codigo"?a.codigo.localeCompare(b.codigo):ordem==="quantidade"?Math.abs(b.delta)-Math.abs(a.delta):(b.valor??-1)-(a.valor??-1));
  },[resumo,busca,tipo,ordem]);
  useEffect(()=>pagina(0),[busca,tipo,inicio,fim,todas,ordem]);
  const maxPag=Math.max(1,Math.ceil(lista.length/10)),p=Math.min(maxPag-1,pag);
  const maxValor=resumo.linhas.reduce((max,r)=>Math.max(max,r.valor??0),1);
  const modo=todas?"Todas as contagens":"Última por produto";
  const faixa=(inicio||fim)?(inicio?dataBR(inicio):"Início")+" até "+(fim?dataBR(fim):"hoje"):"Todo o histórico";
  async function pdf(){
    setExportando(true);
    try{
      const {relatorioImpacto}=await import("@/lib/impacto-pdf");
      relatorioImpacto(resumo,faixa+"  |  "+modo);
    }catch{toast.error("Não foi possível gerar o PDF.");}
    finally{setExportando(false);}
  }
  if(!dados) return <div role="status">{erro?<>Não foi possível consultar o histórico. <button className="underline" onClick={atualizar}>Tentar novamente</button></>:"Consultando Zona Segura e preços…"}</div>;
  const c=dados.cobertura;
  const composicao=[{nome:"Valor invisível",valor:resumo.recuperado},{nome:"Estoque fictício",valor:resumo.eliminado}];
  const fatia=resumo.recuperado?100*resumo.reativado/resumo.recuperado:0;
  const invalido=!!inicio&&!!fim&&inicio>fim;
  const kpis=[
    {rotulo:"Valor invisível recuperado",v:moeda(resumo.recuperado),nota:"Potencial de venda recuperado",Icon:ArrowUpRight},
    {rotulo:"Estoque fictício eliminado",v:moeda(resumo.eliminado),nota:"Saldo sem disponibilidade física",Icon:ArrowDownRight},
    {rotulo:"Produtos recuperados",v:numero(resumo.produtos),nota:"Ganharam disponibilidade",Icon:Boxes},
    {rotulo:"Produtos reativados",v:numero(resumo.reativos),nota:"Voltaram a ter saldo positivo",Icon:CircleCheck},
  ];
  return <div className={"ic-panel "+(theme==="dark"?"ic-dark":"ic-light")}>
    <div className="ic-tools">
      <div className="ic-actions">
        <select aria-label="Critério de contagem" value={modo} onChange={e=>setTodas(e.target.value==="Todas as contagens")}>
          <option>Última por produto</option><option>Todas as contagens</option>
        </select>
        <label>De <input type="date" value={inicio} max={fim||undefined} onChange={e=>de(e.target.value)}/></label>
        <label>Até <input type="date" value={fim} min={inicio||undefined} onChange={e=>ate(e.target.value)}/></label>
        {(inicio||fim)&&<button onClick={()=>{de("");ate("");}}>Limpar</button>}
      </div>
      <div className="ic-actions">
        <button aria-label="Atualizar indicadores" onClick={atualizar} disabled={ocupado}><RefreshCw size={16} className={ocupado?"animate-spin":""}/></button>
        <input type="file" ref={arquivo} hidden accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0]; e.target.value="";if(file)void importar(file);}}/>
        <button onClick={()=>arquivo.current?.click()} disabled={importando}><Upload size={16}/>{importando?"Importando…":"Base de preços"}</button>
        <button className="ic-primary" disabled={exportando||!resumo.linhas.length} onClick={pdf}><FileDown size={16}/>{exportando?"Gerando…":"Exportar PDF"}</button>
      </div>
    </div>
    <div className="ic-meta">Base de preços: {numero(c.produtos)} produtos · {numero(c.semPreco)} sem preço válido {c.atualizacao&&" · Atualizada em "+dataBR(diaSP(c.atualizacao))}</div>
    {invalido?<p role="alert">A data inicial precisa ser anterior ou igual à data final.</p>:!resumo.linhas.length?<p role="status">Nenhuma contagem com os dois saldos neste período.</p>:<>
    <div className="ic-kpis">{kpis.map(({rotulo,v,nota,Icon})=><section key={rotulo}>
      <div className="ic-flex">{rotulo}<Icon size={20}/></div><strong>{v}</strong><small>{nota}</small>
    </section>)}</div>
    <div className="ic-grid">
      <section>
        <div className="ic-cap">Análise financeira</div><h3>Composição do impacto</h3>
        <div className="ic-chart"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={composicao} margin={{top:24,right:8,left:0,bottom:0}}>
            <CartesianGrid stroke="var(--ic-line)" vertical={false} strokeDasharray="4 4"/>
            <XAxis {...eixo} dataKey="nome" dy={6}/><YAxis {...eixo} tickFormatter={v=>compacto.format(v)} width={48}/>
            <Tooltip cursor={{fill:"var(--ic-soft)"}} contentStyle={tooltip} itemStyle={{color:"var(--ic-text)"}} formatter={v=>moeda(Number(v))}/>
            <Bar name="Valor" dataKey="valor" maxBarSize={112} radius={[8,8,0,0]} isAnimationActive={false}
              label={{position:"top",fill:"var(--ic-text)",fontSize:12,fontWeight:700,formatter:(v:number)=>moeda(v)}}>
              <Cell fill="#477ed0"/><Cell fill="#8294ad"/>
            </Bar>
          </BarChart>
        </ResponsiveContainer></div>
        <small>Valores a preço de venda. Não representam faturamento nem devem ser somados como ganho.</small>
      </section>
      <section><div className="ic-cap">Zona Segura · Base atual</div><h3>Cobertura de saldos</h3>
        <div className="ic-donut"><ResponsiveContainer width="100%" height="100%"><PieChart>
          <Pie data={[{v:c.pares},{v:c.total-c.pares}]} dataKey="v" innerRadius="74%" outerRadius="98%" startAngle={90} endAngle={-270} paddingAngle={1} stroke="none" isAnimationActive={false}>
            <Cell fill="#efba42"/><Cell fill="var(--ic-line)"/>
          </Pie></PieChart></ResponsiveContainer>
          <div><strong>{percentual(c.pares,c.total)}</strong><small>de {numero(c.total)} itens</small></div></div>
        <div className="ic-flex"><span><i/>Com os dois saldos</span><b>{numero(c.pares)}</b></div>
        <div className="ic-flex"><span><i className="ic-slate"/>Sem histórico completo</span><b>{numero(c.total-c.pares)}</b></div>
      </section>
      <section>
        <div className="ic-flex"><div><div className="ic-cap">Evolução</div><h3>Valor recuperado</h3></div>
          <select aria-label="Agrupar por" value={periodo} onChange={e=>setPeriodo(e.target.value)}><option value="dia">Por dia</option><option value="semana">Por semana</option><option value="mes">Por mês</option></select>
        </div>
        <div className="ic-chart"><ResponsiveContainer width="100%" height="100%">
          <AreaChart data={resumo.serie} margin={{top:12,right:19,left:0,bottom:0}}>
            <defs><linearGradient id="icAzul" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4786e5" stopOpacity=".44"/><stop offset="100%" stopColor="#4786e5" stopOpacity=".02"/></linearGradient></defs>
            <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="var(--ic-line)"/>
            <XAxis {...eixo} dataKey="dia" minTickGap={18} tickFormatter={dataCurta} dy={6}/>
            <YAxis {...eixo} width={48} tickFormatter={v=>compacto.format(v)}/>
            <Tooltip contentStyle={tooltip} itemStyle={{color:"var(--ic-blue)"}} labelFormatter={v=>dataBR(String(v))} formatter={v=>moeda(Number(v))}/>
            <Area type="linear" dataKey="valor" name="Recuperado" stroke="var(--ic-blue)" strokeWidth={2.5} fill="url(#icAzul)" dot={{r:3}} isAnimationActive={false}/>
          </AreaChart>
        </ResponsiveContainer></div>
        <small>Períodos com registros · {modo} · {faixa}</small>
      </section>
      <section><div className="ic-cap">Reativação comercial</div><h3>Produtos novamente disponíveis</h3>
        <strong className="ic-success">{moeda(resumo.reativado)}</strong>
        <p>{numero(resumo.reativos)} produtos passaram de saldo zero ou negativo para positivo.</p>
        <div className="ic-track"><div style={{width:fatia+"%"}}/></div>
        <div className="ic-flex"><span>Parcela do valor recuperado</span><b>{percentual(resumo.reativado,resumo.recuperado)}</b></div>
        <hr/><div className="ic-flex"><span>Faturamento associado</span><b>A apurar</b></div>
        <small>Requer o cruzamento com vendas posteriores.</small>
      </section>
    </div>
    <section className="ic-table">
      <div className="ic-tools"><div><div className="ic-cap">Detalhamento</div><h3>Produtos de maior impacto</h3></div>
        <div className="ic-actions"><label className="ic-search"><Search size={16}/><input aria-label="Pesquisar na tabela" placeholder="Código, produto ou endereço" value={busca} onChange={e=>setBusca(e.target.value)}/></label>
        <select aria-label="Situação" value={tipo} onChange={e=>setTipo(e.target.value)}><option value="">Todas as situações</option>{["Reativado","Recuperado","Fictício","Sem impacto","Sem preço"].map(t=><option key={t}>{t}</option>)}</select>
        <select aria-label="Ordenar tabela" value={ordem} onChange={e=>setOrdem(e.target.value)}><option value="valor">Maior valor</option><option value="dia">Mais recentes</option><option value="quantidade">Maior variação</option><option value="codigo">Código</option></select>
        </div>
      </div>
      <div className="ic-scroll"><table><thead><tr>{["Produto / Endereço","Data","Antes","Depois","Disp. +/−","Preço un.","Situação","Impacto"].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{lista.slice(p*10,p*10+10).map((r,i)=><tr key={i}>
        <td><b>{r.codigo}</b> {r.descricao}<small>{r.endereco}</small></td><td>{dataBR(r.dia)}</td>
        <td>{numero(r.saldo_anterior)}</td><td>{numero(r.saldo_atual)}</td><td>{r.delta>0?"+":""}{numero(r.delta)}</td><td>{r.preco?"R$ "+numero(r.preco):"Sem preço"}</td>
        <td><span className="ic-chip" data-tipo={r.situacao}>{r.situacao}</span></td>
        <td><b>{moeda(r.valor)}{r.estimado&&r.valor!==null?"*":""}</b><div className="ic-meter"><div style={{width:100*(r.valor??0)/maxValor+"%",background:r.delta<0?"var(--ic-red)":"var(--ic-blue)"}}/></div></td>
      </tr>)}</tbody></table></div>
      {!lista.length&&<p>Nenhum registro para essa busca.</p>}
      <div className="ic-tools ic-pages"><small>{numero(lista.length)} registros · Busca e situação filtram somente a tabela.</small><div className="ic-actions">
        <button aria-label="Página anterior" disabled={!p} onClick={()=>pagina(p-1)}><ChevronLeft size={16}/></button>
        {p+1} / {maxPag}<button aria-label="Próxima página" disabled={p+1>=maxPag} onClick={()=>pagina(p+1)}><ChevronRight size={16}/></button></div>
      </div>
    </section>
    <small className="ic-meta">{resumo.estimados>0&&"* Histórico estimado com o preço disponível na importação. "}Preços posteriores não alteram o histórico. {resumo.semPreco} registros sem preço foram excluídos dos valores. O produto de teste 52274 não entra nos indicadores de impacto. {todas&&"Contagens sucessivas do mesmo produto podem contribuir mais de uma vez."}</small>
    </>}
  </div>;
}
