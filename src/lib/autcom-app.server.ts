import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { amostra, acompanharSinal } from "./autcom-sinal.server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { employeeListSchema, effectiveEmployeePermissions } from "./employees";
import { criarSessaoApp, limparSessaoApp, lerSessaoApp, sessaoAppValida } from "./autcom-app-session.server";
import { completarSaldos } from "./autcom-app-produtos.server";
import { autenticarBot } from "./consulta-zona-segura.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db: SupabaseClient = supabaseAdmin;
const pedidos = () => db.from("autcom_app_pedidos");
const credenciais = () => db.from("autcom_app_credenciais");
const hash = (v:string) => createHash("sha256").update(v).digest("hex");
const resposta = (v:unknown,status=200,cookie?:string) => Response.json(v,{status,headers:{
  "cache-control":"no-store", ...(cookie && {"set-cookie":cookie})
}});
async function funcionario(id:string) {
  const {data,error} = await db.from("app_state").select("value").eq("key","employees").maybeSingle();
  if(error) throw error;
  return employeeListSchema.parse(data?.value??[]).find(e=>e.id===id && e.active);
}
export async function emitirAcesso(id:string) {
  const e=await funcionario(id);
  if(!e || !effectiveEmployeePermissions(e).autcomApp) throw new Error("Habilite o acesso AUTCOM-BOT do funcionário.");
  const segredo=randomBytes(24).toString("base64url");
  const {error}=await credenciais().upsert({employee_id:id,segredo_hash:hash(segredo)});
  if(error) throw new Error("Não foi possível gerar a senha.");
  return id+"."+segredo;
}
export async function listarHistorico() {
  const {data,error}=await pedidos().select("funcionario,comando,status,criado_em").order("criado_em",{ascending:false}).limit(200);
  if(error) throw new Error("Histórico indisponível.");
  return data as Array<{funcionario:string;comando:string;status:string;criado_em:string}>;
}
const uuid=z.string().uuid();
const codigoSchema=z.string().regex(/^\d{1,12}$/);
const quantidadeSchema=z.string().regex(/^\d{1,6}(?:[.,]\d{1,3})?$/);
const itemSchema=z.object({codigo:codigoSchema.refine(v=>Number(v)>0),quantidade:quantidadeSchema.refine(v=>Number(v.replace(",","."))>0 && Number(v.replace(",","."))<=100000)});
const cmd=z.discriminatedUnion("rotina",[
  z.object({acao:z.literal("enviar"),id:uuid,rotina:z.literal("consulta_saldo"),codigo:codigoSchema}),
  z.object({acao:z.literal("enviar"),id:uuid,rotina:z.literal("a"),codigo:codigoSchema,quantidade:quantidadeSchema}),
  z.object({acao:z.literal("enviar"),id:uuid,rotina:z.literal("pedido_matriz"),itens:z.array(itemSchema).min(1).max(30)})
]);
const direitoRotina=(rotina:string)=>rotina==="a"?"autcomAjuste":rotina==="pedido_matriz"?"autcomPedidoMatriz":"autcomSaldo";
const pulso=z.object({
  whatsapp:z.enum(["conectado","conectando","qr","desconectado"]),
  autcom:z.enum(["logado","login","aguardando","sem_resposta","ausente"]),
  fila:z.enum(["ativa","pausada","conferencia","indisponivel"]),
  ocupado:z.boolean(), sincronizado:z.boolean(), pendentes:z.number().int().nonnegative()
}).strict();
const fim=z.object({acao:z.literal("resultado"),agente:uuid,id:uuid,status:z.enum(["EXECUTANDO","CONCLUIDA","SEM_ALTERACAO","FALHA","INCERTO","CANCELADO","CONFERIDO_MANUALMENTE"]),resultado:z.unknown().optional(),detalhe:z.string().max(600).optional()});
export async function responderApp(request:Request) {
  try {
    if(Number(request.headers.get("content-length"))>12000) return resposta({erro:"Pedido grande"},413);
    const texto=await request.text();
    if(texto.length>12000) return resposta({erro:"Pedido grande"},413);
    const body=JSON.parse(texto);
    if(body?.acao==="pulso" || body?.acao==="buscar" || body?.acao==="resultado" || body?.acao==="validar") {
      const erro=autenticarBot(request,process.env.AUTCOM_CONTAGENS_TOKEN);
      if(erro) return erro;
      if(body.acao==="pulso"){
        const {error}=await db.from("autcom_app_monitor").upsert({
          agente:uuid.parse(body.agente),estado:pulso.parse(body.estado),atualizado_em:new Date().toISOString()
        },{onConflict:"agente"});
        if(error) throw error;
        return resposta({ok:true});
      }
      if(body.acao==="buscar"){
        const agente=uuid.parse(body.agente);
        // Bots antigos continuam usando a reserva unitária. O novo confirma
        // quais IDs já estão persistidos na fila local antes de reservar outro.
        const recebidos=z.array(uuid).max(30).optional().parse(body.recebidos);
        const {data,error}=recebidos===undefined
          ? await db.rpc("autcom_app_claim",{p_agente:agente})
          : await db.rpc(body.versao===2?"autcom_app_claim_fila_v2":"autcom_app_claim_fila",{p_agente:agente,p_recebidos:recebidos});
        if(error) throw error;
        return resposta({pedido:data});
      }
      if(body.acao==="validar"){
        const agente=uuid.parse(body.agente), id=uuid.parse(body.id);
        const {data:p,error}=await pedidos().select("employee_id,rotina,status,criado_em,repeticao_de").eq("id",id).eq("agente",agente).maybeSingle();
        if(error) throw error;
        if(!p || !["ENVIADO","EXECUTANDO"].includes(p.status) || Date.now()-Date.parse(p.criado_em)>300000)
          return resposta({erro:"Pedido expirado ou indisponível"},403);
        if(p.repeticao_de && p.repeticao_de!==body.repeticao_de)
          return resposta({erro:"Atualize o bot para recuperar a rotina."},409);
        const e=await funcionario(p.employee_id);
        const d=e && effectiveEmployeePermissions(e);
        if(!d || !d.autcomApp || !d[direitoRotina(p.rotina)]) return resposta({erro:"Direito revogado"},403);
        return resposta({ok:true});
      }
      const p=fim.parse(body);
      const anteriores=p.status==="CONFERIDO_MANUALMENTE"?["INCERTO","ENVIADO","EXECUTANDO"]:["ENVIADO","EXECUTANDO"];
      const {error}=await pedidos().update({status:p.status,resultado:p.resultado??null,detalhe:p.detalhe??"",atualizado_em:new Date().toISOString()})
        .eq("id",p.id).eq("agente",p.agente).in("status",anteriores);
      if(error) throw error;
      const {data,error:leitura}=await pedidos().select("status").eq("id",p.id).eq("agente",p.agente).maybeSingle();
      if(leitura) throw leitura;
      return resposta({ok:data?.status===p.status});
    }
    // A sessão do aparelho é usada somente pelo app, com proteção contra
    // requisições de outras origens. A comunicação Bot/ERP continua via token.
    const origin=request.headers.get("origin");
    if(origin && origin !== new URL(request.url).origin) return resposta({erro:"Origem não autorizada"},403);
    if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return resposta({erro:"Formato inválido"},415);
    if(body.acao==="sair") return resposta({ok:true},200,limparSessaoApp());
    const authorization=request.headers.get("authorization");
    const auth=/^Bearer ([a-f0-9-]{36})\.([A-Za-z0-9_-]{32})$/.exec(authorization??"");
    if(authorization && !auth) return resposta({erro:"Acesso inválido"},401,limparSessaoApp());
    const sessao=lerSessaoApp(request.headers.get("cookie"));
    const id=auth?.[1] ?? sessao?.employeeId;
    if(!id || !uuid.safeParse(id).success) return resposta({erro:"Acesso inválido"},401,limparSessaoApp());
    const {data:cred,error}=await credenciais().select("segredo_hash").eq("employee_id",id).maybeSingle();
    if(error) throw error;
    const secret=process.env.SESSION_SECRET;
    if(!secret) return resposta({erro:"Sessão indisponível"},503);
    const valido=cred && typeof cred.segredo_hash==="string" && /^[a-f0-9]{64}$/.test(cred.segredo_hash) &&
      (auth ? timingSafeEqual(Buffer.from(cred.segredo_hash),Buffer.from(hash(auth[2]))) :
        !!sessao && sessaoAppValida(sessao,cred.segredo_hash,secret));
    if(!valido) return resposta({erro:"Acesso inválido"},401,limparSessaoApp());
    const e=await funcionario(id);
    if(!e || !effectiveEmployeePermissions(e).autcomApp) return resposta({erro:"Acesso desabilitado"},403,limparSessaoApp());
    const direitos=effectiveEmployeePermissions(e);
    if(body.acao==="entrar") return resposta({nome:e.name,direitos},200,criarSessaoApp(id,cred.segredo_hash,secret));
    if(body.acao==="saude" || body.acao==="saude_ao_vivo"){
      const ler=async()=>{
        const {data,error}=await db.from("autcom_app_monitor").select("estado,atualizado_em")
          .order("atualizado_em",{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(4000)).maybeSingle();
        if(error) throw error;
        return data;
      };
      const validar=(valor:unknown)=>pulso.parse(valor);
      if(body.acao==="saude") return resposta(amostra(await ler(),validar));
      return acompanharSinal(request.signal,ler,validar,(emitir,pronto,fechar)=>{
        // Isolar o WebSocket por requisição do Worker. Jamais compartilhar
        // um socket entre usuários nem expor credenciais do servidor ao APK.
        const cliente=createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{
          auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
        });
        const canal=cliente.channel("monitor-002");
        const cancelar=()=>{
          void cliente.removeChannel(canal).catch(()=>{}).finally(()=>cliente.realtime.disconnect());
        };
        try{
          canal.on("postgres_changes",{event:"*",schema:"public",table:"autcom_app_monitor"},evento=>{
            if(evento.eventType==="DELETE") return fechar();
            emitir({estado:evento.new.estado,atualizado_em:evento.new.atualizado_em});
          }).subscribe(status=>{
            if(status==="SUBSCRIBED") pronto();
            else if(status==="CHANNEL_ERROR" || status==="TIMED_OUT" || status==="CLOSED") fechar();
          });
        }catch{fechar();}
        return cancelar;
      });
    }
    if(body.acao==="repetir"){
      const origem=uuid.parse(body.id);
      const {data:p,error}=await pedidos().select("rotina,status").eq("id",origem)
        .eq("employee_id",e.id).maybeSingle();
      if(error) throw error;
      if(!p || p.status!=="FALHA" || !direitos[direitoRotina(p.rotina)])
        return resposta({erro:"Este comando não pode ser repetido."},403);
      const {data,error:falha}=await db.rpc("autcom_app_repetir",{p_origem:origem,p_funcionario:e.id});
      if(falha) throw falha;
      if(!data || data.erro) return resposta({erro:data?.erro??"Pedido indisponível."},409);
      return resposta(data);
    }
    if(["enviar","historico","pedido","ultimo"].includes(body.acao)){
      const {error}=await pedidos().update({status:"CANCELADO",detalhe:"Prazo de execução expirado",atualizado_em:new Date().toISOString()})
        .eq("employee_id",e.id).eq("status","NA_FILA").lt("criado_em",new Date(Date.now()-300000).toISOString());
      if(error) throw error;
    }
    if(body.acao==="enviar"){
      const p=cmd.parse(body);
      if(!direitos[direitoRotina(p.rotina)]) return resposta({erro:"Sem permissão"},403);
      if(p.rotina==="a" && (p.quantidade===undefined || Number(p.quantidade.replace(",","."))>100000)) return resposta({erro:"Quantidade inválida"},422);
      if(p.rotina==="pedido_matriz" && new Set(p.itens.map(i=>Number(i.codigo))).size!==p.itens.length) return resposta({erro:"Não repita códigos no pedido"},422);
      const codigo=p.rotina==="pedido_matriz"?p.itens[0].codigo:p.codigo;
      const comando=p.rotina==="pedido_matriz"?JSON.stringify(p.itens):p.rotina==="a"?p.codigo+" a"+p.quantidade:p.codigo+" - 1";
      const {error}=await pedidos().upsert({id:p.id,employee_id:e.id,funcionario:e.name,rotina:p.rotina,comando,codigo},{onConflict:"id",ignoreDuplicates:true});
      if(error?.code==="23505") return resposta({erro:"Pedido conflitante"},409);
      if(error) throw error;
      const {data,error:leitura}=await pedidos().select("id,status,comando").eq("id",p.id).eq("employee_id",e.id).maybeSingle();
      if(leitura || !data || data.comando!==comando) return resposta({erro:"Pedido conflitante"},409);
      return resposta(data);
    }
    if(body.acao==="historico" || body.acao==="pedido" || body.acao==="ultimo"){
      if(body.acao==="historico" && !direitos.autcomHistorico) return resposta({erro:"Sem permissão"},403);
      let q=pedidos().select("id,rotina,codigo,comando,status,criado_em,resultado,detalhe,repeticao_de").eq("employee_id",e.id);
      if(body.acao==="pedido") q=q.eq("id",uuid.parse(body.id));
      const {data,error}=await q.order("criado_em",{ascending:false}).order("id",{ascending:false}).limit(body.acao==="historico"?50:1);
      if(error) throw error;
      const falhas=(data??[]).filter(p=>p.status==="FALHA").map(p=>p.id);
      if(falhas.length){
        const filhos=await pedidos().select("repeticao_de").eq("employee_id",e.id).in("repeticao_de",falhas);
        if(filhos.error) throw filhos.error;
        const repetidas=new Set(filhos.data.map(p=>p.repeticao_de));
        for(const p of data??[]) if(repetidas.has(p.id)) Object.assign(p,{repetido:true});
      }
      if (!direitos.autcomSaldo) return resposta({pedidos:data});
      const lista = await completarSaldos(data ?? [], async codigos => {
        const {data: produtos, error: falha} = await db.rpc("autcom_app_produtos", {p_codigos: codigos})
          .abortSignal(AbortSignal.timeout(3000));
        if (falha) throw falha;
        return produtos ?? [];
      });
      return resposta({pedidos:lista});
    }
    return resposta({erro:"Operação inválida"},400);
  } catch(e) { return resposta({erro:e instanceof z.ZodError || e instanceof SyntaxError?"Dados inválidos":"Serviço indisponível"},e instanceof z.ZodError || e instanceof SyntaxError?422:503); }
}
