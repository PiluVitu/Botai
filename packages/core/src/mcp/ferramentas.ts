import { somenteDigitos } from '../aleatorio'
import {
  CATALOGO_DE_CARTOES,
  escolherNumero,
  formatarNumeroCartao,
  lerCartao,
  lerTextosDoCartao,
  NOME_DO_PROVEDOR,
  PROVEDORES,
} from '../cartao'
import { AVULSOS, VALIDADORES } from '../cli/avulsos'
import { envelopar } from '../envelope'
import {
  type OpcoesDoLote,
  type OpcoesResolvidas,
  pessoaResolvida,
  resolverOpcoes,
  somaDosCenarios,
  TENTATIVAS_POR_PESSOA,
} from '../gerar'
import { hojeEmSaoPaulo } from '../hoje'
import { textoDoLote } from '../lote'
import {
  ErroDeOpcao,
  lerDominioEmail,
  lerUF,
  type NomeDaOpcao,
  PISO_DO_HOJE,
} from '../opcoes'
import {
  COLUNAS,
  DIALETOS,
  ErroDoPlano,
  type Formato,
  FORMATOS,
  lerCampos,
  lerDialeto,
  lerTabela,
} from '../plano'
import {
  rngDeSemente,
  sementeAleatoria,
  TAMANHO_MAXIMO_DA_SEMENTE,
  textoDaSemente,
} from '../semente'
import { UFS } from '../uf'
import { MOTOR } from '../versao'
import { conferirEsquema, type Esquema, ErroDeEsquema } from './esquema'
import { NOTA_DE_DADOS_FICTICIOS } from './nota'
import { DATA_ISO, SAIDA_DA_PESSOA, SEMENTE_DEVOLVIDA } from './saida'

export interface DefinicaoDaFerramenta {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
}

