(() => {
  const chave = "biglogno-operacional-tema";
  const root = document.documentElement;
  if (typeof navigator !== "undefined" && /Android.*\bwv\b/i.test(navigator.userAgent)) {
    root.classList.add("android-webview");
  }
  let tema = null;
  try { tema = localStorage.getItem(chave); } catch { /* armazenamento indisponível */ }
  if (tema !== "light" && tema !== "dark") {
    tema = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function aplicar() {
    const escuro = tema === "dark";
    root.dataset.theme = tema;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", escuro ? "#101925" : "#f6f8fc");
    const botao = document.getElementById("tema");
    if (!botao) return;
    const acao = escuro ? "Ativar modo claro" : "Ativar modo escuro";
    botao.setAttribute("aria-label", acao);
    botao.setAttribute("aria-pressed", String(escuro));
    botao.title = acao;
    document.getElementById("temaTexto").textContent = escuro ? "Claro" : "Escuro";
    document.getElementById("iconeLua").hidden = escuro;
    document.getElementById("iconeLua").toggleAttribute?.("hidden", escuro);
    document.getElementById("iconeSol").hidden = !escuro;
    document.getElementById("iconeSol").toggleAttribute?.("hidden", !escuro);
  }
  // Aplica antes da primeira pintura; o botão é ligado quando o DOM estiver pronto.
  aplicar();
  document.addEventListener("DOMContentLoaded", () => {
    aplicar();
    document.getElementById("tema").addEventListener("click", () => {
      tema = tema === "dark" ? "light" : "dark";
      try { localStorage.setItem(chave, tema); } catch { /* alternância continua disponível */ }
      aplicar();
    });
  });
})();
