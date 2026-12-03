import { Ajv2020 } from 'ajv/dist/2020.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CATALOGO_DE_CARTOES, PROVEDORES } from '../cartao'
import { AVULSOS, VALIDADORES } from '../cli/avulsos'
import { executar } from '../cli/executar'
import { PISO_DO_HOJE } from '../opcoes'
import { COLUNAS, DIALETOS, FORMATOS } from '../plano'
import { MOTOR } from '../versao'
import {
  FERRAMENTAS,
  LIMITE_DO_MCP,
  type ResultadoDaFerramenta,
  TETO_DO_TEXTO,
} from './ferramentas'
import { NOTA_DE_DADOS_FICTICIOS } from './nota'

const HOJE = '2026-10-05'
const DOURADO = join(__dirname, '..', '..', 'dourado', 'v1')
const ler = (arquivo: string) => readFileSync(join(DOURADO, arquivo), 'utf8')

function chamar(nome: string, argumentos: Record<string, unknown>) {
  const ferramenta = FERRAMENTAS.find((f) => f.definicao.name === nome)
  if (ferramenta === undefined) throw new Error(`sem a ferramenta ${nome}`)
  return ferramenta.chamar(argumentos)
}

function cli(...argv: string[]) {
  let stdout = ''
  let stderr = ''
  const codigo = executar(argv, {
    dados: (t) => (stdout += t),
    mensagem: (t) => (stderr += t),
  })
  return { codigo, stdout, stderr }
}

const textos = (r: ResultadoDaFerramenta) => r.content.map((c) => c.text)
const principal = (r: ResultadoDaFerramenta) => {
  expect(r.isError).toBeUndefined()
  return r.content[0].text
}
const rodape = (semente: string, hoje: string) =>
  `semente: ${semente} · hoje: ${hoje}`

function erroDaFerramenta(r: ResultadoDaFerramenta): string {
  expect(r.isError).toBe(true)
  expect(r.structuredContent).toBeUndefined()
  expect(r.content).toHaveLength(1)
  return r.content[0].text
}

const semMotor = (valor: Record<string, unknown>) => ({
  ...valor,
  motor: undefined,
})
const tiraCabecalhoSql = (texto: string) => texto.slice(texto.indexOf('\n') + 1)

const NOMES = ['gerar_pessoa', 'gerar_pessoas', 'gerar_documento', 'validar']

describe('definições', () => {
  test('as 4 ferramentas, nesta ordem', () => {
    expect(FERRAMENTAS.map((f) => f.definicao.name)).toEqual(NOMES)
  })

  test.each(NOMES)('%s: nome e argumentos em ASCII snake_case', (nome) => {
    const { definicao } = FERRAMENTAS.find((f) => f.definicao.name === nome)!
    expect(definicao.name).toMatch(/^[a-z][a-z_]*$/)
    const propriedades = Object.keys(
      (definicao.inputSchema.properties as object) ?? {},
    )
    for (const p of propriedades) expect(p).toMatch(/^[a-z][a-z_]*$/)
  })

  test.each(NOMES)(
    '%s: descrição começa pela nota, esquema fechado, anotações de leitura',
    (nome) => {
      const { definicao } = FERRAMENTAS.find((f) => f.definicao.name === nome)!
      expect(definicao.description.startsWith(NOTA_DE_DADOS_FICTICIOS)).toBe(
        true,
      )
      expect(definicao.inputSchema).toMatchObject({
        type: 'object',
        additionalProperties: false,
      })
      expect(definicao.title).toEqual(expect.any(String))
      expect(definicao.annotations).toEqual({
        title: definicao.title,
        readOnlyHint: true,
        openWorldHint: false,
      })
    },
  )

  test('todo inputSchema é JSON Schema 2020-12 válido (Ajv estrito)', () => {
    const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
    for (const { definicao } of FERRAMENTAS)
      expect(() => ajv.compile(definicao.inputSchema)).not.toThrow()
  })

  test('os enums saem do catálogo, sem cópia à mão', () => {
    const esquema = (nome: string) =>
      FERRAMENTAS.find((f) => f.definicao.name === nome)!.definicao
        .inputSchema as {
        properties: Record<
          string,
          {
            enum?: string[]
            items?: { enum: string[] }
            properties?: object
          }
        >
      }
    const cenarios = [
      ...new Set(
        PROVEDORES.flatMap((p) => CATALOGO_DE_CARTOES[p].map((c) => c.id)),
      ),
    ]
    const pessoa = esquema('gerar_pessoa').properties
    expect(pessoa.cartao.enum).toEqual([...PROVEDORES])
    expect(pessoa.cenario.enum).toEqual(cenarios)
    const pessoas = esquema('gerar_pessoas').properties
    expect(pessoas.cartao.enum).toEqual([...PROVEDORES])
    expect(Object.keys(pessoas.cenarios.properties!)).toEqual(cenarios)
    expect(pessoas.formato.enum).toEqual([...FORMATOS])
    expect(pessoas.dialeto.enum).toEqual([...DIALETOS])
    expect(pessoas.campos.items!.enum).toEqual([...COLUNAS])
    expect(esquema('gerar_documento').properties.tipo.enum).toEqual([
      ...Object.keys(AVULSOS),
      'cartao',
    ])
    expect(esquema('validar').properties.tipo.enum).toEqual(
      Object.keys(VALIDADORES),
    )
    const descricao = String(
      (pessoa.cenario as { description?: string }).description,
    )
    for (const p of PROVEDORES)
      for (const c of CATALOGO_DE_CARTOES[p]) expect(descricao).toContain(c.id)
  })
})

