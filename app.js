// app.js — telas e interação.
// Regras e contas: calculos.js · banco: dados.js · OBD: obd.js · descrição dos códigos: dtc.js

import * as calc from './calculos.js';
import * as dados from './dados.js';
import { Elm327, MonitorObd, MEDIDAS, BATERIA, lerSuportados, lerDtcs, apagarDtcs } from './obd.js';
import { descreverDtc } from './dtc.js';

const { fmtNum, fmtReais, fmtKm, fmtData, fmtPreco, plural, COMBUSTIVEIS, TIPOS_LEMBRETE } = calc;
const $ = (seletor) => document.querySelector(seletor);
const hoje = () => calc.hojeISO();
const porData = (a, b) => a.data.localeCompare(b.data) || a.km - b.km;

// Cópia em memória do banco, recarregada depois de cada gravação.
const estado = { abastecimentos: [], servicos: [], lembretes: [] };

// ============================================================ utilidades de tela

const esc = (texto) =>
  String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let relogioAviso;
function aviso(texto, tipo = '') {
  const el = $('#aviso');
  el.textContent = texto;
  el.className = `aviso visivel ${tipo}`;
  clearTimeout(relogioAviso);
  relogioAviso = setTimeout(() => el.classList.remove('visivel'), tipo === 'erro' ? 6000 : 3500);
}

// Envolve um tratador de evento: trava o botão enquanto roda (nada de salvar duas vezes)
// e mostra qualquer erro na tela — no formulário (alvoErro) ou num aviso. Nunca some em silêncio.
function acao(tratador, alvoErro = null) {
  return async (evento) => {
    const botao = evento?.submitter ?? (evento?.currentTarget instanceof HTMLButtonElement ? evento.currentTarget : null);
    if (alvoErro) alvoErro.textContent = '';
    if (botao) botao.disabled = true;
    try {
      await tratador(evento);
    } catch (erro) {
      console.error(erro);
      if (alvoErro) alvoErro.textContent = erro.message;
      else aviso(erro.message, 'erro');
    } finally {
      if (botao) botao.disabled = false;
    }
  };
}

window.addEventListener('error', (e) => aviso(`Erro: ${e.message}`, 'erro'));
window.addEventListener('unhandledrejection', (e) => aviso(`Erro: ${e.reason?.message ?? e.reason}`, 'erro'));

// Número de volta para um campo, sem zeros sobrando ("40,5").
const campoNumero = (n) => String(n).replace('.', ',');

// ============================================================ navegação

const TITULOS = { painel: 'Painel', abastecer: 'Abastecer', manutencao: 'Manutenção', obd: 'OBD ao vivo' };

function mostrarTela(nome) {
  for (const tela of document.querySelectorAll('.tela')) tela.hidden = tela.id !== `tela-${nome}`;
  for (const botao of document.querySelectorAll('.abas button')) {
    botao.setAttribute('aria-current', botao.dataset.tela === nome ? 'page' : 'false');
  }
  $('#titulo').textContent = TITULOS[nome];
  window.scrollTo(0, 0);
}

async function recarregar() {
  const [abastecimentos, servicos, lembretes] = await Promise.all(dados.LOJAS.map(dados.listar));
  Object.assign(estado, { abastecimentos, servicos, lembretes });
  renderizarPainel();
  renderizarAbastecimentos();
  renderizarManutencao();
}

// ============================================================ PAINEL

function renderizarPainel() {
  const avisos = calc.avisosPendentes(estado.lembretes, calc.kmAtual(estado.abastecimentos, estado.servicos), hoje());
  $('#alertas').innerHTML = avisos
    .map(({ lembrete, situacao }) => `<button type="button" class="alerta ${situacao.nivel}">
        <strong>${esc(lembrete.titulo)} · ${situacao.nivel === 'vencido' ? 'vencido' : 'em breve'}</strong>
        <span>${esc(situacao.texto)}</span></button>`)
    .join('');
  // Número no ícone do app (só aparece com o app instalado).
  if ('setAppBadge' in navigator) {
    (avisos.length ? navigator.setAppBadge(avisos.length) : navigator.clearAppBadge()).catch((e) => console.warn('selo do ícone:', e));
  }
  renderizarComparador();
  renderizarResumo();
  renderizarBackup();
}

function ultimoPreco(combustivel) {
  return estado.abastecimentos.filter((a) => a.combustivel === combustivel).sort(porData).at(-1)?.precoLitro ?? null;
}

