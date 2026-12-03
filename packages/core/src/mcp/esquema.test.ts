import { Ajv2020 } from 'ajv/dist/2020.js'
import { conferirEsquema, type Esquema, ErroDeEsquema } from './esquema'

const ESQUEMA: Esquema = {
  type: 'object',
  properties: {
    semente: { type: ['string', 'integer'] },
    n: { type: 'integer', minimum: 1 },
    formato: { type: 'string', enum: ['json', 'csv'] },
    formatado: { type: 'boolean' },
    uf: { type: 'string', maxLength: 5 },
    campos: {
      type: 'array',
      items: { type: 'string', enum: ['nome', 'cpf'] },
      minItems: 1,
    },
    cenarios: {
      type: 'object',
      properties: {
        aprovado: { type: 'integer', minimum: 1 },
        recusado: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
      minProperties: 1,
    },
  },
  required: ['n'],
  additionalProperties: false,
}

const mensagem = (valor: unknown) => {
  try {
    conferirEsquema(valor, ESQUEMA)
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroDeEsquema)
    return (erro as Error).message
  }
  return undefined
}

describe('conferirEsquema', () => {
  test.each([
    [{ n: 1 }],
    [{ n: 3, semente: 'abc' }],
    [{ n: 3, semente: 42 }],
    [{ n: 1, formato: 'csv', formatado: true, uf: 'sp' }],
    [{ n: 1, campos: ['nome', 'cpf'] }],
    [{ n: 1, cenarios: { recusado: 2, aprovado: 1 } }],
    [{ n: 1.0 }],
  ])('aceita %j', (valor) => {
    expect(mensagem(valor)).toBeUndefined()
  })

  test.each([
    [{}, 'falta o argumento obrigatório n'],
    [{ n: '3' }, 'n precisa ser inteiro, recebido texto'],
    [{ n: 1.5 }, 'n precisa ser inteiro, recebido número'],
    [{ n: 0 }, 'n precisa ser no mínimo 1, recebido 0'],
    [{ n: 1, semente: 1.5 }, 'semente precisa ser texto ou inteiro'],
    [{ n: 1, semente: null }, 'semente precisa ser texto ou inteiro'],
    [{ n: 1, formato: 'xml' }, 'formato desconhecido "xml" (use json, csv)'],
    [{ n: 1, formatado: 'sim' }, 'formatado precisa ser booleano'],
    [{ n: 1, uf: 'abcdef' }, 'uf com mais de 5 caracteres'],
    [{ n: 1, campos: 'nome' }, 'campos precisa ser lista'],
    [{ n: 1, campos: [] }, 'campos precisa de ao menos 1 item'],
    [{ n: 1, campos: ['rg'] }, 'campos[0] desconhecido "rg" (use nome, cpf)'],
    [{ n: 1, cenarios: [] }, 'cenarios precisa ser objeto, recebido lista'],
    [{ n: 1, cenarios: {} }, 'cenarios precisa de ao menos 1 chave'],
    [
      { n: 1, cenarios: { aprovado: 0 } },
      'cenarios.aprovado precisa ser no mínimo 1',
    ],
    [
      { n: 1, cenarios: { chargeback: 1 } },
      'cenarios: chave desconhecida "chargeback" (use aprovado, recusado)',
    ],
    [
      { n: 1, intruso: 1 },
      'argumento desconhecido: intruso (aceitos: semente, n, formato, formatado, uf, campos, cenarios)',
    ],
  ])('recusa %j: %s', (valor, esperado) => {
    expect(mensagem(valor)).toContain(esperado)
  })

  // Sem a conferência de propriedade própria, "constructor" e "toString" achariam o
  // Object.prototype e passariam como argumentos conhecidos.
  test.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'chave herdada do Object.prototype (%s) é desconhecida',
    (chave) => {
      const valor = JSON.parse(`{"n":1,"${chave}":1}`)
      expect(mensagem(valor)).toContain(`argumento desconhecido: ${chave}`)
    },
  )

  test('valor ecoado na mensagem tem no máximo 100 caracteres', () => {
    const texto = mensagem({ n: 1, formato: 'x'.repeat(10_000) })!
    expect(texto).toContain(`"${'x'.repeat(100)}…"`)
    expect(texto.length).toBeLessThan(200)
  })

  test('o veredito é o mesmo do Ajv (JSON Schema 2020-12, modo estrito)', () => {
    const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
    const conferir = ajv.compile(ESQUEMA)
    const casos: unknown[] = [
      { n: 1 },
      { n: 3, semente: 42, campos: ['cpf'] },
      { n: 1, cenarios: { aprovado: 3 } },
      {},
      { n: 0 },
      { n: 1, semente: 1.5 },
      { n: 1, formato: 'xml' },
      { n: 1, campos: [] },
      { n: 1, cenarios: {} },
      { n: 1, cenarios: { chargeback: 1 } },
      { n: 1, intruso: true },
      { n: 1, uf: 'abcdef' },
      JSON.parse('{"n":1,"constructor":1}'),
    ]
    for (const caso of casos)
      expect([caso, mensagem(caso) === undefined]).toEqual([
        caso,
        conferir(caso),
      ])
  })
})
