/**
 * Vencimento de plano na tela (homologação de 22/12/2026).
 *
 * Em produção, o ciclo que vencia em 19/03/2027 aparecia como "vence agora", e o "Executar plano"
 * mostrava a véspera, porque o dia gravado à meia-noite UTC era lido no fuso de Brasília.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dataDoVencimento } from '../features/painel/rotulos';

describe('dataDoVencimento', () => {
  const antes = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/Sao_Paulo';
  });
  afterAll(() => {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  });

  it('mostra o dia gravado, e não a véspera, no fuso de Brasília', () => {
    expect(new Date('2027-03-19T00:00:00Z').getDate()).toBe(18); // o fuso do teste vale mesmo
    expect(dataDoVencimento('2027-03-19T00:00:00.000Z')).toBe('19/03/2027');
    expect(dataDoVencimento('2027-03-19 00:00:00+00')).toBe('19/03/2027');
  });

  it('é uma data também para o passado e para hoje, nunca "agora"', () => {
    expect(dataDoVencimento('2026-12-19T00:00:00Z')).toBe('19/12/2026');
    expect(dataDoVencimento(new Date().toISOString())).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });
});
