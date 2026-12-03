import { MOTOR } from '../versao'
import { type Ferramenta, FERRAMENTAS } from './ferramentas'
import {
  type EstadoDoMcp,
  LIMITE_DA_LINHA,
  NOTA_DE_DADOS_FICTICIOS,
  novoEstado,
  respostaDeLinhaGrande,
  responderLinha,
  responderMcp,
  VERSAO_MODERNA,
  VERSOES_LEGADAS,
} from './protocolo'

const META_VERSAO = 'io.modelcontextprotocol/protocolVersion'
const DEFINICOES = FERRAMENTAS.map((f) => f.definicao)
const moderno = (versao: string = VERSAO_MODERNA) => ({
  _meta: { [META_VERSAO]: versao },
})

function pedir(
  method: string,
  params?: unknown,
  estado: EstadoDoMcp = novoEstado(),
  id: string | number = 1,
) {
  const mensagem: Record<string, unknown> = { jsonrpc: '2.0', id, method }
  if (params !== undefined) mensagem.params = params
  return responderMcp(mensagem, estado)
}

const inicializar = (protocolVersion: unknown, estado = novoEstado()) =>
  pedir(
    'initialize',
    {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'teste', version: '1.0.0' },
    },
    estado,
  )

const erro = (code: number, id: string | number | null = 1) => ({
  jsonrpc: '2.0',
  id,
  error: expect.objectContaining({ code, message: expect.any(String) }),
})

describe('nota de dados fictícios', () => {
  test.each([
    'Dados fictícios, só para teste',
    'podem coincidir por acaso com o de uma pessoa ou empresa real',
    'Não use em cadastro real',
    'O CEP e o logradouro são reais',
    'números de teste publicados pela Stripe e pela Pagar.me',
  ])('avisa: %s', (trecho) => {
    expect(NOTA_DE_DADOS_FICTICIOS).toContain(trecho)
  })

  test('cabe numa linha (vai nas instructions e nas descrições)', () => {
    expect(NOTA_DE_DADOS_FICTICIOS).not.toMatch(/\n/)
  })
})

describe('era legada: initialize', () => {
  test.each(VERSOES_LEGADAS)('versão aceita %s volta igual', (versao) => {
    expect(inicializar(versao)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: versao,
        capabilities: { tools: {} },
        serverInfo: { name: 'botai', version: MOTOR },
        instructions: NOTA_DE_DADOS_FICTICIOS,
      },
    })
  })

  // A 2025-03-26 exige receber lotes JSON-RPC (arrays), que este servidor recusa.
  test.each(['2025-03-26', '1999-01-01', '2026-07-28', 42])(
    'versão %j fora da lista: responde a mais nova aceita (2025-11-25)',
    (versao) => {
      expect(inicializar(versao)).toMatchObject({
        result: { protocolVersion: '2025-11-25' },
      })
    },
  )

  test('guarda no estado a versão negociada', () => {
    const estado = novoEstado()
    inicializar('2025-06-18', estado)
    expect(estado).toEqual({ inicializado: true, versao: '2025-06-18' })
  })

  test('notifications/initialized não tem resposta', () => {
    expect(
      responderMcp(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        novoEstado(),
      ),
    ).toBeNull()
  })

  test('notificação desconhecida (sem id) também não', () => {
    expect(
      responderMcp(
        { jsonrpc: '2.0', method: 'notifications/qualquer', params: 5 },
        novoEstado(),
      ),
    ).toBeNull()
  })

  // O cliente não manda respostas (o servidor não faz pedidos); responder a uma criaria um pingue-pongue.
  test('resposta JSON-RPC vinda do cliente é ignorada', () => {
    expect(
      responderMcp({ jsonrpc: '2.0', id: 7, result: {} }, novoEstado()),
    ).toBeNull()
  })
})

