---
title: MCP para clientes de IA
sidebar_label: MCP (botai mcp)
description: O botai mcp põe o Botaí no Claude Code e no Claude Desktop pelo MCP, por stdio, sem rede e sem conta. Quatro ferramentas, com a versão fixa.
sidebar_position: 9
---

Desde a 0.6.0, o `botai mcp` é um servidor [MCP](https://modelcontextprotocol.io) (Model Context Protocol) que roda na sua máquina. Com ele, o cliente de IA (Claude Code, Claude Desktop ou outro que fale MCP por stdio) gera pessoas, lotes e documentos de teste e valida documentos sem sair da conversa. É o mesmo motor da CLI: a mesma semente e o mesmo hoje dão a mesma pessoa pelo MCP, pela CLI, pelo HTTP e pelo fixture do Playwright.

O servidor conversa só pelo stdin e pelo stdout. Ele não abre porta, não acessa a rede, não lê arquivo nem variável de ambiente e sai quando o cliente fecha o stdin.

## A nota de dados fictícios {#nota}

O servidor manda esta nota ao cliente na abertura e no começo da descrição de cada ferramenta, e o modelo a lê antes de usar os dados:

> Dados fictícios, só para teste e desenvolvimento. O CPF, o CNPJ e os outros documentos passam na conferência dos dígitos, mas são sorteados e **podem coincidir por acaso com o de uma pessoa ou empresa real**. Não use em cadastro real, em sistema de produção nem para se passar por alguém. O CEP e o logradouro são reais, e o número da casa é sorteado. Os cartões são os números de teste publicados pela Stripe e pela Pagar.me.

Mais em [Uso responsável](../conceitos/uso-responsavel.md).

## Por que a versão vai fixa {#versao-fixa}

Todo exemplo desta página fixa a versão (`@pilutech/botai-core@0.6.0`). Sem ela, o `npx` baixaria a versão mais nova a cada vez que o cliente abre o servidor, e uma conta do npm invadida chegaria direto ao seu cliente de IA, que roda o servidor sem perguntar. Com a versão fixa, você só muda de versão quando quiser. Veja [Versões e dourados](../conceitos/versoes-e-dourados.md#fixe-a-versao).

## Claude Code {#claude-code}

```bash
claude mcp add --transport stdio botai -- npx -y -p @pilutech/botai-core@0.6.0 botai mcp
```

O `--` separa as opções do Claude Code das do servidor. O `--scope` escolhe onde a configuração fica:

| `--scope`        | Vale para                                                                  |
| ---------------- | -------------------------------------------------------------------------- |
| `local` (padrão) | só você, neste projeto                                                     |
| `project`        | o time: grava o `.mcp.json` na raiz do projeto, para entrar no repositório |
| `user`           | você, em todos os seus projetos                                            |

Confira com `claude mcp list`: o `botai` aparece como conectado.

:::note[Documentado]

Os comandos e os escopos vêm da documentação do Claude Code (code.claude.com/docs/en/mcp). O servidor foi conferido no Claude Code 2.1.335 com o build local do repositório (`node packages/core/dist/bin/botai.js mcp` no lugar do `npx`); o comando com o `npx` desta versão não foi rodado.

:::

## Claude Desktop {#claude-desktop}

Abra o arquivo `claude_desktop_config.json` (pelo app: Settings, Developer, Edit Config):

| Sistema | Pasta do arquivo                        |
| ------- | --------------------------------------- |
| macOS   | `~/Library/Application Support/Claude/` |
| Windows | `%APPDATA%\Claude\`                     |

E acrescente o `botai` em `mcpServers`:

```json title="claude_desktop_config.json"
{
  "mcpServers": {
    "botai": {
      "command": "npx",
      "args": ["-y", "-p", "@pilutech/botai-core@0.6.0", "botai", "mcp"]
    }
  }
}
```

Depois de salvar, feche o Claude Desktop por completo e abra de novo: ele só lê o arquivo na abertura.

:::note[Documentado]

O arquivo e as pastas vêm da documentação do MCP (modelcontextprotocol.io/docs/develop/connect-local-servers). Ninguém rodou esta configuração no Claude Desktop.

:::

## Sem Node {#sem-node}

Sem Node na máquina, use o [binário](../binarios/install-sh.md) ou a [imagem](../docker/imagem.md). O protocolo é o mesmo.

- **Binário:** o caminho completo do binário no `command` e `["mcp"]` no `args` (o JSON não expande o `~`). No Claude Code: `claude mcp add --transport stdio botai -- ~/.local/bin/botai mcp`.
- **Imagem:** o comando `docker run -i --rm ghcr.io/piluvitu/botai:0.6.0 mcp`. O `-i` é obrigatório: sem ele, o Docker não liga o stdin, e o protocolo vai por ele.

```json title="claude_desktop_config.json"
{
  "mcpServers": {
    "botai": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "ghcr.io/piluvitu/botai:0.6.0", "mcp"]
    }
  }
}
```

:::note[Documentado]

O binário e a imagem rodam o `botai mcp` na fumaça do release do repositório. Ninguém os rodou dentro de um cliente de IA.

:::

## Primeira abertura {#primeira-abertura}

Na primeira vez, o `npx` baixa o pacote, e o download conta no prazo que o cliente dá para o servidor subir. Rode o comando uma vez antes, no terminal:

```bash
npx -y -p @pilutech/botai-core@0.6.0 botai --versao
```

Ou aumente o prazo do Claude Code com o `MCP_TIMEOUT`, em milissegundos (o padrão é 30 s): `MCP_TIMEOUT=60000 claude`.

## As ferramentas {#ferramentas}

Os nomes, os argumentos e os valores são os mesmos em qualquer cliente, em ASCII e `snake_case`. As descrições que o modelo lê ficam em português.

| Ferramenta        | Argumentos principais                                                                                                                                                              | Devolve                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `gerar_pessoa`    | `semente`, `hoje`, `uf`, `dominio_email`, `cartao` (`stripe` ou `pagarme`), `cenario`                                                                                              | o [envelope](../conceitos/envelope-e-esquema.md) formato 2 do `botai pessoa`, em JSON sem recuo |
| `gerar_pessoas`   | `n` (de 0 a 30) ou `cenarios` (`{"recusado": 10, "aprovado": 2}`), os de `gerar_pessoa` menos `cenario`, `formato` (`json`, `ndjson`, `csv`, `sql`), `dialeto`, `tabela`, `campos` | o texto do `botai pessoas`: csv, sql e ndjson iguais, byte a byte; o json sem recuo             |
| `gerar_documento` | `tipo` (`cpf`, `cnpj`, `rg`, `pis`, `titulo`, `celular`, `cep`, `cartao`), `formatado`, `uf`, `semente`, `cartao`, `cenario`                                                       | o valor do `botai <tipo>`                                                                       |
| `validar`         | `tipo` (`cpf`, `cnpj`, `rg`, `pis`, `titulo`, `cartao`), `valor`                                                                                                                   | `válido` ou `inválido`, como o `botai validar`                                                  |

- Toda resposta de geração termina com a semente e o hoje usados (`semente: S · hoje: H`). Sem `semente`, uma é sorteada e devolvida: com as duas, você repete as mesmas pessoas depois, pelo MCP ou pela [CLI](./pessoas.md).
- O `gerar_pessoa`, o `gerar_documento` e o `validar` também devolvem o resultado em JSON estruturado, que segue o esquema de saída (`outputSchema`) declarado em cada uma. O do `gerar_pessoa` é o [envelope formato 2](../conceitos/envelope-e-esquema.md#formato-2).
- Argumento errado (tipo, valor fora da lista, opção que a CLI recusa) volta como erro da ferramenta, com a mesma mensagem da CLI em uma linha, para o modelo corrigir e tentar de novo.

## Limite do lote {#limite}

A resposta entra no contexto do modelo, então o `gerar_pessoas` devolve no máximo **30 pessoas** por chamada, em qualquer formato. Além disso, a resposta não passa de **48 000 caracteres**: o Claude Code salva em arquivo, fora da conversa, o resultado de texto acima de 50 000. Uma semente ou um domínio de e-mail muito longos podem fazer 30 pessoas passarem desse teto, e aí a resposta é um erro que pede menos pessoas, menos campos ou o csv.

Nos dois casos, a mensagem de erro traz o comando da CLI com a mesma semente e o mesmo hoje. Para o lote grande, rode a CLI:

```bash
npx -y -p @pilutech/botai-core@0.6.0 botai pessoas -n 10000 --semente carga --hoje 2026-10-05 --formato csv > pessoas.csv
```

As primeiras 30 pessoas desse lote são as mesmas do `gerar_pessoas` com a mesma semente e o mesmo hoje ([prefixo estável](../conceitos/lote-e-unicidade.md)).

## Conferir pelo terminal {#conferir}

O protocolo é JSON-RPC, uma mensagem por linha. Dá para conversar com o servidor sem cliente de IA: a abertura (`initialize`), o aviso de pronto e uma chamada ao `validar`:

```bash testar
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"terminal","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"validar","arguments":{"tipo":"cpf","valor":"634.132.403-07"}}}' \
  | botai mcp
