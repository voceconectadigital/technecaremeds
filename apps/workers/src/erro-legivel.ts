/**
 * O erro numa linha de log que serve para diagnosticar.
 *
 * O pg-boss emite as falhas da fila como OBJETO COMUM (`{ ...erro, message,
 * queue }`), não como `Error`: `String(e)` virava "[object Object]" e a causa
 * se perdia. Só entram campos escolhidos — nunca o objeto inteiro, que pode
 * trazer parâmetros da consulta.
 */
export function erroLegivel(e: unknown): { erro: string; codigo?: string; fila?: string } {
  if (typeof e !== 'object' || e === null) return { erro: String(e) };
  const { message, code, queue, errors } = e as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
  // Conexão recusada em mais de um endereço chega como AggregateError SEM mensagem.
  const internas = Array.isArray(errors) ? errors.map((x) => erroLegivel(x).erro).join('; ') : '';
  const codigo = texto(code);
  const fila = texto(queue);
  return {
    erro: texto(message) ?? texto(internas) ?? codigo ?? 'erro sem mensagem',
    ...(codigo ? { codigo } : {}),
    ...(fila ? { fila } : {}),
  };
}
