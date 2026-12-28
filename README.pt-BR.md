<img src="docs/icon.svg" alt="" width="96">

# Prompt and Agent Studio

[English](README.md)

**Saiba qual prompt funciona, e em qual modelo, antes de depender dele.** Escreva prompts, agentes e skills como notas, salve versões, teste em vários modelos de IA lado a lado e use nas ferramentas que você já tem.

- **Compare:** rode os mesmos casos em duas versões ou em vários modelos e veja respostas, critérios, custo e tempo em uma tabela.
- **Melhore sem perder nada:** as versões que você salva ficam guardadas, e as sugestões da IA aparecem como mudanças que você aceita ou recusa.
- **Use onde você trabalha:** no texto selecionado em qualquer nota, ou no Claude Code, Codex, GitHub Copilot, Gemini CLI, Cursor, OpenCode, Goose e Cline.
- **Use qualquer IA:** OpenAI, Anthropic, Google, OpenRouter, Mistral, DeepSeek, Groq, xAI, ou modelos no seu computador com Ollama e LM Studio.
- **Mantenha o controle:** as chaves ficam no Chaveiro do Obsidian, dados sensíveis podem ser trocados antes do envio, notas privadas só vão para modelos no seu próprio computador e você pode limitar os gastos.

Só para computador. Requer Obsidian 1.11.4 ou mais recente. A interface está em português ou inglês.

## Primeiros passos

1. O guia inicial abre na primeira vez: escolha o idioma, a pasta, um provedor de IA, as ferramentas encontradas no computador e se quer notas de exemplo.
2. Clique no ícone de livros, à esquerda, para abrir o **painel Studio**.
3. Abra um prompt de exemplo e clique em **Rodar**. Depois clique em **Testar** e escolha dois modelos para comparar.

Você pode pular o guia e abri-lo depois com o comando **Abrir guia inicial**.

## Instalação

