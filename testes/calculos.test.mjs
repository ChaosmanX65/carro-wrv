// Testes das regras e contas. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calculos.js';

const HOJE = '2026-12-15';

// Sequência de exemplo, montada pelo mesmo caminho do formulário.
function montar(lista) {
  const salvos = [];
  lista.forEach((entrada, i) => salvos.push(c.prepararAbastecimento({ ...entrada, id: i + 1 }, salvos, HOJE)));
  return salvos;
}
const EXEMPLO = montar([
  { data: '2026-10-01', km: 10000, litros: 38, precoLitro: 4, combustivel: 'etanol', cheio: true },     // base
  { data: '2026-10-10', km: 10342, litros: 38, precoLitro: 4, combustivel: 'etanol', cheio: true },     // 342/38 = 9,0 etanol
  { data: '2026-10-20', km: 10702, litros: 40, precoLitro: 6, combustivel: 'gasolina', cheio: true },   // 360/40 = 9,0 etanol (o que estava no tanque)
  { data: '2026-10-30', km: 11222, litros: 40, total: 240, combustivel: 'gasolina', cheio: true },      // 520/40 = 13,0 gasolina
  { data: '2026-11-08', km: 11480, litros: 20, precoLitro: 6, combustivel: 'gasolina', cheio: false },  // parcial
  { data: '2026-11-15', km: 11742, litros: 20, precoLitro: 4.2, combustivel: 'etanol', cheio: true },   // 520/(20+20) = 13,0 gasolina
]);

test('leitura de números no jeito brasileiro', () => {
  assert.equal(c.lerDecimal('4,59'), 4.59);
  assert.equal(c.lerDecimal('1.234,56'), 1234.56);
  assert.equal(c.lerDecimal('4.59'), 4.59);
  assert.equal(c.lerDecimal(' R$ 5,899 '), 5.899);
  assert.equal(c.lerDecimal(''), null);
  assert.ok(Number.isNaN(c.lerDecimal('4,5,9')));
  assert.equal(c.lerInteiro('45.230'), 45230);
  assert.ok(Number.isNaN(c.lerInteiro('45230,5')));
});

test('datas', () => {
  assert.equal(c.somarMeses('2026-01-31', 1), '2026-02-28');
  assert.equal(c.somarMeses('2026-12-15', 12), '2027-12-15');
  assert.equal(c.somarMeses('2026-03-31', -1), '2026-02-28');
  assert.equal(c.diasEntre('2026-12-31', '2027-01-01'), 1);
  assert.equal(c.somarDias('2026-03-01', -1), '2026-02-28');
  assert.ok(!c.dataValida('2026-02-30'));
});

test('abastecimento: calcula total ou preço e valida', () => {
  assert.equal(EXEMPLO[0].total, 152);
  assert.equal(EXEMPLO[3].precoLitro, 6);
  const base = { data: '2026-12-01', km: 12000, litros: 30, combustivel: 'etanol', cheio: true };
  assert.throws(() => c.prepararAbastecimento({ ...base }, EXEMPLO, HOJE), /preço por litro ou o valor total/);
  assert.throws(() => c.prepararAbastecimento({ ...base, litros: 0, precoLitro: 4 }, EXEMPLO, HOJE), /maior que zero/);
  assert.throws(() => c.prepararAbastecimento({ ...base, litros: 400, precoLitro: 4 }, EXEMPLO, HOJE), /não cabe no tanque/);
  assert.throws(() => c.prepararAbastecimento({ ...base, precoLitro: 459 }, EXEMPLO, HOJE), /fora do normal/);
  assert.throws(() => c.prepararAbastecimento({ ...base, precoLitro: 4, data: '2026-12-16' }, EXEMPLO, HOJE), /futuro/);
  assert.throws(() => c.prepararAbastecimento({ ...base, precoLitro: 4, combustivel: 'toString' }, EXEMPLO, HOJE), /combustível/);
  assert.throws(() => c.prepararAbastecimento({ ...base, precoLitro: 4, cheio: undefined }, EXEMPLO, HOJE), /cheio ou parcial/);
  assert.throws(() => c.prepararAbastecimento({ ...base, precoLitro: NaN }, EXEMPLO, HOJE), /número inválido/);
});

