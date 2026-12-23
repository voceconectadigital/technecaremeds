/**
 * Aurora — o cabeçalho do portal e do campo.
 *
 * UM SÓ, para os dois aplicativos parecerem o mesmo produto: a logo da empresa,
 * o nome do aplicativo e, à direita, o que é próprio de cada um. A marca chega
 * por propriedade — este pacote não conhece a configuração de marca.
 */
import type { ReactNode } from 'react';
import { Logo } from './logo';

export interface CabecalhoDoAplicativoProps {
  logo: string;
  logoEscuro?: string | null;
  produto: string;
  /** O nome do aplicativo. Em tela estreita fica só para o leitor de tela. */
  aplicativo: string;
  /** Embrulha a marca no link do roteador de quem usa. */
  inicio: (marca: ReactNode) => ReactNode;
  /** O lado direito: conta, sincronização. */
  children?: ReactNode;
}

export function CabecalhoDoAplicativo({
  logo,
  logoEscuro,
  produto,
  aplicativo,
  inicio,
  children,
}: CabecalhoDoAplicativoProps) {
  return (
    <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2">
      {inicio(
        <>
          <Logo src={logo} srcEscuro={logoEscuro ?? null} nome={produto} largura={100} />
          <span className="sr-only sm:not-sr-only sm:border-l sm:border-border sm:pl-3 sm:text-sm sm:font-semibold sm:text-text">
            {aplicativo}
          </span>
        </>
      )}
      {children}
    </header>
  );
}