export interface ResultadoDaFerramenta {
  content: { type: 'text'; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export interface Ferramenta {
  definicao: DefinicaoDaFerramenta
  chamar(argumentos: Record<string, unknown>): ResultadoDaFerramenta
}

export const LIMITE_DO_MCP = 30
export const TETO_DO_TEXTO = 48_000

class ErroDeArgumento extends Error {}

type Argumentos = Record<string, unknown>

const NOME_DO_ARGUMENTO: Record<NomeDaOpcao, string> = {
  semente: 'semente',
  hoje: 'hoje',
  uf: 'uf',
  dominioEmail: 'dominio_email',
  n: 'n',
  cartao: 'cartao',
  cenario: 'cenario',
  cenarios: 'cenarios',
}

const CENARIOS: string[] = [
  ...new Set(
    PROVEDORES.flatMap((p) => CATALOGO_DE_CARTOES[p].map((c): string => c.id)),
  ),
]

const CENARIOS_POR_PROVEDOR = PROVEDORES.map(
  (p) =>
    `${p} (${NOME_DO_PROVEDOR[p]}): ${CATALOGO_DE_CARTOES[p].map((c) => c.id).join(', ')}`,
).join('; ')

const texto = (description: string, maxLength?: number): Esquema =>
  maxLength === undefined
    ? { type: 'string', description }
    : { type: 'string', description, maxLength }

const SEMENTE: Esquema = {
  type: ['string', 'integer'],
  description:
    'Semente (texto de até 256 caracteres, ou inteiro). A mesma semente dá sempre o mesmo resultado. Sem ela, uma é sorteada e devolvida na resposta.',
}

const sufixoDoLote = (n: number) => `/${n - 1}/${TENTATIVAS_POR_PESSOA}`
const maximoDaSementeNoLote = (n: number) =>
  TAMANHO_MAXIMO_DA_SEMENTE - sufixoDoLote(n).length

function conferirSementeDoLote(semente: string, n: number) {
  const maximo = maximoDaSementeNoLote(n)
  if (n > 0 && semente.length > maximo)
    throw new ErroDeOpcao(
      'semente',
      `num lote de ${n} pessoas, a semente aceita até ${maximo} caracteres (recebida com ${semente.length})`,
    )
}

const CARTAO: Esquema = {
  type: 'string',
  enum: PROVEDORES,
  description: `Provedor dos cartões de teste (padrão: stripe). Cenários de cada um: ${CENARIOS_POR_PROVEDOR}.`,
}

const CENARIO: Esquema = {
  type: 'string',
  enum: CENARIOS,
  description: `Cenário do cartão de teste, do provedor em cartao (padrão: aprovado). ${CENARIOS_POR_PROVEDOR}.`,
}

const DA_PESSOA: Readonly<Record<string, Esquema>> = {
  semente: SEMENTE,
  hoje: texto(
    `Data de referência AAAA-MM-DD, de ${PISO_DO_HOJE} em diante (idade, validade do cartão). Sem ela, a data de hoje em São Paulo, devolvida na resposta.`,
    100,
  ),
  uf: texto(
    `Sigla da UF do endereço (${UFS.join(', ')}). O CPF, o título e o DDD do celular seguem a UF.`,
    100,
  ),
  dominio_email: texto(
    'Domínio do e-mail (ex.: example.com). Sem ele, um domínio de caixa de entrada pública.',
    253,
  ),
  cartao: CARTAO,
}

const ANOTACOES = { readOnlyHint: true, openWorldHint: false } as const

interface Molde {
  name: string
  title: string
  description: string
  esquema: Esquema
  saida?: Record<string, unknown>
  chamar(argumentos: Argumentos): ResultadoDaFerramenta
}

function mensagemDe(erro: unknown): string | undefined {
  if (
    erro instanceof ErroDeEsquema ||
    erro instanceof ErroDeArgumento ||
    erro instanceof ErroDoPlano
  )
    return erro.message
  if (erro instanceof ErroDeOpcao)
    return `${NOME_DO_ARGUMENTO[erro.opcao]}: ${erro.message}`
  return undefined
}

function ferramenta(molde: Molde): Ferramenta {
  return {
    definicao: {
      name: molde.name,
      title: molde.title,
      description: `${NOTA_DE_DADOS_FICTICIOS}\n\n${molde.description}`,
      inputSchema: { ...molde.esquema },
      ...(molde.saida && { outputSchema: molde.saida }),
      annotations: { title: molde.title, ...ANOTACOES },
    },
    chamar(argumentos) {
      try {
        conferirEsquema(argumentos, molde.esquema)
        return molde.chamar(argumentos)
      } catch (erro) {
        const mensagem = mensagemDe(erro)
        if (mensagem === undefined) throw erro
        return { content: [{ type: 'text', text: mensagem }], isError: true }
      }
    },
  }
}

const bloco = (text: string) => ({ type: 'text' as const, text })
const rodape = (semente: string, hoje: string) =>
  bloco(`semente: ${semente} · hoje: ${hoje}`)

const textoDe = (argumentos: Argumentos, nome: string) =>
  argumentos[nome] as string | undefined

const textoDosCenarios = (cenarios: Readonly<Record<string, unknown>>) =>
  Object.entries(cenarios)
    .map(([c, q]) => `${c}:${String(q)}`)
    .join(',')

function opcoesDe(argumentos: Argumentos): OpcoesResolvidas {
  const opcoes: OpcoesDoLote = {}
  const semente = argumentos.semente as string | number | undefined
  const hoje = textoDe(argumentos, 'hoje')
  const uf = textoDe(argumentos, 'uf')
  const dominio = textoDe(argumentos, 'dominio_email')
  if (semente !== undefined) opcoes.semente = semente
  if (hoje !== undefined) opcoes.hoje = hoje
  if (uf !== undefined) opcoes.uf = lerUF(uf)
  if (dominio !== undefined) opcoes.dominioEmail = lerDominioEmail(dominio)
  const cenarios = argumentos.cenarios as Record<string, number> | undefined
  const cartao = lerTextosDoCartao({
    cartao: textoDe(argumentos, 'cartao'),
    cenario: textoDe(argumentos, 'cenario'),
    cenarios: cenarios && textoDosCenarios(cenarios),
  })
  if (cartao !== undefined) opcoes.cartao = cartao
  return resolverOpcoes(opcoes)
}

const gerarPessoa = ferramenta({
  name: 'gerar_pessoa',
  title: 'Gerar pessoa de teste',
  description:
    'Gera uma pessoa brasileira de teste completa (nome, nascimento, CPF, RG, PIS, título de eleitor, celular, e-mail, senha, endereço, empresa e cartão), no envelope formato 2 do Botaí, o mesmo do `botai pessoa`. O último bloco de texto traz a semente e o hoje usados, que reproduzem a pessoa.',
  esquema: {
    type: 'object',
    properties: { ...DA_PESSOA, cenario: CENARIO },
    additionalProperties: false,
  },
  saida: SAIDA_DA_PESSOA,
  chamar(argumentos) {
    const r = opcoesDe(argumentos)
    const envelope = envelopar(r.semente, r.hoje, pessoaResolvida(r))
    return {
      content: [bloco(JSON.stringify(envelope)), rodape(r.semente, r.hoje)],
      structuredContent: { ...envelope },
    }
  },
})

const aspas = (valor: string) =>
  /^[\w./:@%+,=-]+$/.test(valor) ? valor : `'${valor.replace(/'/g, `'\\''`)}'`

function comandoDaCli(
  argumentos: Argumentos,
  r: OpcoesResolvidas,
  formato: Formato,
): string {
  const partes = [`npx -y -p @pilutech/botai-core@${MOTOR} botai pessoas`]
  const par = (flag: string, valor: unknown) => {
    if (valor !== undefined) partes.push(`${flag} ${aspas(String(valor))}`)
  }
  const cenarios = r.cartao?.cenarios
  par('-n', argumentos.n)
  par('--semente', r.semente)
  par('--hoje', r.hoje)
  par('--uf', r.uf)
  par('--dominio-email', r.dominioEmail)
  par('--cartao', argumentos.cartao)
  par('--cenarios', cenarios && textoDosCenarios(cenarios))
  par('--formato', formato)
  par('--dialeto', argumentos.dialeto)
  par('--tabela', argumentos.tabela)
  par('--campos', (argumentos.campos as string[] | undefined)?.join(','))
  return partes.join(' ')
}

const gerarPessoas = ferramenta({
  name: 'gerar_pessoas',
  title: 'Gerar lote de pessoas de teste',
  description: `Gera até ${LIMITE_DO_MCP} pessoas de teste distintas (sem e-mail, CPF ou CNPJ repetido), no texto do \`botai pessoas\`: json (o envelope, sem recuo), ndjson (um envelope por linha), csv ou sql (INSERT). O csv, o sql e o ndjson saem iguais, byte a byte, aos da CLI com as mesmas opções. Acima de ${LIMITE_DO_MCP}, a resposta de erro traz o comando da CLI com a mesma semente, e as primeiras ${LIMITE_DO_MCP} pessoas dele são as mesmas desta ferramenta. O último bloco de texto traz a semente e o hoje usados, que reproduzem o lote.`,
  esquema: {
    type: 'object',
    properties: {
      n: {
        type: 'integer',
        minimum: 0,
        description: `Quantas pessoas (de 0 a ${LIMITE_DO_MCP}). Obrigatório sem cenarios; com eles, vale a soma, e um n diferente é erro.`,
      },
      ...DA_PESSOA,
      semente: {
        ...SEMENTE,
        description: `Semente (texto de até ${maximoDaSementeNoLote(LIMITE_DO_MCP)} caracteres, ou inteiro): cada pessoa do lote usa a semente com a posição e a tentativa no fim. A mesma semente dá sempre o mesmo lote. Sem ela, uma é sorteada e devolvida na resposta.`,
      },
      cenarios: {
        type: 'object',
        properties: Object.fromEntries(
          CENARIOS.map((c) => [c, { type: 'integer', minimum: 1 }]),
        ),
        additionalProperties: false,
        minProperties: 1,
        description:
          'Quantas pessoas de cada cenário do cartão, ex.: {"recusado": 10, "aprovado": 2}. A ordem das chaves é a dos grupos no lote (o mesmo que --cenarios recusado:10,aprovado:2 na CLI). Os cenários são os do provedor em cartao.',
      },
      formato: {
        type: 'string',
        enum: FORMATOS,
        description: 'Formato do texto (padrão: json).',
      },
      dialeto: {
        type: 'string',
        enum: DIALETOS,
        description: 'Dialeto do sql (padrão: postgres). Só com formato sql.',
      },
      tabela: texto(
        'Tabela do INSERT, ou esquema.tabela (letras, dígitos e _, até 63 caracteres cada; padrão: pessoas). Só com formato sql.',
        127,
      ),
      campos: {
        type: 'array',
        items: { type: 'string', enum: COLUNAS },
        minItems: 1,
        description:
          'Colunas do csv ou do sql, nesta ordem (padrão: todas). Só com formato csv ou sql.',
      },
    },
    additionalProperties: false,
  },
  chamar(argumentos) {
    const formato = (argumentos.formato as Formato | undefined) ?? 'json'
    const ehSql = formato === 'sql'
    for (const nome of ['dialeto', 'tabela'])
      if (argumentos[nome] !== undefined && !ehSql)
        throw new ErroDeArgumento(`${nome} só vale com formato sql`)
    const campos = argumentos.campos as string[] | undefined
    if (campos !== undefined && formato !== 'csv' && !ehSql)
      throw new ErroDeArgumento('campos só vale com formato csv ou sql')
    const colunas = campos === undefined ? COLUNAS : lerCampos(campos.join(','))
    const dialeto = lerDialeto(textoDe(argumentos, 'dialeto') ?? 'postgres')
    const tabela = lerTabela(textoDe(argumentos, 'tabela') ?? 'pessoas')
    const r = opcoesDe(argumentos)
    let n = argumentos.n as number | undefined
    if (n === undefined) {
      if (r.cartao?.cenarios === undefined)
        throw new ErroDeArgumento('n é obrigatório sem cenarios')
      n = somaDosCenarios(r.cartao)
    }
    const partes = textoDoLote(n, r, {
      formato,
      dialeto,
      tabela,
      colunas,
      recuo: 0,
    })
    conferirSementeDoLote(r.semente, n)
    if (n > LIMITE_DO_MCP)
      throw new ErroDeArgumento(
        `gerar_pessoas devolve no máximo ${LIMITE_DO_MCP} pessoas por chamada (pedidas: ${n}). Para o lote inteiro, rode a CLI com a mesma semente (as primeiras ${LIMITE_DO_MCP} pessoas são as mesmas desta ferramenta): ${comandoDaCli(argumentos, r, formato)}`,
      )
    const texto = Array.from(partes).join('')
    const fim = rodape(r.semente, r.hoje)
    const total = texto.length + fim.text.length
    if (total > TETO_DO_TEXTO)
      throw new ErroDeArgumento(
        `a resposta passaria de ${TETO_DO_TEXTO} caracteres (${total}), o que o cliente de IA não mostra por inteiro. Peça menos pessoas ou menos campos, use o csv, ou rode a CLI com a mesma semente: ${comandoDaCli(argumentos, r, formato)}`,
      )
    return { content: [bloco(texto), fim] }
  },
})