// ---------------------------------------------------------------- etanol x gasolina
function renderizarComparador() {
  // Sugere o último preço pago de cada um; o usuário corrige com o preço da bomba.
  for (const tipo of ['etanol', 'gasolina']) {
    const campo = $(`#cmp-${tipo}`);
    const preco = ultimoPreco(tipo);
    if (!campo.dataset.digitado && preco !== null) campo.value = campoNumero(preco);
  }
  const alvo = $('#cmp-resultado');
  const porTipo = calc.resumoConsumo(calc.calcularTrechos(estado.abastecimentos)).porTipo;
  const semMedida = ['etanol', 'gasolina'].filter((t) => !porTipo[t]);
  if (semMedida.length) {
    alvo.innerHTML = `<p class="legenda">Ainda não há consumo medido com ${semMedida.join(' nem com ')}.
      Para medir: encha o tanque com ${semMedida.length === 2 ? 'um deles' : semMedida[0]} e, no abastecimento seguinte, encha de novo.
      A comparação usa o consumo real do seu carro, não a regra dos 70%.</p>`;
    return;
  }
  const precoEtanol = calc.lerDecimal($('#cmp-etanol').value);
  const precoGasolina = calc.lerDecimal($('#cmp-gasolina').value);
  if (!(precoEtanol > 0) || !(precoGasolina > 0)) {
    alvo.innerHTML = '<p class="legenda">Digite o preço do litro dos dois combustíveis.</p>';
    return;
  }
  const r = calc.compararCombustiveis(porTipo.etanol.kmPorLitro, porTipo.gasolina.kmPorLitro, precoEtanol, precoGasolina);
  const linha = (tipo) => `<div class="cmp-linha ${r.melhor === tipo ? 'melhor' : ''}">
      <span class="marca ${tipo}"></span><span>${COMBUSTIVEIS[tipo]}</span><strong>R$ ${fmtNum(r.custoKm[tipo], 3)}/km</strong>
      <small>${fmtNum(porTipo[tipo].kmPorLitro, 1)} km/l, medido em ${fmtKm(porTipo[tipo].km)}</small></div>`;
  const pct = r.diferenca * 100;
  const veredito = r.melhor
    ? `Compensa ${r.melhor}: ${fmtNum(pct, pct < 10 ? 1 : 0)}% mais barato por km.`
    : 'Tanto faz: a diferença por km é menor que 1%.';
  alvo.innerHTML = `${linha('etanol')}${linha('gasolina')}<p class="veredito">${veredito}</p>
    <p class="legenda">No seu WR-V o etanol rende ${fmtNum(r.paridade * 100, 0)}% da gasolina: com a gasolina a
    ${fmtPreco(precoGasolina)}, o etanol compensa até ${fmtReais(r.precoLimiteEtanol)} o litro.</p>`;
}

// ---------------------------------------------------------------- resumo do período
let trechosDoGrafico = [];
let mesesDoGrafico = [];

function renderizarResumo() {
  const r = calc.resumoPeriodo(estado.abastecimentos, estado.servicos, calc.inicioPeriodo($('#periodo').value, hoje()), hoje());
  const quadro = (rotulo, valor, detalhe) => `<div class="numero"><span>${rotulo}</span><strong>${valor}</strong><small>${detalhe}</small></div>`;
  const c = r.consumo;
  $('#resumo').innerHTML = [
    quadro('Custo por km', r.custoKm === null ? '—' : `R$ ${fmtNum(r.custoKm, 2)}`,
      r.combustivelKm === null ? 'precisa de 2 abastecimentos' : `só combustível: R$ ${fmtNum(r.combustivelKm, 2)}`),
    quadro('Total no período', fmtReais(r.total), `combustível ${fmtReais(r.combustivel)} · manutenção ${fmtReais(r.manutencao)}`),
    quadro('Km rodados', r.km === null ? '—' : fmtKm(r.km), `${fmtNum(r.litros, 1)} L abastecidos`),
    quadro('Consumo médio', c.geral ? `${fmtNum(c.geral.kmPorLitro, 1)} km/l` : '—',
      c.geral ? `${plural(c.geral.trechos, 'trecho')} tanque a tanque` : 'precisa de 2 tanques cheios'),
  ].join('');

  const media = (rotulo, m, tipo = '') => `<span>${tipo ? `<i class="marca ${tipo}"></i>` : ''}${rotulo}: <b>${fmtNum(m.kmPorLitro, 1)}</b></span>`;
  $('#consumo-medias').innerHTML = r.trechos.length
    ? [
      media('Geral', c.geral),
      media(`Últimos ${calc.JANELA_MOVEL}`, c.movel),
      ...Object.keys(COMBUSTIVEIS).filter((t) => c.porTipo[t]).map((t) => media(COMBUSTIVEIS[t], c.porTipo[t], t)),
    ].join('')
    : '';
  trechosDoGrafico = r.trechos;
  $('#grafico-consumo').innerHTML = graficoConsumo(r.trechos);
  $('#grafico-consumo-info').textContent = r.trechos.length ? 'Toque num ponto para ver o trecho.' : '';

  mesesDoGrafico = r.meses;
  $('#grafico-meses').innerHTML = graficoMeses(r.meses);
  $('#grafico-meses-info').textContent = r.meses.length ? 'Toque num mês para ver a divisão.' : '';
}

