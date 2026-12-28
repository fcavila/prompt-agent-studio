# Servidor de licenças

Confere as licenças do módulo de governança. A Hotmart avisa cada venda, e o plugin pergunta se a licença vale. Este código tem a mesma [licença comercial](../src/governance/LICENSE) do módulo.

| Parte | O que faz |
|---|---|
| `migrations/` | Tabelas `licenses` e `activations`. As chaves públicas do projeto não leem nada |
| `functions/hotmart` | Recebe os avisos da Hotmart (webhook 2.0.0) |
| `functions/license` | Responde ao plugin: ativar, conferir e liberar |

## Regras

- **Pagamento único:** não vence. **Assinatura:** vale até a próxima cobrança, com 5 dias de tolerância. Cancelar a assinatura não corta o período pago.
- **Reembolso ou contestação no cartão (chargeback):** a licença acaba na conferência seguinte, em até um dia. Reembolso parcial não muda nada.
- **Computadores:** 3 por licença (`MAX_DEVICES`). Um computador que não aparece há 30 dias deixa de ocupar a vaga.
- **Dados guardados:** código da compra, código do assinante, impressão digital do e-mail, datas e um identificador aleatório de cada computador. Sem nome e sem e-mail legível. Ainda são dados de clientes: a LGPD vale.

## Segredos

Ficam só no Supabase, em **Edge Functions > Secrets**. Nunca no repositório nem no plugin.

| Nome | Valor |
|---|---|
| `HOTMART_HOTTOK` | Código secreto da sua conta, mostrado na tela de webhook da Hotmart |
| `HOTMART_PRODUCT_ID` | Número do produto na Hotmart. Mais de um, separados por vírgula: a assinatura e o pagamento único são produtos diferentes |
| `LICENSE_SECRET` | Texto longo e aleatório. Não mude depois: compras antigas não ativariam mais |
| `MAX_DEVICES` | Opcional |

## Na Hotmart

Crie um webhook na versão 2.0.0 para o endereço da função `hotmart`, com os eventos de compra aprovada, compra completa, reembolso e chargeback. Não ofereça parcelamento em várias cobranças no pagamento único: a licença não acaba se o cliente parar de pagar.

## Tarefas do dono, no SQL Editor

Chave de teste de 14 dias, contados do primeiro uso:

```sql
select create_key();
```

Chave paga sem vencimento, para uma cortesia:

```sql
select create_key(null, 'paid');
```

Cancelar uma chave (troque o código):

```sql
update licenses set reversed = true where key = 'PAS-...';
```

## Testes

`npm test` cobre as funções. `tests/licenses.sql` cobre o banco e roda na CI.
