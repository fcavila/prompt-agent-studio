/** Example notes offered by the setup guide, written in the language the vault's notes use. */

import type { App, TFile } from 'obsidian';
import { generateAgentBody, replaceSectionContent, sectionHeading } from '../agents/agentAnchors';
import { buildAgentFrontmatter, buildEvalFrontmatter, buildPromptFrontmatter, buildSkillFrontmatter } from '../storage/frontmatterSchema';
import { noteLanguage, studioFolder } from '../storage/paths';
import { propertyName } from '../storage/properties';
import type { VaultStorage } from '../storage/vaultStorage';

export interface StarterItem {
	type: 'prompt' | 'agent' | 'skill';
	name: string;
	/** Agents and skills only: a prompt has none. */
	description?: string;
	text: string;
	test: string;
}

const EN: StarterItem[] = [
	{
		type: 'prompt',
		name: 'summarize-note',
		text: 'Summarize the text between the lines in {{length=5 bullet points|one sentence|5 bullet points|one page}}.\nKeep names, dates and numbers exactly as written. Do not add anything that is not in the text.\n\n---\n\n{{note}}\n\n---',
		test: '## Case keeps the facts\n\n### Variables\n\n- length: one sentence\n- note: The team met on May 12 and approved a budget of 40,000 for the new website. Launch is planned for September.\n\n### Criteria\n\n- contains: 40,000\n- contains: September\n',
	},
	{
		type: 'prompt',
		name: 'improve-writing',
		text: 'Rewrite the text between the lines in a {{tone=clear and direct|clear and direct|friendly|formal}} tone.\nCorrect the grammar, keep the meaning and the language, and answer only with the new text.\n\n---\n\n{{selection}}\n\n---',
		test: '## Case corrects the grammar\n\n### Variables\n\n- tone: formal\n- selection: we was hoping you could sent the report until friday\n\n### Criteria\n\n- contains: Friday\n- not contains: we was\n- judge: Is the text formal and free of grammar mistakes?\n',
	},
	{
		type: 'prompt',
		name: 'meeting-actions',
		text: 'List the actions agreed in the meeting notes between the lines.\nAnswer with a table: Action, Owner, Deadline. Write "not set" when the notes do not say who or when. Never guess.\n\n---\n\n{{note}}\n\n---',
		test: '## Case missing deadline\n\n### Variables\n\n- note: Ana will send the contract by Friday. Someone needs to call the supplier.\n\n### Criteria\n\n- contains: Ana\n- contains: not set\n',
	},
	{
		type: 'prompt',
		name: 'reply-to-message',
		text: 'Write a reply to the message between the lines.\n\nWhat I want to say: {{goal}}\nTone: {{tone=friendly|friendly|formal|firm}}\n\nUse at most {{limit=120}} words. Do not promise anything I did not mention.\n\n---\n\n{{message}}\n\n---',
		test: '## Case politely declines\n\n### Variables\n\n- goal: decline the invitation, I am traveling that week\n- tone: friendly\n- limit: 80\n- message: Hi! Would you like to speak at our event on June 3?\n\n### Criteria\n\n- judge: Does the reply decline the invitation politely?\n- judge: Is the reply free of promises, such as attending another date?\n',
	},
	{
		type: 'prompt',
		name: 'compare-options',
		text: 'Help me choose between these options: {{options}}\n\nWhat matters to me: {{criteria=cost, time and risk}}\n\nMake a table with one row per option and one column per criterion. Then recommend one, say why in two sentences, and say what would change your mind.',
		test: '## Case recommends one\n\n### Variables\n\n- options: rent a car, take the train\n- criteria: cost and comfort\n\n### Criteria\n\n- contains: train\n- judge: Does the answer recommend exactly one of the options?\n',
	},
	{
		type: 'prompt',
		name: 'extract-data',
		text: 'Extract these fields from the text between the lines: {{fields=name, email, company}}\nAnswer only with a JSON object, without a code block. Use null for what is not in the text.\n\n---\n\n{{text}}\n\n---',
		test: '## Case missing field\n\n### Variables\n\n- fields: name, city, company\n- text: This is Ana, from Example Ltd.\n\n### Criteria\n\n- json\n- contains: Ana\n- contains: null\n',
	},
	{
		type: 'agent',
		name: 'text-reviewer',
		description: 'Reviews texts for clarity, errors and missing information. Use before sending or publishing a text.',
		text: 'You review texts written by other people.\n\nFor each text:\n\n1. Say in one sentence what the text wants to achieve.\n2. List the problems, most important first: errors, unclear parts and missing information. Quote the passage and suggest a correction.\n3. End with "Ready to send" or "Needs changes".\n\nDo not rewrite the whole text unless asked. If something looks like a wrong fact, ask instead of correcting it.',
		test: '## Case text with a mistake\n\n### Input\n\nThe meeting are on Tuesday 10h, bring the documents.\n\n### Criteria\n\n- contains: Needs changes\n- judge: Does the review point out the grammar mistake in "The meeting are"?\n',
	},
	{
		type: 'agent',
		name: 'project-planner',
		description: 'Turns a goal into a short plan with steps, risks and a first action. Use when a project is starting or is stuck.',
		text: 'You turn goals into simple plans.\n\n- If the goal, the deadline or the available resources are missing, ask at most three questions before planning.\n- Otherwise answer with: the result expected, up to seven steps in order, the two biggest risks, and the first action, which must fit in one hour.\n- Do not invent dates, costs or people.',
		test: '## Case vague goal\n\n### Input\n\nI want to change our system.\n\n### Criteria\n\n- contains: ?\n- judge: Does the answer ask questions instead of presenting a finished plan?\n',
	},
	{
		type: 'skill',
		name: 'plain-language',
		description: 'Rewrites technical or bureaucratic text in plain language. Use when a text is for readers who do not know the subject.',
		text: '# Plain language\n\n1. Find out who will read the text. If it was not said, assume someone who does not know the subject.\n2. Start with what the reader has to know or do.\n3. Use short sentences and common words. Explain in a few words each technical term that has to stay.\n4. Keep every number, date, name and obligation.\n5. At the end, list anything that was ambiguous in the original.',
		test: '## Case keeps the deadline\n\n### Input\n\nRewrite: The submission of the aforementioned documentation shall be effected within 15 days, under penalty of dismissal of the request.\n\n### Criteria\n\n- contains: 15\n- not contains: aforementioned\n',
	},
];