test('odômetro precisa crescer com a data', () => {
  const base = { litros: 30, precoLitro: 4, combustivel: 'etanol', cheio: true };
  assert.throws(() => c.prepararAbastecimento({ ...base, data: '2026-12-01', km: 11742 }, EXEMPLO, HOJE), /maior que o do abastecimento de 15\/11\/2026/);
  assert.throws(() => c.prepararAbastecimento({ ...base, data: '2026-10-05', km: 10500 }, EXEMPLO, HOJE), /menor que o do abastecimento de 10\/10\/2026/);
  // Encaixar um esquecido no meio, com km coerente, pode.
  assert.equal(c.prepararAbastecimento({ ...base, data: '2026-10-05', km: 10200, cheio: false }, EXEMPLO, HOJE).km, 10200);
  // Editar o próprio registro não conflita com ele mesmo.
  assert.equal(c.prepararAbastecimento({ ...EXEMPLO[5], litros: 21, precoLitro: null }, EXEMPLO, HOJE).litros, 21);
  // Dois no mesmo dia: o km decide a ordem; km igual não pode.
  assert.throws(() => c.prepararAbastecimento({ ...base, data: '2026-11-15', km: 11742 }, EXEMPLO, HOJE), /maior que/);
});

test('consumo tanque a tanque', () => {
  const trechos = c.calcularTrechos(EXEMPLO);
  assert.deepEqual(trechos.map((t) => [t.km, t.litros, t.combustivel]), [
    [342, 38, 'etanol'],
    [360, 40, 'etanol'],
    [520, 40, 'gasolina'],
    [520, 40, 'gasolina'],
  ]);
  const r = c.resumoConsumo(trechos);
  assert.equal(r.geral.kmPorLitro, 1742 / 158);
  assert.equal(r.movel.kmPorLitro, (360 + 520 + 520) / 120);
  assert.equal(r.porTipo.etanol.kmPorLitro, 9);
  assert.equal(r.porTipo.gasolina.kmPorLitro, 13);
  assert.equal(r.porTipo.mistura, null);
  assert.equal(c.mediaMovel(trechos).length, 4);
  // Parcial de outro combustível no meio do trecho = mistura.
  const mix = montar([
    { data: '2026-10-01', km: 1000, litros: 30, precoLitro: 4, combustivel: 'etanol', cheio: true },
    { data: '2026-10-05', km: 1200, litros: 10, precoLitro: 6, combustivel: 'gasolina', cheio: false },
    { data: '2026-10-09', km: 1500, litros: 30, precoLitro: 4, combustivel: 'etanol', cheio: true },
  ]);
  assert.deepEqual(c.calcularTrechos(mix).map((t) => [t.km, t.litros, t.combustivel]), [[500, 40, 'mistura']]);
  // Parciais antes do primeiro cheio não entram.
  const antes = montar([
    { data: '2026-10-01', km: 900, litros: 10, precoLitro: 4, combustivel: 'etanol', cheio: false },
    { data: '2026-10-02', km: 1000, litros: 30, precoLitro: 4, combustivel: 'etanol', cheio: true },
    { data: '2026-10-09', km: 1300, litros: 30, precoLitro: 4, combustivel: 'etanol', cheio: true },
  ]);
  assert.deepEqual(c.calcularTrechos(antes).map((t) => t.kmPorLitro), [10]);
});

test('etanol x gasolina pelo consumo medido', () => {
  const r = c.compararCombustiveis(9, 13, 4.2, 6);
  assert.equal(r.melhor, 'gasolina');
  assert.ok(Math.abs(r.custoKm.etanol - 4.2 / 9) < 1e-12);
  assert.ok(Math.abs(r.precoLimiteEtanol - (6 * 9) / 13) < 1e-12);
  assert.equal(c.compararCombustiveis(9, 13, 3.9, 6).melhor, 'etanol');
  assert.equal(c.compararCombustiveis(9, 13, 4.15, 6).melhor, null);   // diferença < 1%
});