// Consumo de cada trecho (pontos, cor = combustível) e a média móvel (linha tracejada).
function graficoConsumo(trechos) {
  if (!trechos.length) return '<p class="vazio">Registre dois tanques cheios seguidos para ver o consumo.</p>';
  const L = 340;
  const A = 170;
  const esq = 30;
  const dir = 8;
  const topo = 8;
  const base = 22;
  const valores = trechos.map((t) => t.kmPorLitro);
  const moveis = calc.mediaMovel(trechos);
  let min = Math.floor(Math.min(...valores, ...moveis));
  let max = Math.ceil(Math.max(...valores, ...moveis));
  if (max - min < 2) {
    min -= 1;
    max += 1;
  }
  const folga = 12;   // os pontos das pontas não encostam nos rótulos
  const x = (i) => esq + folga + (trechos.length === 1 ? (L - esq - dir - 2 * folga) / 2 : (i * (L - esq - dir - 2 * folga)) / (trechos.length - 1));
  const y = (v) => topo + ((max - v) * (A - topo - base)) / (max - min);
  const grade = [min, (min + max) / 2, max]
    .map((v) => `<line class="grade" x1="${esq}" x2="${L - dir}" y1="${y(v)}" y2="${y(v)}"/>
      <text x="${esq - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v, Number.isInteger(v) ? 0 : 1)}</text>`)
    .join('');
  const linhaMedia = trechos.length > 1
    ? `<path class="media" d="${moveis.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')}"/>`
    : '';
  const pontos = trechos.map((t, i) => `<circle class="ponto ${t.combustivel}" cx="${x(i)}" cy="${y(t.kmPorLitro)}" r="5"/>`).join('');
  const alvos = trechos.map((t, i) => `<circle class="alvo" data-i="${i}" cx="${x(i)}" cy="${y(t.kmPorLitro)}" r="14"/>`).join('');
  const datas = trechos.length > 1
    ? `<text x="${esq}" y="${A - 4}">${fmtData(trechos[0].fim.data)}</text>
       <text x="${L - dir}" y="${A - 4}" text-anchor="end">${fmtData(trechos.at(-1).fim.data)}</text>`
    : `<text x="${x(0)}" y="${A - 4}" text-anchor="middle">${fmtData(trechos[0].fim.data)}</text>`;
  const chaves = [...new Set(trechos.map((t) => t.combustivel))]
    .map((t) => `<span><i class="marca ${t}"></i>${COMBUSTIVEIS[t]}</span>`).join('')
    + (trechos.length > 1 ? `<span class="chave-media">média móvel (${calc.JANELA_MOVEL} trechos)</span>` : '');
  return `<svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Consumo por trecho">${grade}${linhaMedia}${pontos}${alvos}${datas}</svg>
    <div class="chaves">${chaves}</div>`;
}

// Gasto de cada mês em barras horizontais (combustível + manutenção), mais recente em cima.
function graficoMeses(meses) {
  if (!meses.length) return '<p class="vazio">Sem gastos no período.</p>';
  const maior = Math.max(...meses.map((m) => m.combustivel + m.manutencao)) || 1;
  const linhas = [...meses].reverse().map((m) => {
    const segmentos = [['combustivel', m.combustivel], ['manutencao', m.manutencao]]
      .filter(([, valor]) => valor > 0)
      .map(([classe, valor]) => `<i class="${classe}" style="width:${(valor / maior) * 100}%"></i>`)
      .join('');
    return `<div class="mes" data-mes="${m.mes}"><span class="mes-nome">${calc.fmtMes(m.mes)}</span>
      <span class="mes-barra">${segmentos}</span><span class="mes-valor">${fmtReais(m.combustivel + m.manutencao)}</span></div>`;
  });
  return `${linhas.join('')}<div class="chaves"><span><i class="marca combustivel"></i>Combustível</span>
    <span><i class="marca manutencao"></i>Manutenção e documentos</span></div>`;
}

// ---------------------------------------------------------------- backup
async function renderizarBackup() {
  const ultimo = await dados.lerConfig('ultimoBackup');
  $('#backup-info').textContent = `Os dados ficam só neste aparelho. ${ultimo ? `Último backup: ${fmtData(ultimo)}.` : 'Nenhum backup feito ainda.'}
    Guarde o arquivo fora do celular (Drive, e-mail).`;
}

