/** @jest-environment node */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FERRAMENTAS } from '../mcp/ferramentas'
import { LIMITE_DA_LINHA, NOTA_DE_DADOS_FICTICIOS } from '../mcp/protocolo'
import { MOTOR } from '../versao'
import { lerLinhas } from './mcp'

const BIN = join(__dirname, '..', '..', 'dist', 'bin', 'botai.js')
const DOURADO = join(__dirname, '..', '..', 'dourado', 'v1')

interface Fim {
  codigo: number | null
  stdout: string
  stderr: string
}

function botai(...args: string[]): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, [BIN, ...args])
}

function fim(filho: ChildProcessWithoutNullStreams): Promise<Fim> {
  let stdout = ''
  let stderr = ''
  filho.stdout.setEncoding('utf8').on('data', (t: string) => (stdout += t))
  filho.stderr.setEncoding('utf8').on('data', (t: string) => (stderr += t))
  return new Promise((resolve) =>
    filho.once('close', (codigo) => resolve({ codigo, stdout, stderr })),
  )
}

// Cada pedaço vai numa escrita própria; o EOF fecha o stdin.
async function conversar(...pedacos: (string | Buffer)[]): Promise<Fim> {
  const filho = botai('mcp')
  const saida = fim(filho)
  for (const pedaco of pedacos)
    await new Promise<void>((resolve, reject) =>
      filho.stdin.write(pedaco, (e) => (e ? reject(e) : resolve())),
    )
  filho.stdin.end()
  return saida
}

// O stdout leva só mensagens do protocolo: toda linha é um objeto JSON-RPC 2.0.
function respostas(stdout: string): Record<string, unknown>[] {
  expect(stdout.endsWith('\n')).toBe(true)
  return stdout
    .slice(0, -1)
    .split('\n')
    .map((linha) => {
      const r = JSON.parse(linha) as Record<string, unknown>
      expect(r.jsonrpc).toBe('2.0')
      return r
    })
}

const linha = (mensagem: unknown) => `${JSON.stringify(mensagem)}\n`
const ping = (id: number | string) =>
  linha({ jsonrpc: '2.0', id, method: 'ping' })

beforeAll(() => {
  if (!existsSync(BIN))
    throw new Error(`${BIN} não existe: rode pnpm run build antes`)
})

