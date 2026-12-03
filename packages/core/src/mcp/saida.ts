import { CATALOGO_DE_CARTOES, PROVEDORES } from '../cartao'
import { UFS } from '../uf'

const ref = (nome: string) => ({ $ref: `#/$defs/${nome}` })
const padrao = (pattern: string) => ({ type: 'string', pattern })

const objeto = (
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
  ...extra,
})

const CARTAO = objeto(
  {
    bandeira: { enum: ['visa', 'mastercard'] },
    numero: padrao('^\\d{16}$'),
    numeroFormatado: padrao('^\\d{4} \\d{4} \\d{4} \\d{4}$'),
    titular: padrao('^[A-Z ]{1,26}$'),
    validade: padrao('^\\d{2}/\\d{2}$'),
    mes: padrao('^(0[1-9]|1[0-2])$'),
    ano: padrao('^\\d{2}$'),
    cvv: padrao('^\\d{3}$'),
    provedor: { enum: [...PROVEDORES] },
    cenario: { type: 'string' },
  },
  {
    oneOf: PROVEDORES.map((provedor) => ({
      properties: {
        provedor: { const: provedor },
        cenario: { enum: CATALOGO_DE_CARTOES[provedor].map((c) => c.id) },
      },
    })),
  },
)

const PESSOA = objeto({
  nome: objeto({
    sexo: { enum: ['F', 'M'] },
    prenome: ref('texto'),
    sobrenomes: {
      type: 'array',
      items: ref('texto'),
      minItems: 2,
      maxItems: 2,
    },
    completo: ref('texto'),
    noCartao: padrao('^[A-Z ]{1,26}$'),
  }),
  nascimento: objeto({
    iso: ref('dataIso'),
    br: padrao('^\\d{2}/\\d{2}/\\d{4}$'),
    idade: { type: 'integer', minimum: 0 },
  }),
  cpf: padrao('^\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}$'),
  rg: objeto({
    numero: padrao('^\\d{2}\\.\\d{3}\\.\\d{3}-[\\dX]$'),
    orgaoEmissor: { const: 'SSP' },
    uf: { const: 'SP' },
  }),
  pis: padrao('^\\d{3}\\.\\d{5}\\.\\d{2}-\\d$'),
  tituloEleitor: padrao('^\\d{4} \\d{4} \\d{4}$'),
  celular: objeto({
    ddd: padrao('^[1-9]{2}$'),
    numero: padrao('^9\\d{4}-\\d{4}$'),
    formatado: padrao('^\\(\\d{2}\\) 9\\d{4}-\\d{4}$'),
    digitos: padrao('^\\d{11}$'),
    e164: padrao('^\\+55\\d{11}$'),
  }),
  email: objeto({
    usuario: padrao('^[a-z]+-[a-z]+-\\d{4}$'),
    endereco: padrao('^[a-z]+-[a-z]+-\\d{4}@[a-z0-9.-]+$'),
    caixaUrl: { type: ['string', 'null'], pattern: '^https://' },
  }),
  senha: { type: 'string', minLength: 12, maxLength: 16 },
  endereco: objeto({
    cep: padrao('^\\d{5}-\\d{3}$'),
    logradouro: ref('texto'),
    bairro: ref('texto'),
    cidade: ref('texto'),
    uf: ref('uf'),
    ddd: padrao('^[1-9]{2}$'),
    numero: padrao('^\\d+$'),
    complemento: { type: 'string' },
  }),
  empresa: objeto({
    razaoSocial: ref('texto'),
    nomeFantasia: ref('texto'),
    cnpj: padrao('^\\d{2}\\.\\d{3}\\.\\d{3}/\\d{4}-\\d{2}$'),
  }),
  cartao: CARTAO,
})

export const SEMENTE_DEVOLVIDA = {
  type: 'string',
  minLength: 1,
  maxLength: 256,
}
export const DATA_ISO = padrao('^\\d{4}-\\d{2}-\\d{2}$')

export const SAIDA_DA_PESSOA: Record<string, unknown> = {
  ...objeto({
    formato: { const: 2 },
    motor: ref('versao'),
    semente: ref('semente'),
    hoje: ref('dataIso'),
    pessoa: ref('pessoa'),
  }),
  $defs: {
    versao: padrao('^\\d+\\.\\d+\\.\\d+'),
    semente: SEMENTE_DEVOLVIDA,
    dataIso: DATA_ISO,
    uf: { enum: [...UFS] },
    texto: { type: 'string', minLength: 1 },
    pessoa: PESSOA,
  },
}