describe('gerar_pessoa', () => {
  test('o envelope da CLI, sem recuo, em structuredContent e no texto, com semente e hoje', () => {
    const argv = ['pessoa', '--semente', '42', '--hoje', HOJE]
    const esperado = JSON.parse(cli(...argv).stdout)
    const r = chamar('gerar_pessoa', { semente: 42, hoje: HOJE })
    expect(textos(r)).toEqual([JSON.stringify(esperado), rodape('42', HOJE)])
    expect(r.structuredContent).toEqual(esperado)
  })

  test('todas as opções, iguais às da CLI', () => {
    const esperado = JSON.parse(
      cli(
        'pessoa',
        '--semente',
        'botai',
        '--hoje',
        HOJE,
        '--uf',
        'pi',
        '--dominio-email',
        'Example.COM',
        '--cartao',
        'pagarme',
        '--cenario',
        'chargeback',
      ).stdout,
    )
    const r = chamar('gerar_pessoa', {
      semente: 'botai',
      hoje: HOJE,
      uf: 'pi',
      dominio_email: 'Example.COM',
      cartao: 'pagarme',
      cenario: 'chargeback',
    })
    expect(JSON.parse(principal(r))).toEqual(esperado)
  })

  test.each(
    (
      JSON.parse(ler('indice.json')) as {
        arquivo: string
        n?: number
        opcoes: Record<string, string | number>
      }[]
    ).filter((item) => item.n === undefined),
  )('dourado $arquivo', ({ arquivo, opcoes }) => {
    const { dominioEmail, ...resto } = opcoes
    const argumentos: Record<string, unknown> = { ...resto }
    if (dominioEmail !== undefined) argumentos.dominio_email = dominioEmail
    const r = chamar('gerar_pessoa', argumentos)
    expect(semMotor(JSON.parse(principal(r)))).toEqual(
      semMotor(JSON.parse(ler(arquivo))),
    )
  })

  test('sem semente: sorteia uma e a devolve; com ela, a mesma resposta', () => {
    const r = chamar('gerar_pessoa', { hoje: HOJE })
    const { semente } = r.structuredContent as { semente: string }
    expect(semente).toMatch(/^[0-9a-f]{16}$/)
    expect(textos(r)[1]).toBe(rodape(semente, HOJE))
    expect(chamar('gerar_pessoa', { semente, hoje: HOJE })).toEqual(r)
  })

  test('semente devolvida em NFC, a que reproduz a pessoa', () => {
    const decomposta = 'ação'
    const r = chamar('gerar_pessoa', { semente: decomposta, hoje: HOJE })
    expect((r.structuredContent as { semente: string }).semente).toBe(
      decomposta.normalize('NFC'),
    )
  })
})