test('lembretes: situação e renovação', () => {
  const ipva = c.prepararLembrete({ tipo: 'ipva', titulo: 'IPVA', dataAlvo: '2026-12-25', avisoDias: 15, kmAlvo: 999 });
  assert.equal(ipva.kmAlvo, null);   // documento não vence por km
  assert.equal(c.situacaoLembrete(ipva, 11742, HOJE).nivel, 'breve');
  assert.equal(c.situacaoLembrete(ipva, 11742, '2026-12-01').nivel, 'ok');
  assert.match(c.situacaoLembrete(ipva, 11742, '2026-12-27').texto, /há 2 dias/);
  // Pago com atraso: o próximo continua sendo no mesmo dia do ano que vem.
  assert.equal(c.renovarLembrete({ ...ipva, intervaloMeses: 12 }, { data: '2027-01-10', km: 12000 }).dataAlvo, '2027-12-25');

  const revisao = c.prepararLembrete({ tipo: 'revisao', titulo: 'Revisão', kmAlvo: 20000, intervaloMeses: 12, intervaloKm: 10000, avisoDias: 30, avisoKm: 1000 });
  assert.equal(c.situacaoLembrete(revisao, 18500, HOJE).nivel, 'ok');
  assert.equal(c.situacaoLembrete(revisao, 19100, HOJE).nivel, 'breve');
  assert.equal(c.situacaoLembrete(revisao, 20300, HOJE).nivel, 'vencido');
  const proxima = c.renovarLembrete(revisao, { data: '2026-12-15', km: 20300 });
  assert.equal(proxima.kmAlvo, 30300);
  assert.equal(proxima.dataAlvo, '2027-12-15');
  assert.equal(c.renovarLembrete({ ...revisao, intervaloMeses: null, intervaloKm: null }, { data: HOJE, km: 1 }), null);

  assert.throws(() => c.prepararLembrete({ tipo: 'seguro', titulo: 'Seguro', avisoDias: 30 }), /data de vencimento/);
  assert.throws(() => c.prepararLembrete({ tipo: 'revisao', titulo: 'Revisão', kmAlvo: NaN, avisoDias: 1, avisoKm: 1 }), /inteiro/);
  assert.throws(() => c.prepararLembrete({ tipo: 'revisao', titulo: ' ', kmAlvo: 1, avisoDias: 1, avisoKm: 1 }), /nome/);

  const avisos = c.avisosPendentes([revisao, ipva], 20300, HOJE);
  assert.deepEqual(avisos.map((a) => a.situacao.nivel), ['vencido', 'breve']);
});

test('painel: período, km rodados e gasto por mês', () => {
  const servicos = [c.prepararServico({ id: 1, data: '2026-11-20', km: 11600, descricao: 'Revisão', custo: 450 }, HOJE)];
  const r = c.resumoPeriodo(EXEMPLO, servicos, null, HOJE);
  assert.equal(r.km, 1742);
  assert.equal(r.combustivel, 152 + 152 + 240 + 240 + 120 + 84);
  assert.equal(r.manutencao, 450);
  assert.equal(r.custoKm, r.total / 1742);
  assert.deepEqual(r.meses.map((m) => m.mes), ['2026-10', '2026-11', '2026-12']);
  assert.equal(r.meses[2].combustivel, 0);

  // Início no meio: odômetro interpolado entre 30/10 (11222) e 08/11 (11480) no dia 01/11.
  const novembro = c.resumoPeriodo(EXEMPLO, servicos, '2026-11-01', HOJE);
  const kmInicio = 11222 + (11480 - 11222) * (2 / 9);
  assert.equal(novembro.km, Math.round(11742 - kmInicio));
  assert.equal(novembro.trechos.length, 1);
  assert.equal(c.inicioPeriodo('12m', HOJE), '2025-12-16');
  assert.equal(c.inicioPeriodo('30d', HOJE), '2026-11-16');
  assert.equal(c.inicioPeriodo('ano', HOJE), '2026-01-01');
  assert.equal(c.kmRodados([], null, HOJE), null);
});

test('backup: ida e volta, e recusa arquivo ruim', () => {
  const lembretes = [c.prepararLembrete({ id: 1, tipo: 'ipva', titulo: 'IPVA', dataAlvo: '2027-01-20', intervaloMeses: 12, avisoDias: 15 })];
  const servicos = [c.prepararServico({ id: 1, data: '2026-11-20', km: 11600, descricao: 'Óleo', custo: 300 }, HOJE)];
  const backup = JSON.parse(JSON.stringify(c.montarBackup({ abastecimentos: EXEMPLO, servicos, lembretes })));
  assert.deepEqual(c.lerBackup(backup, HOJE), { abastecimentos: EXEMPLO, servicos, lembretes });

  assert.throws(() => c.lerBackup({ app: 'outro' }, HOJE), /não é um backup/);
  const kmErrado = structuredClone(backup);
  kmErrado.abastecimentos[3].km = 10500;
  assert.throws(() => c.lerBackup(kmErrado, HOJE), /abastecimentos nº 4: Odômetro/);
  const idRepetido = structuredClone(backup);
  idRepetido.servicos.push({ ...idRepetido.servicos[0] });
  assert.throws(() => c.lerBackup(idRepetido, HOJE), /id 1 repetido/);
});