async function exportar() {
  const backup = calc.montarBackup(await dados.exportarTudo());
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `carro-wrv-backup-${hoje()}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  await dados.gravarConfig('ultimoBackup', hoje());
  await renderizarBackup();
  aviso('Backup salvo em Downloads.');
}

async function importar(evento) {
  const arquivo = evento.target.files[0];
  evento.target.value = '';
  if (!arquivo) return;
  let objeto;
  try {
    objeto = JSON.parse(await arquivo.text());
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  const registros = calc.lerBackup(objeto, hoje());
  const conteudo = `${plural(registros.abastecimentos.length, 'abastecimento')}, ${registros.servicos.length} serviço(s) e ${plural(registros.lembretes.length, 'lembrete')}`;
  if (!confirm(`Substituir TODOS os dados deste aparelho pelo backup?\n\nO backup tem ${conteudo}.`)) return;
  await dados.substituirTudo(registros);
  limparFormAbast();
  await recarregar();
  aviso(`Backup restaurado: ${conteudo}.`);
}

// ============================================================ ABASTECER

const formAbast = $('#form-abast');
let editandoAbast = null;          // id do abastecimento em edição (null = novo)
let valorDigitado = 'precoLitro';  // o usuário digitou por último o preço por litro ou o total?

function limparFormAbast() {
  editandoAbast = null;
  formAbast.reset();
  formAbast.data.value = hoje();
  formAbast.combustivel.value = [...estado.abastecimentos].sort(porData).at(-1)?.combustivel ?? 'etanol';
  formAbast.tanque.value = 'cheio';
  valorDigitado = 'precoLitro';
  marcarCalculado();
  atualizarDicas();
  $('#form-abast-titulo').textContent = 'Novo abastecimento';
  $('#abast-cancelar').hidden = true;
  $('#abast-excluir').hidden = true;
  $('#form-abast-erro').textContent = '';
}

// Dicas nos campos vazios: último odômetro e último preço do combustível escolhido.
function atualizarDicas() {
  const ultimo = [...estado.abastecimentos].sort(porData).at(-1);
  formAbast.km.placeholder = ultimo ? `últ. ${fmtNum(ultimo.km)}` : '';
  const preco = ultimoPreco(formAbast.combustivel.value);
  formAbast.precoLitro.placeholder = preco ? `últ. ${campoNumero(preco)}` : '';
}

// Preço por litro e total: o que o usuário digita manda; o outro é calculado (em itálico).
function atualizarValorCalculado() {
  const litros = calc.lerDecimal(formAbast.litros.value);
  const digitado = calc.lerDecimal(formAbast[valorDigitado].value);
  const calculado = valorDigitado === 'precoLitro' ? formAbast.total : formAbast.precoLitro;
  if (litros > 0 && digitado > 0) {
    calculado.value = valorDigitado === 'precoLitro' ? calc.paraCampo(litros * digitado, 2) : calc.paraCampo(digitado / litros, 3);
  } else {
    calculado.value = '';
  }
  marcarCalculado();
}

function marcarCalculado() {
  formAbast.precoLitro.classList.toggle('calculado', valorDigitado === 'total');
  formAbast.total.classList.toggle('calculado', valorDigitado === 'precoLitro');
}

async function salvarAbastecimento(evento) {
  evento.preventDefault();
  const entrada = {
    id: editandoAbast,
    data: formAbast.data.value,
    km: calc.lerInteiro(formAbast.km.value),
    litros: calc.lerDecimal(formAbast.litros.value),
    precoLitro: valorDigitado === 'precoLitro' ? calc.lerDecimal(formAbast.precoLitro.value) : null,
    total: valorDigitado === 'total' ? calc.lerDecimal(formAbast.total.value) : null,
    combustivel: formAbast.combustivel.value,
    cheio: { cheio: true, parcial: false }[formAbast.tanque.value],
  };
  const registro = calc.prepararAbastecimento(entrada, estado.abastecimentos, hoje());
  const id = await dados.salvar('abastecimentos', registro);
  const editou = editandoAbast !== null;
  await recarregar();
  limparFormAbast();
  const trecho = calc.calcularTrechos(estado.abastecimentos).find((t) => t.fim.id === id);
  if (trecho) aviso(`Salvo. Trecho de ${fmtKm(trecho.km)}: ${fmtNum(trecho.kmPorLitro, 1)} km/l.`);
  else aviso(editou ? 'Alterações salvas.' : 'Abastecimento salvo.');
}

function editarAbastecimento(id) {
  const a = estado.abastecimentos.find((x) => x.id === id);
  editandoAbast = id;
  formAbast.data.value = a.data;
  formAbast.km.value = String(a.km);
  formAbast.litros.value = campoNumero(a.litros);
  formAbast.precoLitro.value = campoNumero(a.precoLitro);
  formAbast.total.value = calc.paraCampo(a.total, 2);
  valorDigitado = 'total';   // o total é o que foi pago: ao editar, ele manda
  marcarCalculado();
  formAbast.combustivel.value = a.combustivel;
  formAbast.tanque.value = a.cheio ? 'cheio' : 'parcial';
  $('#form-abast-titulo').textContent = `Editar abastecimento de ${fmtData(a.data)}`;
  $('#abast-cancelar').hidden = false;
  $('#abast-excluir').hidden = false;
  $('#form-abast-erro').textContent = '';
  window.scrollTo(0, 0);
}

async function excluirAbastecimento() {
  if (!confirm('Excluir este abastecimento?')) return;
  await dados.excluir('abastecimentos', editandoAbast);
  limparFormAbast();
  await recarregar();
  aviso('Abastecimento excluído.');
}

function renderizarAbastecimentos() {
  const trechoQueFecha = new Map(calc.calcularTrechos(estado.abastecimentos).map((t) => [t.fim.id, t]));
  const lista = [...estado.abastecimentos].sort(porData).reverse();
  $('#lista-abast').innerHTML = lista.length
    ? lista.map((a) => {
      const t = trechoQueFecha.get(a.id);
      const consumo = t ? `<span class="consumo"><i class="marca ${t.combustivel}"></i>${fmtNum(t.kmPorLitro, 1)} km/l</span>` : '';
      return `<li><button type="button" class="item" data-id="${a.id}">
        <span class="item-linha"><strong>${fmtData(a.data)}</strong><span>${fmtKm(a.km)}</span><strong>${fmtReais(a.total)}</strong></span>
        <span class="item-linha sub"><span>${fmtNum(a.litros, 2)} L de ${COMBUSTIVEIS[a.combustivel].toLowerCase()} × ${fmtPreco(a.precoLitro)} · ${a.cheio ? 'cheio' : 'parcial'}</span>${consumo}</span>
      </button></li>`;
    }).join('')
      + '<li class="vazio">km/l = consumo do trecho que termina naquele abastecimento; a cor é o combustível que estava no tanque. Toque num item para corrigir.</li>'
    : '<li class="vazio">Nenhum abastecimento ainda. O primeiro tanque cheio é a base do cálculo de consumo.</li>';
  atualizarDicas();
}

// ============================================================ MANUTENÇÃO

const NIVEIS = { vencido: { ordem: 0, nome: 'vencido' }, breve: { ordem: 1, nome: 'em breve' }, ok: { ordem: 2, nome: 'em dia' } };

function renderizarManutencao() {
  const km = calc.kmAtual(estado.abastecimentos, estado.servicos);
  const lembretes = estado.lembretes
    .map((l) => ({ l, s: calc.situacaoLembrete(l, km, hoje()) }))
    .sort((a, b) => NIVEIS[a.s.nivel].ordem - NIVEIS[b.s.nivel].ordem || (a.l.dataAlvo ?? '9').localeCompare(b.l.dataAlvo ?? '9'));
  $('#lista-lembretes').innerHTML = lembretes.length
    ? lembretes.map(({ l, s }) => `<li class="lembrete">
        <button type="button" class="item" data-id="${l.id}">
          <span class="item-linha"><strong>${esc(l.titulo)}</strong><span class="selo ${s.nivel}">${NIVEIS[s.nivel].nome}</span></span>
          <span class="item-linha sub"><span>${esc(s.texto)}</span></span>
        </button>
        <button type="button" class="pequeno" data-concluir="${l.id}">${TIPOS_LEMBRETE[l.tipo].renova === 'vencimento' ? 'Paguei' : 'Feito'}</button>
      </li>`).join('')
    : '<li class="vazio">Nenhum lembrete. Cadastre a próxima revisão, o IPVA, o licenciamento e o seguro.</li>';

  const servicos = [...estado.servicos].sort(porData).reverse();
  $('#lista-servicos').innerHTML = servicos.length
    ? servicos.map((s) => `<li><button type="button" class="item" data-id="${s.id}">
        <span class="item-linha"><strong>${esc(s.descricao)}</strong><strong>${fmtReais(s.custo)}</strong></span>
        <span class="item-linha sub"><span>${fmtData(s.data)} · ${fmtKm(s.km)}</span></span>
      </button></li>`).join('')
    : '<li class="vazio">Nenhum serviço registrado.</li>';
}

// ---------------------------------------------------------------- serviço (diálogo)
const formServico = $('#form-servico');
let servicoEditando = null;     // id do serviço em edição
let lembreteConcluindo = null;  // lembrete que este serviço conclui (renova ao salvar)

function abrirServico({ servico = null, lembrete = null } = {}) {
  servicoEditando = servico?.id ?? null;
  lembreteConcluindo = lembrete;
  formServico.reset();
  const km = calc.kmAtual(estado.abastecimentos, estado.servicos);
  formServico.data.value = servico?.data ?? hoje();
  formServico.km.value = servico ? String(servico.km) : km === null ? '' : String(km);
  formServico.descricao.value = servico?.descricao ?? lembrete?.titulo ?? '';
  formServico.custo.value = servico ? calc.paraCampo(servico.custo, 2) : '';
  $('#form-servico-titulo').textContent = servico ? 'Editar serviço' : lembrete ? `Concluir: ${lembrete.titulo}` : 'Novo serviço';
  $('#form-servico-nota').textContent = lembrete
    ? 'Ao salvar, a despesa entra no histórico e o lembrete passa para o próximo vencimento.'
    : '';
  $('#servico-excluir').hidden = !servico;
  $('#form-servico-erro').textContent = '';
  $('#dlg-servico').showModal();
}

async function salvarServico(evento) {
  evento.preventDefault();
  const servico = calc.prepararServico({
    id: servicoEditando,
    data: formServico.data.value,
    km: calc.lerInteiro(formServico.km.value),
    descricao: formServico.descricao.value,
    custo: calc.lerDecimal(formServico.custo.value),
  }, hoje());
  if (lembreteConcluindo) {
    const renovado = calc.renovarLembrete(lembreteConcluindo, servico);
    await dados.concluirLembrete(servico, lembreteConcluindo, renovado);
    aviso(renovado
      ? `${renovado.titulo}: próximo ${calc.situacaoLembrete(renovado, servico.km, hoje()).texto}.`
      : `${lembreteConcluindo.titulo}: concluído (não repete).`);
  } else {
    await dados.salvar('servicos', servico);
    aviso('Serviço salvo.');
  }
  $('#dlg-servico').close();
  await recarregar();
}

async function excluirServico() {
  if (!confirm('Excluir este serviço?')) return;
  await dados.excluir('servicos', servicoEditando);
  $('#dlg-servico').close();
  await recarregar();
  aviso('Serviço excluído.');
}

// ---------------------------------------------------------------- lembrete (diálogo)
const formLembrete = $('#form-lembrete');
let lembreteEditando = null;

function mostrarCamposKm() {
  const porKm = TIPOS_LEMBRETE[formLembrete.tipo.value].porKm;
  for (const campo of formLembrete.querySelectorAll('.so-km')) campo.hidden = !porKm;
}

// Lembrete novo: ao escolher o tipo, preenche nome, repetição e antecedência padrão.
function aplicarPadroes() {
  const tipo = TIPOS_LEMBRETE[formLembrete.tipo.value];
  formLembrete.titulo.value = formLembrete.tipo.value === 'outro' ? '' : tipo.nome;
  formLembrete.intervaloMeses.value = tipo.meses ?? '';
  formLembrete.intervaloKm.value = tipo.km ?? '';
  formLembrete.avisoDias.value = tipo.avisoDias;
  formLembrete.avisoKm.value = tipo.avisoKm ?? '';
  // Revisões da Honda: a cada 10.000 km → sugere o próximo múltiplo.
  const km = calc.kmAtual(estado.abastecimentos, estado.servicos);
  formLembrete.kmAlvo.value = formLembrete.tipo.value === 'revisao' && km !== null ? String(Math.ceil((km + 1) / 10000) * 10000) : '';
}

function abrirLembrete(lembrete = null) {
  lembreteEditando = lembrete?.id ?? null;
  formLembrete.reset();
  if (lembrete) {
    formLembrete.tipo.value = lembrete.tipo;
    formLembrete.titulo.value = lembrete.titulo;
    formLembrete.dataAlvo.value = lembrete.dataAlvo ?? '';
    for (const campo of ['kmAlvo', 'intervaloMeses', 'intervaloKm', 'avisoDias', 'avisoKm']) {
      formLembrete[campo].value = lembrete[campo] ?? '';
    }
  } else {
    formLembrete.tipo.value = 'revisao';
    aplicarPadroes();
  }
  mostrarCamposKm();
  $('#form-lembrete-titulo').textContent = lembrete ? 'Editar lembrete' : 'Novo lembrete';
  $('#lembrete-excluir').hidden = !lembrete;
  $('#form-lembrete-erro').textContent = '';
  $('#dlg-lembrete').showModal();
}

async function salvarLembrete(evento) {
  evento.preventDefault();
  const inteiro = (campo) => calc.lerInteiro(formLembrete[campo].value);
  const lembrete = calc.prepararLembrete({
    id: lembreteEditando,
    tipo: formLembrete.tipo.value,
    titulo: formLembrete.titulo.value,
    dataAlvo: formLembrete.dataAlvo.value || null,
    kmAlvo: inteiro('kmAlvo'),
    intervaloMeses: inteiro('intervaloMeses'),
    intervaloKm: inteiro('intervaloKm'),
    avisoDias: inteiro('avisoDias'),
    avisoKm: inteiro('avisoKm'),
  });
  await dados.salvar('lembretes', lembrete);
  $('#dlg-lembrete').close();
  await recarregar();
  aviso('Lembrete salvo.');
}

async function excluirLembrete() {
  if (!confirm('Excluir este lembrete?')) return;
  await dados.excluir('lembretes', lembreteEditando);
  $('#dlg-lembrete').close();
  await recarregar();
  aviso('Lembrete excluído.');
}

// ---------------------------------------------------------------- avisos no celular
// O Chrome do Android roda o service worker ~1×/dia (sincronização periódica, só com o app
// instalado) e ele mostra uma notificação para cada lembrete vencido ou perto de vencer.
async function conferirAvisos() {
  const registro = await navigator.serviceWorker?.getRegistration();
  const botao = $('#ativar-avisos');
  const info = $('#avisos-info');
  if (!registro || !('periodicSync' in registro)) {
    botao.hidden = true;
    info.textContent = 'Os alertas aparecem no Painel quando você abre o app.';
    return;
  }
  const ligado = (await registro.periodicSync.getTags()).includes('lembretes') && Notification.permission === 'granted';
  botao.hidden = ligado;
  info.textContent = ligado
    ? 'Avisos no celular ligados: o Chrome confere os lembretes cerca de uma vez por dia.'
    : 'Os alertas aparecem no Painel. Para receber notificação com o app fechado, toque em "Avisar no celular".';
}

async function ativarAvisos() {
  const registro = await navigator.serviceWorker.ready;
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Sem permissão de notificação. Libere em Configurações › Apps › Chrome › Notificações.');
  }
  const permissao = await navigator.permissions.query({ name: 'periodic-background-sync' });
  if (permissao.state !== 'granted') {
    throw new Error('O Chrome só libera avisos em segundo plano para o app instalado na tela inicial.');
  }
  await registro.periodicSync.register('lembretes', { minInterval: 12 * 60 * 60 * 1000 });
  await conferirAvisos();
  aviso('Avisos ligados.');
}

// ============================================================ OBD

const obd = { elm: null, monitor: null, travaTela: null };
const CASAS = Object.fromEntries([...MEDIDAS, BATERIA].map((m) => [m.chave, m.casas]));

function statusObd(texto, tipo = '') {
  const el = $('#obd-status');
  el.textContent = texto;
  el.className = `status ${tipo}`;
}

// Combustível no tanque agora: o do último tanque cheio mais os parciais depois dele.
function combustivelNoTanque() {
  const lista = [...estado.abastecimentos].sort(porData);
  const desde = lista.slice(Math.max(lista.findLastIndex((a) => a.cheio), 0));
  if (!desde.length) return null;
  const tipos = new Set(desde.map((a) => a.combustivel));
  return tipos.size === 1 ? [...tipos][0] : 'mistura';
}

async function conectarObd() {
  $('#obd-conectar').disabled = true;
  try {
    obd.elm = new Elm327();
    await obd.elm.conectar((etapa) => statusObd(etapa));
    statusObd('Lendo o que o carro informa…');
    const suportados = await lerSuportados(obd.elm);
    const combustivel = combustivelNoTanque();
    obd.monitor = new MonitorObd(obd.elm, suportados, combustivel, mostrarLeitura, (erro) => encerrarObd(erro.message));
    $('#obd-medidores').innerHTML = [...obd.monitor.medidas, BATERIA]
      .map((m) => `<div class="medidor" data-chave="${m.chave}"><span>${m.rotulo}</span><strong>—</strong><small>${m.unidade}</small></div>`)
      .join('');
    $('#obd-fonte').textContent = obd.monitor.fonte === 'fluxo'
      ? 'Consumo pela vazão de combustível que a central informa (PID 5E).'
      : `Consumo estimado pelo fluxo de ar (MAF), considerando ${COMBUSTIVEIS[combustivel]?.toLowerCase()} no tanque (pelos abastecimentos registrados).`;
    obd.elm.aoCair = () => encerrarObd('O adaptador desconectou.');
    obd.monitor.iniciar();
    statusObd(`Conectado a ${obd.elm.nome} (${obd.elm.versao}).`, 'ok');
    $('#obd-conectar').hidden = true;
    $('#obd-desconectar').hidden = false;
    $('#obd-dtc').hidden = false;
    manterTelaLigada();
  } catch (erro) {
    console.error(erro);
    encerrarObd(erro.message);
  } finally {
    $('#obd-conectar').disabled = false;
  }
}

function encerrarObd(motivo) {
  obd.monitor?.parar();
  obd.elm?.desconectar();
  obd.travaTela?.release().catch((e) => console.warn('tela ligada:', e));
  Object.assign(obd, { elm: null, monitor: null, travaTela: null });
  $('#obd-conectar').hidden = false;
  $('#obd-desconectar').hidden = true;
  $('#obd-dtc').hidden = true;
  $('#obd-consumo').hidden = true;
  $('#obd-medidores').innerHTML = '';
  $('#dtc-lista').innerHTML = '';
  $('#obd-luz').textContent = '';
  statusObd(motivo ?? 'Desconectado.', motivo ? 'erro' : '');
}

// Tela acesa enquanto o painel ao vivo está aberto.
function manterTelaLigada() {
  if (!('wakeLock' in navigator) || !obd.elm || document.visibilityState !== 'visible') return;
  navigator.wakeLock.request('screen').then((trava) => { obd.travaTela = trava; }, (e) => console.warn('tela ligada:', e));
}

// Medidor que o carro não fornece (ou deixou de responder) some; o resto continua.
function mostrarLeitura({ valores, medidas, temBateria, consumo }) {
  const visiveis = new Set(medidas.map((m) => m.chave));
  if (temBateria) visiveis.add(BATERIA.chave);
  for (const el of document.querySelectorAll('#obd-medidores .medidor')) {
    const chave = el.dataset.chave;
    if (!visiveis.has(chave)) el.remove();
    else if (valores[chave] !== undefined) el.querySelector('strong').textContent = fmtNum(valores[chave], CASAS[chave]);
  }

  $('#obd-consumo').hidden = !consumo;
  if (!consumo) return;
  let agora = '—';
  let unidade = '';
  if (consumo.kmPorLitro !== null) {
    agora = consumo.kmPorLitro > 99 ? '> 99' : fmtNum(consumo.kmPorLitro, 1);
    unidade = 'km/l';
  } else if (consumo.litrosHora !== null) {
    agora = fmtNum(consumo.litrosHora, 1);
    unidade = 'L/h';
  }
  $('#obd-instantaneo').textContent = agora;
  $('#obd-instantaneo-un').textContent = unidade;
  const { km, litros } = consumo.sessao;
  $('#obd-media').textContent = litros > 0.01 && km > 0.1 ? fmtNum(km / litros, 1) : '—';
  $('#obd-distancia').textContent = fmtNum(km, 1);
  $('#obd-litros').textContent = fmtNum(litros, 2);
}

async function lerCodigos() {
  const lista = $('#dtc-lista');
  lista.innerHTML = '<li class="vazio">Lendo…</li>';
  try {
    const { confirmados, pendentes, luzAcesa } = await lerDtcs(obd.elm);
    $('#obd-luz').textContent = luzAcesa === null ? '' : `Luz de injeção: ${luzAcesa ? 'ACESA' : 'apagada'}.`;
    const codigos = [
      ...confirmados.map((d) => ({ ...d, estado: 'confirmado' })),
      ...pendentes.map((d) => ({ ...d, estado: 'pendente (ainda não acendeu a luz)' })),
    ];
    lista.innerHTML = codigos.length
      ? codigos.map((d) => `<li><strong>${d.codigo}</strong>${esc(descreverDtc(d.codigo))}<small>${d.modulo} · ${d.estado}</small></li>`).join('')
      : '<li class="vazio">Nenhum código de falha.</li>';
  } catch (erro) {
    lista.innerHTML = '';
    throw erro;
  }
}

async function apagarCodigos() {
  const ok = confirm('Apagar os códigos de falha?\n\n'
    + 'A luz de injeção apaga e os testes de prontidão zeram: o carro precisa rodar alguns dias para refazê-los. '
    + 'Se o defeito continuar, o código volta.\n\nFaça com o motor desligado e a ignição ligada.');
  if (!ok) return;
  await apagarDtcs(obd.elm);
  aviso('Códigos apagados.');
  await lerCodigos();
}

// ============================================================ início

function ligarEventos() {
  for (const botao of document.querySelectorAll('.abas button')) botao.addEventListener('click', () => mostrarTela(botao.dataset.tela));
  for (const botao of document.querySelectorAll('[data-fechar]')) botao.addEventListener('click', () => botao.closest('dialog').close());

  // Painel
  $('#alertas').addEventListener('click', () => mostrarTela('manutencao'));
  for (const campo of [$('#cmp-etanol'), $('#cmp-gasolina')]) {
    campo.addEventListener('input', () => {
      campo.dataset.digitado = '1';
      renderizarComparador();
    });
  }
  $('#periodo').addEventListener('change', renderizarResumo);
  $('#grafico-consumo').addEventListener('click', (e) => {
    const t = trechosDoGrafico[e.target.closest('[data-i]')?.dataset.i];
    if (!t) return;
    $('#grafico-consumo-info').textContent = `${fmtData(t.inicio.data)} → ${fmtData(t.fim.data)} · ${COMBUSTIVEIS[t.combustivel]}: `
      + `${fmtKm(t.km)} com ${fmtNum(t.litros, 2)} L = ${fmtNum(t.kmPorLitro, 1)} km/l`;
  });
  $('#grafico-meses').addEventListener('click', (e) => {
    const m = mesesDoGrafico.find((x) => x.mes === e.target.closest('[data-mes]')?.dataset.mes);
    if (!m) return;
    $('#grafico-meses-info').textContent = `${calc.fmtMes(m.mes)}: combustível ${fmtReais(m.combustivel)} · manutenção e documentos ${fmtReais(m.manutencao)}`;
  });
  $('#exportar').addEventListener('click', acao(exportar));
  $('#importar').addEventListener('click', () => $('#importar-arquivo').click());
  $('#importar-arquivo').addEventListener('change', acao(importar));

  // Abastecer
  formAbast.addEventListener('submit', acao(salvarAbastecimento, $('#form-abast-erro')));
  formAbast.precoLitro.addEventListener('input', () => { valorDigitado = 'precoLitro'; atualizarValorCalculado(); });
  formAbast.total.addEventListener('input', () => { valorDigitado = 'total'; atualizarValorCalculado(); });
  formAbast.litros.addEventListener('input', atualizarValorCalculado);
  for (const radio of formAbast.combustivel) radio.addEventListener('change', atualizarDicas);
  formAbast.addEventListener('input', () => { $('#form-abast-erro').textContent = ''; });
  $('#abast-cancelar').addEventListener('click', limparFormAbast);
  $('#abast-excluir').addEventListener('click', acao(excluirAbastecimento, $('#form-abast-erro')));
  $('#lista-abast').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    if (item) editarAbastecimento(Number(item.dataset.id));
  });

  // Manutenção
  formLembrete.tipo.innerHTML = Object.entries(TIPOS_LEMBRETE).map(([valor, t]) => `<option value="${valor}">${t.nome}</option>`).join('');
  formLembrete.tipo.addEventListener('change', () => {
    if (lembreteEditando === null) aplicarPadroes();
    mostrarCamposKm();
  });
  $('#novo-lembrete').addEventListener('click', () => abrirLembrete());
  $('#novo-servico').addEventListener('click', () => abrirServico());
  $('#lista-lembretes').addEventListener('click', (e) => {
    const concluir = e.target.closest('[data-concluir]');
    const item = e.target.closest('[data-id]');
    if (concluir) abrirServico({ lembrete: estado.lembretes.find((l) => l.id === Number(concluir.dataset.concluir)) });
    else if (item) abrirLembrete(estado.lembretes.find((l) => l.id === Number(item.dataset.id)));
  });
  $('#lista-servicos').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    if (item) abrirServico({ servico: estado.servicos.find((s) => s.id === Number(item.dataset.id)) });
  });
  formServico.addEventListener('submit', acao(salvarServico, $('#form-servico-erro')));
  $('#servico-excluir').addEventListener('click', acao(excluirServico, $('#form-servico-erro')));
  formLembrete.addEventListener('submit', acao(salvarLembrete, $('#form-lembrete-erro')));
  $('#lembrete-excluir').addEventListener('click', acao(excluirLembrete, $('#form-lembrete-erro')));
  $('#ativar-avisos').addEventListener('click', acao(ativarAvisos, $('#avisos-info')));

  // OBD
  $('#obd-conectar').addEventListener('click', conectarObd);
  $('#obd-desconectar').addEventListener('click', () => encerrarObd(null));
  $('#dtc-ler').addEventListener('click', acao(lerCodigos));
  $('#dtc-apagar').addEventListener('click', acao(apagarCodigos));
  document.addEventListener('visibilitychange', manterTelaLigada);
}

async function iniciar() {
  $('#periodo').innerHTML = Object.entries(calc.PERIODOS)
    .map(([valor, nome]) => `<option value="${valor}"${valor === '12m' ? ' selected' : ''}>${nome}</option>`).join('');
  ligarEventos();
  await recarregar();
  limparFormAbast();

  const tela = new URLSearchParams(location.search).get('tela');   // atalhos do ícone (manifest)
  if (Object.hasOwn(TITULOS, tela ?? '')) mostrarTela(tela);

  if (!navigator.bluetooth) {
    $('#obd-conectar').disabled = true;
    statusObd('Este navegador não tem Web Bluetooth. Use o Chrome no Android, com o app aberto pelo endereço https.');
  }

  // Funciona offline e pede ao Chrome para não apagar os dados quando faltar espaço.
  await navigator.serviceWorker.register('./sw.js', { type: 'module' });
  navigator.storage.persist().then((ok) => { if (!ok) console.warn('armazenamento persistente negado'); });
  await conferirAvisos();
}

iniciar();