describe('gerar_pessoas', () => {
  const base = { semente: 'lote', hoje: HOJE, dominio_email: 'example.com' }
  const argvBase = [
    '--semente',
    'lote',
    '--hoje',
    HOJE,
    '--dominio-email',
    'example.com',
  ]

  test.each([
    ['ndjson', [], {}],
    ['csv', [], {}],
    ['sql', [], {}],
    [
      'sql',
      ['--dialeto', 'mysql', '--tabela', 'app.clientes'],
      { dialeto: 'mysql', tabela: 'app.clientes' },
    ],
    [
      'csv',
      ['--campos', 'nome,cpf,cartao_cenario'],
      { campos: ['nome', 'cpf', 'cartao_cenario'] },
    ],
    [
      'sql',
      ['--campos', 'email,uf', '--dialeto', 'sqlite'],
      { campos: ['email', 'uf'], dialeto: 'sqlite' },
    ],
    [
      'ndjson',
      ['--uf', 'BA', '--cartao', 'pagarme'],
      { uf: 'BA', cartao: 'pagarme' },
    ],
  ] as const)(
    '%s %j: byte a byte igual à CLI',
    (formato, flags, argumentos) => {
      const esperado = cli(
        'pessoas',
        '-n',
        '7',
        ...argvBase,
        '--formato',
        formato,
        ...flags,
      )
      expect(esperado.codigo).toBe(0)
      const r = chamar('gerar_pessoas', {
        ...base,
        n: 7,
        formato,
        ...argumentos,
      })
      expect(textos(r)).toEqual([esperado.stdout, rodape('lote', HOJE)])
      expect(r.structuredContent).toBeUndefined()
    },
  )

  test('json (o padrão): igual à CLI depois do parse, mas sem recuo', () => {
    const esperado = cli('pessoas', '-n', '7', ...argvBase).stdout
    const texto = principal(chamar('gerar_pessoas', { ...base, n: 7 }))
    expect(JSON.parse(texto)).toEqual(JSON.parse(esperado))
    expect(texto).toBe(`${JSON.stringify(JSON.parse(esperado))}\n`)
  })

  test('cenarios como objeto: a ordem das chaves é a dos grupos, igual a --cenarios', () => {
    const esperado = cli(
      'pessoas',
      ...argvBase,
      '--cartao',
      'stripe',
      '--cenarios',
      'recusado:3,aprovado:2',
      '--formato',
      'csv',
    ).stdout
    const r = chamar('gerar_pessoas', {
      ...base,
      cartao: 'stripe',
      cenarios: { recusado: 3, aprovado: 2 },
      formato: 'csv',
    })
    expect(principal(r)).toBe(esperado)
    expect(
      chamar('gerar_pessoas', {
        ...base,
        n: 5,
        cartao: 'stripe',
        cenarios: { recusado: 3, aprovado: 2 },
        formato: 'csv',
      }),
    ).toEqual(r)
  })

  describe('dourado pessoas-lote', () => {
    const item = (
      JSON.parse(ler('indice.json')) as {
        arquivo: string
        n?: number
        derivados?: { arquivo: string; formato: string; dialeto?: string }[]
      }[]
    ).find((i) => i.arquivo === 'pessoas-lote.json')!

    test('json pelo parse, sem o motor', () => {
      const r = chamar('gerar_pessoas', { ...base, n: item.n })
      expect(semMotor(JSON.parse(principal(r)))).toEqual(
        semMotor(JSON.parse(ler(item.arquivo))),
      )
    })

    test.each(item.derivados!)('$arquivo byte a byte', (derivado) => {
      const argumentos: Record<string, unknown> = {
        ...base,
        n: item.n,
        formato: derivado.formato,
      }
      if (derivado.dialeto) argumentos.dialeto = derivado.dialeto
      const texto = principal(chamar('gerar_pessoas', argumentos))
      expect(derivado.formato === 'sql' ? tiraCabecalhoSql(texto) : texto).toBe(
        ler(derivado.arquivo),
      )
    })
  })

  test('prefixo estável: as pessoas do MCP são as primeiras da CLI com a mesma semente', () => {
    const doMcp = principal(
      chamar('gerar_pessoas', {
        n: LIMITE_DO_MCP,
        semente: 'prefixo',
        hoje: HOJE,
        formato: 'ndjson',
      }),
    )
    const daCli = cli(
      'pessoas',
      '-n',
      String(LIMITE_DO_MCP * 3),
      '--semente',
      'prefixo',
      '--hoje',
      HOJE,
      '--formato',
      'ndjson',
    ).stdout
    expect(daCli.startsWith(doMcp)).toBe(true)
    expect(doMcp.split('\n')).toHaveLength(LIMITE_DO_MCP + 1)
  })

  describe('limite', () => {
    test('LIMITE_DO_MCP é 30', () => {
      expect(LIMITE_DO_MCP).toBe(30)
    })

    test('n acima do limite: isError com o comando da CLI com a mesma semente e o mesmo hoje', () => {
      const r = chamar('gerar_pessoas', {
        n: 500,
        semente: "it's 🧀 $x",
        hoje: HOJE,
        uf: 'pi',
        dominio_email: 'example.com',
        cartao: 'pagarme',
        formato: 'sql',
        dialeto: 'mysql',
        tabela: 'app.clientes',
        campos: ['nome', 'cpf'],
      })
      const texto = erroDaFerramenta(r)
      expect(texto).toContain(`no máximo ${LIMITE_DO_MCP} pessoas`)
      expect(texto).toContain(
        `npx -y -p @pilutech/botai-core@${MOTOR} botai pessoas -n 500 --semente 'it'\\''s 🧀 $x' --hoje ${HOJE} --uf PI --dominio-email example.com --cartao pagarme --formato sql --dialeto mysql --tabela app.clientes --campos nome,cpf`,
      )
    })

    test('o comando sugerido gera, na CLI, as mesmas primeiras pessoas', () => {
      const r = chamar('gerar_pessoas', { n: 31, hoje: HOJE, formato: 'csv' })
      const comando = erroDaFerramenta(r).split(' botai ')[1]
      const argv = comando.split(' ')
      const semente = argv[argv.indexOf('--semente') + 1]
      expect(semente).toMatch(/^[0-9a-f]{16}$/)
      const daCli = cli(...argv).stdout
      const doMcp = principal(
        chamar('gerar_pessoas', {
          n: LIMITE_DO_MCP,
          semente,
          hoje: HOJE,
          formato: 'csv',
        }),
      )
      expect(daCli.startsWith(doMcp)).toBe(true)
    })

    test('a soma dos cenarios acima do limite também', () => {
      const r = chamar('gerar_pessoas', {
        semente: 's',
        hoje: HOJE,
        cartao: 'stripe',
        cenarios: { recusado: 20, aprovado: 11 },
      })
      expect(erroDaFerramenta(r)).toContain(
        'botai pessoas --semente s --hoje 2026-10-05 --cartao stripe --cenarios recusado:20,aprovado:11 --formato json',
      )
    })

    test('o erro de opção vem antes do limite (só sugere comando que a CLI aceita)', () => {
      const r = chamar('gerar_pessoas', { n: 500, hoje: 'ontem' })
      expect(erroDaFerramenta(r)).toBe(
        'hoje: hoje precisa ser uma data AAAA-MM-DD que existe, de 1900-01-01 em diante, recebido "ontem"',
      )
    })

    test('no limite exato, responde', () => {
      const r = chamar('gerar_pessoas', {
        n: LIMITE_DO_MCP,
        semente: 's',
        hoje: HOJE,
        formato: 'csv',
      })
      expect(principal(r).split('\r\n')).toHaveLength(LIMITE_DO_MCP + 2)
    })

    // O teto de 50 000 caracteres do Claude Code (o resultado acima dele vai para um arquivo).
    // A semente sorteada tem 16 caracteres; no ndjson ela se repete em cada linha.
    const PIOR_TABELA = `t${'a'.repeat(62)}`
    const FORMAS: Record<string, unknown>[] = [
      { formato: 'json' },
      { formato: 'ndjson' },
      { formato: 'csv' },
      { formato: 'sql', dialeto: 'mysql', tabela: PIOR_TABELA },
      { formato: 'sql', dialeto: 'postgres', tabela: PIOR_TABELA },
    ]
    const metade = Math.floor(LIMITE_DO_MCP / 2)
    const CARTOES: Record<string, unknown>[] = [
      { n: LIMITE_DO_MCP },
      {
        cartao: 'stripe',
        cenarios: {
          'erro-processamento': metade,
          'recusado-expirado': LIMITE_DO_MCP - metade,
        },
      },
      {
        cartao: 'pagarme',
        cenarios: {
          'pendente-cancelado': metade,
          'pendente-recusado': LIMITE_DO_MCP - metade,
        },
      },
    ]
    const tamanho = (r: ResultadoDaFerramenta) =>
      textos(r).reduce((soma, t) => soma + t.length, 0)

    test('as pessoas do limite, em todo formato e cartão, ficam abaixo de 45 000 caracteres', () => {
      let maior = 0
      for (const forma of FORMAS)
        for (const cartao of CARTOES) {
          const r = chamar('gerar_pessoas', {
            semente: '0123456789abcdef',
            hoje: HOJE,
            ...forma,
            ...cartao,
          })
          maior = Math.max(maior, tamanho(r))
        }
      expect(maior).toBeGreaterThan(30_000)
      expect(maior).toBeLessThan(45_000)
    })

    test('com a semente mais longa que um lote aceita (248), ainda abaixo do teto de 50 000', () => {
      for (const forma of FORMAS) {
        const r = chamar('gerar_pessoas', {
          semente: 's'.repeat(248),
          hoje: HOJE,
          ...forma,
          ...CARTOES[2],
        })
        expect(tamanho(r)).toBeLessThan(50_000)
      }
    })

    // Semente de 248 + domínio de 253 + ndjson com pagarme: medido em 50 647 caracteres sem a trava.
    const DOMINIO_253 = ['a', 'b', 'c']
      .map((l) => l.repeat(63))
      .concat('d'.repeat(61))
      .join('.')
    const SEIS_CENARIOS = Object.fromEntries(
      CATALOGO_DE_CARTOES.pagarme.map((c) => [c.id, LIMITE_DO_MCP / 6]),
    )

    test.each(FORMAS)(
      'pior caso de tamanho (%o): sucesso abaixo de TETO_DO_TEXTO ou isError com a CLI',
      (forma) => {
        const r = chamar('gerar_pessoas', {
          semente: 's'.repeat(248),
          hoje: HOJE,
          dominio_email: DOMINIO_253,
          cartao: 'pagarme',
          cenarios: SEIS_CENARIOS,
          ...forma,
        })
        if (r.isError) {
          const msg = erroDaFerramenta(r)
          expect(msg).toContain(`${TETO_DO_TEXTO}`)
          expect(msg).toContain('botai pessoas')
          expect(msg).toContain(`--dominio-email ${DOMINIO_253}`)
        } else expect(tamanho(r)).toBeLessThanOrEqual(TETO_DO_TEXTO)
      },
    )

    test('o ndjson do pior caso passa do teto e volta como isError', () => {
      const r = chamar('gerar_pessoas', {
        semente: 's'.repeat(248),
        hoje: HOJE,
        dominio_email: DOMINIO_253,
        cartao: 'pagarme',
        cenarios: SEIS_CENARIOS,
        formato: 'ndjson',
      })
      expect(erroDaFerramenta(r)).toMatch(/passaria de 48000 caracteres/)
    })

    test('TETO_DO_TEXTO fica abaixo dos 50 000 do Claude Code', () => {
      expect(TETO_DO_TEXTO).toBeLessThan(50_000)
    })

    // A semente de cada pessoa do lote é S/posição/tentativa (até /1000): S de 256 nunca cabe.
    test.each([5, LIMITE_DO_MCP + 1])(
      'semente de 256 com n=%i: isError com o máximo do lote, antes do limite',
      (n) => {
        const texto = erroDaFerramenta(
          chamar('gerar_pessoas', { n, semente: 's'.repeat(256), hoje: HOJE }),
        )
        const maximo = 256 - `/${n - 1}/1000`.length
        expect(texto).toBe(
          `semente: num lote de ${n} pessoas, a semente aceita até ${maximo} caracteres (recebida com 256)`,
        )
      },
    )

    test('a semente de 248 cabe no limite; a de 249, não', () => {
      const pedido = (semente: string) =>
        chamar('gerar_pessoas', {
          n: LIMITE_DO_MCP,
          semente,
          hoje: HOJE,
          formato: 'csv',
        })
      expect(pedido('s'.repeat(248)).isError).toBeUndefined()
      expect(erroDaFerramenta(pedido('s'.repeat(249)))).toContain(
        'a semente aceita até 248 caracteres',
      )
    })

    test('n acima do limite da CLI: o erro do n, não um comando que a CLI recusa', () => {
      expect(
        erroDaFerramenta(
          chamar('gerar_pessoas', { n: 200_000, semente: 's', hoje: HOJE }),
        ),
      ).toBe('n: n precisa ser um inteiro de 0 a 100000, recebido 200000')
    })
  })

  test('a descrição da semente do lote dá o máximo real no limite', () => {
    const definicao = FERRAMENTAS.find(
      (f) => f.definicao.name === 'gerar_pessoas',
    )!.definicao
    const { semente } = (
      definicao.inputSchema as {
        properties: Record<string, { description: string }>
      }
    ).properties
    expect(semente.description).toContain('até 248 caracteres')
  })

  test.each(['json', 'csv', 'ndjson', 'sql'])(
    'n=0 em %s: o mesmo da CLI',
    (formato) => {
      const esperado = cli(
        'pessoas',
        '-n',
        '0',
        '--semente',
        'z',
        '--hoje',
        HOJE,
        '--formato',
        formato,
      ).stdout
      const texto = principal(
        chamar('gerar_pessoas', { n: 0, semente: 'z', hoje: HOJE, formato }),
      )
      if (formato === 'json') {
        expect(JSON.parse(texto)).toEqual(JSON.parse(esperado))
        expect((JSON.parse(texto) as { pessoas: unknown }).pessoas).toEqual([])
      } else expect(texto).toBe(esperado)
    },
  )

  test.each([
    [{ semente: 's' }, 'n é obrigatório sem cenarios'],
    [{ n: 2, dialeto: 'mysql' }, 'dialeto só vale com formato sql'],
    [{ n: 2, tabela: 'x' }, 'tabela só vale com formato sql'],
    [
      { n: 2, formato: 'ndjson', campos: ['nome'] },
      'campos só vale com formato csv ou sql',
    ],
    [
      { n: 2, formato: 'csv', campos: ['nome', 'nome'] },
      'campos: coluna repetida "nome"',
    ],
    [{ n: 2, formato: 'sql', tabela: 'a-b' }, 'tabela inválida "a-b"'],
    [
      { n: 2, cartao: 'pagarme', cenarios: { 'recusado-saldo': 2 } },
      'cenarios: cenário desconhecido "recusado-saldo" para o provedor pagarme',
    ],
    [
      { n: 3, cenarios: { aprovado: 2 } },
      'n: n (3) diferente da soma dos cenários (2)',
    ],
    [{ n: -1 }, 'n precisa ser no mínimo 0, recebido -1'],
    [
      { n: 2, formato: 'xml' },
      'formato desconhecido "xml" (use json, ndjson, csv, sql)',
    ],
    [{ n: 2, campos: ['nada'] }, 'campos[0] desconhecido "nada"'],
  ])('%j: isError (%s)', (argumentos, mensagem) => {
    expect(
      erroDaFerramenta(chamar('gerar_pessoas', { hoje: HOJE, ...argumentos })),
    ).toContain(mensagem)
  })
})