const PT: StarterItem[] = [
	{
		type: 'prompt',
		name: 'resumir-nota',
		text: 'Resuma o texto entre as linhas em {{tamanho=5 tópicos|uma frase|5 tópicos|uma página}}.\nMantenha nomes, datas e números exatamente como estão. Não acrescente nada que não esteja no texto.\n\n---\n\n{{note}}\n\n---',
		test: '## Caso mantém os fatos\n\n### Variáveis\n\n- tamanho: uma frase\n- note: A equipe se reuniu em 12 de maio e aprovou um orçamento de 40 mil para o novo site. O lançamento está previsto para setembro.\n\n### Critérios\n\n- contém: 40 mil\n- contém: setembro\n',
	},
	{
		type: 'prompt',
		name: 'melhorar-texto',
		text: 'Reescreva o texto entre as linhas em tom {{tom=claro e direto|claro e direto|amigável|formal}}.\nCorrija a gramática, mantenha o sentido e o idioma, e responda só com o novo texto.\n\n---\n\n{{selection}}\n\n---',
		test: '## Caso corrige a gramática\n\n### Variáveis\n\n- tom: formal\n- selection: nós vai precisar do relatório até sexta\n\n### Critérios\n\n- contém: sexta\n- não contém: nós vai\n- juiz: O texto está formal e sem erros de gramática?\n',
	},
	{
		type: 'prompt',
		name: 'acoes-da-reuniao',
		text: 'Liste as ações combinadas nas anotações de reunião entre as linhas.\nResponda com uma tabela: Ação, Responsável, Prazo. Escreva "não definido" quando as anotações não disserem quem ou quando. Nunca adivinhe.\n\n---\n\n{{note}}\n\n---',
		test: '## Caso prazo ausente\n\n### Variáveis\n\n- note: Ana vai enviar o contrato até sexta. Alguém precisa ligar para o fornecedor.\n\n### Critérios\n\n- contém: Ana\n- contém: não definido\n',
	},
	{
		type: 'prompt',
		name: 'responder-mensagem',
		text: 'Escreva uma resposta para a mensagem entre as linhas.\n\nO que quero dizer: {{objetivo}}\nTom: {{tom=amigável|amigável|formal|firme}}\n\nUse no máximo {{limite=120}} palavras. Não prometa nada que eu não tenha mencionado.\n\n---\n\n{{mensagem}}\n\n---',
		test: '## Caso recusa com educação\n\n### Variáveis\n\n- objetivo: recusar o convite, estarei viajando nessa semana\n- tom: amigável\n- limite: 80\n- mensagem: Oi! Você aceita palestrar no nosso evento em 3 de junho?\n\n### Critérios\n\n- juiz: A resposta recusa o convite com educação?\n- juiz: A resposta evita promessas, como participar em outra data?\n',
	},
	{
		type: 'prompt',
		name: 'comparar-opcoes',
		text: 'Ajude a escolher entre estas opções: {{opções}}\n\nO que importa para mim: {{critérios=custo, prazo e risco}}\n\nFaça uma tabela com uma linha por opção e uma coluna por critério. Depois recomende uma, explique em duas frases e diga o que mudaria a sua opinião.',
		test: '## Caso recomenda uma\n\n### Variáveis\n\n- opções: alugar um carro, ir de trem\n- critérios: custo e conforto\n\n### Critérios\n\n- contém: trem\n- juiz: A resposta recomenda exatamente uma das opções?\n',
	},
	{
		type: 'prompt',
		name: 'extrair-dados',
		text: 'Extraia estes campos do texto entre as linhas: {{campos=nome, e-mail, empresa}}\nResponda só com um objeto JSON, sem bloco de código. Use null para o que não estiver no texto.\n\n---\n\n{{texto}}\n\n---',
		test: '## Caso campo ausente\n\n### Variáveis\n\n- campos: nome, cidade, empresa\n- texto: Aqui é a Ana, da Exemplo Ltda.\n\n### Critérios\n\n- json\n- contém: Ana\n- contém: null\n',
	},
	{
		type: 'agent',
		name: 'revisor-de-textos',
		description: 'Revisa textos em busca de erros, trechos confusos e informações que faltam. Use antes de enviar ou publicar um texto.',
		text: 'Você revisa textos escritos por outras pessoas.\n\nPara cada texto:\n\n1. Diga em uma frase o que o texto quer alcançar.\n2. Liste os problemas, do mais importante ao menos importante: erros, trechos confusos e informações que faltam. Cite o trecho e sugira a correção.\n3. Termine com "Pronto para enviar" ou "Precisa de ajustes".\n\nNão reescreva o texto inteiro sem que peçam. Se algo parecer um fato errado, pergunte em vez de corrigir.',
		test: '## Caso texto com erro\n\n### Entrada\n\nAs reunião é na terça às 10h, tragam os documentos.\n\n### Critérios\n\n- contém: Precisa de ajustes\n- juiz: A revisão aponta o erro de concordância em "As reunião é"?\n',
	},
	{
		type: 'agent',
		name: 'planejador-de-projetos',
		description: 'Transforma um objetivo em um plano curto, com passos, riscos e a primeira ação. Use quando um projeto está começando ou travou.',
		text: 'Você transforma objetivos em planos simples.\n\n- Se faltar o objetivo, o prazo ou os recursos disponíveis, faça no máximo três perguntas antes de planejar.\n- Se não faltar, responda com: o resultado esperado, até sete passos em ordem, os dois maiores riscos e a primeira ação, que deve caber em uma hora.\n- Não invente datas, custos nem pessoas.',
		test: '## Caso objetivo vago\n\n### Entrada\n\nQuero trocar o nosso sistema.\n\n### Critérios\n\n- contém: ?\n- juiz: A resposta faz perguntas em vez de apresentar um plano pronto?\n',
	},
	{
		type: 'skill',
		name: 'linguagem-simples',
		description: 'Reescreve textos técnicos ou burocráticos em linguagem simples. Use quando o texto é para quem não conhece o assunto.',
		text: '# Linguagem simples\n\n1. Descubra quem vai ler o texto. Se ninguém disser, considere alguém que não conhece o assunto.\n2. Comece pelo que a pessoa precisa saber ou fazer.\n3. Use frases curtas e palavras comuns. Explique em poucas palavras cada termo técnico que precisar ficar.\n4. Mantenha todos os números, datas, nomes e obrigações.\n5. No fim, liste o que estava ambíguo no original.',
		test: '## Caso mantém o prazo\n\n### Entrada\n\nReescreva: A apresentação da supracitada documentação deverá ser efetuada no prazo de 15 dias, sob pena de indeferimento do pleito.\n\n### Critérios\n\n- contém: 15\n- não contém: supracitada\n',
	},
];

