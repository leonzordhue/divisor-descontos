#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Leitor de extrato — LAADV / Divisor de Descontos.

Lê PDF de extrato (texto OU imagem) e gera um CSV de lançamentos que o app
(index.html) carrega. A parte DIFÍCIL (ler o PDF) fica aqui; a divisão por
rubrica/período continua no navegador.

- Páginas com texto: PyMuPDF (rápido, com coordenadas).
- Páginas escaneadas (imagem): PaddleOCR, se instalado.

Uso:
    python ler_extrato.py "extrato.pdf" [outro.pdf ...]
    python ler_extrato.py "Extratos para analise/<extrato de referencia> EXTRATOS.pdf"

Saída: um "<nome>.lancamentos.csv" por arquivo + um "lancamentos.csv" juntando
todos, com colunas  data;descricao;valor;tipo;origem;arquivo
(data = DD/MM/AAAA, valor = 1234,56). Nenhum dado sai da máquina.
"""
import sys, os, re, csv, io, json

RE_DATA = re.compile(r'(\d{2})/(\d{2})/(\d{2,4})')
RE_VAL  = re.compile(r'(\d{1,3}(?:\.\d{3})*,\d{2})')
RE_CD   = re.compile(r'(?:^|\s)([DC])\s*$')
RE_COD  = re.compile(r'^\s*(\d{3})\s')   # rubrica INSS vem no início: "217 EMPRESTIMO..."
# Descrições de PAGAMENTO de benefício (crédito), independentes do código da rubrica.
RE_BENEF = re.compile(r'SALARIO|DECIMO.?TERCEIRO|VALOR TOTAL DE MR|ABONO|RESTITUICAO')

# Marcadores de FATURA de cartão. Exige DOIS: um só ('FATURA') aparece em extrato que
# paga fatura ("PAGTO FATURA CARTAO"), e isso é extrato, não fatura.
FAT_MARCAS = ('PAGAMENTO MINIMO', 'PAGAMENTO MÍNIMO', 'VENCIMENTO DA FATURA',
              'TOTAL DA FATURA', 'LIMITE DE CREDITO', 'LIMITE DE CRÉDITO',
              'CREDITO ROTATIVO', 'CRÉDITO ROTATIVO', 'COMPRAS DO PERIODO',
              'COMPRAS DO PERÍODO', 'SAQUE PARCELADO', 'ENCARGOS')
RE_VENC = re.compile(r'(?:VENCIMENTO|VENC)[^\d]{0,20}(\d{2})[/.](\d{2})[/.](\d{2,4})')
RE_DDMM = re.compile(r'\b(\d{2})[/.](\d{2})\b(?![/.]\d)')   # DD/MM sem ano

MESES = {'JANEIRO': 1, 'FEVEREIRO': 2, 'MARCO': 3, 'MARÇO': 3, 'ABRIL': 4, 'MAIO': 5,
         'JUNHO': 6, 'JULHO': 7, 'AGOSTO': 8, 'SETEMBRO': 9, 'OUTUBRO': 10,
         'NOVEMBRO': 11, 'DEZEMBRO': 12}
# Cabeçalho de seção do extrato de aplicativo: "01 de dezembro de 2025"
RE_DATA_EXT = re.compile(r'\b(\d{1,2})\s+DE\s+([A-ZÇ]{4,9})\s+DE\s+(\d{4})\b')
# Linha de tipo da transação, que é o que dá o sinal nesse layout
TIPO_D = ('ENVIADO', 'PAGAMENTO', 'PAGTO', 'COMPRA', 'SAQUE', 'TARIFA', 'DEBITO',
          'DÉBITO', 'TRANSFERENCIA ENVIADA', 'ANUIDADE', 'SEGURO', 'JUROS', 'IOF')
TIPO_C = ('RECEBIDO', 'ESTORNO', 'DEVOLUCAO', 'DEVOLUÇÃO', 'RENDIMENTO', 'CREDITO',
          'CRÉDITO', 'DEPOSITO', 'DEPÓSITO', 'SALARIO', 'SALÁRIO', 'BENEFICIO',
          'BENEFÍCIO', 'RESGATE')
IGNORA_APP = ('SALDO DO DIA', 'SALDO EM CONTA', 'LANCAMENTOS', 'LANÇAMENTOS', 'RECENTES',
              'FUTUROS', 'EXTRATO', 'PERIODO', 'PERÍODO', 'TOTAL')
# 'LIMITE DA CONTA' NAO pode entrar na lista acima, que casa em qualquer posicao da linha:
# ela comia a linha de descricao 'Juros Limite Da Conta', limpando o bloco, e tres
# lancamentos de juros (R$ 32,30 + 37,59 + 13,42) saiam como (SEM DESCRICAO) — valor certo,
# rubrica perdida, que e o pior erro possivel aqui. Como CABECALHO o texto aparece no
# INICIO da linha ('Limite da conta  R$ 500,00'), e e so isso que se ignora.
IGNORA_APP_INICIO = ('LIMITE DA CONTA', 'LIMITE DE CREDITO', 'LIMITE DE CRÉDITO')

def _eh_app(doc, paginas_ocr_txt=None):
    """Extrato de APLICATIVO (print da tela do banco). Assinatura: a data vem como
    cabeçalho de seção em português por extenso ("01 de dezembro de 2025") e cada
    transação ocupa três linhas verticais (tipo / descrição / valor), sem coluna.
    Nenhum dos parsers de extrato reconhece isso: eles exigem DD/MM/AAAA na linha do
    lançamento, então devolvem ZERO e o arquivo se perde calado."""
    t = ''
    for i in range(min(3, doc.page_count)):
        t += doc[i].get_text('text').upper()
    if paginas_ocr_txt:
        t += ' '.join(paginas_ocr_txt).upper()
    return bool(RE_DATA_EXT.search(t)) and ('SALDO DO DIA' in t or 'LANÇAMENTOS' in t
                                            or 'LANCAMENTOS' in t)

# Confusao de OCR em token de rubrica CONHECIDO, e so nele: 'LOF' e 'IOF' lido com I->L.
# Restrito a uma lista fechada porque correcao ampla de OCR inventa palavra — e aqui palavra
# inventada vira rubrica errada, que muda o total que a advogada le.
# (jarvisIV, 20/08: IOF nao esta no catalogo oficial, entao corrigir nao soma nada; serve
# para o lancamento parar de aparecer como texto sem sentido no relatorio.)
OCR_TROCA = {'LOF': 'IOF', 'LOE': 'IOF'}
# Rotulo de CATEGORIA da tela do app. NAO e descricao do lancamento: "Pagamento de tarifa"
# significa "isto e uma tarifa", mas o guarda de movimentacao le o prefixo PAGAMENTO e joga
# fora (invariante 5). Medido por jarvisIV em 20/08: com a categoria como prefixo, das 13
# linhas do print do Itau so R$ 11,25 sobrevivia a classificacao.
CATEGORIAS_APP = ('PAGAMENTO DE TARIFA', 'PAGAMENTO DE IMPOSTO', 'PAGAMENTO DE CONTA',
                  'PAGAMENTO EFETUADO', 'PIX ENVIADO', 'PIX RECEBIDO', 'SAIDA', 'SAÍDA',
                  'ENTRADA', 'COMPRA NO DEBITO', 'COMPRA NO DÉBITO', 'TRANSFERENCIA',
                  'TRANSFERÊNCIA', 'DEBITO AUTOMATICO', 'DÉBITO AUTOMÁTICO')


def _limpa_app(t):
    """Tira ruido de OCR do token: 'R$' partido, chevron de 'ver detalhe', bullet."""
    t = re.sub(r'^[\s$>R]+|[\s$>]+$', '', t).strip(' .,:')
    return ' '.join(OCR_TROCA.get(p.upper(), p) for p in t.split())


def _lanc_de_app(linhas):
    """Lê o layout vertical do app: cabeçalho de data vale para os lançamentos
    seguintes; a descrição é acumulada até aparecer a linha de valor.

    O SINAL vem da linha de TIPO, não do número: neste layout a tarifa aparece como
    'R$ 40,50' sem menos e é cobrança, enquanto 'Pix enviado' vem '- R$ 67,00'. Deduzir
    pelo número jogaria as tarifas fora do total — justamente o que se quer somar."""
    itens, data, bloco = [], None, []
    for txt in linhas:
        up = txt.upper().strip()
        m = RE_DATA_EXT.search(up)
        if m:
            mes = MESES.get(m.group(2))
            if mes:
                data = _data_iso_ok(m.group(1), '%02d' % mes, m.group(3))
                bloco = []
                continue
        if any(k in up for k in IGNORA_APP) or any(up.startswith(k) for k in IGNORA_APP_INICIO):
            bloco = []
            continue
        vs = RE_VAL.findall(txt)
        if not vs:
            if up:
                bloco.append(txt.strip())
            continue
        if not data:
            bloco = []
            continue
        valor = _num(vs[-1])
        if valor is None or valor < 0.01 or valor > 500000:
            bloco = []
            continue
        # Ruido de OCR na descricao: o `R$` sai partido em token proprio e o `>` do
        # chevron de "ver detalhe" entra como palavra. Sem limpar, a descricao vira "$" e
        # a rubrica nao casa — o lancamento existe, com valor certo, e cai em nao-classificado.
        bloco = [b for b in bloco if re.sub(r'[$>R\s.,:•·-]', '', b)]
        ctx = (' '.join(bloco) + ' ' + txt).upper()
        neg = '-' in txt.split(vs[-1])[0][-4:] if vs[-1] in txt else False
        if neg:
            tipo = 'D'
        elif any(k in ctx for k in TIPO_C):
            tipo = 'C'
        elif any(k in ctx for k in TIPO_D):
            tipo = 'D'
        else:
            tipo = 'D'          # extrato de app lista sobretudo saída; marcado abaixo
        # A descricao pode vir nas linhas ANTERIORES (layout vertical do app) ou na MESMA
        # linha do valor — depende de como o agrupador de linhas do OCR juntou os tokens.
        # Usar so \`bloco\` perdia o segundo caso: medido em 20/08 no print do Itau, tres
        # lancamentos de \`Juros Limite Da Conta\` (R$ 32,30 + 37,59 + 13,42 = R$ 83,31)
        # sairam como (SEM DESCRICAO) e cairiam em nao-classificado — rubrica de cobranca
        # perdida com o valor certo, que e o pior tipo de erro aqui.
        resto = txt
        for v in vs:
            resto = resto.replace(v, ' ')
        resto = re.sub(r'R\$|[->•·]|\s+', ' ', resto).strip()
        partes = [_limpa_app(p) for p in bloco] or ([resto] if resto else [])
        partes = [p for p in partes if p]
        # A CATEGORIA sai da frente e vai para o fim, entre parenteses: a rubrica e o guarda
        # de movimentacao testam o inicio da descricao, e o inicio tem de ser o que o banco
        # escreveu no lancamento ("TAR PACOTE ITAU OUT/25"), nao o rotulo da tela.
        cat = ''
        while len(partes) > 1 and partes[0].upper() in CATEGORIAS_APP:
            cat = (cat + ' ' + partes.pop(0)).strip()
        desc = re.sub(r'\s+', ' ', ' '.join(partes)).strip().upper() or '(SEM DESCRICAO)'
        if cat:
            desc = '%s (%s)' % (desc, cat.upper())
        it = {'data': data, 'desc': desc, 'valor': valor, 'tipo': tipo}
        if not neg and not any(k in ctx for k in TIPO_C + TIPO_D):
            it['sem_sinal'] = True
        itens.append(it)
        bloco = []
    return itens

def _eh_fatura(doc):
    """Fatura de cartão: layout sem coluna de saldo, com pagamento mínimo e encargos.
    Lida por escopo próprio porque três coisas mudam em relação a extrato:
      - a data vem SEM ANO (DD/MM) e o ano tem de ser inferido do vencimento;
      - o SINAL é invertido — '-R$ 744,68' é o PAGAMENTO da fatura anterior, ou seja
        crédito; valor positivo é COBRANÇA. Em extrato bancário é o contrário;
      - a primeira página é TABELA DE TARIFAS (percentuais de rotativo, IOF, multa) sem
        nenhuma data: 51 valores monetários que NÃO são lançamento. Por isso este escopo
        exige data e valor na MESMA linha, o que descarta a tabela inteira."""
    t = ''
    for i in range(min(3, doc.page_count)):
        t += doc[i].get_text('text').upper()
    return sum(1 for m in FAT_MARCAS if m in t) >= 2

# "Próxima fatura de Fevereiro" -> esta página é a fatura de JANEIRO. Achado da jarvisIV:
# as páginas de imagem deste kit são faturas mensais DIFERENTES, então a referência é por
# PÁGINA, não por documento — uma referência única misturaria janeiro com fevereiro.
RE_PROX_FAT = re.compile(r'PR[OÓ]XIMA\s+FATURA\s+DE\s+([A-ZÇ]{4,9})')

RE_MES_ANO = re.compile(r'(JANEIRO|FEVEREIRO|MAR[CÇ]O|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|'
                        r'SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s*[/ ]\s*(\d{4})')

def _ano_da_fatura(doc, extra=None):
    """Ano de referência: o do vencimento impresso na fatura. Sem isso não há como
    datar DD/MM, e datar errado joga o lançamento para o lado errado do corte."""
    fontes = [doc[i].get_text('text').upper() for i in range(min(3, doc.page_count))]
    if extra:
        # O ano costuma estar nas paginas ESCANEADAS ("fatura de janeiro/2026") — por isso
        # o texto do OCR entra aqui. Sem ele, a fatura fica sem ano e nao ha como datar
        # DD/MM; chutar o ano jogaria o lancamento para o lado errado do corte (F6).
        fontes.append(' '.join(extra).upper())
    for t in fontes:
        m = RE_VENC.search(t)
        if m:
            a = int(m.group(3))
            return (2000 + a if a < 100 else a), int(m.group(2))
    for t in fontes:
        m = RE_MES_ANO.search(t)
        if m:
            return int(m.group(2)), MESES.get(m.group(1).replace('Ç', 'C'))
    return None, None

def _mes_da_pagina(linhas):
    """Mês de referência DESTA página de fatura, a partir de "Próxima fatura de <Mês>"."""
    t = ' '.join(linhas).upper()
    m = RE_PROX_FAT.search(t)
    if not m:
        return None
    prox = MESES.get(m.group(1).replace('Ç', 'C'))
    return None if not prox else (12 if prox == 1 else prox - 1)

# Sinal do BB vem como "(+)" / "(-)" na coluna de valor, não como D/C no fim da linha.
# Sem isto o `else 'D'` marcava CRÉDITO como débito: no `<extrato de referencia> EXTRATOS.pdf` o
# `BENEFICIO INSS (+)` e um `CREDITO BB-MELHOR OFERTA (+)` de R$ <valor medido> entravam como
# desconto, e a soma de débitos dava R$ <valor medido> contra R$ <valor medido> do lado JS (4,6x).
RE_SINAL_BB = re.compile(r'\((\+|-)\)')
# Rodapé e totalizador não são lançamento. "S A L D O" espaçado passava pelo filtro de
# texto e virava lançamento de R$ 0,63 (F21 da auditoria, corrigido no JS e ausente aqui).
RE_ESPACADO = re.compile(r'(?<=[A-Z]) (?=[A-Z])')
NAO_LANC = ('SALDO', 'TOTAL APLICA', 'TOTAL DE', 'TOTAL DA', 'TOTAL DOS', 'SUBTOTAL',
            'EXTRATO DE CONTA', 'HISTORICO', 'HISTÓRICO', 'LANCAMENTOS', 'LANÇAMENTOS')
# Data que aparece em linha de CABEÇALHO não é data de lançamento. Herdá-la para o
# documento inteiro é o F6 por outra porta: medido, 82 lançamentos saíam todos com
# 24/03/2021 (a data de emissão), caindo todos do mesmo lado do corte de 5 anos.
CABECALHO = ('EMITIDO', 'EMISSAO', 'EMISSÃO', 'DATA:', 'PERIODO', 'PERÍODO', 'AGENCIA',
             'AGÊNCIA', 'CONTA:', 'CLIENTE', 'CPF', 'NOME', 'FOLHA', 'PAGINA', 'PÁGINA',
             'MOVIMENTA')

RE_LETRA = re.compile(r'[A-ZÀ-Ýa-zà-ý]')
RE_VOCAB = re.compile(r'EXTRATO|CONTA|SALDO|LAN[ÇC]AMENTO|HIST[OÓ]RICO|DATA|VALOR|'
                      r'AG[EÊ]NCIA|CR[EÉ]DITO|D[EÉ]BITO|BENEF[IÍ]CIO|COMPET[EÊ]NCIA|'
                      r'FATURA|TARIFA|PAGAMENTO', re.I)

def texto_utilizavel(txt):
    """Ter caractere não é ter texto LEGÍVEL.

    Porta a heurística que a jarvisIV pôs no `index.html` (`textoUtilizavel`). Existe por
    um caso real: `<extrato de referencia> EXTRATO.pdf`, 21 páginas de extrato, tem camada de texto com
    a tabela de caracteres da fonte quebrada — "conta corrente" sai como `¤°¯µ¢ ¤°³³¦¯µ¦`.
    O leitor aceitava isso como texto válido e devolvia ZERO lançamento, calado: o pior
    modo de falha deste projeto, porque a advogada lê como "cliente sem desconto".

    Duas portas: letras latinas têm de dominar o texto (cifra de fonte joga a proporção
    para baixo) e ao menos uma palavra do vocabulário bancário tem de aparecer."""
    amostra = (txt or '')[:4000]
    total = len(re.sub(r'\s', '', amostra))
    if not total:
        return False
    # TERCEIRA porta, acrescentada em 20/08 por um caso que furou as outras duas: a p13 do
    # `<extrato de referencia> EXTRATO.pdf` tem a fonte quebrada E uma palavra legivel ("agência") solta,
    # entao o vocabulario casava e a proporcao de letras dava 0,299 — passava. O que a
    # denuncia e outra coisa: 17% dos caracteres sao de CONTROLE C0. Camada de texto de
    # verdade nao emite \x03 nem \x1e; cifra de fonte emite. Acima de 2% nao e texto.
    ctl = len(re.findall(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', amostra))
    if ctl / total > 0.02:
        return False
    if len(RE_LETRA.findall(amostra)) / total < 0.25:
        return False
    return bool(RE_VOCAB.search(amostra))

def _eh_inss(doc):
    """Histórico de Créditos do INSS — layout com código de rubrica no início da
    linha. Varre as primeiras páginas (a 1ª pode ser capa escaneada)."""
    t = ''
    for i in range(min(4, len(doc))):
        t += (doc[i].get_text('text') or '').upper()
        if len(t) > 300:
            break
    return any(k in t for k in (
        'INSTITUTO NACIONAL', 'HISTORICO DE CREDITOS', 'HISTÓRICO DE CRÉDITOS',
        'MR DO PERIODO', 'COMPETENCIA', 'NIT'))

def _num(s):
    try:
        return abs(float(s.replace('.', '').replace(',', '.')))
    except Exception:
        return None

def _data_iso_ok(dd, mm, yy):
    yy = ('19' if int(yy) >= 70 else '20') + yy if len(yy) == 2 else yy
    d, m = int(dd), int(mm)
    if not (1 <= d <= 31 and 1 <= m <= 12):
        return None
    return "%02d/%02d/%s" % (d, m, yy)   # DD/MM/AAAA (formato do app)

def _lanc_de_linhas(linhas, inss=False, fatura=None):
    """linhas = lista de strings em ordem de leitura. Extrai lançamentos.
    Regra: mantém a última data vista; toda linha com valor monetário emite um
    lançamento (valor = penúltimo número quando há 2+, pois o último é o saldo).

    INSS: exige código de rubrica (\\d{3}) no início — descarta cabeçalho, resumo
    de competência e valor bruto (ex.: '101 VALOR TOTAL DE MR', DIP), que inflavam
    o total. Código 1xx é crédito (bruto/13º), não desconto."""
    itens = []
    ult_data = None
    for txt in linhas:
        up = txt.upper()
        dm = RE_DATA.search(txt)
        if dm:
            di = _data_iso_ok(*dm.groups())
            # data de cabeçalho NÃO vira data de lançamento (ver comentário em CABECALHO)
            if di and not any(k in up for k in CABECALHO):
                ult_data = di
        # rodapé/totalizador: testa também com as letras espaçadas compactadas
        if any(k in up for k in NAO_LANC) or any(k in RE_ESPACADO.sub('', up)
                                                 for k in ('SALDO',)):
            continue
        vs = RE_VAL.findall(txt)
        if fatura is not None:
            # FATURA: exige data e valor na MESMA linha. A p1 é tabela de tarifas — 51
            # valores, nenhuma data — e cairia inteira como "lançamento" sem esta regra.
            if not vs:
                continue
            dd = RE_DDMM.search(txt)
            if not dd and not dm:
                continue
            ano, mes_venc = fatura
            if dm:
                di = _data_iso_ok(*dm.groups())
                if not di:
                    continue
            else:
                mes = int(dd.group(2))
                # compra de dezembro em fatura de janeiro: ano anterior
                a = ano - 1 if (mes_venc and mes > mes_venc) else ano
                di = _data_iso_ok(dd.group(1), dd.group(2), str(a))
                if not di:
                    continue
            # sinal INVERTIDO em relação a extrato: '-' na fatura é pagamento (crédito),
            # positivo é cobrança. Reaproveitar o ramo genérico aqui inverteria tudo.
            bruto = vs[-1]
            neg = ('-R$' in txt.replace(' ', '')) or ('-' + bruto in txt.replace(' ', ''))
            valor = _num(bruto)
            if valor is None or valor < 0.01 or valor > 500000:
                continue
            desc = txt
            if dm:
                desc = desc.replace(dm.group(0), ' ')
            if dd:
                desc = desc.replace(dd.group(0), ' ')
            for v in vs:
                desc = desc.replace(v, ' ')
            desc = re.sub(r'R\$|\s+', ' ', desc).strip().upper() or '(SEM DESCRICAO)'
            itens.append({'data': di, 'desc': desc, 'valor': valor,
                          'tipo': 'C' if neg else 'D'})
            continue
        if not vs or not ult_data:
            continue
        if inss:
            m = RE_COD.match(txt)
            if not m:
                continue   # sem código de rubrica = cabeçalho/resumo, não é lançamento
            # Duas evidências, nesta ordem: código 1xx OU a descrição dizendo que é
            # pagamento de benefício. Só o código falha: "218 SALARIO PAGO COMPETENCIAS
            # ANTERIORES" é crédito com código 2xx (achado da jarvisIV/Cortanna, 20/08).
            # Sem a tabela oficial do INSS, a descrição é a evidência que o documento dá.
            tipo = 'C' if (m.group(1)[0] == '1' or RE_BENEF.search(up)) else 'D'
        else:
            # ordem de evidência: (+)/(-) do BB -> D/C no fim -> padrão.
            sb = RE_SINAL_BB.search(txt)
            cd = RE_CD.search(txt)
            if sb:
                tipo = 'C' if sb.group(1) == '+' else 'D'
            elif cd:
                tipo = cd.group(1)
            else:
                # DÍVIDA CONHECIDA: em layout de COLUNAS (Bradesco, Itaú) o valor vem sem
                # sinal e quem diz débito/crédito é a banda de x — que este leitor joga
                # fora ao reduzir a página a strings. O padrão 'D' acerta nesses extratos
                # porque eles listam sobretudo saída, mas é acidente, não regra. O genérico
                # precisa virar parser geométrico (invariante 6 do AGENTS.md). Até lá, o
                # lançamento sai marcado para não sumir a incerteza.
                tipo = 'D'
        valor = _num(vs[-2] if len(vs) >= 2 else vs[-1])
        if valor is None or valor < 0.01 or valor > 500000:
            continue
        # descrição = texto sem data, sem valores, sem D/C solto
        desc = txt
        if dm:
            desc = desc.replace(dm.group(0), ' ')
        for v in vs:
            desc = desc.replace(v, ' ')
        desc = re.sub(r'(?:^|\s)[DC]\s*$', ' ', desc)
        desc = re.sub(r'\s+', ' ', desc).strip().upper()
        if not desc:
            desc = '(SEM DESCRICAO)'
        it = {'data': ult_data, 'desc': desc, 'valor': valor, 'tipo': tipo}
        if not inss and not sb and not cd:
            it['sem_sinal'] = True
        # LINHA PARTIDA: no OCR e no BB a descrição e o valor caem em linhas separadas, e o
        # laço emitia as duas — mesmo valor, uma sem descrição. Funde só quando são
        # ADJACENTES, mesma data, mesmo valor, e UMA DELAS não tem descrição. Não é
        # deduplicação por conteúdo (proibida, F2/invariante 2): cobrança repetida de
        # verdade tem descrição nas duas linhas e continua saindo duas vezes.
        vazia = ('(SEM DESCRICAO)', '-', '', '(+)', '(-)')
        if itens:
            ant = itens[-1]
            if (ant['data'] == it['data'] and abs(ant['valor'] - it['valor']) < 0.005
                    and ((ant['desc'] in vazia) != (it['desc'] in vazia))):
                if ant['desc'] in vazia:
                    ant.update(desc=it['desc'], tipo=it['tipo'])
                    ant.pop('sem_sinal', None) if not it.get('sem_sinal') else None
                continue
        itens.append(it)
    return itens

# --------------------------------------------------------------------------
def _agrupar_linhas(palavras, tol=3):
    """Agrupa palavras (x0,y0,...,texto) em LINHAS da tabela por proximidade de Y,
    ordenando por X dentro da linha. É o que reconstrói a linha 'data desc valor
    saldo' — o get_text('dict') quebra por célula e perde a descrição."""
    palavras = sorted(palavras, key=lambda w: (round(w[1] / tol), w[0]))
    linhas, cur, cy = [], None, None
    for w in palavras:
        y = w[1]
        if cur is None or abs(y - cy) > tol:
            cur = []; linhas.append(cur); cy = y
        cur.append((w[0], w[4]))
    out = []
    for row in linhas:
        row.sort(key=lambda t: t[0])
        txt = ' '.join(t[1] for t in row).strip()
        if txt:
            out.append(txt)
    return out