describe('gerar_documento', () => {
  const tipos = [...Object.keys(AVULSOS), 'cartao']

  test.each(tipos)('%s: o valor do botai %s, cru e formatado', (tipo) => {
    for (const formatado of [false, true]) {
      const argv = [tipo, '--semente', 'doc']
      if (formatado) argv.push('--formatado')
      const r = chamar('gerar_documento', { tipo, semente: 'doc', formatado })
      const [valor, rodapeDoValor] = textos(r)
      expect(`${valor}\n`).toBe(cli(...argv).stdout)
      expect(rodapeDoValor).toMatch(/^semente: doc · hoje: \d{4}-\d{2}-\d{2}$/)
      expect(r.structuredContent).toEqual({
        tipo,
        valor,
        semente: 'doc',
        hoje: expect.any(String),
      })
    }
  })

  test.each(
    Object.entries(AVULSOS)
      .filter(([, a]) => a.aceitaUf)
      .map(([tipo]) => tipo),
  )('%s com uf: igual à CLI', (tipo) => {
    const r = chamar('gerar_documento', { tipo, semente: 9, uf: 'rr' })
    expect(`${textos(r)[0]}\n`).toBe(
      cli(tipo, '--semente', '9', '--uf', 'rr').stdout,
    )
  })

  test('cartao com provedor e cenário: igual à CLI', () => {
    const r = chamar('gerar_documento', {
      tipo: 'cartao',
      semente: 'c',
      cartao: 'pagarme',
      cenario: 'chargeback',
      formatado: true,
    })
    expect(`${textos(r)[0]}\n`).toBe(
      cli(
        'cartao',
        '--semente',
        'c',
        '--cartao',
        'pagarme',
        '--cenario',
        'chargeback',
        '--formatado',
      ).stdout,
    )
  })

  test('sem semente: sorteia e devolve a que reproduz o valor', () => {
    const r = chamar('gerar_documento', { tipo: 'cpf' })
    const { semente, valor } = r.structuredContent as Record<string, string>
    expect(semente).toMatch(/^[0-9a-f]{16}$/)
    expect(textos(chamar('gerar_documento', { tipo: 'cpf', semente }))[0]).toBe(
      valor,
    )
  })

  test.each([
    [{ tipo: 'cnpj', uf: 'SP' }, 'uf não vale para cnpj'],
    [{ tipo: 'cartao', uf: 'SP' }, 'uf não vale para cartao'],
    [{ tipo: 'cpf', cartao: 'stripe' }, 'cartao só vale com tipo cartao'],
    [{ tipo: 'cpf', cenario: 'aprovado' }, 'cenario só vale com tipo cartao'],
    [
      { tipo: 'cartao', cartao: 'pagarme', cenario: 'recusado-saldo' },
      'cenario: cenário desconhecido "recusado-saldo" para o provedor pagarme',
    ],
    [{ tipo: 'rne' }, 'tipo desconhecido "rne"'],
    [{}, 'falta o argumento obrigatório tipo'],
    [{ tipo: 'cpf', semente: '' }, 'semente: semente vazia'],
  ])('%j: isError (%s)', (argumentos, mensagem) => {
    expect(erroDaFerramenta(chamar('gerar_documento', argumentos))).toContain(
      mensagem,
    )
  })
})