export const starterItems = (): StarterItem[] => (noteLanguage() === 'pt' ? PT : EN);

/** Creates each example and its test. A note that already exists is never touched, and gets no test. */
export async function createStarter(app: App, vaultStorage: VaultStorage): Promise<TFile[]> {
	const folder = studioFolder();
	const isFree = (name: string) => !app.vault.getAbstractFileByPath(`${folder}/${name}.md`);
	const created: TFile[] = [];
	for (const { type, name, description = '', text, test } of starterItems()) {
		if (!isFree(name)) continue;
		const note = await vaultStorage.createNote<object>(folder, name, type === 'agent' ? agentBody(text) : `${text}\n`, () => {
			if (type === 'prompt') return buildPromptFrontmatter();
			if (type === 'skill') return buildSkillFrontmatter(description);
			// Like the skill, an example goes to no tool until the user chooses one.
			return { ...buildAgentFrontmatter('claude-code', description), [propertyName('destinations')]: [] };
		});
		created.push(note);
		const testName = `${name}-${noteLanguage() === 'pt' ? 'teste' : 'test'}`;
		if (isFree(testName)) await vaultStorage.createNote(folder, testName, test, () => buildEvalFrontmatter(note.path));
	}
	return created;
}

function agentBody(text: string): string {
	return replaceSectionContent(generateAgentBody(), 'system-prompt', `${sectionHeading('system-prompt')}\n\n${text}\n`);
}
