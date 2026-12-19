import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { summary, today, displayDate, type Entry } from "./people";
export function report(
  rows: Entry[],
  section: string,
  month: string,
  person?: string,
) {
  const doc = new jsPDF();
  const css = getComputedStyle(document.documentElement);
  const color = (s: string) => css.getPropertyValue("--report-" + s).trim();
  const stats = summary(rows);
  const period = month
    ? month.split("-").reverse().join("/")
    : "Todos os meses";
  const metrics = [
    ["Reuniões concluídas", stats.meetings.length],
    ["Com os dois compromissos e retorno marcado", stats.agreed],
    ["Planos de desenvolvimento em aberto", stats.active],
    ["Retornos em atraso", stats.late.length],
    [
      "Treinamentos concluídos",
      rows.filter((r) => r.kind === "Treinamento" && r.closed).length,
    ],
    [
      "Planos de liderança concluídos",
      rows.filter((r) => r.kind === "Liderança" && r.closed).length,
    ],
  ];
  const totals = new Map<string, number>();
  rows.forEach((e) => totals.set(e.kind, (totals.get(e.kind) || 0) + 1));
  doc
    .setFontSize(12)
    .setTextColor(color("ink"))
    .text("Indicadores do recorte", 14, 53);
  const headStyles = { fillColor: color("brand"), textColor: color("paper") };
  autoTable(doc, {
    startY: 57,
    head: [["Indicador", "Total"]],
    body: metrics,
    headStyles,
    styles: { cellPadding: 3 },
  });
  doc.setTextColor(color("ink")).text("Registros por tipo", 14, 141);
  autoTable(doc, {
    startY: 145,
    head: [["Tipo", "Registros"]],
    body: totals.size ? [...totals] : [["Sem registros", 0]],
    headStyles,
    styles: { cellPadding: 3 },
  });
  doc.setFillColor(color("brand")).rect(0, 0, 210, 40, "F");
  doc
    .setTextColor(color("paper"))
    .setFontSize(18)
    .text("BigLogNo People   /   " + section, 14, 16);
  doc
    .setFontSize(10)
    .text(
      period +
        "   |   " +
        (person ? "Perfil individual" : "Visão coletiva") +
        "   |   " +
        displayDate(today()),
      14,
      27,
    );
  doc
    .setFontSize(9)
    .text(
      "BIGNOTTO     /     LOGÍSTICA                                      USO RESTRITO À GESTÃO",
      14,
      35,
    );
  doc
    .setTextColor(color("muted"))
    .text(
      [
        "Filtro aplicado à data do registro. Os totais refletem apenas a seção escolhida.",
        "Retornos em atraso consideram prazos vencidos sem encerramento, exceto rascunhos.",
        "Este resumo omite nomes, respostas e observações individuais.",
      ],
      14,
      265,
    );
  doc.save("BigLogNo-People-" + today() + ".pdf");
}
