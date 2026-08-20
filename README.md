# Divisor de Descontos — LAADV

Ferramenta interna do escritório para análise de extratos bancários. Lê o extrato do
cliente, identifica as cobranças por rubrica e separa o total em **dois períodos**:
os últimos 5 anos e todo o período anterior acumulado.

Processamento **100% local**, no navegador e na própria máquina — nenhum dado de
cliente é enviado a servidor.

---

## O que a plataforma resolve

Na análise de cobranças bancárias, o escritório precisa saber **quanto foi descontado
dentro dos últimos 5 anos** e **quanto ficou para trás**, rubrica por rubrica. Feito à
mão, isso significa percorrer centenas de páginas de extrato somando linha a linha.

A ferramenta faz essa leitura e a divisão automaticamente, e entrega:

- **total por período** — recente (a partir da data de corte) e anterior acumulado;
- **quebra por rubrica** — cada cobrança somada separadamente, com a contagem de lançamentos;
- **relatório** em tela, CSV e PDF para instruir o processo.

A **data de corte** é configurável: por padrão 1º de janeiro de cinco anos atrás, mas pode
ser ajustada (por exemplo, para a data do ajuizamento menos cinco anos).

## O que ela lê

Detecta o layout automaticamente e trata cada tipo pelo que ele é:

| Documento | Suporte |
|---|---|
| Extrato de conta — Bradesco, Banco do Brasil, Itaú, Caixa, C6 | leitura por coluna |
| Histórico de Créditos do INSS | escopo próprio, por código de rubrica |
| Fatura de cartão de crédito | escopo próprio (data sem ano, sinal invertido) |
| Extrato de terminal de autoatendimento (Caixa) | parser próprio |
| Captura de tela do aplicativo do banco | escopo próprio (layout vertical) |
| PDF digitalizado, sem camada de texto | OCR (PaddleOCR) |

## Como usar

**Extrato de banco em PDF** — abra `index.html` no navegador e carregue o arquivo.

**Digitalizado, INSS, fatura ou print de aplicativo** — gere o arquivo intermediário e
carregue-o no app:

```
python ler_extrato.py "extrato.pdf"            # gera .lancamentos.csv
python ler_extrato.py --tokens "extrato.pdf"   # gera .tokens.json (digitalizados)
```

No Windows, arraste o PDF sobre `ler.bat`.

Instalação, uma única vez:

```
python -m pip install -r requirements.txt
```

## Qual caminho usar para cada documento

Usar o caminho errado **não gera mensagem de erro** — o total simplesmente sai diferente.
Por isso a tabela abaixo importa:

| Documento | Carregar |
|---|---|
| Extrato de banco | o **PDF** direto, ou o `.tokens.json` |
| Extrato digitalizado ou com fonte quebrada | `.tokens.json` (`--tokens`) |
| Contracheque do INSS | **CSV** |
| Fatura de cartão | **CSV** (use `--ano AAAA` se a fatura não trouxer o ano) |
| Print do aplicativo | **CSV** |
| Extrato de terminal da Caixa | o **PDF** ou o `.tokens.json` |

Para extrato de banco, o caminho de tokens preserva a posição das colunas — é o que
distingue valor de saldo e débito de crédito, e é o que vai ao laudo.

## Conferência

A ferramenta é explícita sobre o que não tem certeza:

- lançamentos lidos por **OCR** são marcados, com o percentual de palavras de baixa
  confiança — confira os valores no PDF antes de usar no laudo;
- **fatura de cartão** é reconhecida e declarada, com o motivo em tela;
- **sobreposição** entre arquivos do mesmo cliente é avisada, nunca descartada em silêncio;
- lançamento com data ilegível entra em **sem data** — nunca recebe ano por estimativa.

## Rubricas

Quais rubricas entram no total é **decisão do escritório**, não do código. A lista vigente
fica em `rubricas-catalogo.md`, mantido **apenas na máquina do escritório**, com o termo que
identifica cada rubrica no extrato e se ela soma ou fica fora do total.

Ficam **fora do total** por decisão de 20/08/2026: RMC, RCC, cesta de serviços, empréstimo
consignado, gastos com cartão e previdência. Movimentação da conta — PIX, TED, compras,
saques, aplicações — nunca entra: é dinheiro do cliente, não cobrança.

## Estrutura

```
index.html          aplicação (interface, catálogo de rubricas, divisão por período)
ler_extrato.py      leitor de PDF — texto (PyMuPDF) e digitalizado (PaddleOCR)
ler.bat             atalho para arrastar PDFs no Windows
rubricas-catalogo.md  catálogo de rubricas — a referência
requirements.txt    dependências Python
```

Dados de cliente (extratos, resultados, planilhas) permanecem **apenas na máquina local**
e não são versionados.

---

Uso interno — Luís Albert Advocacia.
