import { createHmac, timingSafeEqual } from "node:crypto";

export const NOME_COOKIE_APP = "__Secure-biglogno-operacional";
const ATRIBUTOS = "Path=/api/autcom-app; HttpOnly; Secure; SameSite=Strict";

function assinatura(employeeId: string, credencialHash: string, secret: string) {
  return createHmac("sha256", secret)
    .update("biglogno-operacional:v1:" + employeeId + ":" + credencialHash)
    .digest("base64url");
}

export function criarSessaoApp(employeeId: string, credencialHash: string, secret: string) {
  const token = employeeId + "." + assinatura(employeeId, credencialHash, secret);
  // O login é renovado a cada abertura. O navegador pode limitar o prazo máximo.
  return NOME_COOKIE_APP + "=" + token + "; " + ATRIBUTOS + "; Max-Age=34560000";
}

export function limparSessaoApp() {
  return NOME_COOKIE_APP + "=; " + ATRIBUTOS + "; Max-Age=0";
}

export function lerSessaoApp(cookieHeader: string | null) {
  const prefixo = NOME_COOKIE_APP + "=";
  const valor = cookieHeader?.split(";").map(v => v.trim()).find(v => v.startsWith(prefixo))?.slice(prefixo.length);
  const partes = /^([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(valor ?? "");
  return partes ? { employeeId: partes[1], assinatura: partes[2] } : null;
}

export function sessaoAppValida(sessao: NonNullable<ReturnType<typeof lerSessaoApp>>, credencialHash: string, secret: string) {
  const esperado = Buffer.from(assinatura(sessao.employeeId, credencialHash, secret));
  const recebido = Buffer.from(sessao.assinatura);
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}
