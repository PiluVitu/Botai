export interface DefinicaoDaFerramenta {
  name: string
  description: string
  inputSchema: Record<string, unknown>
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

export const FERRAMENTAS: readonly Ferramenta[] = []
