import type { MessageKey } from './en';

export const ptBR: Record<MessageKey, string> = {
	'cmd.createPrompt': 'Criar nota de prompt',
	'cmd.createAgent': 'Criar nota de agente',
	'cmd.adopt': 'Adotar estrutura de nota de agente',
	'cmd.run': 'Rodar prompt',
	'cmd.search': 'Buscar prompts',
	'cmd.copy': 'Copiar prompt',
	'cmd.changeModel': 'Trocar modelo',

	'ui.title': 'Título',
	'ui.create': 'Criar',
	'ui.cancel': 'Cancelar',

	'create.promptEmptySlug': 'O título gerou um nome de arquivo vazio. Tente outro título.',
	'create.promptFailed': 'Não foi possível criar a nota de prompt: {error}',
	'create.openFailed': 'Nota criada, mas não foi possível abri-la: {error}',
	'create.agentEmptySlug': 'O título gerou um nome de arquivo vazio. Tente outro título.',
	'create.collision': 'Já existe uma nota em {path}',
	'create.agentFailed': 'Não foi possível criar a nota de agente: {error}',
	'create.platform': 'Plataforma',
	'create.description': 'Descrição',
	'create.agentUnexpected': 'Prompt and Agent Studio: não foi possível criar o agente ({error}).',

	'guard.openAgent': 'Abra uma nota de agente primeiro.',
	'guard.openPrompt': 'Abra uma nota de prompt primeiro.',
	'guard.openPromptOrAgent': 'Abra uma nota de prompt ou de agente primeiro.',
	'guard.noteGone': 'Prompt and Agent Studio: esta nota não existe mais.',
	'guard.openFailed': 'Prompt and Agent Studio: não foi possível abrir a nota ({error}).',

	'adopt.failed': 'Prompt and Agent Studio: não foi possível adotar a estrutura ({error}).',
	'adopt.notAgent': 'Este comando só funciona em notas com type: agent.',
	'adopt.nothing': 'Esta nota já tem todas as seções opcionais da plataforma dela. Nada a fazer.',
	'adopt.writeFailed': 'Não foi possível adotar a estrutura: {error}',
	'adopt.appended': 'Estrutura adotada: {sections} no fim da nota. O resto não foi alterado.',
	'adopt.and': ' e ',
	'adopt.partial':
		'Esta nota tem marcadores de estrutura soltos ou incompletos. Remova ou corrija esses marcadores antes de adotar a estrutura.',
	'adopt.full':
		'Estrutura adotada: quatro seções criadas ({sections}). O conteúdo que já existia ficou em System Prompt.',

	'model.heading': 'Escolha o provedor e o modelo',
	'model.provider': 'Provedor',
	'model.model': 'Modelo',
	'model.custom': 'Outro ID de modelo',
	'model.customDesc': 'Opcional. Vale no lugar da lista acima, para um modelo que não aparece nela.',
	'model.confirm': 'Usar este modelo',
	'model.changed': 'Prompt and Agent Studio: esta nota agora usa {provider} / {model}.',

	'run.notPrompt': 'Rodar prompt só funciona em notas com type: prompt.',
	'run.busy': 'Já há uma execução em andamento nesta nota. Espere ela terminar.',
	'run.empty': 'Prompt and Agent Studio: nada para rodar. Escreva o prompt acima da seção Response.',
	'run.headingKept':
		'Prompt and Agent Studio: o título "Response" desta nota não tem execução registrada abaixo dele, então foi tratado como parte do prompt.',
	'run.noKey': 'Prompt and Agent Studio: falta a chave da {provider}. Informe-a em Configurações > Prompt and Agent Studio.',
	'run.noKeyInline': '_Falta a chave de API da {provider}. Informe-a em Configurações > Prompt and Agent Studio._',
	'run.running': 'Rodando...',
	'run.failedNotice': 'Prompt and Agent Studio: a execução na {provider} falhou ({error}).',
	'run.failedInline': '_A execução falhou: {error}_',
	'run.unexpected': 'Prompt and Agent Studio: a execução falhou ({error}).',
	'run.truncated':
		'Esta resposta foi cortada pelo limite de tokens.',
	'run.raiseLimit': 'Aumente "Tamanho máximo da resposta" nas configurações do plugin.',
	'run.timeout': 'sem resposta após {minutes} min. O provedor ainda pode concluir e cobrar esta chamada',
	'run.interrupted': 'Execução interrompida antes de a resposta chegar.',

	'provider.noText': 'A resposta da {provider} veio sem texto.',
	'provider.noTextReason': 'A resposta da {provider} veio sem texto (motivo: {reason}).',
	'provider.onlyThinking':
		'A {provider} gastou todo o limite de tokens antes de escrever a resposta.',
	'provider.googleBlocked': 'O Google não devolveu conteúdo (possível bloqueio pelos filtros de segurança).',

	'copy.notPrompt': 'Copiar prompt só funciona em notas com type: prompt.',
	'copy.busy': 'Já há uma cópia em andamento nesta nota. Espere ela terminar.',
	'copy.done': 'Prompt and Agent Studio: prompt copiado.',
	'copy.failed': 'Prompt and Agent Studio: não foi possível copiar o prompt.',
	'copy.unexpected': 'Prompt and Agent Studio: a cópia falhou ({error}).',

	'vars.heading': 'Preencha as variáveis do prompt',
	'vars.none': 'Este prompt não tem variáveis.',
	'vars.placeholder': 'Deixe em branco para omitir',
	'vars.showPreview': 'Mostrar prévia',
	'vars.hidePreview': 'Ocultar prévia',
	'vars.cancelled': 'Prompt and Agent Studio: cancelado. Nada foi alterado.',
	'vars.Continue': 'Continuar',
	'vars.Copy': 'Copiar',

	'search.placeholder': 'Busque prompts por título, tag, categoria ou texto…',
	'search.toOpen': 'para abrir',
	'search.toRun': 'para rodar',
	'search.toCopy': 'para copiar',
	'search.runAria': 'Rodar prompt',
	'search.copyAria': 'Copiar prompt',
	'search.noMatch': 'Nenhum prompt corresponde à busca.',
	'search.none': 'Ainda não há prompts. Crie um com o comando "Criar nota de prompt".',
	'search.clear': 'Limpar filtros',

	'play.placeholder': 'Digite uma entrada de teste para este agente…',
	'play.idle': 'A resposta aparece aqui.',
	'play.run': 'Rodar',
	'play.stop': 'Parar de esperar',
	'play.notAgent': 'O playground só funciona em notas com type: agent.',
	'play.busy': 'Já há um teste em andamento para este agente. Espere ele terminar.',
	'play.empty': 'digite uma entrada de teste antes de rodar.',
	'play.fenceConflict':
		'a entrada tem uma linha que começa com o delimitador de bloco de código (```), o que quebraria o playground. Use til (~~~) ou remova essa linha.',
	'play.noSystemPrompt':
		'este agente ainda não tem System Prompt. Escreva um acima antes de testar. Se você já escreveu, veja no Modo Fonte se o texto não ficou fora dos marcadores da seção.',
	'play.noSection': 'esta nota não tem a seção Playground. Rode "Adotar estrutura de nota de agente" primeiro.',
	'play.fenceMalformed': 'o bloco do playground desta nota está malformado ({problem}). Corrija-o antes de testar.',
	'play.saveFailed': 'não foi possível salvar a entrada de teste ({error}).',
	'play.modelFailed': 'não foi possível definir o provedor e o modelo ({error}).',
	'play.cancelled': 'Teste cancelado: nenhum modelo foi escolhido.',
	'play.noKey': 'Falta a chave da {provider}. Informe-a em Configurações > Prompt and Agent Studio.',
	'play.failed': 'O teste falhou ({error}).',
	'play.failedNotice': 'Prompt and Agent Studio: o teste na {provider} falhou ({error}).',

	'agent.anchorsBroken':
		'A estrutura de seções desta nota está quebrada (marcador {marker}, {problem}). Corrija-a ou rode "Adotar estrutura de nota de agente" primeiro.',
	'changelog.noFolder':
		'Prompt and Agent Studio: o changelog não foi registrado. A "Pasta do changelog" está vazia nas configurações.',
	'changelog.notIndexed':
		'Prompt and Agent Studio: o changelog {target} existe no disco, mas o Obsidian ainda não o indexou. O carimbo será gravado na próxima edição.',
	'changelog.failed':
		'Prompt and Agent Studio: o changelog não foi registrado em {target}: {error}',
	'changelog.renameToo':
		'Prompt and Agent Studio: a nota do agente foi renomeada. Renomeie também o changelog: {oldTarget} → {newTarget}. Sem isso, o próximo carimbo cria outro changelog.',
	'changelog.folderInTheWay':
		'Existe uma pasta em {path}, onde deveria haver uma nota.',
	'set.changelogTarget':
		'Destino do changelog',
	'set.changelogTargetDesc':
		'Onde gravar cada carimbo automático das notas de agente. Em "Nota separada", os carimbos vão para <pasta>/<nome da nota>-changelog.md e o changelog não altera a nota do agente.',
	'set.changelogNote':
		'Na própria nota do agente (região pas:changelog)',
	'set.changelogExternal':
		'Nota separada, uma por agente',
	'set.changelogFolder':
		'Pasta do changelog',
	'set.changelogFolderDesc':
		'Pasta do cofre para os changelogs separados. Vazio usa o padrão.',
	'set.changelogFolderFound':
		'Pasta encontrada: {folder}',
	'set.changelogFolderNew':
		'A pasta será criada no primeiro carimbo: {folder}',
	'changelog.anchorsBroken':
		'Prompt and Agent Studio: o changelog não foi registrado. O marcador "{marker}" está ausente ou malformado nesta nota.',

	'sync.failed': 'Prompt and Agent Studio: a sincronização falhou ({error}).',
	'sync.desktopOnly': 'A sincronização de arquivos só existe no computador.',
	'sync.emptySlug': 'O título desta nota gera um nome de arquivo vazio. Renomeie a nota antes de sincronizar.',
	'sync.noSystemPrompt': 'A seção System Prompt está vazia. Escreva o system prompt antes de sincronizar.',
	'sync.outsideFolder':
		'O nome desta nota levaria o arquivo para fora da pasta configurada ({folder}). Renomeie a nota antes de sincronizar.',
	'sync.readFailed': 'Não foi possível ler {path} ({error}).',
	'sync.writeFailed': 'Não foi possível gravar {path} ({error}).',
	'sync.done': 'Sincronizado: {path}',

	'set.legacyKey':
		'Uma chave antiga da {provider} ainda está salva neste cofre por outro dispositivo. Ela sai quando o plugin abrir naquele dispositivo, ou você pode apagá-la com o botão da lixeira.',
	'set.removeKey': 'Remover chave',
	'set.keyUnreadable':
		'Prompt and Agent Studio: não foi possível ler a chave da {provider}. Ela pode ter sido salva em outro dispositivo. Informe-a de novo.',
	'set.folderFound': 'Pasta encontrada: {folder}',
	'set.folderInVault':
		'Esta pasta fica dentro do cofre, então cada arquivo gravado nela também aparece como uma nota de mesmo nome. Prefira a pasta que a sua ferramenta lê.',
	'set.folderMissing': 'A pasta não existe: {folder}',
	'set.folderNotDir': 'O caminho existe, mas não é uma pasta: {folder}',
	'set.maxTokens': 'Tamanho máximo da resposta',
	'set.maxTokensDesc':
		'Em tokens, incluindo o raciocínio do modelo. Enviado à Anthropic, que exige um limite. Padrão: {default}.',
	'set.timeout': 'Tempo limite',
	'set.timeoutDesc': 'Quantos minutos esperar por uma resposta. Padrão: {default}.',

	// Destinations, import, panel (2.0)
	'cmd.sync':
		'Sincronizar nota com os destinos',
	'cmd.createSkill':
		'Criar nota de skill',
	'cmd.createInstructions':
		'Criar nota de instruções',
	'cmd.destinations':
		'Escolher destinos',
	'cmd.import':
		'Importar agentes e skills do disco',
	'cmd.check':
		'Verificar qualidade da nota',
	'cmd.exportFile':
		'Exportar prompt como arquivo',
	'cmd.exportSkill':
		'Exportar prompt como skill',
	'cmd.panel':
		'Abrir painel Studio',
	'ui.save':
		'Salvar',
	'ui.add':
		'Adicionar',
	'create.skillHint':
		'O que a skill faz e quando usá-la. É só isto que as ferramentas leem para decidir se a carregam.',
	'create.failed':
		'Prompt and Agent Studio: não foi possível criar a nota ({error}).',
	'guard.openSyncable':
		'Abra primeiro uma nota de agente, skill ou instruções.',
	'guard.openCheckable':
		'Abra primeiro uma nota de agente ou de skill.',
	'sync.notSyncable':
		'A sincronização só funciona em notas com type: agent ou type: skill, em um destino do mesmo tipo.',
	'sync.notConfigured':
		'A pasta de {target} não está definida. Informe-a em Configurações → Prompt and Agent Studio.',
	'sync.wrongPlatform':
		'A plataforma deste agente é "{platform}" e ele não tem um destino em arquivo. Escolha um com o comando "Escolher destinos".',
	'sync.noDestination':
		'Esta nota ainda não tem destino. Escolha um com o comando "Escolher destinos".',
	'sync.noSkillBody':
		'Esta nota está vazia. Escreva as instruções antes de sincronizar.',
	'sync.noDescription':
		'{target} exige uma descrição. Preencha a Property "{property}": sem ela, a ferramenta não sabe quando usar este item.',
	'sync.tooLong':
		'{target} aceita no máximo {max} caracteres de instruções, e esta nota tem mais.',
	'sync.checkFailed':
		'Não foi possível verificar a pasta de {target} ({error}).',
	'sync.folderMissing':
		'A pasta de {target} não existe: {folder}. Crie-a ou corrija o caminho nas configurações.',
	'sync.notDirectory':
		'O caminho de {target} não é uma pasta: {folder}.',
	'sync.oldKept':
		'O arquivo anterior continua em {path}. A ferramenta vai carregar os dois até você apagá-lo.',
	'sync.secretBody':
		'O texto contém algo parecido com uma chave de acesso ({sample}). Ela seria gravada em {path}, fora do cofre, e pode acabar em um repositório.',
	'instructions.heading':
		'Arquivos destas instruções',
	'instructions.explain':
		'A nota é gravada como um trecho marcado dentro de cada arquivo, por exemplo AGENTS.md ou CLAUDE.md. O resto do arquivo nunca é alterado. A lista vale só para este dispositivo.',
	'instructions.add':
		'Adicionar arquivo',
	'instructions.unlink':
		'Desvincular (o trecho continua no arquivo)',
	'instructions.noFiles':
		'Estas instruções ainda não têm arquivo. Adicione um com o comando "Escolher destinos".',
	'instructions.broken':
		'O trecho marcado em {path} está danificado ({problem}). Corrija ou apague à mão as linhas pas:instructions.',
	'instructions.markerInside':
		'Esta nota contém um marcador pas:instructions, que quebraria o trecho. Remova-o primeiro.',
	'instructions.notAbsolute':
		'Use o caminho completo do arquivo, desde a unidade ou a raiz: {path}',
	'instructions.notMarkdown':
		'Só arquivos .md ou .mdc podem ser usados: {path}',
	'instructions.noFolder':
		'A pasta deste arquivo não existe: {path}',
	'instructions.isFolder':
		'Isto é uma pasta, não um arquivo: {path}',
	'destinations.noFolder':
		'Pasta ainda não definida. Informe-a nas configurações do plugin.',
	'destinations.hint':
		'Desligar um destino não apaga o arquivo já gravado.',
	'destinations.saveFailed':
		'Prompt and Agent Studio: não foi possível salvar os destinos ({error}).',
	'import.explain':
		'Estes arquivos não estão ligados a nenhuma nota. Cada um que ficar ligado vira uma nota, e o arquivo continua onde está.',
	'import.nothing':
		'Nenhum agente ou skill novo foi encontrado nas pastas configuradas.',
	'import.risks':
		'Leia o arquivo antes de confiar nele. Este item:',
	'import.unmanaged':
		'Ficam só no arquivo: {keys}',
	'import.skipped':
		'Não foi possível ler:',
	'import.confirm':
		'Importar',
	'import.done':
		'Prompt and Agent Studio: notas criadas: {count}.',
	'import.failed':
		'Prompt and Agent Studio: não importados: {items}',
	'import.hasAnchors':
		'contém marcadores pas:, reservados à estrutura das notas de agente',
	'import.riskHooks':
		'executa comandos por hooks',
	'import.riskMcp':
		'inicia servidores MCP próprios',
	'import.riskCommands':
		'executa comandos ao ser carregado (!`…`)',
	'import.riskPermissions':
		'dispensa pedidos de permissão ({mode})',
	'import.riskBash':
		'pode usar o terminal sem perguntar',
	'export.empty':
		'esta nota não tem texto de prompt',
	'export.askVariables':
		'Antes de começar, pergunte o valor de cada um destes itens, se ainda não foi informado: {names}. No texto abaixo eles aparecem entre chaves duplas.',
	'export.done':
		'Prompt and Agent Studio: exportado para {path}',
	'export.failed':
		'Prompt and Agent Studio: a exportação falhou ({error}).',
	'export.confirm':
		'Exportar',
	'quality.heading':
		'Qualidade de {title}',
	'quality.clean':
		'Nenhum problema encontrado.',
	'quality.error':
		'Erro',
	'quality.warning':
		'Aviso',
	'quality.noDescription':
		'A Property "{property}" está vazia, então as ferramentas não sabem quando usar este item.',
	'quality.shortDescription':
		'A descrição é muito curta. Diga o que faz e quando usar.',
	'quality.longDescription':
		'A descrição tem {length} caracteres; o limite é {max}.',
	'quality.longCompatibility':
		'skill_compatibility passa de {max} caracteres.',
	'quality.longSkill':
		'A skill tem {lines} linhas. Acima de {max}, leve os detalhes para arquivos separados na pasta dela.',
	'quality.noName':
		'O título não gera um nome válido. Use letras de a a z ou números.',
	'quality.renamed':
		'A skill vai se chamar "{name}": nomes só aceitam letras minúsculas, números e hífens.',
	'quality.secret':
		'O texto contém algo parecido com uma chave de acesso ({sample}).',
	'quality.noDestination':
		'Nenhum destino escolhido ainda.',
	'quality.cursorTwice':
		'O Cursor já lê a pasta do Claude Code de um projeto, então este agente pode aparecer duas vezes nele.',
	'quality.wrongType':
		'{property} foi ignorada: o valor não é do tipo {type}.',
	'quality.unknownValue':
		'{property}: "{value}" não é um valor conhecido ({values}).',
	'diff.summary':
		'Linhas adicionadas: {added}; removidas: {removed}',
	'diff.gap':
		'… linhas sem mudança: {count}',
	'panel.filter':
		'Filtrar por nome…',
	'panel.refresh':
		'Atualizar',
	'panel.empty':
		'Nenhuma nota ainda. Crie uma, ou use o guia inicial para criar exemplos.',
	'panel.noMatch':
		'Nenhuma nota com esse nome.',
	'panel.prompt':
		'Prompts',
	'panel.agent':
		'Agentes',
	'panel.skill':
		'Skills',
	'panel.instructions':
		'Instruções',
	'panel.issues':
		'Pontos a revisar: {count}',
	'state.synced':
		'em dia',
	'state.missing':
		'ainda não gravado',
	'state.vault-changed':
		'mudou no cofre',
	'state.disk-changed':
		'mudou no disco',
	'state.blocked':
		'requer atenção',
	'set.foldersHeading':
		'Pastas de destino',
	'set.foldersDesc':
		'Uma pasta por ferramenta, onde ela já lê os próprios arquivos. Deixe vazias as que não usa. Valem só para este dispositivo. O plugin nunca cria essas pastas.',
	'set.folderDesc':
		'Exemplo: {example}',
	'set.folderNone':
		'Nenhuma pasta definida.',

	'action.failed':
		'Prompt and Agent Studio: {error}',
	'cmd.saveVersion':
		'Salvar versão',
	'cmd.versions':
		'Ver versões',
	'cmd.createEval':
		'Criar teste para esta nota',
	'cmd.runEval':
		'Rodar teste',
	'guard.openVersioned':
		'Abra primeiro uma nota de prompt, agente, skill ou instruções.',
	'model.empty':
		'Digite ou escolha o ID de um modelo primeiro.',
	'run.noUrl':
		'Prompt and Agent Studio: falta o endereço deste provedor. Informe-o em Configurações > Prompt and Agent Studio.',
	'vars.lastValue':
		'Valor usado da última vez',
	'vars.fromNote':
		'Da nota "{note}"',
	'vars.noSelection':
		'Nenhum texto selecionado em "{note}"',
	'vars.emptyNote':
		'A nota "{note}" está vazia',
	'vars.noNote':
		'Nenhuma outra nota foi aberta ainda',
	'version.reason':
		'O que mudou (opcional)',
	'version.reasonHint':
		'Ajuda a reconhecer esta versão depois.',
	'version.saved':
		'Versão v{number} salva.',
	'version.unchanged':
		'Nada mudou desde a v{number}, então nenhuma versão foi salva.',
	'version.failed':
		'Prompt and Agent Studio: não foi possível concluir a operação com a versão ({error}).',
	'version.wrongType':
		'Só notas de prompt, agente, skill e instruções têm versões e testes.',
	'version.empty':
		'Esta nota ainda não tem texto.',
	'version.none':
		'Esta nota não tem versões salvas. Use "Salvar versão" para criar a primeira.',
	'version.heading':
		'Versões de {title}',
	'version.from':
		'Comparar',
	'version.to':
		'Com',
	'version.current':
		'atual',
	'version.currentNote':
		'A nota como está agora',
	'version.same':
		'Não há diferença entre as duas.',
	'version.open':
		'Abrir versão',
	'version.restore':
		'Restaurar esta versão',
	'version.restoreHint':
		'Os dois botões usam a versão escolhida em "Comparar". Antes de restaurar, a nota atual é salva como versão.',
	'version.pickOne':
		'Escolha uma versão salva em "Comparar".',
	'version.beforeRestore':
		'Antes de restaurar a v{number}',
	'version.restored':
		'v{number} restaurada. O texto anterior está na v{saved}.',
	'eval.case':
		'Caso',
	'eval.input':
		'Entrada',
	'eval.variables':
		'Variáveis',
	'eval.criteria':
		'Critérios',
	'eval.contains':
		'contém',
	'eval.notContains':
		'não contém',
	'eval.judge':
		'juiz',
	'eval.templateIntro':
		'Cada caso é enviado ao modelo, e a resposta é conferida pelos critérios. Copie o caso inteiro para criar outro. Critérios possíveis: `contém: texto`, `não contém: texto`, `regex: /padrão/i`, `json` (a resposta precisa ser um JSON válido) e `juiz: pergunta` (uma IA decide, com uma chamada a mais).',
	'eval.inCase':
		'Caso {name}: {problem}',
	'eval.noCases':
		'Nenhum caso encontrado. Cada caso começa com um título "## Caso".',
	'eval.unknownRule':
		'critério desconhecido "{rule}"',
	'eval.emptyRule':
		'o critério "{rule}" está vazio',
	'eval.badRegex':
		'expressão regular inválida: {value}',
	'eval.needsInput':
		'a seção "### Entrada" está vazia',
	'eval.inputUnused':
		'um prompt recebe variáveis, não uma entrada. Passe o texto para "### Variáveis"',
	'eval.missingVariables':
		'falta o valor de {names} ({version})',
	'eval.notEval':
		'esta não é uma nota de teste',
	'eval.noTarget':
		'a nota testada não foi encontrada ({path}). Confira a propriedade eval_alvo',
	'eval.heading':
		'Testar {title}',
	'eval.versions':
		'Versões',
	'eval.models':
		'Modelos',
	'eval.addModel':
		'Adicionar modelo',
	'eval.removeModel':
		'Remover modelo',
	'eval.repetitions':
		'Repetições',
	'eval.repetitionsDesc':
		'As respostas variam, e repetir cada caso dá um resultado mais confiável.',
	'eval.judgeModel':
		'Modelo do juiz',
	'eval.choose':
		'Escolher',
	'eval.none':
		'Nenhum escolhido',
	'eval.pickVersion':
		'Escolha pelo menos uma versão.',
	'eval.pickModel':
		'Adicione pelo menos um modelo.',
	'eval.pickJudge':
		'Escolha o modelo do juiz.',
	'eval.calls':
		'Isto fará {total} chamadas aos modelos. Cada uma pode ser cobrada pelo provedor.',
	'eval.callsWithJudge':
		'Isto fará até {total} chamadas: {answers} para as respostas e {judge} para o juiz. Cada uma pode ser cobrada pelo provedor.',
	'eval.start':
		'Rodar',
	'eval.stop':
		'Parar',
	'eval.progress':
		'{done} de {total} respostas prontas',
	'eval.background':
		'Você pode fechar esta janela. O teste continua, e os resultados são salvos no cofre.',
	'eval.finished':
		'Teste de {title} concluído. Os resultados estão em "{folder}".',
	'eval.failed':
		'Prompt and Agent Studio: o teste falhou: {error}',
	'eval.results':
		'Resultados de {title}',
	'eval.nothingRan':
		'O teste foi parado antes de chegar alguma resposta.',
	'eval.col.version':
		'Versão',
	'eval.col.model':
		'Modelo',
	'eval.col.passRate':
		'Aprovação',
	'eval.col.cost':
		'Custo',
	'eval.col.seconds':
		'Tempo por resposta',
	'eval.col.failures':
		'Falhas',
	'eval.undecided':
		'{count} sem decisão',
	'eval.openRun':
		'Abrir',
	'eval.noCost':
		'Custo "—" significa que falta o preço do modelo nas configurações, ou que o provedor não informou os tokens.',
	'eval.judgeUnclear':
		'o juiz não deu uma resposta clara',
	'eval.judgeNote':
		'Juiz: {model}, {calls} chamadas, custo {cost} (não incluído no custo desta execução)',
	'eval.unknownCost':
		'desconhecido',
	'eval.resultNotSaved':
		'Prompt and Agent Studio: não foi possível salvar um resultado do teste no cofre ({error}).',
	'eval.recordFailed':
		'Prompt and Agent Studio: a resposta está na nota, mas não foi possível registrar a execução ({error}).',
	'set.recordRuns':
		'Registrar cada execução',
	'set.recordRunsDesc':
		'Salva uma nota em "{folder}" a cada "Rodar prompt", com versão, modelo, tokens, tempo e custo. Os testes são sempre registrados.',
	'set.prices':
		'Preços dos modelos',
	'set.pricesDesc':
		'Opcional, usado para calcular o custo. Um modelo por linha, em US$ por milhão de tokens: modelo: entrada / saída. Copie os valores da página de preços do provedor.',
	'set.pricesInvalid':
		'Estas linhas de preço não foram entendidas e serão ignoradas:\n{lines}',
	'panel.eval':
		'Testes',
	'sync.taken':
		'{path} já é gravado pela nota {note}. Renomeie uma das duas notas.',
	'import.changed':
		'o arquivo mudou depois que a lista foi aberta. Abra a importação de novo',
	'changelog.taken':
		'Prompt and Agent Studio: {target} já guarda o histórico de {note}, então esta mudança não foi registrada. Renomeie uma das duas notas.',
	'run.needsHttps':
		'Prompt and Agent Studio: para usar uma chave, o endereço do servidor precisa começar com https://, a menos que ele esteja neste computador. Mude o endereço ou remova a chave em Configurações > Prompt and Agent Studio.',
	'eval.judgeReceives':
		'Ele recebe o prompt e a resposta de cada caso.',
	'eval.regexTooSlow':
		'a expressão demorou demais ou não pôde ser executada',
	'eval.stopped':
		'não verificado: o teste foi parado',
	'version.changedMeanwhile':
		'a nota mudou enquanto a versão atual era salva, então nada foi restaurado. Tente de novo',
	'model.filter':
		'Filtrar modelos',
	'run.noProfile':
		'Prompt and Agent Studio: este provedor não está mais nas configurações. Escolha outro modelo com "Trocar modelo".',
	'run.needsApproval':
		'Prompt and Agent Studio: o endereço deste provedor não foi aprovado neste dispositivo. Confira em Configurações > Prompt and Agent Studio.',
	'set.language':
		'Idioma',
	'set.languageDesc':
		'Idioma dos menus e das mensagens. Suas notas não mudam.',
	'set.languageAuto':
		'O mesmo do Obsidian',
	'set.root':
		'Pasta',
	'set.rootDesc':
		'Onde o plugin cria seus prompts, agentes, testes e resultados. Ao mudar, ele oferece mover o que já existe.',
	'folder.invalid':
		'Este nome de pasta não pode ser usado. Evite os caracteres \\ : * ? " < > | # ^ [ ] e nomes que começam com ponto.',
	'folder.inside':
		'A pasta nova fica dentro da atual, então as notas não podem ser movidas para lá.',
	'folder.taken':
		'As notas não podem ser movidas porque "{folder}" já existe.',
	'folder.heading':
		'Mudar a pasta?',
	'folder.body':
		'Daqui em diante, as notas novas vão para "{to}". Você também pode mover tudo o que está em "{from}", inclusive arquivos seus. Os links são atualizados conforme a configuração do Obsidian.',
	'folder.keep':
		'Usar só para notas novas',
	'folder.move':
		'Mover tudo',
	'folder.moved':
		'Prompt and Agent Studio: agora está tudo em "{folder}".',
	'folder.busy':
		'Nada foi alterado. O sistema não deixou renomear a pasta, em geral porque outro programa a está usando. Feche as janelas de arquivos e os editores abertos nela, reinicie o Obsidian e tente de novo.',
	'folder.failed':
		'Prompt and Agent Studio: não foi possível mudar a pasta ({error}).',
	'set.providers':
		'Provedores de IA',
	'set.providersDesc':
		'Escolha no Chaveiro do Obsidian uma chave para cada provedor que você usa, ou crie uma ali mesmo. O Chaveiro fica neste dispositivo e não é sincronizado com o cofre.',
	'provider.add':
		'Adicionar provedor',
	'provider.edit':
		'Editar provedor',
	'provider.remove':
		'Remover provedor',
	'provider.removeBody':
		'As notas que usam {provider} vão pedir outro modelo na próxima vez que rodarem. A chave continua no Chaveiro.',
	'provider.service':
		'Serviço',
	'provider.serviceDesc':
		'Preenche o nome e o endereço.',
	'provider.other':
		'Outro servidor',
	'provider.name':
		'Nome',
	'provider.address':
		'Endereço',
	'provider.addressDesc':
		'Qualquer servidor compatível com o formato Chat Completions da OpenAI. Seus prompts, e a chave que você escolher, são enviados a ele.',
	'provider.nameMissing':
		'Dê um nome ao provedor.',
	'provider.addressInvalid':
		'Use um endereço completo, que comece com http:// ou https://, sem usuário nem senha.',
	'provider.notApproved':
		'{address} foi adicionado ou alterado em outro dispositivo. Nada é enviado a ele até você aprovar aqui.',
	'provider.approve':
		'Aprovar endereço',
	'provider.test':
		'Testar conexão',
	'provider.testing':
		'Testando…',
	'provider.connected':
		'Conectado. Modelos disponíveis: {count}.',
	'provider.failed':
		'Não foi possível conectar ({error}).',
	'provider.chooseKey':
		'Escolha uma chave primeiro.',
	'provider.keyReset':
		'Prompt and Agent Studio: o servidor mudou, então a chave dele foi desmarcada. Se o novo servidor pedir uma chave, escolha-a agora.',
	'set.costsHeading':
		'Privacidade e gastos',
	'set.testsHeading':
		'Testes e histórico',
	'set.advanced':
		'Avançado',
	'set.noteLanguage':
		'Nomes usados em notas novas',
	'set.noteLanguageDesc':
		'Idioma das Properties, dos títulos e das pastas que o plugin cria. Notas nos dois idiomas funcionam juntas, e as que já existem não são renomeadas.',
	'privacy.sendAnyway':
		'Enviar assim mesmo',
	'privacy.useCodes':
		'Trocar por códigos e enviar',
	'privacy.foundHeading':
		'Dados sensíveis encontrados',
	'privacy.foundBody':
		'Este texto vai para {providers} e parece conter os dados abaixo. Com códigos, o modelo recebe algo como [EMAIL_1], e os valores reais voltam na resposta.',
	'privacy.kind.SECRET':
		'Chave de acesso',
	'privacy.kind.PASSWORD':
		'Senha',
	'privacy.kind.EMAIL':
		'E-mail',
	'privacy.kind.CPF':
		'CPF',
	'privacy.kind.CNPJ':
		'CNPJ',
	'privacy.blocked':
		'Não enviado: o texto vem de uma nota privada, e {provider} não está neste computador. Escolha um modelo local ou mude o que é privado nas configurações.',
	'limit.daily':
		'O limite diário de {limit} foi atingido. Nada mais é enviado hoje, a não ser que você o mude nas configurações.',
	'limit.monthly':
		'O limite mensal de {limit} foi atingido. Nada mais é enviado neste mês, a não ser que você o mude nas configurações.',
	'limit.noPriceHeading':
		'Preço desconhecido',
	'limit.noPriceBody':
		'Não há preço para {models}, então o seu limite de gastos não pode ser garantido. Você pode atualizar os preços nas configurações.',
	'eval.estimate':
		'Custo estimado: {cost}, supondo respostas de cerca de {tokens} tokens.',
	'eval.estimateUnknown':
		'Custo estimado: desconhecido, porque falta um preço. Você pode atualizar os preços nas configurações.',
	'eval.overLimit':
		'O teste pode não terminar. {limit} Ele para quando um limite é atingido e guarda as respostas que já recebeu.',
	'set.sensitive':
		'Dados sensíveis',
	'set.sensitiveDesc':
		'Procura chaves de acesso, senhas, e-mails, CPF e CNPJ antes de enviar. Ajuda, mas não encontra tudo.',
	'set.sensitive.ask':
		'Perguntar sempre',
	'set.sensitive.codes':
		'Trocar sempre por códigos',
	'set.sensitive.off':
		'Não verificar',
	'set.privateFolders':
		'Pastas privadas',
	'set.privateFoldersDesc':
		'Uma por linha. As notas delas só são enviadas a modelos neste mesmo computador. Qualquer nota com a propriedade "private: true" também é privada.',
	'set.privateTags':
		'Tags privadas',
	'set.privateTagsDesc':
		'Separadas por vírgula. Notas com uma destas tags também são privadas.',
	'set.dailyLimit':
		'Limite diário (US$)',
	'set.monthlyLimit':
		'Limite mensal (US$)',
	'set.dailyLimitDesc':
		'Vazio: sem limite. Gasto hoje: {spent}.',
	'set.monthlyLimitDesc':
		'Vazio: sem limite. Gasto neste mês: {spent}. É uma estimativa deste cofre neste dispositivo; a última chamada pode passar um pouco do limite.',
	'set.limitInvalid':
		'Use um número maior que zero, como 2,50.',
	'set.priceList':
		'Lista pública de preços',
	'set.priceListNone':
		'Ainda não baixada. Vem do projeto LiteLLM no GitHub, só quando você clica. Preços digitados abaixo têm prioridade.',
	'set.priceListDate':
		'{count} preços, atualizados em {date}. Do projeto LiteLLM no GitHub. Preços digitados abaixo têm prioridade.',
	'set.priceUpdate':
		'Atualizar preços',
	'set.priceUpdated':
		'Preços atualizados: {count} modelos.',
	'set.priceFailed':
		'Prompt and Agent Studio: não foi possível atualizar os preços ({error}).',
	'set.metricsOnly':
		'Registrar só números',
	'set.metricsOnlyDesc':
		'As notas de execução e de teste guardam modelo, tokens, tempo, custo e resultados, sem os prompts, as respostas, as variáveis nem os critérios.',

	// Sync preview, undo, inspection (2.1.5)
	'cmd.syncAll':
		'Sincronizar tudo',
	'cmd.undoSync':
		'Desfazer sincronização',
	'sync.doneMany':
		'{count} arquivos atualizados. Para voltar atrás, use "Desfazer sincronização".',
	'sync.upToDate':
		'nada a fazer, tudo já está em dia.',
	'sync.nothing':
		'nenhuma nota tem destino ainda. Escolha um com o comando "Escolher destinos".',
	'sync.emptyDescription':
		'A Property "{property}" está vazia, então a ferramenta não sabe quando usar este item.',
	'preview.heading':
		'Confira antes de sincronizar',
	'preview.explain':
		'Só o que estiver ligado será gravado. O conteúdo anterior fica guardado, e você pode voltar com "Desfazer sincronização".',
	'preview.again':
		'Estes mudaram enquanto a lista estava aberta e não foram gravados. Confira de novo.',
	'preview.disk-changed':
		'Mudaram fora do plugin',
	'preview.disk-changedDesc':
		'Gravar substitui o que está no arquivo agora.',
	'preview.remove':
		'Arquivos antigos de notas renomeadas',
	'preview.removeDesc':
		'Ligado, o arquivo antigo é apagado depois que o novo é gravado. Se ficar, a ferramenta carrega os dois.',
	'preview.missing':
		'Arquivos novos',
	'preview.missingDesc':
		'Ainda não existem e serão criados.',
	'preview.vault-changed':
		'Atualizações',
	'preview.vault-changedDesc':
		'Só a nota mudou desde a última sincronização.',
	'preview.blocked':
		'Ainda não é possível',
	'preview.blockedDesc':
		'Corrija o motivo indicado e sincronize de novo.',
	'preview.showChange':
		'Ver mudanças',
	'preview.apply':
		'Gravar ({count})',
	'undo.explain':
		'Arquivos que o plugin mudou, do mais recente ao mais antigo. As últimas {count} mudanças de cada arquivo ficam guardadas só neste dispositivo.',
	'undo.empty':
		'Nenhum arquivo foi mudado neste dispositivo ainda.',
	'undo.unavailable':
		'Não foi possível ler as cópias guardadas ({error}).',
	'undo.created':
		'criado',
	'undo.changed':
		'atualizado',
	'undo.removed':
		'apagado',
	'undo.button':
		'Desfazer',
	'undo.clear':
		'Apagar cópias',
	'undo.clearDesc':
		'Apaga as cópias guardadas neste dispositivo. Os arquivos ficam como estão.',
	'undo.nothing':
		'{path} já está como era antes.',
	'undo.edited':
		'{path} foi criado pelo plugin, mas mudou depois, então não foi apagado. Apague-o você mesmo se não precisar mais dele.',
	'undo.moved':
		'{path} mudou enquanto a pergunta estava aberta, então nada foi feito. Tente de novo.',
	'undo.done':
		'Desfeito: {path}',
	'undo.restoreHeading':
		'Trazer de volta o conteúdo anterior?',
	'undo.restoreBody':
		'{path} volta ao conteúdo de antes desta sincronização. A nota não muda.',
	'undo.restore':
		'Trazer de volta',
	'undo.deleteHeading':
		'Apagar o arquivo criado?',
	'undo.deleteBody':
		'{path} não existia antes desta sincronização. A nota não muda.',
	'undo.delete':
		'Apagar arquivo',
	'undo.changedSince':
		'O arquivo mudou depois desta sincronização. Essas mudanças posteriores também seriam substituídas.',
	'import.notGuaranteed':
		'Os avisos ajudam a decidir, mas não garantem que um arquivo seja seguro. Leia o que vier de outras pessoas.',
	'import.show':
		'Ler o arquivo',
	'import.hosts':
		'Aponta para: {hosts}',
	'import.riskPrograms':
		'tem programas na pasta ({files})',
	'import.riskUnread':
		'tem arquivos que não puderam ser verificados ({files})',
	'import.riskTooMany':
		'tem arquivos demais para verificar todos',
	'import.riskInvisible':
		'tem caracteres invisíveis, que podem esconder instruções ({characters})',
	'import.andMore':
		'e mais {count}',
	'set.useFolder':
		'Usar a pasta encontrada',

	// Comparison, test state, help from AI, selection, linked notes (2.1.6)
	'cmd.runOnSelection':
		'Rodar prompt na seleção',
	'cmd.suggestCases':
		'Sugerir casos de teste com IA',
	'cmd.compareRuns':
		'Comparar resultados de testes',
	'cmd.improve':
		'Melhorar com IA',
	'ui.back':
		'Voltar',
	'vars.linked':
		'Texto da nota ligada. O que você mudar aqui vale só para esta execução.',
	'vars.linkMissing':
		'a nota ligada {name} não foi encontrada',
	'vars.linkWhole':
		'{name} aponta para uma parte da nota. Use o link da nota inteira',
	'selection.pick':
		'Escolha um prompt para rodar no texto selecionado',
	'selection.none':
		'Selecione um texto em uma nota primeiro.',
	'selection.replace':
		'Substituir seleção',
	'selection.confirm':
		'Substituir',
	'selection.below':
		'Inserir abaixo',
	'selection.copied':
		'Resposta copiada.',
	'selection.changed':
		'Prompt and Agent Studio: o texto selecionado mudou ou a nota não está mais aberta, então nada foi gravado. Você ainda pode copiar a resposta.',
	'compare.heading':
		'Respostas lado a lado',
	'compare.criterion':
		'Critério {number}',
	'compare.passed':
		'{passed} de {total}',
	'compare.answer':
		'Resposta {number}',
	'compare.choose':
		'Escolher resultados para comparar ({count})',
	'compare.none':
		'ainda não há resultados de teste para esta nota',
	'test.passed':
		'Teste: aprovado',
	'test.failed':
		'Teste: falhou',
	'test.untested':
		'Teste: não feito com este texto',
	'test.explain':
		'Resultado dos testes com o texto como está agora',
	'test.failedSync':
		'Este texto falhou no último teste.',
	'test.untestedSync':
		'Este texto ainda não passou por um teste completo desde a última mudança.',
	'assistant.waiting':
		'Prompt and Agent Studio: aguardando {model}...',
	'cases.heading':
		'Casos sugeridos',
	'cases.explain':
		'Leia e ajuste o que precisar. Salvar não roda nada.',
	'improve.goal':
		'O que melhorar (opcional)',
	'improve.goalHint':
		'Por exemplo: respostas mais curtas. O texto desta nota é enviado ao modelo dela. Você vê as mudanças antes de qualquer troca.',
	'improve.heading':
		'Mudanças sugeridas para {title}',
	'improve.explain':
		'Se você aceitar, o texto atual é salvo antes como versão.',
	'improve.apply':
		'Aceitar',
	'improve.lost':
		'Variáveis ou links que sumiram: {names}',
	'improve.added':
		'Variáveis ou links novos: {names}',
	'improve.incomplete':
		'o modelo não devolveu um texto completo, então não há o que comparar. Tente de novo ou use outro modelo',
	'improve.same':
		'O modelo não sugeriu mudanças.',
	'improve.reason':
		'Antes de melhorar com IA',
	'improve.done':
		'Texto trocado. O anterior está na v{number}.',
	'improve.changed':
		'a nota mudou depois que o texto foi enviado, então nada foi trocado. Tente de novo',
	'improve.marks':
		'o texto sugerido tem uma das marcas usadas pelo plugin, então não foi usado',

	// Setup guide and panel (2.2.0)
	'cmd.setup': 'Abrir guia inicial',
	'guard.openTestable': 'Abra primeiro uma nota de prompt, agente, skill, instruções ou teste.',
	'set.setup': 'Guia inicial',
	'set.setupDesc': 'Idioma, pasta, provedor de IA, ferramentas e exemplos, passo a passo.',
	'set.setupOpen': 'Abrir',
	'setup.step': 'Passo {number} de {total}',
	'setup.next': 'Continuar',
	'setup.finish': 'Concluir',
	'setup.leave': 'Configurar depois',
	'setup.closed': 'Prompt and Agent Studio: você pode reabrir o guia inicial pelas configurações ou pela paleta de comandos.',
	'setup.language': 'Boas-vindas ao Prompt and Agent Studio',
	'setup.languageText': 'Escreva seus prompts, agentes e skills como notas, teste em diferentes modelos de IA e use nas suas ferramentas. Primeiro, escolha o idioma.',
	'setup.folder': 'Onde guardar suas notas?',
	'setup.folderText': 'Tudo o que o plugin cria no cofre fica nesta pasta. Você pode mudar depois.',
	'setup.provider': 'Conecte uma IA',
	'setup.providerText': 'Necessário só para rodar prompts e testes. O provedor pode cobrar por cada uso.',
	'setup.later': 'Agora não',
	'setup.address': 'Seus prompts são enviados para {address}.',
	'setup.local': 'O {provider} roda neste computador e não precisa de chave. Abra-o antes de testar.',
	'setup.key': 'Chave de API',
	'setup.keyDesc': 'Crie a chave no site de {provider}. Ela fica no Chaveiro do Obsidian, neste dispositivo.',
	'setup.tools': 'Ferramentas neste computador',
	'setup.toolsText': 'O plugin pode gravar seus agentes e skills nestas pastas. Nada é gravado até você sincronizar e confirmar.',
	'setup.noTools': 'Nenhuma pasta conhecida foi encontrada. Você pode adicionar pastas depois, nas configurações.',
	'setup.examples': 'Comece com exemplos',
	'setup.examplesText': 'Notas prontas para experimentar, mudar ou apagar.',
	'setup.examplesToggle': 'Criar os exemplos',
	'setup.examplesDesc': 'Cada um vem com um teste. Notas que já existem não são alteradas.',
	'test.none': 'Esta nota ainda não tem teste',
	'test.noneBody': 'Um teste roda "{note}" com casos de exemplo e confere cada resposta.',
	'test.write': 'Escrever eu mesmo',
	'test.which': 'Qual teste?',
	'test.whichBody': '"{note}" tem mais de um.',
	'panel.create': 'Criar',
	'panel.run': 'Rodar',
	'panel.runHint': 'Rodar o prompt aberto ou buscar um',
	'panel.test': 'Testar',
	'panel.testHint': 'Testar a nota aberta',
	'panel.sync': 'Sincronizar',
	'panel.all': 'Tudo',
	'panel.attention': 'Para revisar',
	'panel.recent': 'Recentes',
	'panel.more': 'Mostrar mais {count}',
	'panel.first': 'Criar o primeiro prompt',
	'gov.heading': 'Governança de IA',
	'gov.sectionDesc': 'Módulo pago, com licença própria. Todo o resto do plugin continua gratuito.',
	'gov.simulated': 'Versão de teste: a licença é simulada e nada é enviado. Chaves: {keys}.',
	'gov.license': 'Licença',
	'gov.licensePlaceholder': 'Cole a sua chave',
	'gov.activate': 'Ativar',
	'gov.buy': 'Comprar',
	'gov.renew': 'Renovar',
	'gov.check': 'Conferir agora',
	'gov.remove': 'Remover deste dispositivo',
	'gov.activated': 'Licença ativada.',
	'gov.checked': 'Licença conferida.',
	'gov.removed': 'Licença removida deste dispositivo.',
	'gov.removedOffline': 'A chave foi removida deste dispositivo, mas a loja não confirmou. Este dispositivo ainda pode contar na sua licença.',
	'gov.status.none': 'Nenhuma licença neste dispositivo.',
	'gov.status.active': 'Ativa até {date}.',
	'gov.status.trial': 'Teste até {date}.',
	'gov.status.forever': 'Ativa, sem vencimento.',
	'gov.status.expired': 'A licença venceu. Suas notas continuam legíveis.',
	'gov.status.cancelled': 'A loja não aceita mais esta licença. Suas notas continuam legíveis.',
	'gov.status.unverified': 'A licença está há mais de 14 dias sem conferência. Conecte-se à internet e confira de novo.',
	'gov.problem.empty': 'Cole a chave primeiro.',
	'gov.problem.invalid': 'A loja não reconhece esta chave.',
	'gov.problem.expired': 'Esta licença venceu.',
	'gov.problem.cancelled': 'Esta licença foi cancelada.',
	'gov.problem.too-many-devices': 'Esta licença já está em uso em todos os dispositivos permitidos. Remova-a de um deles.',
	'gov.problem.unreachable': 'Não foi possível falar com a loja. Tente mais tarde.',
	'gov.problem.keychain': 'O Obsidian não conseguiu guardar a chave no Chaveiro.',
	'gov.configure': 'Configurar governança',
	'gov.configureLocked': 'Exige uma licença de governança ativa.',
	'gov.configureOn': 'A governança está ligada.',
	'gov.configureOff': 'A governança está desligada.',
	'gov.explain': 'Quem responde por cada prompt, agente, skill e instrução, e quais estão aprovados. Nenhuma nota muda até você preencher a ficha dela.',
	'gov.enabled': 'Ligar a governança',
	'gov.enabledDesc': 'Desligada, o plugin funciona exatamente como a versão gratuita.',
	'gov.approver': 'Seu nome',
	'gov.approverDesc': 'Vai nas aprovações feitas neste dispositivo. É declarado por você: o plugin não tem login para comprová-lo.',
	'gov.approverMissing': 'Informe o seu nome para ligar a governança.',
	'gov.savedOn': 'Salvo. A governança está ligada.',
	'gov.savedOff': 'Salvo. A governança está desligada.',
	'gov.saveFailed': 'Não foi possível salvar. Tente de novo.',
	'panel.record': 'Ficha incompleta',
	'cmd.record': 'Ficha de governança',
	'cmd.inventory': 'Abrir inventário de IA',
	'gate.retired': '"{note}" está aposentada e não é executada. Para voltar a usar, mude a situação na ficha de governança.',
	'gate.retiredWarning': 'A licença de governança não está ativa: "{note}" está aposentada e foi executada mesmo assim.',
	'sync.retiredWarning': 'Esta nota está aposentada. A licença de governança não está ativa, então ela ainda pode ser gravada.',
	'sync.retired': '"{note}" está aposentada. Não há arquivos para remover.',
	'sync.retiredEdited': 'A nota está aposentada, mas este arquivo foi alterado fora do plugin. Remova-o você mesmo se não precisar mais dele: {path}',
	'sync.removed': 'Removido: {path}',
	'sync.removedMany': '{count} arquivos alterados por notas aposentadas.',
	'preview.retired': 'Arquivos de notas aposentadas',
	'preview.retiredDesc': 'Ligado, o arquivo é apagado. Em um arquivo de instruções compartilhado, só o trecho da nota sai.',
	'rec.heading': 'Ficha de governança: {note}',
	'rec.wrongType': 'Abra uma nota de prompt, agente, skill ou instruções.',
	'rec.saved': 'Ficha salva: {note}',
	'rec.owner': 'Responsável',
	'rec.ownerDesc': 'Quem responde por este item.',
	'rec.purpose': 'Finalidade',
	'rec.purposeDesc': 'Para que é usado.',
	'rec.data': 'Tipos de dado',
	'rec.dataDesc': 'O que ele recebe ou trata. Pode marcar mais de um.',
	'rec.data.public': 'Público',
	'rec.data.publicDesc': 'Qualquer pessoa pode ver.',
	'rec.data.internal': 'Interno',
	'rec.data.internalDesc': 'De uso dentro da organização.',
	'rec.data.confidential': 'Confidencial',
	'rec.data.confidentialDesc': 'Contratos, estratégia, segredos.',
	'rec.data.personal': 'Pessoal',
	'rec.data.personalDesc': 'Identifica alguém: nome, documento, contato, saúde.',
	'rec.risk': 'Risco',
	'rec.riskDesc': 'Ligue o que for verdade para este item.',
	'rec.trait.commands': 'Executa comandos ou programas',
	'rec.trait.commandsDesc': 'Terminal, scripts, automações. Risco alto.',
	'rec.trait.people': 'Influencia decisões sobre pessoas',
	'rec.trait.peopleDesc': 'Contratação, crédito, saúde, punição. Risco alto.',
	'rec.trait.files': 'Grava arquivos',
	'rec.trait.filesDesc': 'Cria ou altera arquivos. Risco médio.',
	'rec.trait.published': 'O resultado é publicado ou enviado a outras pessoas',
	'rec.trait.publishedDesc': 'Sem muita revisão no caminho. Risco médio.',
	'rec.detected': 'Ligado porque a configuração deste item permite, ou não limita as ferramentas dele.',
	'rec.result': '{risk}. Por quê: {why}.',
	'rec.resultPending': 'Marque os tipos de dado para ver o risco.',
	'rec.noReasons': 'nenhum dos pontos acima se aplica',
	'rec.risk.low': 'Risco baixo',
	'rec.risk.medium': 'Risco médio',
	'rec.risk.high': 'Risco alto',
	'rec.riskUnknown': 'Risco não definido',
	'rec.chosen': 'Risco a registrar',
	'rec.chosenNone': 'O calculado',
	'rec.reason': 'Motivo da mudança',
	'rec.reasonDesc': 'Por que o risco calculado não se aplica.',
	'rec.reasonMissing': 'Escreva o motivo para registrar um risco diferente.',
	'rec.status': 'Situação',
	'rec.statusDesc': 'Um item aposentado não é executado nem sincronizado, e o plugin oferece remover os arquivos dele. Ainda pode ser testado.',
	'rec.status.draft': 'Rascunho',
	'rec.status.review': 'Em revisão',
	'rec.status.approved': 'Aprovado',
	'rec.status.retired': 'Aposentado',
	'panel.expiring': 'Vencidos ou a vencer',
	'cmd.approve': 'Aprovar item',
	'cmd.checkHistory': 'Conferir histórico de decisões',
	'rec.standing.draft': 'Rascunho',
	'rec.standing.review': 'Em revisão',
	'rec.standing.approved': 'Aprovado até {date}',
	'rec.standing.changed': 'Alterado após a aprovação',
	'rec.standing.expired': 'Aprovação vencida em {date}',
	'rec.standing.retired': 'Aposentado',
	'gov.validity': 'Dias de validade da aprovação',
	'gov.validityDesc': 'Vale para as próximas aprovações. As já dadas mantêm a data.',
	'gov.validityWrong': 'Cada prazo precisa ser um número inteiro de dias, de 1 a {max}.',
	'approve.heading': 'Aprovar: {note}',
	'approve.content': 'O que está sendo aprovado',
	'approve.changes': 'Mudanças desde a última aprovação',
	'approve.sameText': 'O texto e as configurações são os mesmos da última aprovação.',
	'approve.linked': 'Notas ligadas, que também entram na aprovação: {notes}',
	'approve.until': 'Vale até {date}, enquanto texto, configurações, finalidade, dados e risco não mudarem',
	'approve.noTest': 'Teste: esta nota não tem',
	'approve.needsTest': 'Um item de risco alto exige teste aprovado com o texto atual. Sem isso, só pode ser aprovado como exceção.',
	'approve.noTestWarning': 'Não há teste aprovado com o texto atual.',
	'approve.by': 'Aprovado por',
	'approve.reason': 'Motivo',
	'approve.reasonDesc': 'Por que pode ser usado.',
	'approve.exceptionDesc': 'Por que pode ser usado sem teste aprovado. Fica no histórico como exceção.',
	'approve.confirm': 'Aprovar',
	'approve.asException': 'Aprovar como exceção',
	'approve.missing': 'Informe o nome e o motivo.',
	'approve.retired': 'Esta nota está aposentada. Mude a situação na ficha de governança antes de aprovar.',
	'approve.incomplete': 'Preencha a ficha de governança primeiro.',
	'approve.pickModel': 'Escolha antes o modelo deste prompt: ele faz parte da aprovação.',
	'approve.changedMeanwhile': 'Não aprovado: a nota ou a ficha mudou enquanto a tela estava aberta. Abra de novo para ver como está agora.',
	'approve.versionReason': 'Aprovado',
	'approve.done': '"{note}" aprovado até {date}.',
	'decision.approval': '"{note}" foi aprovado na versão {version}. {risk}. {test}. Vale até {date}.',
	'decision.exception': '"{note}" foi aprovado como exceção na versão {version}. {risk}. {test}. Vale até {date}.',
	'decision.risk': 'O risco de "{note}" mudou de "{from}" para "{to}".',
	'decision.status': 'A situação de "{note}" mudou de "{from}" para "{to}".',
	'decision.rules': 'As regras de governança mudaram:',
	'decision.validity': '{risk}: aprovação válida por {days} dias.',
	'history.clean': 'Nenhum problema. Decisões conferidas: {count}.',
	'history.empty': 'Nenhuma decisão registrada ainda.',
	'history.altered': 'Alteradas depois de escritas. Uma aprovação em uma delas não vale:',
	'history.missing': 'Falta uma decisão anterior a estas:',
	'history.limits': 'Isto encontra alterações comuns, mas não as impede. Pode não perceber quando as últimas decisões são apagadas ou quando tudo é reescrito.',
	'gate.noRisk': '"{note}" ainda não tem risco definido. Preencha a ficha de governança.',
	'gate.notApproved': '"{note}" não tem aprovação válida ({risk} · {standing}).',
	'gate.approveFirst': 'Use "Aprovar item" antes de executar ou sincronizar. Testar continua permitido.',
	'gate.lockEnded': 'Não foi bloqueado porque a licença de governança não está ativa.',
	'data.blocked': 'As regras não permitem enviar este tipo de dado para {provider} / {model}: {type}, definido em "{note}".',
	'data.undeclared': '"{note}" não informa os tipos de dado que usa, então nenhuma regra de dados se aplica. Preencha a ficha de governança.',
	'data.personalFound': 'O texto parece ter dado pessoal, mas "{note}" não o declara na ficha de governança.',
	'gov.lock': 'Itens sem aprovação válida',
	'gov.lockDesc': 'O que acontece ao executar ou sincronizar. Testar é sempre permitido, e copiar ou exportar só avisa.',
	'gov.lock.block': 'Bloquear',
	'gov.lock.warn': 'Avisar',
	'gov.lock.off': 'Permitir',
	'gov.dataRules': 'Regras por tipo de dado',
	'gov.dataRulesDesc': 'Quais provedores podem receber cada tipo. Modelos neste computador sempre podem. Valem também nos testes. Com mais de um tipo, todos precisam permitir.',
	'gov.dataRulesOn': 'Aplicar as regras',
	'gov.dataRulesEnded': 'As regras continuam protegendo seus dados sem licença ativa. Dá para desligá-las, mas não editá-las.',
	'gov.dataRulesTurnOff': 'Desligar regras',
	'gov.rule.any': 'Qualquer provedor',
	'gov.rule.chosen': 'Provedores escolhidos',
	'gov.rule.local': 'Só neste computador',
	'gov.ruleModels': 'Modelos, ou vazio para todos',
	'decision.lock': '{risk} sem aprovação: {level}.',
	'decision.dataRulesOn': 'Regras por tipo de dado: ligadas.',
	'decision.dataRulesOff': 'Regras por tipo de dado: desligadas.',
	'decision.dataRule': '{type}: {allowed}.',
	'cmd.report': 'Gerar relatório de governança',
	'report.explain': 'Cria uma nota e um CSV com inventário, aprovações, exceções, bloqueios e gastos. O texto dos prompts e das respostas fica de fora.',
	'report.from': 'De',
	'report.to': 'Até',
	'report.create': 'Gerar relatório',
	'report.wrongPeriod': 'Informe duas datas válidas, a primeira antes da última.',
	'report.fileName': 'relatório de governança',
	'report.done': 'Relatório criado: {path}',
	'report.title': 'Relatório de governança de IA',
	'report.period': 'Decisões e gastos de {from} a {to}. O inventário é o de agora.',
	'report.made': 'Gerado em {date} por {by}',
	'report.csv': 'Planilha: {path}',
	'report.summary': 'Resumo',
	'report.inUse': 'Itens em uso: {count}',
	'report.retired': 'Aposentados: {count}',
	'report.incomplete': 'Com ficha incompleta: {count}',
	'report.outdated': 'Aprovação perdida por mudança ou por prazo: {count}',
	'report.total': 'Em uso',
	'report.approved': 'Aprovados',
	'report.notApproved': 'Sem aprovação',
	'report.testPassed': 'Teste aprovado',
	'report.approvals': 'Aprovações no período',
	'report.exceptions': 'Exceções no período',
	'report.blocks': 'Bloqueios no período',
	'report.otherDecisions': 'Outras decisões no período',
	'report.spending': 'Gastos no período',
	'report.spendingTotal': 'Total: {cost}.',
	'report.spendingNote': 'Estimativa das execuções e dos testes registrados neste cofre. Não inclui execuções sem registro nem o modelo que avalia respostas.',
	'report.unpriced': 'Registros sem preço conhecido, fora do total: {count}.',
	'report.unknownCost': 'Desconhecido',
	'report.inventory': 'Inventário',
	'report.history': 'Histórico de decisões',
	'report.limits': 'Limites deste relatório',
	'report.limitName': 'O plugin não tem login: os nomes de responsáveis e aprovadores são declarados, não comprovados.',
	'report.limitHistory': 'A conferência do histórico revela alterações comuns, mas não as impede. Pode não perceber quando as últimas decisões são apagadas ou quando tudo é reescrito.',
	'report.limitScope': 'Cobre o que passa pelo plugin, não o que outras ferramentas fazem com os arquivos que receberam.',
	'report.limitLaw': 'Ajuda a organizar evidências, mas não garante conformidade com nenhuma lei ou norma.',
	'report.nothing': 'Nada.',
	'report.unreadable': 'Não foi possível ler',
	'report.altered': '(alterada depois de escrita)',
	'report.note': 'Nota',
	'report.path': 'Caminho',
	'report.type': 'Tipo',
	'report.type.prompt': 'Prompt',
	'report.type.agent': 'Agente',
	'report.type.skill': 'Skill',
	'report.type.instructions': 'Instruções',
	'report.type.eval': 'Teste',
	'report.validUntil': 'Aprovado até',
	'report.decidedBy': 'Aprovado por',
	'report.test': 'Teste',
	'report.test.passed': 'Aprovado',
	'report.test.failed': 'Falhou',
	'report.test.untested': 'Não feito com este texto',
	'report.test.none': 'Nenhum',
	'report.calls': 'Chamadas',
	'report.cost': 'Custo (US$)',
	'report.when': 'Quando',
	'report.decision': 'Decisão',
	'report.who': 'Quem',
	'report.details': 'Detalhes',
	'report.kind.approval': 'Aprovação',
	'report.kind.exception': 'Exceção',
	'report.kind.status': 'Situação',
	'report.kind.risk': 'Risco',
	'report.kind.rules': 'Regras',
	'report.kind.block': 'Bloqueio',
	'gov.codePlaceholder': 'Código ou chave',
	'gov.emailPlaceholder': 'E-mail da compra',
	'gov.whatIsSent': 'O código e o e-mail estão no recibo da loja. Chave de teste não precisa de e-mail. Para conferir a licença, o plugin envia o código, uma impressão digital do e-mail (não o próprio e-mail) e um identificador aleatório deste dispositivo. Nenhuma nota é enviada.',
	'gov.problem.code': 'Não encontrado. Confira o código e o e-mail da compra. Depois do pagamento, pode levar alguns minutos para funcionar.',
};
