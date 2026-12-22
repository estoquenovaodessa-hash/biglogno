// Uma assinatura por tela visível. Sem dados de comandos, funcionários ou agente.
type Linha = { estado:unknown; atualizado_em:string };
type Assinar = (atualizar:(linha:Linha)=>void, pronto:()=>void, falha:()=>void)=>()=>void;

export function amostra(linha:Linha|null, validar:(valor:unknown)=>unknown) {
  const idade=linha ? Math.max(0,Date.now()-Date.parse(linha.atualizado_em)) : Infinity;
  const validade=Number.isFinite(idade) ? Math.max(0,18000-idade) : 0;
  return {estado:linha && validade>0 ? validar(linha.estado) : null,
    atualizado_em:linha?.atualizado_em ?? null,validade};
}

export function acompanharSinal(signal:AbortSignal, ler:()=>Promise<Linha|null>,
                                validar:(valor:unknown)=>unknown, assinar:Assinar) {
  let fechar=()=>{};
  const stream=new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder=new TextEncoder();
      let encerrado=false, ultima=-Infinity;
      let cancelar:(()=>void)|undefined;
      const escrever=(dados:unknown)=>controller.enqueue(encoder.encode("data: "+JSON.stringify(dados)+"\n\n"));
      // Renovar a sessão e verificar novamente o direito do funcionário.
      const limite=setTimeout(()=>encerrar(true),60000);
      const abertura=setTimeout(()=>encerrar(false),5500);
      function encerrar(renovar=false) {
        if(encerrado) return;
        encerrado=true;
        clearTimeout(limite);
        clearTimeout(abertura);
        signal.removeEventListener("abort",fechar);
        try {
          if(renovar) escrever({renovar:true});
          controller.close();
        } catch { /* cliente saiu */ }
        cancelar?.();
      }
      fechar=()=>encerrar();
      if(signal.aborted) return fechar();
      signal.addEventListener("abort",fechar,{once:true});
      function emitir(linha:Linha|null) {
        if(encerrado) return;
        try {
          const instante=linha ? Date.parse(linha.atualizado_em) : 0;
          if(!Number.isFinite(instante) || instante<=ultima) return;
          ultima=instante;
          escrever(amostra(linha,validar));
        } catch { fechar(); }
      }
      const foto=()=>{void ler().then(emitir,fechar);};
      try {
        // A segunda leitura fecha a janela entre a foto inicial e a assinatura.
        foto();
        cancelar=assinar(emitir,()=>{if(!encerrado){clearTimeout(abertura);foto();}},fechar);
        if(encerrado) cancelar();
      } catch { fechar(); }
    },
    cancel(){fechar();}
  });
  return new Response(stream,{headers:{
    "Content-Type":"text/event-stream; charset=utf-8",
    "Cache-Control":"no-store, no-transform",
    "X-Content-Type-Options":"nosniff"
  }});
}
