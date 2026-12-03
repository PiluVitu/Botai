/** @jest-environment node */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LIMITE_DA_LINHA, NOTA_DE_DADOS_FICTICIOS } from '../mcp/protocolo'
import { MOTOR } from '../versao'

const BIN = join(__dirname, '..', '..', 'dist', 'bin', 'botai.js')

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
      { jsonrpc: '2.0', id: 2, result: { tools: [] } },
    ])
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
