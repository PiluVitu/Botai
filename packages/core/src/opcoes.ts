import { lerDataISO } from './nascimento'
import { type UF, UFS } from './uf'

export type NomeDaOpcao =
  | 'semente'
  | 'hoje'
  | 'uf'
  | 'dominioEmail'
  | 'n'
  | 'cartao'
  | 'cenario'
  | 'cenarios'

export class ErroDeOpcao extends Error {
  readonly opcao: NomeDaOpcao

  constructor(opcao: NomeDaOpcao, mensagem: string) {
    super(mensagem)
    this.name = 'ErroDeOpcao'
    this.opcao = opcao
  }
}

export const LIMITE_DO_LOTE = 100_000

export const PISO_DO_HOJE = '1900-01-01'

// O Date.UTC lê os anos 0–99 como 1900–1999: abaixo do piso, a idade sai negativa ou o sorteio quebra.
export function lerHoje(hoje: string): string {
  let existe = true
  try {
    lerDataISO(hoje)
  } catch {
    existe = false
  }
  if (!existe || hoje < PISO_DO_HOJE)
    throw new ErroDeOpcao(
      'hoje',
      `hoje precisa ser uma data AAAA-MM-DD que existe, de ${PISO_DO_HOJE} em diante, recebido "${hoje}"`,
    )
  return hoje
}

export function lerUF(uf: string): UF {
  const sigla = uf.toUpperCase()
  if (!(UFS as readonly string[]).includes(sigla))
    throw new ErroDeOpcao(
      'uf',
      `uf desconhecida "${uf}" (use uma das 27 siglas, ex.: SP)`,
    )
  return sigla as UF
}

const ROTULO_DE_DOMINIO = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function lerDominioEmail(dominio: string): string {
  const minusculo = dominio.toLowerCase()
  const rotulos = minusculo.split('.')
  const valido =
    minusculo.length <= 253 &&
    rotulos.length >= 2 &&
    rotulos.every((r) => ROTULO_DE_DOMINIO.test(r)) &&
    !/^\d+$/.test(rotulos[rotulos.length - 1])
  if (!valido)
    throw new ErroDeOpcao(
      'dominioEmail',
      `domínio de e-mail inválido "${dominio}" (ex.: example.com)`,
    )
  return minusculo
}

export function lerQuantidade(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > LIMITE_DO_LOTE)
    throw new ErroDeOpcao(
      'n',
      `n precisa ser um inteiro de 0 a ${LIMITE_DO_LOTE}, recebido ${n}`,
    )
  return n
}