describe('validar', () => {
  test.each([
    ['cpf', cli('cpf', '--semente', '1').stdout.trim()],
    ['cpf', '111.111.111-11'],
    ['cnpj', cli('cnpj', '--semente', '1', '--formatado').stdout.trim()],
    ['rg', cli('rg', '--semente', '1').stdout.trim()],
    ['pis', '000'],
    ['titulo', cli('titulo', '--semente', '1').stdout.trim()],
    ['cartao', '4242 4242 4242 4242'],
    ['cartao', '4242424242424241'],
  ])('%s %s: igual ao botai validar', (tipo, valor) => {
    const daCli = cli('validar', tipo, valor)
    const r = chamar('validar', { tipo, valor })
    expect(textos(r)).toEqual([daCli.stdout.trim()])
    expect(r.structuredContent).toEqual({ valido: daCli.codigo === 0 })
    expect(r.isError).toBeUndefined()
  })

  test.each([
    [{ tipo: 'cpf' }, 'falta o argumento obrigatório valor'],
    [{ tipo: 'cep', valor: '1' }, 'tipo desconhecido "cep"'],
    [{ tipo: 'cpf', valor: 123 }, 'valor precisa ser texto, recebido número'],
  ])('%j: isError (%s)', (argumentos, mensagem) => {
    expect(erroDaFerramenta(chamar('validar', argumentos))).toContain(mensagem)
  })
})

