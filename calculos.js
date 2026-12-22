// calculos.js — regras e contas do app, sem tela e sem banco de dados.
// Fica separado para rodar também no service worker e nos testes do Node (testes/calculos.test.mjs).

// ============================================================ constantes

export const COMBUSTIVEIS = { etanol: 'Etanol', gasolina: 'Gasolina', mistura: 'Mistura' };
export const TANQUE_LITROS = 40;     // capacidade do tanque do Honda WR-V
const LITROS_MAXIMO = 60;            // acima disso é erro de digitação (vírgula esquecida)
const PRECO_LITRO_MAXIMO = 20;       // R$/L acima disso também
const JANELA_MEDIA_MOVEL = 3;        // trechos considerados na média móvel do consumo
const EMPATE = 0.01;                 // diferença de custo por km abaixo de 1% = tanto faz

// Tipos de lembrete. "renova" diz de onde sai o próximo vencimento quando o lembrete é concluído:
//  - 'servico':    da data/km em que o serviço foi feito (revisão, troca de óleo, pneus...)
//  - 'vencimento': do vencimento anterior (IPVA, licenciamento e seguro têm data fixa no ano)
export const TIPOS_LEMBRETE = {
  revisao:       { nome: 'Revisão',       renova: 'servico',    porKm: true,  meses: 12,   km: 10000, avisoDias: 30, avisoKm: 1000 },
  ipva:          { nome: 'IPVA',          renova: 'vencimento', porKm: false, meses: 12,   km: null,  avisoDias: 15, avisoKm: null },
  licenciamento: { nome: 'Licenciamento', renova: 'vencimento', porKm: false, meses: 12,   km: null,  avisoDias: 30, avisoKm: null },
  seguro:        { nome: 'Seguro',        renova: 'vencimento', porKm: false, meses: 12,   km: null,  avisoDias: 30, avisoKm: null },
  outro:         { nome: 'Outro',         renova: 'servico',    porKm: true,  meses: null, km: null,  avisoDias: 15, avisoKm: 500 },
};

export const PERIODOS = {
  '30d': 'Últimos 30 dias',
  '3m': 'Últimos 3 meses',
  '12m': 'Últimos 12 meses',
  ano: 'Este ano',
  tudo: 'Tudo',
};

const LOJAS = ['abastecimentos', 'servicos', 'lembretes'];

function falhar(mensagem) {
  throw new Error(mensagem);
}

// ============================================================ formatação (pt-BR)