```

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"botai","version":"0.6.0"},"instructions":"Dados fictícios, só para teste e desenvolvimento. O CPF, o CNPJ e os outros documentos passam na conferência dos dígitos, mas são sorteados e **podem coincidir por acaso com o de uma pessoa ou empresa real**. Não use em cadastro real, em sistema de produção nem para se passar por alguém. O CEP e o logradouro são reais, e o número da casa é sorteado. Os cartões são os números de teste publicados pela Stripe e pela Pagar.me."}}
{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"válido"}],"structuredContent":{"valido":true}}}
```

O aviso de pronto é uma notificação e não tem resposta. O servidor sai com 0 quando o stdin fecha.

## Versões do protocolo {#protocolo}

O servidor fala as duas eras do MCP:

- com `initialize`: as versões `2025-11-25`, `2025-06-18` e `2024-11-05`. Um cliente que pede outra recebe a `2025-11-25`. Na `2024-11-05`, que não conhece o JSON estruturado, a resposta vai só em texto;
- com a versão em cada pedido (`_meta` `io.modelcontextprotocol/protocolVersion`) ou pelo `server/discover`: a `2026-07-28`. Um pedido sem `initialize` e sem essa versão é atendido como `2025-11-25`.

O lote de mensagens JSON-RPC (um array) não é aceito, e uma linha acima de 1 MiB é recusada.