def linhas_texto(page):
    """Linhas de uma página COM texto, reconstruídas por coordenada."""
    return _agrupar_linhas(page.get_text('words'))

_OCR = None
def _get_ocr():
    """PaddleOCR 3.x. oneDNN/mkldnn quebra a inferência no CPU Windows
    (ConvertPirAttribute2RuntimeAttribute) — por isso desligamos via flag."""
    global _OCR
    if _OCR is None:
        os.environ.setdefault('FLAGS_use_mkldnn', '0')
        from paddleocr import PaddleOCR
        try:
            _OCR = PaddleOCR(lang='pt', enable_mkldnn=False)
        except TypeError:
            _OCR = PaddleOCR(lang='pt')
    return _OCR

def linhas_ocr(page, dpi=200):
    """Linhas de uma página ESCANEADA via PaddleOCR (API predict do 3.x)."""
    import numpy as np, io
    from PIL import Image
    ocr = _get_ocr()
    pix = page.get_pixmap(dpi=dpi)
    arr = np.array(Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB'))
    res = list(ocr.predict(arr))
    if not res:
        return []
    o = res[0]
    textos = list(o['rec_texts'])
    polys = list(o['rec_polys'])
    palavras = []
    for t, poly in zip(textos, polys):
        xs = [float(p[0]) for p in poly]
        ys = [float(p[1]) for p in poly]
        palavras.append((min(xs), min(ys), max(xs), max(ys), t))
    return _agrupar_linhas(palavras, tol=10)

def ler_pdf(caminho, ano_forcado=None):
    """Duas passadas: primeiro reúne as linhas de todas as páginas (texto ou OCR),
    depois decide o escopo e extrai.

    A ordem importa: em PDF 100% escaneado, o escopo NÃO pode ser decidido pelo texto
    nativo — ele não existe. O extrato de aplicativo (`<extrato de referencia> - EXTRATOS.pdf`) só se
    revela DEPOIS do OCR, e decidindo antes o arquivo caía no escopo genérico, que exige
    DD/MM/AAAA na linha, e devolvia ZERO — 5 páginas e R$ 162,00 de tarifa perdidos calados.
    """
    import pymupdf
    doc = pymupdf.open(caminho)
    paginas, paginas_ocr, paginas_txt = [], 0, 0
    for page in doc:
        txt = page.get_text('text').strip()
        if len(txt) > 40 and not texto_utilizavel(txt):
            # tem caractere, mas não é texto: fonte sem mapa Unicode. Vai para OCR.
            sys.stderr.write('  ! p%d: camada de texto ilegivel (fonte sem mapa Unicode) '
                             '-> OCR' % (page.number + 1) + chr(10))
            txt = ''
        if len(txt) > 40:
            paginas.append(('texto', linhas_texto(page))); paginas_txt += 1
        else:
            try:
                paginas.append(('ocr', linhas_ocr(page))); paginas_ocr += 1
            except ImportError:
                paginas_ocr += 1
                continue   # PaddleOCR ainda não instalado — pula a página
            except Exception as e:
                sys.stderr.write('  ! OCR falhou nesta pagina: %s' % e + chr(10))
                continue

    todas = [l for _, ls in paginas for l in ls]
    inss = _eh_inss(doc)
    app = _eh_app(doc, todas)
    fatura, eh_fat = None, (not inss and not app and _eh_fatura(doc))
    if eh_fat:
        ano, mes = _ano_da_fatura(doc, todas)
        if ano_forcado:
            fatura = (ano_forcado, mes)
        elif ano:
            fatura = (ano, mes)
        else:
            sys.stderr.write('  ! fatura sem mes/ano de referencia legivel: sem ano nao '
                             'datamos DD/MM (ver F6). Use --ano AAAA para '
                             'informar o ano.' + chr(10))
    escopo = 'inss' if inss else ('app' if app else ('fatura' if eh_fat else 'generico'))

    # Faturas mensais em sequência: quando o mês da página CAI em relação à anterior, virou
    # o ano. Sem isso, `--ano` aplicado igual a todas as páginas produz data impossível —
    # medido: parcela 1/5 caía em 30/11/2024 e a parcela 2/5, que é a MESMA compra na
    # fatura seguinte, caía em 30/11/2023.
    ano_ref, mes_ant = (ano_forcado or (fatura[0] if fatura else None)), None
    itens = []
    for origem, linhas in paginas:
        ref = fatura
        if eh_fat:
            mes_pag = _mes_da_pagina(linhas) or (fatura[1] if fatura else None)
            if mes_pag and mes_ant and mes_pag < mes_ant and ano_ref:
                ano_ref += 1
            if mes_pag:
                mes_ant = mes_pag
            if ano_ref and mes_pag:
                ref = (ano_ref, mes_pag)
        lote = _lanc_de_app(linhas) if app else _lanc_de_linhas(linhas, inss, ref)
        for it in lote:
            it['origem'] = origem
            itens.append(it)
    doc.close()
    return itens, paginas_txt, paginas_ocr, escopo

# ---------------------------------------------------------------- MODO TOKENS
# Por que este modo existe, e por que ele substitui o escopo genérico:
#
# O escopo genérico deste leitor reduzia a página a linhas de texto e perdia a COLUNA.
# Em extrato de layout tabular isso não tem conserto por regex: o Bradesco tem
# Crédito/Débito/Saldo e quem diz de que lado o valor está é a banda de x. Medido em
# 20/08: Bradesco 3,0x o débito real, Itaú 2,0x (coluna de saldo somada junto), BB 0,8x.
#
# Os seis parsers geométricos já existem, verificados, no index.html — e as baselines do
# harness (`_harness/harness_reais.mjs`) são produzidas alimentando ESSES parsers com
# token+coordenada extraído por PyMuPDF (`_harness/dump_reais.py`). Este modo leva o mesmo
# caminho para dentro do app: o Python entrega token com coordenada, o JS decide. Um
# conjunto de parsers, não dois — a divergência entre duas implementações era o bug.
#
# Convenção de coordenada (a mesma do PDF.js, que os parsers esperam):
#   x = borda esquerda do span, em pontos de PDF
#   y = medido de BAIXO para cima  ->  y = altura_da_pagina - y1
# PyMuPDF mede y de cima para baixo; inverter aqui é obrigatório, senão a ordenação por y
# sai espelhada e o agrupamento em linhas junta tokens de linhas diferentes.

MIN_TEXTO_PAG = 30          # menos que isso na página: sem camada de texto útil
OCR_CONF_MIN = 0.30         # espelha OCR_CONF_MIN=30 do index.html


def _tokens_texto(pg):
    """Token da camada de texto, no contrato do PDF.js."""
    h = pg.rect.height
    out = []
    for b in pg.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for sp in l['spans']:
                if not sp['text'].strip():
                    continue
                x0, y0, x1, y1 = sp['bbox']
                out.append({'str': sp['text'], 'x': round(x0, 2), 'y': round(h - y1, 2)})
    return out


def _motor_ocr():
    """PaddleOCR local. `FLAGS_use_mkldnn=0` e obrigatorio: com onednn ligado o processo
    morre sem excecao nesta maquina (Windows, CPU) — medido em 19/08."""
    os.environ.setdefault('FLAGS_use_mkldnn', '0')
    import warnings
    warnings.filterwarnings('ignore')
    try:
        from paddleocr import PaddleOCR
    except Exception:
        return None
    # `enable_mkldnn=False` no CONSTRUTOR e o que funciona: a variavel de ambiente
    # FLAGS_use_mkldnn / FLAGS_use_onednn NAO desliga o onednn no Paddle 3.x com PIR, e o
    # predict morre em ConvertPirAttribute2RuntimeAttribute (onednn_instruction.cc:118).
    # Medido em 20/08 nesta maquina: sem este parametro, 0 token em 5 paginas, sem erro
    # visivel no OCR — o que e pior que falhar, porque parece pagina em branco.
    for kw in ({'lang': 'pt', 'enable_mkldnn': False,
                'use_doc_orientation_classify': False,
                'use_doc_unwarping': False, 'use_textline_orientation': False},
               {'lang': 'pt', 'enable_mkldnn': False},
               {'lang': 'pt'}, {}):
        try:
            return PaddleOCR(**kw)
        except Exception:
            continue
    return None


def _tokens_ocr(motor, pg, escala=3.0):
    """Token de pagina escaneada, no MESMO contrato. escala 3.0 ~ 300 dpi: minimo para o
    digito de centavo. A conversao de y usa a altura em PIXEL do render, nao a da pagina,
    porque a bbox do OCR vem em pixel."""
    import numpy as np, pymupdf
    pix = pg.get_pixmap(matrix=pymupdf.Matrix(escala, escala))
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    if pix.n == 4:
        img = img[:, :, :3]
    res = None
    for chamada in (lambda: motor.predict(img), lambda: motor.ocr(img)):
        try:
            res = chamada()
            break
        except Exception:
            continue
    out = []
    if not res:
        return out
    for pag in (res if isinstance(res, list) else [res]):
        if isinstance(pag, dict):                                   # PaddleOCR 3.x
            txts = pag.get('rec_texts') or []
            scs = pag.get('rec_scores') or [1.0] * len(txts)
            pol = pag.get('rec_polys') or pag.get('dt_polys') or []
            for t, c, p in zip(txts, scs, pol):
                t = (t or '').strip()
                if not t or float(c) < OCR_CONF_MIN:
                    continue
                xs = [float(pt[0]) for pt in p]
                ys = [float(pt[1]) for pt in p]
                out.append({'str': t, 'x': round(min(xs) / escala, 2),
                            'y': round((pix.height - max(ys)) / escala, 2),
                            'conf': round(float(c) * 100, 1)})
        elif isinstance(pag, list):                                 # PaddleOCR 2.x
            for linha in (pag or []):
                try:
                    t = (linha[1][0] or '').strip()
                    c = float(linha[1][1])
                    if not t or c < OCR_CONF_MIN:
                        continue
                    xs = [float(pt[0]) for pt in linha[0]]
                    ys = [float(pt[1]) for pt in linha[0]]
                    out.append({'str': t, 'x': round(min(xs) / escala, 2),
                                'y': round((pix.height - max(ys)) / escala, 2),
                                'conf': round(c * 100, 1)})
                except Exception:
                    pass
    return out


def _cache_ocr(caminho):
    """Cache de OCR por pagina, ao lado do PDF.

    Existe porque OCR de 21 paginas leva ~11 min e corrida longa morre: duas vezes em
    20/08 o processo foi encerrado no meio e o trabalho inteiro se perdeu. Guardando por
    pagina, a corrida seguinte pula o que ja foi lido e termina em minutos. A chave inclui
    tamanho e mtime do PDF: arquivo trocado invalida o cache em vez de devolver token de
    outro documento — que seria o pior erro possivel aqui.
    """
    alvo = os.path.splitext(caminho)[0] + '.ocrcache.json'
    st = os.stat(caminho)
    chave = '%d:%d' % (st.st_size, int(st.st_mtime))
    dados = {}
    if os.path.exists(alvo):
        try:
            with io.open(alvo, encoding='utf-8') as fh:
                d = json.load(fh)
            if d.get('chave') == chave:
                dados = {int(k): v for k, v in (d.get('paginas') or {}).items()}
        except Exception:
            dados = {}
    return alvo, chave, dados


def _grava_cache(alvo, chave, dados):
    with io.open(alvo, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps({'chave': chave,
                             'paginas': {str(k): v for k, v in dados.items()}},
                            ensure_ascii=False))


def exportar_tokens(caminho, com_ocr=True):
    """Escreve `<nome>.tokens.json` para o app carregar. Pagina com camada de texto
    utilizavel sai pelo texto; o resto sai por OCR, marcado em `ocr`, para o app poder
    exibir `_ocr:true` (invariante 7 — o documento alimenta pedido judicial)."""
    import pymupdf
    doc = pymupdf.open(caminho)
    motor, paginas, pag_ocr, pag_txt = None, [], [], 0
    cache_alvo, cache_chave, cache = _cache_ocr(caminho)
    reaproveitadas = 0
    for i, pg in enumerate(doc):
        toks = _tokens_texto(pg)
        bruto = ''.join(t['str'] for t in toks).strip()
        # `texto_utilizavel` pega o caso do CMap quebrado: ha texto, mas nao e linguagem
        # ("¦®ªµª¥°¦®" em vez de "emitido em"). Sem esta porta o arquivo sai com tokens
        # ilegiveis e o parser devolve zero em silencio.
        if len(bruto) >= MIN_TEXTO_PAG and texto_utilizavel(bruto):
            paginas.append(toks)
            pag_txt += 1
            continue
        if i + 1 in cache:
            paginas.append(cache[i + 1])
            pag_ocr.append(i + 1)
            reaproveitadas += 1
            continue
        if not com_ocr:
            paginas.append([])
            pag_ocr.append(i + 1)
            continue
        if motor is None:
            motor = _motor_ocr()
            if motor is None:
                sys.stderr.write('  ! PaddleOCR nao iniciou: paginas de imagem vao '
                                 'vazias\n')
                com_ocr = False
                paginas.append([])
                pag_ocr.append(i + 1)
                continue
        sys.stderr.write('  ocr pagina %d/%d...\r' % (i + 1, doc.page_count))
        toks_ocr = _tokens_ocr(motor, pg)
        cache[i + 1] = toks_ocr
        _grava_cache(cache_alvo, cache_chave, cache)   # grava a cada pagina, nao no fim
        paginas.append(toks_ocr)
        pag_ocr.append(i + 1)
    n = doc.page_count
    # Nem todo documento e para o caminho de tokens, e sair calado com JSON vazio (ou com
    # tokens que nenhum parser reconhece) e pior que falhar. Os parsers geometricos do app
    # leem extrato BANCARIO tabular. Print de aplicativo, contracheque do INSS e fatura
    # tem estrutura propria e sao lidos aqui, por escopo dedicado, com saida em CSV.
    # Medido em 20/08: `<extrato de referencia> - EXTRATOS.pdf` (print de app) da 0 lancamento pelos
    # tokens e 13 pelo escopo APP.
    txt = ' '.join(t['str'] for p in paginas for t in p).upper()
    rota = None
    if _eh_inss(doc):
        rota = 'INSS'
    elif RE_DATA_EXT.search(txt) and ('SALDO DO DIA' in txt or 'LANCAMENTOS' in txt
                                     or 'LANÇAMENTOS' in txt):
        rota = 'extrato de APLICATIVO'
    elif sum(1 for m in FAT_MARCAS if m in txt) >= 2:
        rota = 'FATURA de cartao'
    doc.close()
    saida = os.path.splitext(caminho)[0] + '.tokens.json'
    with io.open(saida, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps({'arquivo': os.path.basename(caminho), 'paginas': paginas,
                             'ocr': pag_ocr}, ensure_ascii=False))
    tot = sum(len(p) for p in paginas)
    print('%-44s %3d pag  %6d tokens  (texto:%d ocr:%d)  -> %s'
          % (os.path.basename(caminho)[:42], n, tot, pag_txt, len(pag_ocr),
             os.path.basename(saida)))
    if reaproveitadas:
        print('    (%d pagina(s) de OCR vieram do cache)' % reaproveitadas)
    if rota:
        print('    ! este arquivo e %s, NAO extrato bancario tabular. O caminho de '
              'tokens nao le esse layout.' % rota)
        print('    > use:  python ler_extrato.py "%s"   e carregue o CSV no app'
              % os.path.basename(caminho))
    elif tot == 0:
        print('    ! nenhum token extraido: pagina sem texto e OCR nao reconheceu nada. '
              'Verifique a nitidez do PDF.')
    return saida


def escrever_csv(itens, caminho, arquivo):
    with open(caminho, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f, delimiter=';')
        w.writerow(['data', 'descricao', 'valor', 'tipo', 'origem', 'arquivo'])
        for it in itens:
            w.writerow([it['data'], it['desc'],
                        ('%.2f' % it['valor']).replace('.', ','),
                        it['tipo'], it['origem'], arquivo])

def main(args):
    if not args:
        print(__doc__); return 1
    ano_forcado = None
    if '--tokens' in args:
        # Extrato bancario sai como token+coordenada, nao como CSV: os parsers geometricos
        # que sabem ler coluna estao no index.html (ver comentario do modo).
        args = [a for a in args if a != '--tokens']
        sem_ocr = '--sem-ocr' in args
        args = [a for a in args if a != '--sem-ocr']
        alvos = [a for a in args if not a.startswith('--')]
        if not alvos:
            print('uso: python ler_extrato.py --tokens <arquivo.pdf> [--sem-ocr]')
            return 1
        for a in alvos:
            try:
                exportar_tokens(a, com_ocr=not sem_ocr)
            except Exception as e:
                print('  ! %s: %s' % (os.path.basename(a), e))
        return 0
    if '--ano' in args:
        k = args.index('--ano')
        try:
            ano_forcado = int(args[k + 1])
        except (IndexError, ValueError):
            print('--ano exige o ano com 4 digitos, ex.: --ano 2024'); return 1
        args = args[:k] + args[k + 2:]
    todos = []
    for caminho in args:
        nome = os.path.basename(caminho)
        try:
            itens, ptxt, pocr, escopo = ler_pdf(caminho, ano_forcado)
        except Exception as e:
            print('ERRO %s: %s' % (nome, e)); continue
        saida = os.path.splitext(caminho)[0] + '.lancamentos.csv'
        escrever_csv(itens, saida, nome)
        for it in itens:
            it['arquivo'] = nome
        todos += itens
        # ZERO precisa de MOTIVO DECLARADO (regra proposta pela jarvisIV, 11:20): zero
        # silencioso foi o que fez 21 paginas de extrato real passarem despercebidas.
        alerta = ''
        if not itens:
            alerta = {'fatura': '  <- FATURA DE CARTAO sem mes/ano de referencia: nao datavel',
                      'app': '  <- extrato de aplicativo sem lancamento legivel',
                      'inss': '  <- INSS sem linha com codigo de rubrica',
                      'generico': '  <- ATENCAO: zero sem motivo conhecido, CONFERIR'
                      }.get(escopo, '')
        print('%-40s  %3d lancts  (texto:%d pag  ocr:%d pag  escopo:%s)  -> %s%s'
              % (nome[:40], len(itens), ptxt, pocr, escopo,
                 os.path.basename(saida), alerta))
    if len(args) > 1:
        escrever_csv(todos, 'lancamentos.csv', 'varios')
        print('--- juntos: %d lancts em lancamentos.csv' % len(todos))
    return 0

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