const TIPOS_DE_DOCUMENTO = [...Object.keys(AVULSOS), 'cartao']

const gerarDocumento = ferramenta({
  name: 'gerar_documento',
  title: 'Gerar documento de teste',
  description:
    'Gera um valor avulso, igual ao `botai <tipo>`: cpf, cnpj, rg, pis, titulo (de eleitor), celular, cep (real) ou cartao (número de teste do provedor). Sem formatado, só os dígitos. O último bloco de texto traz a semente que reproduz o valor (e o hoje, que não muda o valor).',
  esquema: {
    type: 'object',
    properties: {
      tipo: {
        type: 'string',
        enum: TIPOS_DE_DOCUMENTO,
        description: 'O que gerar.',
      },
      formatado: {
        type: 'boolean',
        description:
          'Com pontuação (ex.: 123.456.789-09, 4242 4242 4242 4242). Padrão: false.',
      },
      uf: texto(
        `Sigla da UF, só para cpf, titulo, celular e cep (${UFS.join(', ')}).`,
        100,
      ),
      semente: SEMENTE,
      cartao: CARTAO,
      cenario: CENARIO,
    },
    required: ['tipo'],
    additionalProperties: false,
  },
  saida: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: TIPOS_DE_DOCUMENTO },
      valor: { type: 'string', minLength: 1 },
      semente: SEMENTE_DEVOLVIDA,
      hoje: DATA_ISO,
    },
    required: ['tipo', 'valor', 'semente', 'hoje'],
    additionalProperties: false,
  },
  chamar(argumentos) {
    const tipo = argumentos.tipo as string
    const ehCartao = tipo === 'cartao'
    const uf = textoDe(argumentos, 'uf')
    if (uf !== undefined && (ehCartao || !AVULSOS[tipo].aceitaUf))
      throw new ErroDeArgumento(`uf não vale para ${tipo}`)
    for (const nome of ['cartao', 'cenario'])
      if (argumentos[nome] !== undefined && !ehCartao)
        throw new ErroDeArgumento(`${nome} só vale com tipo cartao`)
    const semente = textoDaSemente(
      (argumentos.semente as string | number | undefined) ?? sementeAleatoria(),
    )
    const formatado = argumentos.formatado === true
    let valor: string
    if (ehCartao) {
      const escolhido = lerCartao(
        lerTextosDoCartao({
          cartao: textoDe(argumentos, 'cartao'),
          cenario: textoDe(argumentos, 'cenario'),
        }),
      )
      const { numero } = escolherNumero(rngDeSemente(semente), escolhido)
      valor = formatado ? formatarNumeroCartao(numero) : numero
    } else {
      const bruto = AVULSOS[tipo].gerar(
        rngDeSemente(semente),
        uf === undefined ? undefined : lerUF(uf),
      )
      valor = formatado ? bruto : somenteDigitos(bruto)
    }
    const hoje = hojeEmSaoPaulo()
    return {
      content: [bloco(valor), rodape(semente, hoje)],
      structuredContent: { tipo, valor, semente, hoje },
    }
  },
})

const validar = ferramenta({
  name: 'validar',
  title: 'Validar documento',
  description:
    'Confere os dígitos verificadores de um documento (cpf, cnpj, rg, pis, titulo) ou o Luhn de um número de cartao, como o `botai validar`, com ou sem pontuação. Responde válido ou inválido; um valor inválido não é erro da ferramenta.',
  esquema: {
    type: 'object',
    properties: {
      tipo: {
        type: 'string',
        enum: Object.keys(VALIDADORES),
        description: 'O tipo do documento.',
      },
      valor: texto('O valor a conferir.'),
    },
    required: ['tipo', 'valor'],
    additionalProperties: false,
  },
  saida: {
    type: 'object',
    properties: { valido: { type: 'boolean' } },
    required: ['valido'],
    additionalProperties: false,
  },
  chamar(argumentos) {
    const valido = VALIDADORES[argumentos.tipo as string](
      argumentos.valor as string,
    )
    return {
      content: [bloco(valido ? 'válido' : 'inválido')],
      structuredContent: { valido },
    }
  },
})

export const FERRAMENTAS: readonly Ferramenta[] = [
  gerarPessoa,
  gerarPessoas,
  gerarDocumento,
  validar,
]