describe('erros de opção e de esquema, como na CLI', () => {
  // As 27 UFs têm logradouro (src/endereco.ts): "fora da lista" é a sigla que não existe.
  test.each(['XX', 'São Paulo'])('uf %j: a mesma mensagem da CLI', (uf) => {
    const daCli = cli('pessoa', '--uf', uf)
    expect(daCli.codigo).toBe(2)
    const texto = erroDaFerramenta(chamar('gerar_pessoa', { uf }))
    expect(`botai: --uf: ${texto.replace(/^uf: /, '')}\n`).toBe(daCli.stderr)
  })

  test('uf em minúsculas: aceita, como na CLI', () => {
    const r = chamar('gerar_pessoa', { uf: 'pi', semente: 1, hoje: HOJE })
    expect(JSON.parse(principal(r)).pessoa.endereco.uf).toBe('PI')
  })

  test.each([
    [
      'gerar_pessoa',
      { dominio_email: 'sem-ponto' },
      'dominio_email: domínio de e-mail inválido "sem-ponto"',
    ],
    ['gerar_pessoa', { hoje: '2026-02-30' }, 'hoje: hoje precisa ser uma data'],
    [
      'gerar_pessoa',
      { semente: 1.5 },
      'semente precisa ser texto ou inteiro, recebido número',
    ],
    [
      'gerar_pessoa',
      { semente: 2 ** 60 },
      'semente: semente numérica precisa ser inteira',
    ],
    [
      'gerar_pessoa',
      { cartao: 'cielo' },
      'cartao desconhecido "cielo" (use stripe, pagarme)',
    ],
    [
      'gerar_pessoa',
      { cartao: 'stripe', cenario: 'chargeback' },
      'cenario: cenário desconhecido "chargeback" para o provedor stripe',
    ],
    ['gerar_pessoa', { intruso: 1 }, 'argumento desconhecido: intruso'],
    ['gerar_pessoa', { constructor: 1 }, 'argumento desconhecido: constructor'],
  ] as const)('%s %j: isError', (nome, argumentos, mensagem) => {
    expect(erroDaFerramenta(chamar(nome, argumentos))).toContain(mensagem)
  })
})

