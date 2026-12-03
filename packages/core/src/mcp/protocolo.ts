import { MOTOR } from '../versao'
import { type Ferramenta, FERRAMENTAS } from './ferramentas'
import { NOTA_DE_DADOS_FICTICIOS } from './nota'

export { NOTA_DE_DADOS_FICTICIOS }

export const VERSOES_LEGADAS = ['2025-11-25', '2025-06-18', '2024-11-05']
export const VERSAO_MODERNA = '2026-07-28'
export const LIMITE_DA_LINHA = 1_048_576

const META_DA_VERSAO = 'io.modelcontextprotocol/protocolVersion'
const CACHE = { ttlMs: 86_400_000, cacheScope: 'public' } as const
const SERVIDOR = { name: 'botai', version: MOTOR }

export interface EstadoDoMcp {
  inicializado: boolean
  versao?: string
}

type Id = string | number

export type RespostaJsonRpc =
  | { jsonrpc: '2.0'; id: Id; result: Record<string, unknown> }
  | {
      jsonrpc: '2.0'
      id: Id | null
      error: { code: number; message: string; data?: unknown }
    }

class ErroJsonRpc extends Error {
  constructor(
    readonly codigo: number,
    mensagem: string,
    readonly dados?: unknown,
  ) {
    super(mensagem)
  }
}

export function novoEstado(): EstadoDoMcp {
  return { inicializado: false }
}

function falha(id: Id | null, e: ErroJsonRpc): RespostaJsonRpc {
  const error =
    e.dados === undefined
      ? { code: e.codigo, message: e.message }
      : { code: e.codigo, message: e.message, data: e.dados }
  return { jsonrpc: '2.0', id, error }
}

export function respostaDeLinhaGrande(): RespostaJsonRpc {
  return falha(
    null,
    new ErroJsonRpc(
      -32600,
      `linha acima de ${LIMITE_DA_LINHA} bytes (1 MiB): mensagem recusada`,
    ),
  )
}

const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

const ehId = (valor: unknown): valor is Id =>
  typeof valor === 'string' ||
  (typeof valor === 'number' && Number.isFinite(valor))

function lerArgumentosDaChamada(params: Record<string, unknown>) {
  const { name, arguments: argumentos = {} } = params
  if (typeof name !== 'string')
    throw new ErroJsonRpc(-32602, 'tools/call precisa de name (texto)')
  if (!ehObjeto(argumentos))
    throw new ErroJsonRpc(-32602, 'arguments precisa ser um objeto')
  return { name, argumentos }
}

const SEM_SAIDA_ESTRUTURADA = '2024-11-05'

function chamarFerramenta(
  params: Record<string, unknown>,
  ferramentas: readonly Ferramenta[],
  versao: string,
): Record<string, unknown> {
  const { name, argumentos } = lerArgumentosDaChamada(params)
  const ferramenta = ferramentas.find((f) => f.definicao.name === name)
  if (ferramenta === undefined)
    throw new ErroJsonRpc(-32602, `ferramenta desconhecida: ${name}`)
  const { structuredContent, ...resultado } = ferramenta.chamar(argumentos)
  return versao === SEM_SAIDA_ESTRUTURADA || structuredContent === undefined
    ? resultado
    : { ...resultado, structuredContent }
}

function listar(ferramentas: readonly Ferramenta[], versao: string) {
  const tools = ferramentas.map((f) => {
    if (versao !== SEM_SAIDA_ESTRUTURADA) return f.definicao
    const { title, annotations, outputSchema, ...antiga } = f.definicao
    return antiga
  })
  return { tools }
}