describe('botai mcp (o bin do build, por stdio)', () => {
  test('initialize, initialized e tools/list; o EOF do stdin encerra com 0', async () => {
    const r = await conversar(
      linha({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'teste', version: '1.0.0' },
        },
      }),
      linha({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      linha({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      linha({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'gerar_pessoa',
          arguments: { semente: 'botai', hoje: '2026-10-05', uf: 'PI' },
        },
      }),
    )
    expect(r.stderr).toBe('')
    expect(r.codigo).toBe(0)
    expect(respostas(r.stdout)).toEqual([
      {
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2025-11-25',
          capabilities: { tools: {} },
          serverInfo: { name: 'botai', version: MOTOR },
          instructions: NOTA_DE_DADOS_FICTICIOS,
        },
      },
      {
        jsonrpc: '2.0',
        id: 2,
        result: { tools: FERRAMENTAS.map((f) => f.definicao) },
      },
      expect.objectContaining({ id: 3 }),
    ])
    const [, lista, chamada] = respostas(r.stdout) as {
      result: Record<string, unknown>
    }[]
    expect(
      (lista.result.tools as { name: string }[]).map((t) => t.name),
    ).toEqual(['gerar_pessoa', 'gerar_pessoas', 'gerar_documento', 'validar'])
    const dourado = JSON.parse(
      readFileSync(join(DOURADO, 'pessoa-uf.json'), 'utf8'),
    ) as Record<string, unknown>
    const [texto, rodape] = chamada.result.content as { text: string }[]
    expect({ ...JSON.parse(texto.text), motor: dourado.motor }).toEqual(dourado)
    expect(chamada.result.structuredContent).toEqual(JSON.parse(texto.text))
    expect(rodape.text).toBe('semente: botai · hoje: 2026-10-05')
  })

  test('stdin fechado sem nada: sai com 0 e stdout vazio', async () => {
    expect(await conversar()).toEqual({ codigo: 0, stdout: '', stderr: '' })
  })

  test('JSON inválido: -32700 e o processo segue', async () => {
    const r = await conversar('{"jsonrpc":\n', ping(1))
    expect(r.codigo).toBe(0)
    expect(respostas(r.stdout).map((m) => m.error ?? m.result)).toEqual([
      expect.objectContaining({ code: -32700 }),
      {},
    ])
  })

  test('aceita \\r\\n, linha em branco e a última linha sem \\n', async () => {
    const r = await conversar(
      ping(1).replace('\n', '\r\n'),
      '\n\r\n',
      ping(2).trimEnd(),
    )
    expect(r.codigo).toBe(0)
    expect(respostas(r.stdout).map((m) => m.id)).toEqual([1, 2])
  })

  test('UTF-8 partido entre duas escritas chega inteiro', async () => {
    const bytes = Buffer.from(ping('ação'))
    const meio = bytes.indexOf(Buffer.from('ç')) + 1
    const r = await conversar(bytes.subarray(0, meio), bytes.subarray(meio))
    expect(respostas(r.stdout).map((m) => m.id)).toEqual(['ação'])
  })

  test('linha de exatamente 1 MiB é lida', async () => {
    const base = '{"jsonrpc":"2.0","id":1,"method":"ping","x":""}'
    const enchimento = 'x'.repeat(LIMITE_DA_LINHA - base.length)
    const cheia = base.replace('"x":""', `"x":"${enchimento}"`)
    expect(Buffer.byteLength(cheia)).toBe(LIMITE_DA_LINHA)
    const r = await conversar(`${cheia}\n`)
    expect(respostas(r.stdout)).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }])
  })

  // Se a linha fosse lida inteira, o JSON.parse daria -32700; o -32600 prova que o teto cortou antes.
  test('linha acima de 1 MiB: -32600 com id null, e o processo segue respondendo', async () => {
    const grande = 'x'.repeat(LIMITE_DA_LINHA + 1)
    const r = await conversar(
      ping(1),
      grande.slice(0, 700_000),
      grande.slice(700_000),
      'x'.repeat(3 * LIMITE_DA_LINHA),
      `\n${ping(2)}`,
    )
    expect(r.stderr).toBe('')
    expect(r.codigo).toBe(0)
    expect(respostas(r.stdout)).toEqual([
      { jsonrpc: '2.0', id: 1, result: {} },
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: expect.stringContaining('1 MiB') },
      },
      { jsonrpc: '2.0', id: 2, result: {} },
    ])
  }, 30_000)

  // Sem contrapressão, o filho leria o stdin inteiro e guardaria as respostas na memória
  // (o initialize responde ~10x o tamanho do pedido): o stdin do lado de cá esvaziaria.
  test('cliente que não lê o stdout: o filho para de ler o stdin', async () => {
    const filho = botai('mcp')
    const pedido = linha({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25' },
    })
    const total = 8 * 1024 * 1024
    filho.stdin.write(pedido.repeat(Math.ceil(total / pedido.length)))
    let antes = -1
    while (filho.stdin.writableLength !== antes) {
      antes = filho.stdin.writableLength
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    expect(filho.stdin.writableLength).toBeGreaterThan(total / 2)

    const saida = fim(filho)
    filho.stdin.end()
    const r = await saida
    expect(r.codigo).toBe(0)
    expect(r.stderr).toBe('')
    expect(respostas(r.stdout).length).toBe(Math.ceil(total / pedido.length))
  }, 60_000)

  test('--help: a ajuda no stdout, saída 0, sem ler o stdin', async () => {
    const r = await fim(botai('mcp', '--help'))
    expect(r.codigo).toBe(0)
    expect(r.stderr).toBe('')
    expect(r.stdout).toContain('botai mcp: servidor MCP por stdio')
  })

  test.each([
    [['--porta', '1'], 'opção desconhecida: --porta'],
    [['extra'], 'argumento inesperado: extra'],
  ])('%j: erro de uso, saída 2', async (args, mensagem) => {
    const r = await fim(botai('mcp', ...args))
    expect(r.codigo).toBe(2)
    expect(r.stdout).toBe('')
    expect(r.stderr).toBe(`botai: ${mensagem} (uso: botai mcp)\n`)
  })
})

// O teto de 1 MiB vale para o conteúdo: o \r do \r\n não conta.
describe('lerLinhas (o corte por linha, em processo)', () => {
  function ler(...blocos: string[]) {
    const lidas: number[] = []
    let estouros = 0
    const linhas = lerLinhas(
      (texto) => lidas.push(Buffer.byteLength(texto)),
      () => estouros++,
    )
    for (const bloco of blocos) linhas.ler(Buffer.from(bloco))
    linhas.terminar()
    return { lidas, estouros }
  }
  const cheia = 'x'.repeat(LIMITE_DA_LINHA)

  test.each(['\n', '\r\n'])(
    'exatamente 1 MiB terminando em %j: lida',
    (fim) => {
      expect(ler(cheia + fim)).toEqual({
        lidas: [LIMITE_DA_LINHA],
        estouros: 0,
      })
    },
  )

  test('o \\r e o \\n em blocos separados: lida', () => {
    expect(ler(`${cheia}\r`, '\n')).toEqual({
      lidas: [LIMITE_DA_LINHA],
      estouros: 0,
    })
  })

  test.each(['x\n', 'x\r\n', 'x', '\r\r\n'])('1 MiB + %j: estoura', (resto) => {
    expect(ler(cheia + resto)).toEqual({ lidas: [], estouros: 1 })
  })
})
