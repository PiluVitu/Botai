import { Ajv2020 } from 'ajv/dist/2020.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAIDA_DA_PESSOA } from './saida'

const PUBLICADO = JSON.parse(
  readFileSync(
    join(__dirname, '..', '..', 'esquema', 'envelope-v2.schema.json'),
    'utf8',
  ),
) as { $defs: Record<string, Record<string, unknown>> }

// O outputSchema do gerar_pessoa é o envelopeDaPessoa do esquema publicado, com os $defs que ele
// usa. Igualdade profunda: mudou um, o teste cai até o outro mudar junto. Sem $schema, porque
// 2020-12 é o dialeto padrão do MCP desde a 2025-11-25 e um $schema desconhecido trava alguns Ajv.
test('SAIDA_DA_PESSOA é o envelopeDaPessoa do envelope-v2.schema.json, com os mesmos $defs', () => {
  const {
    envelopeDaPessoa,
    envelopeDasPessoas: _lote,
    ...defs
  } = PUBLICADO.$defs
  expect(SAIDA_DA_PESSOA).toEqual({ ...envelopeDaPessoa, $defs: defs })
  expect(SAIDA_DA_PESSOA).not.toHaveProperty('$schema')
})

test('exige os mesmos campos que o esquema publicado e compila no Ajv estrito', () => {
  expect(SAIDA_DA_PESSOA.type).toBe('object')
  expect(SAIDA_DA_PESSOA.required).toEqual(
    PUBLICADO.$defs.envelopeDaPessoa.required,
  )
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  expect(() => ajv.compile(SAIDA_DA_PESSOA)).not.toThrow()
})