function responderModerno(
  method: string,
  params: Record<string, unknown>,
  versao: unknown,
  ferramentas: readonly Ferramenta[],
): Record<string, unknown> {
  if (versao !== VERSAO_MODERNA)
    throw new ErroJsonRpc(-32022, 'Unsupported protocol version', {
      supported: [VERSAO_MODERNA],
      requested:
        typeof versao === 'string' ? versao.slice(0, 100) : typeof versao,
    })
  const completo = { resultType: 'complete' }
  if (method === 'server/discover')
    return {
      ...completo,
      supportedVersions: [VERSAO_MODERNA],
      capabilities: { tools: {} },
      instructions: NOTA_DE_DADOS_FICTICIOS,
      ...CACHE,
      _meta: { 'io.modelcontextprotocol/serverInfo': SERVIDOR },
    }
  if (method === 'ping') return completo
  if (method === 'tools/list')
    return { ...completo, ...listar(ferramentas, versao), ...CACHE }
  if (method === 'tools/call')
    return { ...completo, ...chamarFerramenta(params, ferramentas, versao) }
  throw new ErroJsonRpc(-32601, `método desconhecido: ${method}`)
}

function responderLegado(
  method: string,
  params: Record<string, unknown>,
  estado: EstadoDoMcp,
  ferramentas: readonly Ferramenta[],
): Record<string, unknown> {
  if (method === 'initialize') {
    const pedida = params.protocolVersion
    const versao =
      typeof pedida === 'string' && VERSOES_LEGADAS.includes(pedida)
        ? pedida
        : VERSOES_LEGADAS[0]
    estado.inicializado = true
    estado.versao = versao
    return {
      protocolVersion: versao,
      capabilities: { tools: {} },
      serverInfo: SERVIDOR,
      instructions: NOTA_DE_DADOS_FICTICIOS,
    }
  }
  if (method === 'server/discover')
    return responderModerno(method, params, VERSAO_MODERNA, ferramentas)
  const versao = estado.versao ?? VERSOES_LEGADAS[0]
  if (method === 'ping') return {}
  if (method === 'tools/list') return listar(ferramentas, versao)
  if (method === 'tools/call')
    return chamarFerramenta(params, ferramentas, versao)
  throw new ErroJsonRpc(-32601, `método desconhecido: ${method}`)
}

export function responderMcp(
  mensagem: unknown,
  estado: EstadoDoMcp,
  ferramentas: readonly Ferramenta[] = FERRAMENTAS,
): RespostaJsonRpc | null {
  if (!ehObjeto(mensagem))
    return falha(null, new ErroJsonRpc(-32600, 'pedido JSON-RPC inválido'))
  const temId = 'id' in mensagem
  const id = ehId(mensagem.id) ? mensagem.id : null
  if (!('method' in mensagem) && ('result' in mensagem || 'error' in mensagem))
    return null
  if (
    mensagem.jsonrpc !== '2.0' ||
    typeof mensagem.method !== 'string' ||
    (temId && id === null)
  )
    return falha(id, new ErroJsonRpc(-32600, 'pedido JSON-RPC inválido'))
  if (!temId || id === null) return null
  const { method, params = {} } = mensagem
  try {
    if (!ehObjeto(params))
      throw new ErroJsonRpc(-32602, 'params precisa ser um objeto')
    const meta = params._meta
    const result =
      ehObjeto(meta) && META_DA_VERSAO in meta
        ? responderModerno(method, params, meta[META_DA_VERSAO], ferramentas)
        : responderLegado(method, params, estado, ferramentas)
    return { jsonrpc: '2.0', id, result }
  } catch (erro) {
    if (erro instanceof ErroJsonRpc) return falha(id, erro)
    const motivo = erro instanceof Error ? erro.message : String(erro)
    return falha(id, new ErroJsonRpc(-32603, `erro interno: ${motivo}`))
  }
}

export function responderLinha(
  linha: string,
  estado: EstadoDoMcp,
  ferramentas: readonly Ferramenta[] = FERRAMENTAS,
): RespostaJsonRpc | null {
  let mensagem: unknown
  try {
    mensagem = JSON.parse(linha)
  } catch {
    return falha(null, new ErroJsonRpc(-32700, 'JSON inválido'))
  }
  return responderMcp(mensagem, estado, ferramentas)
}
