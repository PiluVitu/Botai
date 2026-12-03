export type TipoJson = 'string' | 'integer' | 'boolean' | 'object' | 'array'

export interface Esquema {
  type?: TipoJson | readonly TipoJson[]
  description?: string
  enum?: readonly (string | number)[]
  minimum?: number
  maxLength?: number
  items?: Esquema
  minItems?: number
  properties?: Readonly<Record<string, Esquema>>
  required?: readonly string[]
  additionalProperties?: false
  minProperties?: number
}

export class ErroDeEsquema extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroDeEsquema'
  }
}

const NOME_DO_TIPO: Record<TipoJson, string> = {
  string: 'texto',
  integer: 'inteiro',
  boolean: 'booleano',
  object: 'objeto',
  array: 'lista',
}

const ECO_MAXIMO = 100

const tem = (objeto: object, chave: string) =>
  Object.prototype.hasOwnProperty.call(objeto, chave)

function eco(valor: unknown): string {
  const texto = String(valor)
  return texto.length > ECO_MAXIMO ? `${texto.slice(0, ECO_MAXIMO)}…` : texto
}

function tipoDe(valor: unknown): string {
  if (valor === null) return 'null'
  if (Array.isArray(valor)) return 'lista'
  if (typeof valor === 'string') return 'texto'
  if (typeof valor === 'number') return 'número'
  if (typeof valor === 'boolean') return 'booleano'
  return 'objeto'
}

function ehDoTipo(valor: unknown, tipo: TipoJson): boolean {
  if (tipo === 'integer') return Number.isInteger(valor)
  if (tipo === 'array') return Array.isArray(valor)
  if (tipo === 'object')
    return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
  return typeof valor === tipo
}

const filho = (caminho: string, nome: string) =>
  caminho === '' ? nome : `${caminho}.${nome}`

function conferirObjeto(
  valor: Record<string, unknown>,
  esquema: Esquema,
  caminho: string,
): void {
  const propriedades = esquema.properties ?? {}
  const nomes = Object.keys(propriedades)
  for (const nome of Object.keys(valor))
    if (esquema.additionalProperties === false && !tem(propriedades, nome))
      throw new ErroDeEsquema(
        caminho === ''
          ? `argumento desconhecido: ${eco(nome)} (aceitos: ${nomes.join(', ')})`
          : `${caminho}: chave desconhecida "${eco(nome)}" (use ${nomes.join(', ')})`,
      )
  for (const nome of esquema.required ?? [])
    if (!tem(valor, nome))
      throw new ErroDeEsquema(
        `falta o argumento obrigatório ${filho(caminho, nome)}`,
      )
  const quantas = Object.keys(valor).length
  if (esquema.minProperties !== undefined && quantas < esquema.minProperties)
    throw new ErroDeEsquema(
      `${caminho} precisa de ao menos ${esquema.minProperties} chave`,
    )
  for (const nome of nomes)
    if (tem(valor, nome))
      conferir(valor[nome], propriedades[nome], filho(caminho, nome))
}

function conferir(valor: unknown, esquema: Esquema, caminho: string): void {
  const rotulo = caminho === '' ? 'arguments' : caminho
  if (esquema.type !== undefined) {
    const tipos: readonly TipoJson[] =
      typeof esquema.type === 'string' ? [esquema.type] : esquema.type
    if (!tipos.some((t) => ehDoTipo(valor, t)))
      throw new ErroDeEsquema(
        `${rotulo} precisa ser ${tipos.map((t) => NOME_DO_TIPO[t]).join(' ou ')}, recebido ${tipoDe(valor)}`,
      )
  }
  if (
    esquema.enum !== undefined &&
    !esquema.enum.includes(valor as string | number)
  )
    throw new ErroDeEsquema(
      `${rotulo} desconhecido "${eco(valor)}" (use ${esquema.enum.join(', ')})`,
    )
  if (
    esquema.minimum !== undefined &&
    typeof valor === 'number' &&
    valor < esquema.minimum
  )
    throw new ErroDeEsquema(
      `${rotulo} precisa ser no mínimo ${esquema.minimum}, recebido ${valor}`,
    )
  if (
    esquema.maxLength !== undefined &&
    typeof valor === 'string' &&
    [...valor].length > esquema.maxLength
  )
    throw new ErroDeEsquema(
      `${rotulo} com mais de ${esquema.maxLength} caracteres`,
    )
  if (Array.isArray(valor)) {
    if (esquema.minItems !== undefined && valor.length < esquema.minItems)
      throw new ErroDeEsquema(
        `${rotulo} precisa de ao menos ${esquema.minItems} item`,
      )
    if (esquema.items !== undefined)
      valor.forEach((item, i) =>
        conferir(item, esquema.items!, `${rotulo}[${i}]`),
      )
  } else if (ehDoTipo(valor, 'object'))
    conferirObjeto(valor as Record<string, unknown>, esquema, caminho)
}

export function conferirEsquema(valor: unknown, esquema: Esquema): void {
  conferir(valor, esquema, '')
}