describe('era legada: ping, tools/list e tools/call', () => {
  test('ping: result vazio', () => {
    expect(pedir('ping')).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  })

  test('tools/list: as definições de FERRAMENTAS, sem resultType nem cache', () => {
    expect(pedir('tools/list')).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { tools: DEFINICOES },
    })
  })

  // Escolha documentada: o servidor é tolerante e não exige o initialize antes.
  test('pedido antes do initialize é atendido normalmente', () => {
    const estado = novoEstado()
    expect(pedir('tools/list', undefined, estado, 'a')).toEqual({
      jsonrpc: '2.0',
      id: 'a',
      result: { tools: DEFINICOES },
    })
    expect(estado.inicializado).toBe(false)
  })

  test('tools/call com ferramenta desconhecida: -32602', () => {
    const r = pedir('tools/call', { name: 'nao_existe', arguments: {} })
    expect(r).toEqual(erro(-32602))
    expect((r as { error: { message: string } }).error.message).toBe(
      'ferramenta desconhecida: nao_existe',
    )
  })

  test.each([
    ['params que não é objeto', 'tools/call', [1, 2]],
    ['params nulo', 'tools/call', null],
    ['params texto em tools/list', 'tools/list', 'x'],
    ['name ausente', 'tools/call', { arguments: {} }],
    ['name que não é texto', 'tools/call', { name: 3 }],
    ['arguments que não é objeto', 'tools/call', { name: 'x', arguments: [] }],
    ['arguments nulo', 'tools/call', { name: 'x', arguments: null }],
  ])('%s: -32602', (_, metodo, params) => {
    expect(pedir(metodo, params)).toEqual(erro(-32602))
  })

  // Nota para a fatia 3: argumento fora do esquema (tipo errado, campo desconhecido, enum fora
  // da lista, ErroDeOpcao) NUNCA é -32602. Volta como resultado com isError: true, porque a
  // especificação manda passar ao modelo o erro de entrada que ele pode corrigir.
  test('argumento fora do esquema é isError: true, nunca -32602 (vale para a fatia 3)', () => {
    const eco: Ferramenta = {
      definicao: {
        name: 'eco',
        description: 'teste',
        inputSchema: { type: 'object', additionalProperties: false },
      },
      chamar: (args) =>
        Object.keys(args).length > 0
          ? {
              content: [{ type: 'text', text: 'campo desconhecido' }],
              isError: true,
            }
          : { content: [{ type: 'text', text: 'ok' }] },
    }
    const r = responderMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'eco', arguments: { intruso: 1 } },
      },
      novoEstado(),
      [eco],
    )
    expect(r).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [{ type: 'text', text: 'campo desconhecido' }],
        isError: true,
      },
    })
  })

  // Uma exceção escapando derrubaria o processo e a sessão inteira do cliente.
  test('ferramenta que lança: -32603 com o id, sem derrubar', () => {
    const r = responderMcp(
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'quebra' },
      },
      novoEstado(),
      [
        {
          definicao: { name: 'quebra', description: '', inputSchema: {} },
          chamar: () => {
            throw new Error('falhou')
          },
        },
      ],
    )
    expect(r).toEqual({
      jsonrpc: '2.0',
      id: 9,
      error: { code: -32603, message: 'erro interno: falhou' },
    })
  })

  test('tools/list mostra as definições das ferramentas dadas', () => {
    const definicao = {
      name: 'eco',
      description: 'teste',
      inputSchema: { type: 'object' },
    }
    const r = responderMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      novoEstado(),
      [{ definicao, chamar: () => ({ content: [] }) }],
    )
    expect(r).toEqual({ jsonrpc: '2.0', id: 1, result: { tools: [definicao] } })
  })
})

