import { describe, it, expect } from 'vitest';
import { erroLegivel } from '../erro-legivel';

describe('erro da fila no log', () => {
  it('objeto comum do pg-boss sai com a mensagem, o código e a fila — e nada além disso', () => {
    const r = erroLegivel({
      message: 'timeout exceeded when trying to connect',
      code: 'ETIMEDOUT',
      queue: 'aurora.sla.sweep',
      stack: 'Error: ...',
      parameters: ['dado de cliente'],
    });
    expect(r).toEqual({
      erro: 'timeout exceeded when trying to connect',
      codigo: 'ETIMEDOUT',
      fila: 'aurora.sla.sweep',
    });
  });

  it('Error, AggregateError sem mensagem, texto e vazio continuam legíveis', () => {
    expect(erroLegivel(new Error('caiu'))).toEqual({ erro: 'caiu' });
    expect(
      erroLegivel(new AggregateError([new Error('::1 recusou'), new Error('127.0.0.1 recusou')]))
    ).toEqual({
      erro: '::1 recusou; 127.0.0.1 recusou',
    });
    expect(erroLegivel('texto')).toEqual({ erro: 'texto' });
    expect(erroLegivel(undefined)).toEqual({ erro: 'undefined' });
    expect(erroLegivel({})).toEqual({ erro: 'erro sem mensagem' });
  });
});