describe('outputSchema', () => {
  const COM_SAIDA = ['gerar_pessoa', 'gerar_documento', 'validar']
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  const validadores = Object.fromEntries(
    COM_SAIDA.map((nome) => {
      const { outputSchema } = FERRAMENTAS.find(
        (f) => f.definicao.name === nome,
      )!.definicao
      return [nome, outputSchema && ajv.compile(outputSchema)]
    }),
  )

  function conforma(nome: string, argumentos: Record<string, unknown>) {
    const r = chamar(nome, argumentos)
    expect(r.isError).toBeUndefined()
    const validar = validadores[nome]!
    const ok = validar(r.structuredContent)
    expect({ nome, argumentos, erros: validar.errors ?? null }).toEqual({
      nome,
      argumentos,
      erros: null,
    })
    expect(ok).toBe(true)
    return r
  }

  test('as três ferramentas com structuredContent declaram um objeto; gerar_pessoas não', () => {
    for (const { definicao } of FERRAMENTAS)
      if (COM_SAIDA.includes(definicao.name))
        expect(definicao.outputSchema).toMatchObject({
          type: 'object',
          additionalProperties: false,
        })
      else expect(definicao.outputSchema).toBeUndefined()
  })

  test('gerar_pessoa: cada provedor, cada cenário, uf, domínio e semente sorteada', () => {
    conforma('gerar_pessoa', {})
    conforma('gerar_pessoa', { semente: 42, hoje: '2028-02-29' })
    conforma('gerar_pessoa', {
      semente: 's'.repeat(256),
      uf: 'ap',
      dominio_email: 'Example.COM',
    })
    for (const uf of ['SP', 'RR', 'DF'])
      conforma('gerar_pessoa', { semente: uf, hoje: HOJE, uf })
    for (const cartao of PROVEDORES)
      for (const { id: cenario } of CATALOGO_DE_CARTOES[cartao])
        conforma('gerar_pessoa', { semente: 'c', hoje: HOJE, cartao, cenario })
  })

  // Antes do piso de 1900, um hoje de ano baixo (o Date.UTC lê 0–99 como 1900–1999) gerava
  // idade negativa e ano negativo, fora do esquema, ou um erro interno (-32603) até o ano ~0165.
  test('gerar_pessoa: o menor e o maior hoje aceitos conformam', () => {
    for (const hoje of [PISO_DO_HOJE, '9999-12-31'])
      for (const semente of [1, 2, 3, 4])
        for (const cartao of PROVEDORES)
          conforma('gerar_pessoa', { semente, hoje, cartao })
  })

  test.each(['1899-12-31', '0149-05-14', '0050-06-01', '0001-01-10'])(
    'gerar_pessoa e gerar_pessoas com hoje %s abaixo do piso: isError, não erro interno',
    (hoje) => {
      for (const nome of ['gerar_pessoa', 'gerar_pessoas'])
        expect(erroDaFerramenta(chamar(nome, { semente: 4, hoje }))).toContain(
          `hoje precisa ser uma data AAAA-MM-DD que existe, de ${PISO_DO_HOJE} em diante`,
        )
    },
  )

  test('gerar_pessoa: um envelope fora do esquema reprova (o outputSchema não é frouxo)', () => {
    const validar = validadores.gerar_pessoa!
    const r = chamar('gerar_pessoa', { semente: 1, hoje: HOJE })
    const envelope = r.structuredContent as Record<string, unknown>
    expect(validar(envelope)).toBe(true)
    expect(validar({ ...envelope, extra: 1 })).toBe(false)
    const { pessoa: _p, ...semPessoa } = envelope
    expect(validar(semPessoa)).toBe(false)
    const pessoa = envelope.pessoa as { cartao: Record<string, unknown> }
    expect(
      validar({
        ...envelope,
        pessoa: {
          ...pessoa,
          cartao: {
            ...pessoa.cartao,
            provedor: 'pagarme',
            cenario: 'recusado-saldo',
          },
        },
      }),
    ).toBe(false)
  })

  test('gerar_documento: cada tipo, cru e formatado, com uf e cartão', () => {
    for (const tipo of [...Object.keys(AVULSOS), 'cartao'])
      for (const formatado of [false, true]) {
        conforma('gerar_documento', { tipo, formatado })
        conforma('gerar_documento', { tipo, semente: 7, formatado })
      }
    for (const [tipo, a] of Object.entries(AVULSOS))
      if (a.aceitaUf) conforma('gerar_documento', { tipo, uf: 'rr' })
    for (const cartao of PROVEDORES)
      for (const { id: cenario } of CATALOGO_DE_CARTOES[cartao])
        conforma('gerar_documento', { tipo: 'cartao', cartao, cenario })
    conforma('gerar_documento', { tipo: 'cpf', semente: 'x'.repeat(256) })
  })

  test('validar: válido e inválido em cada tipo', () => {
    const valores: [string, string][] = [
      ['cpf', cli('cpf', '--semente', '1').stdout.trim()],
      ['cnpj', cli('cnpj', '--semente', '1', '--formatado').stdout.trim()],
      ['rg', cli('rg', '--semente', '1').stdout.trim()],
      ['pis', cli('pis', '--semente', '1').stdout.trim()],
      ['titulo', cli('titulo', '--semente', '1').stdout.trim()],
      ['cartao', '4242 4242 4242 4242'],
    ]
    expect(valores.map(([t]) => t)).toEqual(Object.keys(VALIDADORES))
    for (const [tipo, valor] of valores) {
      expect(conforma('validar', { tipo, valor }).structuredContent).toEqual({
        valido: true,
      })
      expect(
        conforma('validar', { tipo, valor: '000' }).structuredContent,
      ).toEqual({ valido: false })
    }
  })
})
