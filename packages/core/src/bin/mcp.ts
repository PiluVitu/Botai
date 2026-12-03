import { ErroDeUso, lerArgumentos } from '../cli/argumentos'
import {
  LIMITE_DA_LINHA,
  novoEstado,
  type RespostaJsonRpc,
  respostaDeLinhaGrande,
  responderLinha,
} from '../mcp/protocolo'

export const USO_DO_MCP = 'botai mcp'

export const AJUDA_MCP = `botai mcp: servidor MCP por stdio para clientes de IA (Claude Code, Claude Desktop).

Uso: ${USO_DO_MCP}

Lê JSON-RPC 2.0 do stdin, uma mensagem por linha, e responde no stdout.
Sai quando o stdin fecha. Não abre porta, não acessa a rede e não lê arquivo.
`

const QUEBRA = 0x0a
const RETORNO = 0x0d

export function lerLinhas(
  aoLer: (linha: string) => void,
  aoEstourar: () => void,
) {
  let pedacos: Buffer[] = []
  let tamanho = 0
  let descartando = false

  const fechar = () => {
    if (!descartando) {
      let bytes = Buffer.concat(pedacos)
      if (bytes.at(-1) === RETORNO) bytes = bytes.subarray(0, -1)
      if (bytes.length > LIMITE_DA_LINHA) aoEstourar()
      else {
        const texto = bytes.toString('utf8')
        if (texto.trim() !== '') aoLer(texto)
      }
    }
    pedacos = []
    tamanho = 0
    descartando = false
  }

  const guardar = (parte: Buffer) => {
    if (descartando || parte.length === 0) return
    tamanho += parte.length
    if (tamanho > LIMITE_DA_LINHA + 1) {
      pedacos = []
      descartando = true
      aoEstourar()
    } else pedacos.push(parte)
  }

  return {
    ler(bloco: Buffer) {
      let inicio = 0
      for (
        let fim = bloco.indexOf(QUEBRA);
        fim !== -1;
        fim = bloco.indexOf(QUEBRA, inicio)
      ) {
        guardar(bloco.subarray(inicio, fim))
        fechar()
        inicio = fim + 1
      }
      guardar(bloco.subarray(inicio))
    },
    terminar: fechar,
  }
}

export function executarMcp(args: readonly string[]): void {
  try {
    const { opcoes, posicionais } = lerArgumentos(args, {
      help: { tipo: 'booleano', curta: 'h' },
    })
    if (posicionais.length > 0)
      throw new ErroDeUso(`argumento inesperado: ${posicionais[0]}`)
    if (opcoes.help) {
      process.stdout.write(AJUDA_MCP)
      return
    }
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro
    process.stderr.write(`botai: ${erro.message} (uso: ${USO_DO_MCP})\n`)
    process.exitCode = 2
    return
  }

  const estado = novoEstado()
  const enviar = (resposta: RespostaJsonRpc | null) => {
    if (resposta === null) return
    const cabe = process.stdout.write(`${JSON.stringify(resposta)}\n`)
    if (!cabe && !process.stdin.isPaused()) {
      process.stdin.pause()
      process.stdout.once('drain', () => process.stdin.resume())
    }
  }
  const linhas = lerLinhas(
    (linha) => enviar(responderLinha(linha, estado)),
    () => enviar(respostaDeLinhaGrande()),
  )
  process.stdin.on('data', (bloco: Buffer) => linhas.ler(bloco))
  process.stdin.on('end', () => linhas.terminar())
}
