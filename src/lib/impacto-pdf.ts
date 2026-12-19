import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { dataBR, diaSP, moeda, numero, type Resumo } from "./impacto-painel";

export function relatorioImpacto(r:Resumo,modo:string) {
  const doc=new jsPDF({orientation:"landscape",unit:"mm",format:"a4"});
  const azul:[number,number,number]=[36,71,128];
  const hoje=diaSP(new Date());
  function header(){
    doc.setFillColor(...azul).rect(0,0,297,23,"F");
    doc.setFillColor(239,186,66).rect(0,23,297,1,"F");
    doc.setFont("helvetica","bold").setTextColor(255).setFontSize(15).text("BigLogNO   /   Impacto das Contagens",12,10);
    doc.setFont("helvetica","normal").setFontSize(10).text(modo,12,18).text("Nova Odessa  002   |   "+dataBR(hoje),285,10,{align:"right"});
  }
  header();
  [["Valor invisível",moeda(r.recuperado)],["Fictício eliminado",moeda(r.eliminado)],["Produtos recuperados",numero(r.produtos)],["Reativados",numero(r.reativos)]].forEach(([titulo,v],i)=>{
    const x=12+i*69;
    doc.setFillColor(239,244,251).roundedRect(x,30,65,19,2,2,"F");
    doc.setTextColor(...azul).setFontSize(9).text(titulo,x+4,37);
    doc.setFont("helvetica","bold").setFontSize(13).text(v,x+4,45).setFont("helvetica","normal");
  });
  doc.setFontSize(9).text("Potencial de venda, não faturamento. Reativação: "+moeda(r.reativado)+". Sem preço: "+r.semPreco+" registros. Produto de teste 52274 excluído.",12,55);
  autoTable(doc,{
    startY:60,margin:{left:12,right:12,top:30,bottom:17},
    head:[["Código","Produto","Endereço","Data","Antes","Após","Disp. +/-","Preço un.","Situação","Impacto"]],
    body:[...r.linhas].sort((a,b)=>(b.valor??-1)-(a.valor??-1)).map(l=>[
      l.codigo,l.descricao,l.endereco,dataBR(l.dia),numero(l.saldo_anterior),numero(l.saldo_atual),numero(l.delta),
      l.preco?numero(l.preco):"-",l.situacao,l.valor===null?"-":moeda(l.valor)+(l.estimado?"*":"")]),
    styles:{fontSize:8,cellPadding:2},columnStyles:{1:{cellWidth:78},9:{halign:"right"}},
    headStyles:{fillColor:azul},rowPageBreak:"avoid",
    willDrawPage:({pageNumber})=>{if(pageNumber>1)header();},
    didDrawPage:({pageNumber})=>{
      doc.setFontSize(8).setTextColor(70,90,115).text("* Estimativa pelo preço disponível na importação. Relatório de todo o período selecionado. Uso gerencial.",12,203)
        .text("Página "+pageNumber,285,203,{align:"right"});
    }
  });
  doc.save("BigLogNO-Impacto-"+hoje+".pdf");
}