describe('era moderna (2026-07-28)', () => {
  test('server/discover: ttlMs e cacheScope (obrigatórios no DiscoverResult)', () => {
    const esperado = {
      jsonrpc: '2.0',
      id: 1,
      result: {
        resultType: 'complete',
        supportedVersions: ['2026-07-28'],
        capabilities: { tools: {} },
        instructions: NOTA_DE_DADOS_FICTICIOS,
        ttlMs: 86_400_000,
        cacheScope: 'public',
        _meta: {
          'io.modelcontextprotocol/serverInfo': {
            name: 'botai',
            version: MOTOR,
          },
        },
      },
    }
    expect(pedir('server/discover', moderno())).toEqual(esperado)
    expect(pedir('server/discover')).toEqual(esperado)
  })

  test('tools/list: resultType e as dicas de cache (MUST da página de caching)', () => {
    expect(pedir('tools/list', moderno())).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        resultType: 'complete',
        tools: DEFINICOES,
        ttlMs: 86_400_000,
        cacheScope: 'public',
      },
    })
  })

  test('tools/call: resultType complete, sem dicas de cache', () => {
    const r = responderMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'eco', arguments: {}, ...moderno() },
      },
      novoEstado(),
      [
        {
          definicao: { name: 'eco', description: '', inputSchema: {} },
          chamar: () => ({ content: [{ type: 'text', text: 'ok' }] }),
        },
      ],
    )
    expect(r).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        resultType: 'complete',
        content: [{ type: 'text', text: 'ok' }],
      },
    })
  })

  test('pedido moderno não depende do initialize nem mexe no estado', () => {
    const estado = novoEstado()
    expect(pedir('ping', moderno(), estado)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { resultType: 'complete' },
    })
    expect(estado).toEqual(novoEstado())
  })

  // A mensagem é a literal da especificação (em inglês), a única fora do pt-BR: o cliente
  // de duas eras reconhece o erro e NÃO cai para o initialize.
  test.each(['2025-11-25', '2099-01-01'])(
    'versão %s no _meta: -32022 com supported e requested',
    (versao) => {
      for (const metodo of ['server/discover', 'tools/list', 'ping'])
        expect(pedir(metodo, moderno(versao))).toEqual({
          jsonrpc: '2.0',
          id: 1,
          error: {
            code: -32022,
            message: 'Unsupported protocol version',
            data: { supported: ['2026-07-28'], requested: versao },
          },
        })
    },
  )

  // O requested ecoa o que o cliente mandou: sem teto, um valor de ~1 MiB voltaria inteiro.
  test.each([
    ['texto longo', 'v'.repeat(500_000), 'v'.repeat(100)],
    [
      'array fundo',
      JSON.parse('['.repeat(10_000) + ']'.repeat(10_000)),
      'object',
    ],
    ['número', 20260728, 'number'],
  ])('requested com %s: no máximo 100 caracteres', (_, versao, requested) => {
    expect(pedir('ping', { _meta: { [META_VERSAO]: versao } })).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: {
        code: -32022,
        message: 'Unsupported protocol version',
        data: { supported: ['2026-07-28'], requested },
      },
    })
  })

  test('initialize não existe na era moderna: -32601', () => {
    expect(pedir('initialize', moderno())).toEqual(erro(-32601))
  })
})

describe('erros JSON-RPC', () => {
  test('linha que não é JSON: -32700 com id null', () => {
    expect(responderLinha('{"jsonrpc":', novoEstado())).toEqual(
      erro(-32700, null),
    )
  })

  test('linha com JSON válido é respondida', () => {
    expect(
      responderLinha('{"jsonrpc":"2.0","id":3,"method":"ping"}', novoEstado()),
    ).toEqual({ jsonrpc: '2.0', id: 3, result: {} })
  })

  test('lote (array): -32600 com id null', () => {
    expect(
      responderLinha(
        '[{"jsonrpc":"2.0","id":1,"method":"ping"}]',
        novoEstado(),
      ),
    ).toEqual(erro(-32600, null))
  })

  test.each([
    ['texto solto', 'oi', null],
    ['null', null, null],
    ['jsonrpc 1.0', { jsonrpc: '1.0', id: 1, method: 'ping' }, 1],
    ['sem jsonrpc', { id: 1, method: 'ping' }, 1],
    ['method que não é texto', { jsonrpc: '2.0', id: 1, method: 5 }, 1],
    ['id nulo', { jsonrpc: '2.0', id: null, method: 'ping' }, null],
    ['id objeto', { jsonrpc: '2.0', id: {}, method: 'ping' }, null],
    ['id booleano', { jsonrpc: '2.0', id: true, method: 'ping' }, null],
  ])('%s: -32600', (_, mensagem, id) => {
    expect(responderMcp(mensagem, novoEstado())).toEqual(erro(-32600, id))
  })

  test('método desconhecido: -32601', () => {
    const r = pedir('resources/list')
    expect(r).toEqual(erro(-32601))
    expect((r as { error: { message: string } }).error.message).toBe(
      'método desconhecido: resources/list',
    )
  })

  test('linha grande: -32600 com id null e o limite de 1 MiB', () => {
    expect(LIMITE_DA_LINHA).toBe(1_048_576)
    expect(respostaDeLinhaGrande()).toEqual(erro(-32600, null))
  })
})