1. Baixe `main.js`, `manifest.json` e `styles.css` da [release mais recente](https://github.com/fcavila/prompt-agent-studio/releases/latest), ou gere o `main.js` com `npm ci` e `npm run build`.
2. Coloque os três arquivos em `<seu cofre>/.obsidian/plugins/prompt-agent-studio/`.
3. No Obsidian, ative o plugin em **Configurações → Plugins da comunidade**.
4. Siga o guia inicial, ou escolha suas chaves em **Configurações → Prompt and Agent Studio**.

## Uso

As notas ficam em `AI Studio/Studio`, e você pode escolher outra pasta principal nas configurações. Quem já usava o plugin continua com a pasta `Agentes de IA`. Todos os comandos estão na paleta (Ctrl/Cmd+P).

| Comando | O que faz |
|---|---|
| Criar nota de prompt | Cria uma nota `type: prompt`. Escreva o prompt no corpo; `{{nome}}` vira um campo a preencher |
| Rodar prompt | Preenche as variáveis, envia ao modelo e grava a resposta no fim da nota |
| Copiar prompt | Preenche as variáveis e copia o texto |
| Buscar prompts | Busca por texto, `#tag` ou `cat:Categoria` |
| Trocar modelo | Muda o provedor e o modelo salvos na nota aberta |
| Criar nota de agente | Cria uma nota `type: agent` com System Prompt, Exemplos, Changelog e Playground |
| Adotar estrutura de nota de agente | Põe uma nota de agente antiga nessa estrutura |
| Criar nota de skill | Cria uma nota `type: skill`. O corpo inteiro da nota são as instruções |
| Criar nota de instruções | Cria uma nota `type: instructions`, para `AGENTS.md` e `CLAUDE.md` |
| Escolher destinos | Define em quais ferramentas a nota é gravada |
| Sincronizar nota com os destinos | Grava os arquivos |
| Importar agentes e skills do disco | Transforma em notas os arquivos que já existem nas pastas configuradas |
| Verificar qualidade da nota | Aponta descrição vaga, nome inválido, texto longo demais e possível chave de acesso |
| Exportar prompt como arquivo | Copia só o texto do prompt para `AI Studio/Exportados` |
| Exportar prompt como skill | Cria uma nota de skill a partir do prompt |
| Abrir painel Studio | Criar, rodar, testar e sincronizar em um só lugar, com filtros, notas recentes e o estado de cada teste e destino |
| Abrir guia inicial | Idioma, pasta, provedor de IA, ferramentas e notas de exemplo, passo a passo |
| Salvar versão | Guarda uma cópia do texto e do modelo da nota aberta |
| Ver versões | Compara duas versões e restaura uma antiga |
| Criar teste para esta nota | Cria uma nota `type: eval` com o primeiro caso para preencher |
| Rodar teste | Compara versões e modelos, a partir da nota de teste ou da nota testada |
| Sugerir casos de teste com IA | Pede ao modelo da nota de 3 a 5 casos, que você revisa antes de salvar |
| Comparar resultados de testes | Põe as respostas registradas lado a lado: uma coluna por versão e modelo, uma linha por caso |
| Melhorar com IA | Pede ao modelo da nota um texto melhor e mostra as mudanças antes de trocar |
| Rodar prompt na seleção | Roda um prompt no texto selecionado em qualquer nota. Também está no menu do botão direito |

O changelog de um agente pode ficar na própria nota ou em uma nota separada por agente (`<pasta>/<nome>-changelog.md`). Escolha em **Destino do changelog**, nas configurações.

O plugin separa o prompt das respostas pela linha `<!-- pas:response -->`. Tudo abaixo dela fica fora do que é enviado ao modelo.

## Variáveis

| Escreva | O que acontece |
|---|---|
| `{{nome}}` | Campo em branco, ou com o valor usado da última vez neste dispositivo |
| `{{tom=formal}}` | Campo já preenchido com `formal` |
| `{{idioma\|português\|inglês}}` | Lista de opções. Com padrão: `{{idioma=inglês\|português\|inglês}}` |
| `{{note}}` | Texto da nota aberta, ou da última que você abriu antes do prompt |
| `{{selection}}` | Texto selecionado nessa nota. Ela precisa estar aberta em alguma aba |
| `{{[[Nota]]}}` | Texto dessa nota, sem as Properties. Links dentro dela não são seguidos. Se a nota não existir, o prompt não roda |

Tudo aparece no formulário antes do envio e pode ser alterado. O `|` e o `=` agora têm esse significado: um nome de variável antigo que use um deles precisa ser trocado.

## Versões

Cada versão é uma nota em `AI Studio/Snapshots`, com o texto que vai ao modelo, a descrição, o modelo e as Properties próprias de cada ferramenta. De um agente, guarda só o System Prompt. Restaurar salva antes a nota atual, e não altera respostas, exemplos, changelog, tags nem destinos.

## Testes

```markdown
## Caso cliente novo

### Variáveis

- nome: Ana

### Critérios

- contém: Ana
- não contém: desconto
- regex: /^ol[aá]/i
- json
- juiz: O tom é cordial?
```

- Em notas de agente, skill e instruções, use `### Entrada` com a mensagem de quem usa. O texto da nota vai como instrução de sistema.
- "Contém" ignora maiúsculas, mas não acentos. `json` aceita a resposta dentro de um bloco de código.
- `regex` que demora mais de 2 segundos fica sem decisão.
- `juiz` faz uma chamada a mais por resposta e recebe o prompt e a resposta. Se ele não responder com clareza, o critério fica sem decisão e não entra na nota.
- Antes de rodar, a janela mostra quantas chamadas serão feitas. Nada é enviado antes de você confirmar.
- As respostas aparecem lado a lado ao fim do teste, e depois em **Comparar resultados de testes**. Com repetições, cada critério mostra quantas vezes passou.
- O painel e a prévia da sincronização mostram se o texto atual foi aprovado, falhou ou não foi testado. O resultado deixa de valer quando o texto, os casos ou uma nota ligada mudam. Isso nunca impede de sincronizar.
- Cada combinação de versão e modelo vira uma nota em `AI Studio/Runs`, com as respostas completas. A Base `AI Studio/execucoes.base` mostra todas em uma tabela.
- O custo aparece depois que você clica em **Atualizar preços**, ou digita os seus, nas configurações.
- A janela estima o custo antes de rodar. O teste para se um limite de gastos for atingido e guarda o que já recebeu.

## Provedores de IA

OpenAI, Anthropic e Google estão sempre na lista. **Adicionar provedor** preenche o endereço de OpenRouter, Mistral, DeepSeek, Groq, xAI, Ollama e LM Studio, e aceita qualquer outro servidor compatível com o formato Chat Completions da OpenAI. Nesses, a chave é opcional e só é enviada por `https://` ou para este mesmo computador. O tamanho máximo da resposta não se aplica a eles: vale o limite do servidor.

Se o endereço de um provedor mudar, ou chegar de outro dispositivo, nada é enviado a ele até você aprovar.

## Privacidade e gastos

- **Dados sensíveis:** antes de enviar, o plugin procura chaves de acesso, senhas, e-mails, CPF e CNPJ. Você pode trocá-los por códigos como `[EMAIL_1]`; os valores reais voltam na resposta, e a tabela de troca nunca é gravada. Isso ajuda, mas não encontra tudo.
- **Notas privadas:** notas com a propriedade `private: true`, ou nas pastas e com as tags que você escolher, só são enviadas a modelos neste mesmo computador. As versões, os testes e os resultados delas seguem a mesma regra. Texto que você copia e cola à mão não é reconhecido.
- **Limites:** um limite diário e um mensal impedem novas chamadas. O valor é uma estimativa deste cofre neste dispositivo, e a última chamada pode passar um pouco. O que vale é a conta do provedor.
- **Registrar só números** deixa prompts, respostas, variáveis e critérios fora das notas de execução e de teste.

## Destinos

Informe a pasta de cada ferramenta nas configurações. O plugin não cria essas pastas. Quando a pasta usual da ferramenta já existe neste computador, um botão preenche o caminho. A pasta `.agents/skills` é compartilhada por várias ferramentas, entre elas Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode e Goose.

| Destino | Arquivo gravado | Properties próprias |
|---|---|---|
| Claude Code | `<nome>.md` | `cc_tools`, `cc_model`, `cc_color`, `cc_disallowed_tools`, `cc_permission_mode`, `cc_max_turns`, `cc_skills`, `cc_memory`, `cc_effort`, `cc_isolation`, `cc_background` |
| Codex | `<nome>.toml` | `codex_model`, `codex_reasoning_effort`, `codex_reasoning_summary`, `codex_verbosity` |
| GitHub Copilot | `<nome>.agent.md` | `copilot_tools`, `copilot_model`, `copilot_target`, `copilot_disable_model_invocation`, `copilot_user_invocable` |
| Gemini CLI | `<nome>.md` | `gemini_tools`, `gemini_model`, `gemini_temperature`, `gemini_max_turns`, `gemini_timeout_mins` |
| Cursor | `<nome>.md` | `cursor_model`, `cursor_readonly`, `cursor_background` |
| OpenCode | `<nome>.md` | `opencode_mode`, `opencode_model`, `opencode_steps`, `opencode_hidden`, `opencode_color` |
| Goose | `<nome>.md` | `goose_model` |
| Skills (Claude Code, `.agents` e Cline) | `<nome>/SKILL.md` | `skill_license`, `skill_compatibility`, `skill_allowed_tools`; só no Claude Code: `cc_when_to_use`, `cc_argument_hint`, `cc_disable_model_invocation`, `cc_user_invocable`, `cc_disallowed_tools`, `cc_model`, `cc_effort`, `cc_context`, `cc_agent`, `cc_paths` |

- A Property `descricao` (ou `description`) vira a descrição em todos os destinos. Uma Property própria vazia fica fora do arquivo, e vale o padrão da ferramenta. Modelos e ferramentas nunca são convertidos de uma plataforma para outra.
- A Property `destinos` (ou `destinations`) guarda a escolha. Sem ela, um agente vai para a ferramenta indicada em `platform`.
- Campos e comentários TOML que o plugin não gerencia são mantidos quando ele regrava um arquivo. Comentários no cabeçalho YAML se perdem.
- **Antes de gravar**, uma lista mostra cada arquivo novo, alterado ou bloqueado, com as diferenças. Só o que ficar ligado é gravado. Arquivos que mudaram fora do plugin e textos que parecem ter uma chave vêm desligados. Se algo mudar com a lista aberta, ela reaparece com o conteúdo novo.
- **Sincronizar tudo** faz o mesmo com todas as notas de agente, skill e instruções.
- **Desfazer sincronização** traz de volta o conteúdo anterior. As últimas 10 mudanças de cada arquivo ficam no armazenamento local do Obsidian, neste dispositivo e fora do cofre.
- Duas notas com o mesmo nome não gravam no mesmo arquivo: o plugin bloqueia a segunda e diz qual é a primeira.
- Depois de renomear uma nota, a lista oferece apagar o arquivo antigo, e só se ele não foi alterado.
- Instruções ocupam um trecho marcado do arquivo. O resto do arquivo não é tocado.
- Ao importar, itens que executam comandos, dispensam permissões, trazem programas ou têm caracteres invisíveis vêm desmarcados. É uma ajuda, não uma garantia: leia o que vier de outras pessoas.

## Rede, contas e arquivos externos

- **Rede:** o plugin só se conecta ao provedor que você escolher, para rodar prompts e testes e para listar modelos: OpenAI (`api.openai.com`), Anthropic (`api.anthropic.com`), Google (`generativelanguage.googleapis.com`) ou um provedor que você adicionar, no endereço que aparece nas configurações. Quando você clica em **Atualizar preços**, ele também baixa a lista pública de preços do projeto LiteLLM (`raw.githubusercontent.com`), sem enviar nada sobre você ou o cofre. Só se você ativar o módulo pago de governança, ele também se conecta ao servidor de licenças do autor, no Supabase (`supabase.co`), para conferir a licença. O botão **Comprar** abre uma página da Hotmart no navegador. Não há telemetria.
- **Contas:** provedores de IA exigem uma conta e uma chave de API suas, e podem cobrar pelo uso conforme as regras deles. Modelos que rodam no seu computador não exigem nada disso. Organizar notas, versões e destinos não exige conta.
- **Pagamento:** o acesso completo exige pagamento. O módulo Governança de IA precisa de uma licença anual, vendida pela Hotmart. Todo o resto é gratuito.
- **Arquivos fora do cofre:** ao sincronizar, importar ou mostrar o estado dos destinos, o plugin lê e grava arquivos nas pastas e nos arquivos de instruções que você configurar, porque é ali que cada ferramenta procura agentes e skills. As configurações também verificam se a pasta usual de cada ferramenta existe na sua pasta de usuário, e importar uma skill lê os outros arquivos da pasta dela, para avisar sobre programas e texto escondido.
  Todo o acesso a esses arquivos está em [`claudeCodeSync.ts`](src/sync/claudeCodeSync.ts), pela lista curta de funções de [`node.ts`](src/platform/node.ts). Sem um destino configurado, nada é gravado fora do cofre.
- **Lista de notas e área de transferência:** o plugin percorre a lista de notas para achar prompts, agentes, testes e versões. Ele escreve na área de transferência quando você pede para copiar algo, e nunca a lê.

## Chaves e dados

- **Chaves de API** ficam no Chaveiro do Obsidian, em cada dispositivo, fora dos arquivos do cofre. O plugin guarda só o nome da chave que você escolher.
- **Pastas dos destinos** e estado da sincronização também valem só para o dispositivo.
- **Últimos valores das variáveis** também ficam só no dispositivo. A lista de provedores sincroniza com o cofre; a chave escolhida e a aprovação do endereço, não.
- O texto do prompt é enviado ao provedor escolhido na nota. Se houver chave, a lista de modelos é consultada no provedor uma vez por dia, ao abrir o seletor.

## Atualização para a 2.2

Nada a fazer. Chaves, pasta e notas continuam como estão, e o servidor compatível que você usava aparece na lista de provedores.

## Atualização para a 2.1.2

O nome mudou de "Prompt & Agent Studio" para "Prompt and Agent Studio". Notas, chaves e configurações continuam valendo. O plugin agora é só para computador.

## Atualização para a 2.1

Nada a fazer. Se um nome de variável seu contém `=` ou `|`, veja [Variáveis](#variáveis).

## Atualização para a 2.0

Notas, pasta do Claude Code e atalho de sincronização da 1.2 continuam funcionando. O comando agora se chama "Sincronizar nota com os destinos".

## Atualização para a 1.2

- As chaves salvas no `data.json` são movidas sozinhas no primeiro uso, no computador em que foram gravadas. Nos outros dispositivos, informe-as de novo.
- Depois de atualizar, **troque as chaves nos provedores**: o histórico da sincronização do cofre pode guardar o `data.json` antigo.
- Defina a pasta do Claude Code em cada computador.
- Um título "Response" sem nenhuma execução registrada abaixo dele passa a fazer parte do prompt. O plugin avisa quando isso acontece.

## Governança de IA (módulo pago)

**Este módulo é pago.** Tudo o que está descrito acima é gratuito e continua gratuito.

Com licença própria, separada da do plugin, responde quem é o responsável por cada prompt, agente, skill e instrução, qual o risco, quem aprovou aquele texto exato e quais provedores de IA podem receber os dados. Começa desligada e é ligada em **Configurar governança**, nas configurações.

| Parte | O que faz |
|---|---|
| Ficha | Responsável, finalidade, tipos de dado, risco e situação, em propriedades que começam com `gov_`. **Abrir inventário de IA** lista tudo em uma tabela |
| Risco | Calculado a partir de quatro perguntas, dos tipos de dado e das ferramentas que o item pode usar. Registrar outro risco exige um motivo |
| Aprovação | Vale para o texto, as configurações, as notas ligadas, a finalidade, os dados e o risco exatos. Acaba quando algo disso muda, ou no prazo: 365, 180 ou 90 dias conforme o risco, e você pode mudar |
| Trava | Risco alto sem aprovação válida não roda nem sincroniza. Médio e baixo só avisam. Cada nível pode ser mudado. Testar é sempre permitido; copiar e exportar só avisam |
| Regras por tipo de dado | Quais provedores e modelos podem receber cada tipo. Dados confidenciais e pessoais começam como "só neste computador" |
| Histórico | Uma nota para cada decisão e bloqueio. **Conferir histórico de decisões** encontra as alteradas ou faltando |
| Relatório | Uma nota e um CSV com inventário, aprovações, exceções, bloqueios e gastos de um período, sem o texto dos prompts nem das respostas |

A licença é uma assinatura anual, vendida pela Hotmart. Para conferi-la ao ativar, e depois no máximo uma vez por dia, o plugin se conecta a um servidor de licenças mantido pelo autor no Supabase. Ele envia o código da compra, uma impressão digital do e-mail da compra (não o próprio e-mail) e um identificador aleatório do computador. Nenhuma nota é enviada. Sem internet, a última conferência vale por 14 dias. Sem licença, não há conexão.

O servidor guarda o código da compra, a impressão digital do e-mail misturada com um segredo, o identificador aleatório de cada computador e as datas da compra e da última conferência. Não guarda nome, e-mail legível nem conteúdo do seu cofre.

Se a licença vencer, suas notas continuam legíveis, a trava só avisa e as regras de dados continuam protegendo até você desligá-las.

**Limites**

- Não há login: os nomes de responsáveis e aprovadores são declarados, não comprovados.
- A ficha também é declarada. Quem editar à mão o risco ou os tipos de dado muda o que a trava enxerga, e um item sem risco definido recebe só um aviso.
- O histórico revela alterações comuns, mas não as impede. Pode não perceber quando as últimas decisões são apagadas ou quando tudo é reescrito.
- Cobre o que passa pelo plugin, não o que o Claude Code, o Codex ou outras ferramentas fazem sozinhos.
- O código é visível, então alguém técnico pode remover a conferência da licença. A licença proíbe isso.
- Ajuda a organizar evidências, mas não garante conformidade com nenhuma lei ou norma.

## Desenvolvimento

`npm test`, `npm run lint` e `npm run build` rodam também na CI. `npm run dev` recompila a cada alteração. Use um cofre de teste.

Para publicar: `npm version x.y.z --no-git-tag-version`, escreva `docs/releases/x.y.z.md`, faça o merge na `main` e rode **Actions → Release**. Ele testa, compila, atesta a origem dos arquivos e publica.

## Licença

[MIT](LICENSE), exceto as pastas `src/governance` e `supabase`, que têm uma [licença comercial](src/governance/LICENSE) própria. Inclui o [Fuse.js](https://github.com/krisk/Fuse), sob a licença Apache 2.0.
