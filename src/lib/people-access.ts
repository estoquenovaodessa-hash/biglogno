export const lifetime = 60 * 60 * 1000;
export type PeopleGrant = { manager: string; ticket: string; expires: number };
export function validGrant(
  grant: PeopleGrant | undefined,
  manager: string,
  ticket: string,
  now: number,
) {
  return (
    !!grant &&
    grant.manager === manager &&
    ticket.length > 0 &&
    grant.ticket === ticket &&
    grant.expires > now
  );
}
export function passwordIssue(password: string) {
  if (password.includes("\0") || [...password.trim()].length < 12)
    return "Use pelo menos 12 caracteres.";
  if (new TextEncoder().encode(password).length > 72)
    return "A senha ultrapassa 72 bytes. Use uma frase mais curta.";
  return "";
}