describe('versão negociada: o que cada uma conhece', () => {
  const chamarPessoa = (estado: EstadoDoMcp) =>
    pedir(
      'tools/call',
      {
        name: 'gerar_pessoa',
        arguments: { semente: 42, hoje: '2026-10-05' },
      },
      estado,
    ) as { result: Record<string, unknown> }

  // A 2024-11-05 não tem structuredContent, outputSchema nem annotations/title de ferramenta:
  // o cliente dela recebe só o que conhece, e o JSON vai sempre no bloco de texto.
  test('2024-11-05: tools/list sem title, annotations e outputSchema; tools/call sem structuredContent', () => {
    const estado = novoEstado()
    inicializar('2024-11-05', estado)
    const { result: lista } = pedir(
      'tools/list',
      undefined,
      estado,
    ) as unknown as {
      result: { tools: Record<string, unknown>[] }
    }
    expect(lista.tools.map((t) => t.name)).toEqual(
      DEFINICOES.map((d) => d.name),
    )
    for (const tool of lista.tools)
      expect(Object.keys(tool).sort()).toEqual([
        'description',
        'inputSchema',
        'name',
      ])
    const { result } = chamarPessoa(estado)
    expect(Object.keys(result)).toEqual(['content'])
    const moderna = chamarPessoa(novoEstado()).result
    expect(result.content).toEqual(moderna.content)
    const [texto] = result.content as { text: string }[]
    expect(JSON.parse(texto.text)).toEqual(moderna.structuredContent)
  })

  test.each(['2025-06-18', '2025-11-25'])(
    '%s: title, annotations e structuredContent',
    (versao) => {
      const estado = novoEstado()
      inicializar(versao, estado)
      expect(pedir('tools/list', undefined, estado)).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: { tools: DEFINICOES },
      })
      const { result } = chamarPessoa(estado)
      expect(result.structuredContent).toMatchObject({
        formato: 2,
        semente: '42',
        hoje: '2026-10-05',
      })
    },
  )

  test('2024-11-05: o erro de argumento continua isError, sem structuredContent', () => {
    const estado = novoEstado()
    inicializar('2024-11-05', estado)
    expect(
      pedir(
        'tools/call',
        { name: 'validar', arguments: { tipo: 'cpf', valor: 1 } },
        estado,
      ),
    ).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [
          { type: 'text', text: 'valor precisa ser texto, recebido número' },
        ],
        isError: true,
      },
    })
  })

  // A spec manda o cliente de duas eras sondar com server/discover antes do initialize. Sem o
  // _meta da versão, o pedido é essa sonda: responde o discover moderno, mesmo depois de um
  // initialize legado, e não -32601.
  test('server/discover sem _meta, na era legada (depois do initialize): o discover moderno', () => {
    const estado = novoEstado()
    inicializar('2024-11-05', estado)
    expect(pedir('server/discover', undefined, estado)).toEqual(
      pedir('server/discover', moderno()),
    )
    expect(estado.versao).toBe('2024-11-05')
  })
})

describe('argumento fora do esquema e erro de opção nas ferramentas de verdade', () => {
  test.each([
    ['tipo errado', 'gerar_pessoas', { n: '3' }],
    ['campo desconhecido', 'gerar_pessoa', { idade: 30 }],
    ['enum fora da lista', 'gerar_pessoas', { n: 1, formato: 'xml' }],
    ['required faltando', 'validar', { tipo: 'cpf' }],
    ['ErroDeOpcao', 'gerar_pessoa', { uf: 'XX' }],
    [
      'ErroDoPlano',
      'gerar_pessoas',
      { n: 1, formato: 'csv', campos: ['nome', 'nome'] },
    ],
    ['n acima do limite', 'gerar_pessoas', { n: 1000 }],
  ])('%s: isError: true, nunca -32602', (_, name, argumentos) => {
    for (const params of [
      { name, arguments: argumentos },
      { name, arguments: argumentos, ...moderno() },
    ]) {
      const r = pedir('tools/call', params) as unknown as {
        result: { isError?: boolean; content: unknown[] }
      }
      expect(r.result.isError).toBe(true)
      expect(r.result.content).toEqual([
        { type: 'text', text: expect.any(String) },
      ])
    }
  })
})