const formatadores = new Map();
export function fmtNum(n, casas = 0) {
  if (!formatadores.has(casas)) {
    formatadores.set(casas, new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
  }
  return formatadores.get(casas).format(n);
}
export const fmtReais = (n) => `R$ ${fmtNum(n, 2)}`;
export const fmtKm = (n) => `${fmtNum(n, 0)} km`;
// Preço por litro: 3 casas só quando a bomba usa a terceira (ex.: 5,899).
export const fmtPreco = (n) => `R$ ${fmtNum(n, Math.round(n * 1000) % 10 === 0 ? 2 : 3)}`;
export const plural = (n, palavra) => `${n} ${palavra}${n === 1 ? '' : 's'}`;

export function fmtData(iso) {
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function fmtMes(chave) {   // 'AAAA-MM' → 'mar/26'
  const [ano, mes] = chave.split('-');
  return `${NOMES_MES[Number(mes) - 1]}/${ano.slice(2)}`;
}

// Número para pôr de volta num campo de formulário ("4,59").
export const paraCampo = (n, casas) => n.toFixed(casas).replace('.', ',');

// ============================================================ leitura do que foi digitado

// Decimal no jeito brasileiro: "4,59", "1.234,56" ou "4.59". Vazio → null; inválido → NaN.
export function lerDecimal(texto) {
  const t = String(texto ?? '').trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (t === '') return null;
  const normal = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  return /^\d+(\.\d+)?$/.test(normal) ? Number(normal) : NaN;
}

// Inteiro (km): aceita "45.230" e "45230". Vazio → null; inválido → NaN.
export function lerInteiro(texto) {
  const t = String(texto ?? '').trim().replace(/[.\s]/g, '');
  if (t === '') return null;
  return /^\d+$/.test(t) ? Number(t) : NaN;
}

// ============================================================ datas (sempre 'AAAA-MM-DD', sem fuso)

const doisDigitos = (n) => String(n).padStart(2, '0');
const isoUTC = (d) => `${d.getUTCFullYear()}-${doisDigitos(d.getUTCMonth() + 1)}-${doisDigitos(d.getUTCDate())}`;

export function hojeISO(agora = new Date()) {
  return `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
}

function diaAbsoluto(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return Date.UTC(a, m - 1, d) / 86_400_000;
}

export const diasEntre = (de, ate) => diaAbsoluto(ate) - diaAbsoluto(de);
export const somarDias = (iso, dias) => isoUTC(new Date((diaAbsoluto(iso) + dias) * 86_400_000));

export function dataValida(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d));
  return data.getUTCFullYear() === a && data.getUTCMonth() === m - 1 && data.getUTCDate() === d;
}

// Soma meses mantendo o dia; se o mês não tem esse dia, cai no último (31/01 + 1 mês = 28/02).
export function somarMeses(iso, meses) {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimoDia));
  return isoUTC(alvo);
}

// ============================================================ validação dos registros

const arred = (n, casas) => Math.round(n * 10 ** casas) / 10 ** casas;

function numero(valor, nome) {
  if (valor === null || valor === undefined || valor === '') falhar(`${nome}: campo obrigatório.`);
  if (typeof valor !== 'number' || !Number.isFinite(valor)) falhar(`${nome}: número inválido.`);
  return valor;
}

function inteiroOpcional(valor, nome) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (!Number.isInteger(valor) || valor <= 0) falhar(`${nome}: número inteiro maior que zero.`);
  return valor;
}

function inteiroAviso(valor, nome) {
  if (!Number.isInteger(valor) || valor < 0) falhar(`${nome}: número inteiro (zero ou mais).`);
  return valor;
}

function dataPassada(data, hoje) {
  if (!dataValida(data)) falhar('Data inválida.');
  if (data > hoje) falhar('A data está no futuro.');
  return data;
}

// Monta e valida um abastecimento. Recebe litros e o preço por litro OU o total; calcula o outro.
// "outros" são os abastecimentos já salvos, para conferir se o odômetro é crescente.
export function prepararAbastecimento(entrada, outros, hoje) {
  const data = dataPassada(entrada.data, hoje);
  const km = numero(entrada.km, 'Odômetro');
  if (!Number.isInteger(km) || km <= 0) falhar('Odômetro: os km do painel, número inteiro maior que zero.');
  const litros = numero(entrada.litros, 'Litros');
  if (litros <= 0) falhar('Litros: precisa ser maior que zero.');
  if (litros > LITROS_MAXIMO) {
    falhar(`Litros: ${fmtNum(litros, 2)} L não cabe no tanque do WR-V (${TANQUE_LITROS} L). Confira a vírgula.`);
  }

  const temPreco = entrada.precoLitro !== null && entrada.precoLitro !== undefined;
  const temTotal = entrada.total !== null && entrada.total !== undefined;
  if (!temPreco && !temTotal) falhar('Informe o preço por litro ou o valor total.');
  const precoLitro = temPreco ? numero(entrada.precoLitro, 'Preço por litro') : arred(numero(entrada.total, 'Valor total') / litros, 3);
  const total = temTotal ? numero(entrada.total, 'Valor total') : arred(litros * precoLitro, 2);
  if (precoLitro <= 0 || precoLitro > PRECO_LITRO_MAXIMO) {
    falhar(`Preço por litro fora do normal (${fmtPreco(precoLitro)}). Confira a vírgula.`);
  }
  // Só acontece com backup editado à mão: os dois valores vieram e não batem.
  if (temPreco && temTotal && Math.abs(litros * precoLitro - total) > Math.max(0.05, total * 0.005)) {
    falhar(`Litros × preço (${fmtReais(litros * precoLitro)}) não bate com o total (${fmtReais(total)}).`);
  }

  if (!Object.hasOwn(COMBUSTIVEIS, entrada.combustivel)) falhar('Escolha o combustível.');
  if (typeof entrada.cheio !== 'boolean') falhar('Diga se o tanque foi cheio ou parcial.');

  const registro = { data, km, litros, precoLitro, total, combustivel: entrada.combustivel, cheio: entrada.cheio };
  if (entrada.id !== null && entrada.id !== undefined) registro.id = entrada.id;
  conferirOdometro(registro, outros);
  return registro;
}

// Odômetro crescente no tempo: ordenando por data (e km no mesmo dia), cada km é maior que o anterior.
// Como os já salvos estão em ordem, basta olhar os vizinhos do novo registro.
function conferirOdometro(novo, outros) {
  const lista = [...outros.filter((o) => o.id !== novo.id), novo]
    .sort((a, b) => a.data.localeCompare(b.data) || a.km - b.km);
  const i = lista.indexOf(novo);
  const anterior = lista[i - 1];
  const seguinte = lista[i + 1];
  if (anterior && anterior.km >= novo.km) {
    falhar(`Odômetro ${fmtKm(novo.km)}: precisa ser maior que o do abastecimento de ${fmtData(anterior.data)} (${fmtKm(anterior.km)}).`);
  }
  if (seguinte && seguinte.km <= novo.km) {
    falhar(`Odômetro ${fmtKm(novo.km)}: precisa ser menor que o do abastecimento de ${fmtData(seguinte.data)} (${fmtKm(seguinte.km)}), que é depois.`);
  }
}

export function prepararServico(entrada, hoje) {
  const data = dataPassada(entrada.data, hoje);
  const km = numero(entrada.km, 'Km');
  if (!Number.isInteger(km) || km < 0) falhar('Km: número inteiro (zero ou mais).');
  const descricao = String(entrada.descricao ?? '').trim();
  if (!descricao) falhar('Descreva o serviço.');
  const custo = numero(entrada.custo, 'Custo');
  if (custo < 0) falhar('Custo: não pode ser negativo.');
  const registro = { data, km, descricao, custo: arred(custo, 2) };
  if (entrada.id !== null && entrada.id !== undefined) registro.id = entrada.id;
  return registro;
}

export function prepararLembrete(entrada) {
  if (!Object.hasOwn(TIPOS_LEMBRETE, entrada.tipo)) falhar('Escolha o tipo do lembrete.');
  const tipo = TIPOS_LEMBRETE[entrada.tipo];
  const titulo = String(entrada.titulo ?? '').trim();
  if (!titulo) falhar('Dê um nome ao lembrete.');
  const dataAlvo = entrada.dataAlvo || null;
  if (dataAlvo !== null && !dataValida(dataAlvo)) falhar('Data de vencimento inválida.');
  const kmAlvo = tipo.porKm ? inteiroOpcional(entrada.kmAlvo, 'Km do vencimento') : null;
  if (dataAlvo === null && kmAlvo === null) {
    falhar(tipo.porKm ? 'Informe a data ou o km do vencimento.' : 'Informe a data de vencimento.');
  }
  const registro = {
    tipo: entrada.tipo,
    titulo,
    dataAlvo,
    kmAlvo,
    intervaloMeses: inteiroOpcional(entrada.intervaloMeses, 'Repetir a cada (meses)'),
    intervaloKm: tipo.porKm ? inteiroOpcional(entrada.intervaloKm, 'Repetir a cada (km)') : null,
    avisoDias: inteiroAviso(entrada.avisoDias, 'Avisar com quantos dias'),
    avisoKm: tipo.porKm ? inteiroAviso(entrada.avisoKm, 'Avisar com quantos km') : null,
  };
  if (entrada.id !== null && entrada.id !== undefined) registro.id = entrada.id;
  return registro;
}

// ============================================================ consumo (método tanque a tanque)

const porKm = (a, b) => a.km - b.km;

// Trecho = do enchimento de um tanque cheio até o próximo tanque cheio.
//   km/l = km rodados ÷ litros colocados depois do primeiro cheio (parciais + o cheio que fecha).
// O combustível do trecho é o que estava no tanque: o do cheio que ABRE o trecho mais os parciais
// no meio. O litro colocado no cheio que fecha só será queimado no trecho seguinte.
// Tipos diferentes no mesmo trecho = 'mistura'. Abastecimentos antes do 1º cheio não entram.
export function calcularTrechos(abastecimentos) {
  const trechos = [];
  let base = null;            // último tanque cheio
  let litros = 0;             // litros colocados desde a base
  let tipos = new Set();      // combustíveis queimados no trecho em andamento
  for (const a of [...abastecimentos].sort(porKm)) {
    if (base) litros += a.litros;
    if (!a.cheio) {
      if (base) tipos.add(a.combustivel);
      continue;
    }
    if (base) {
      const km = a.km - base.km;
      trechos.push({
        inicio: base,
        fim: a,
        km,
        litros,
        kmPorLitro: km / litros,
        combustivel: tipos.size === 1 ? [...tipos][0] : 'mistura',
      });
    }
    base = a;
    litros = 0;
    tipos = new Set([a.combustivel]);
  }
  return trechos;
}

// Média certa de consumo = km somados ÷ litros somados (não a média dos km/l de cada trecho).
function somarTrechos(trechos) {
  const km = trechos.reduce((s, t) => s + t.km, 0);
  const litros = trechos.reduce((s, t) => s + t.litros, 0);
  return litros > 0 ? { kmPorLitro: km / litros, km, litros, trechos: trechos.length } : null;
}

export function resumoConsumo(trechos) {
  return {
    geral: somarTrechos(trechos),
    movel: somarTrechos(trechos.slice(-JANELA_MEDIA_MOVEL)),
    porTipo: Object.fromEntries(Object.keys(COMBUSTIVEIS).map((t) => [t, somarTrechos(trechos.filter((x) => x.combustivel === t))])),
  };
}

// Média móvel de cada trecho com os anteriores (janela de 3), para o gráfico.
export function mediaMovel(trechos) {
  return trechos.map((_, i) => somarTrechos(trechos.slice(Math.max(0, i - JANELA_MEDIA_MOVEL + 1), i + 1)).kmPorLitro);
}
export const JANELA_MOVEL = JANELA_MEDIA_MOVEL;

// ============================================================ etanol x gasolina

// Compara pelo custo por km: preço do litro ÷ km por litro MEDIDO no carro (nada de regra dos 70%).
export function compararCombustiveis(kmlEtanol, kmlGasolina, precoEtanol, precoGasolina) {
  const etanol = precoEtanol / kmlEtanol;
  const gasolina = precoGasolina / kmlGasolina;
  const diferenca = Math.abs(etanol - gasolina) / Math.max(etanol, gasolina);
  const paridade = kmlEtanol / kmlGasolina;   // ex.: 0,70 = o etanol rende 70% da gasolina
  return {
    custoKm: { etanol, gasolina },
    melhor: diferenca < EMPATE ? null : etanol < gasolina ? 'etanol' : 'gasolina',
    diferenca,
    paridade,
    precoLimiteEtanol: precoGasolina * paridade,   // acima disso a gasolina compensa
  };
}

// ============================================================ lembretes

export function kmAtual(abastecimentos, servicos) {
  const kms = [...abastecimentos, ...servicos].map((r) => r.km);
  return kms.length ? Math.max(...kms) : null;
}

// Situação de um lembrete hoje: 'ok', 'breve' (dentro da antecedência) ou 'vencido'.
export function situacaoLembrete(lembrete, km, hoje) {
  const partes = [];
  let nivel = 0;
  if (lembrete.dataAlvo) {
    const dias = diasEntre(hoje, lembrete.dataAlvo);
    nivel = Math.max(nivel, dias < 0 ? 2 : dias <= lembrete.avisoDias ? 1 : 0);
    if (dias < 0) partes.push(`venceu em ${fmtData(lembrete.dataAlvo)} (há ${plural(-dias, 'dia')})`);
    else if (dias === 0) partes.push('vence hoje');
    else partes.push(`vence em ${plural(dias, 'dia')} (${fmtData(lembrete.dataAlvo)})`);
  }
  if (lembrete.kmAlvo !== null) {
    if (km === null) {
      partes.push(`aos ${fmtKm(lembrete.kmAlvo)}`);
    } else {
      const faltam = lembrete.kmAlvo - km;
      nivel = Math.max(nivel, faltam <= 0 ? 2 : faltam <= lembrete.avisoKm ? 1 : 0);
      if (faltam < 0) partes.push(`passou ${fmtKm(-faltam)} dos ${fmtKm(lembrete.kmAlvo)}`);
      else if (faltam === 0) partes.push(`chegou aos ${fmtKm(lembrete.kmAlvo)}`);
      else partes.push(`faltam ${fmtKm(faltam)} (aos ${fmtKm(lembrete.kmAlvo)})`);
    }
  }
  return { nivel: ['ok', 'breve', 'vencido'][nivel], texto: partes.join(' · ') };
}

// Lembretes que pedem atenção, vencidos primeiro.
export function avisosPendentes(lembretes, km, hoje) {
  const peso = { vencido: 0, breve: 1 };
  return lembretes
    .map((lembrete) => ({ lembrete, situacao: situacaoLembrete(lembrete, km, hoje) }))
    .filter((a) => a.situacao.nivel !== 'ok')
    .sort((a, b) => peso[a.situacao.nivel] - peso[b.situacao.nivel]);
}

// Próximo vencimento depois de concluir com o serviço registrado. null = não repete (apagar).
export function renovarLembrete(lembrete, servico) {
  const tipo = TIPOS_LEMBRETE[lembrete.tipo];
  if (tipo.renova === 'vencimento') {
    if (!lembrete.intervaloMeses) return null;
    let data = somarMeses(lembrete.dataAlvo, lembrete.intervaloMeses);
    while (data <= servico.data) data = somarMeses(data, lembrete.intervaloMeses);   // pago com atraso de anos
    return { ...lembrete, dataAlvo: data };
  }
  if (!lembrete.intervaloMeses && !lembrete.intervaloKm) return null;
  return {
    ...lembrete,
    dataAlvo: lembrete.intervaloMeses ? somarMeses(servico.data, lembrete.intervaloMeses) : null,
    kmAlvo: lembrete.intervaloKm ? servico.km + lembrete.intervaloKm : null,
  };
}

// ============================================================ painel

export function inicioPeriodo(chave, hoje) {
  switch (chave) {
    case '30d': return somarDias(hoje, -29);
    case '3m': return somarDias(somarMeses(hoje, -3), 1);
    case '12m': return somarDias(somarMeses(hoje, -12), 1);
    case 'ano': return `${hoje.slice(0, 4)}-01-01`;
    case 'tudo': return null;
    default: return falhar(`Período desconhecido: ${chave}`);
  }
}

// Km rodados no período pelo odômetro dos abastecimentos. Se há leitura antes do início,
// o odômetro do 1º dia é interpolado entre ela e a 1ª leitura do período.
export function kmRodados(abastecimentos, inicio, fim) {
  const lista = [...abastecimentos].sort(porKm);
  const dentro = lista.filter((a) => (inicio === null || a.data >= inicio) && a.data <= fim);
  if (dentro.length === 0) return null;
  const antes = inicio === null ? undefined : lista.filter((a) => a.data < inicio).at(-1);
  const primeiro = dentro[0];
  const kmInicio = antes
    ? antes.km + (primeiro.km - antes.km) * (diasEntre(antes.data, inicio) / diasEntre(antes.data, primeiro.data))
    : primeiro.km;
  const km = Math.round(dentro.at(-1).km - kmInicio);
  return km > 0 ? km : null;
}

const somar = (lista, campo) => lista.reduce((s, r) => s + r[campo], 0);

export function resumoPeriodo(abastecimentos, servicos, inicio, hoje) {
  const dentro = (data) => (inicio === null || data >= inicio) && data <= hoje;
  const abs = abastecimentos.filter((a) => dentro(a.data));
  const sers = servicos.filter((s) => dentro(s.data));
  const combustivel = somar(abs, 'total');
  const manutencao = somar(sers, 'custo');
  const total = combustivel + manutencao;
  const km = kmRodados(abastecimentos, inicio, hoje);
  const trechos = calcularTrechos(abastecimentos).filter((t) => dentro(t.fim.data));
  return {
    combustivel,
    manutencao,
    total,
    litros: somar(abs, 'litros'),
    km,
    custoKm: km ? total / km : null,
    combustivelKm: km ? combustivel / km : null,
    trechos,
    consumo: resumoConsumo(trechos),
    meses: gastoPorMes(abs, sers, hoje),
  };
}

// Gasto de cada mês, do primeiro mês com registro até o mês atual (meses sem gasto entram zerados).
function gastoPorMes(abastecimentos, servicos, hoje) {
  const meses = new Map();
  const somarNoMes = (data, campo, valor) => {
    const chave = data.slice(0, 7);
    if (!meses.has(chave)) meses.set(chave, { mes: chave, combustivel: 0, manutencao: 0 });
    meses.get(chave)[campo] += valor;
  };
  abastecimentos.forEach((a) => somarNoMes(a.data, 'combustivel', a.total));
  servicos.forEach((s) => somarNoMes(s.data, 'manutencao', s.custo));
  if (meses.size === 0) return [];
  const lista = [];
  let mes = [...meses.keys()].sort()[0];
  const ultimo = hoje.slice(0, 7);
  while (mes <= ultimo) {
    lista.push(meses.get(mes) ?? { mes, combustivel: 0, manutencao: 0 });
    mes = somarMeses(`${mes}-01`, 1).slice(0, 7);
  }
  return lista;
}

// ============================================================ backup (JSON)

export const FORMATO_BACKUP = 1;

export function montarBackup(registros, agora = new Date()) {
  return { app: 'carro-wrv', formato: FORMATO_BACKUP, exportadoEm: agora.toISOString(), ...registros };
}

// Confere o backup inteiro com as mesmas regras do formulário. Qualquer erro cancela a importação.
export function lerBackup(objeto, hoje) {
  if (!objeto || objeto.app !== 'carro-wrv') falhar('Esse arquivo não é um backup deste app.');
  if (objeto.formato !== FORMATO_BACKUP) falhar(`Backup no formato ${objeto.formato}, este app lê o formato ${FORMATO_BACKUP}.`);
  for (const loja of LOJAS) if (!Array.isArray(objeto[loja])) falhar(`Backup sem a lista "${loja}".`);

  const resultado = { abastecimentos: [], servicos: [], lembretes: [] };
  const preparar = {
    abastecimentos: (r) => prepararAbastecimento(r, resultado.abastecimentos, hoje),
    servicos: (r) => prepararServico(r, hoje),
    lembretes: (r) => prepararLembrete(r),
  };
  for (const loja of LOJAS) {
    const ids = new Set();
    objeto[loja].forEach((registro, i) => {
      try {
        if (!Number.isInteger(registro?.id) || registro.id <= 0) falhar('id inválido.');
        if (ids.has(registro.id)) falhar(`id ${registro.id} repetido.`);
        ids.add(registro.id);
        resultado[loja].push(preparar[loja](registro));
      } catch (erro) {
        throw new Error(`Backup, ${loja} nº ${i + 1}: ${erro.message}`);
      }
    });
  }
  return resultado;
}
