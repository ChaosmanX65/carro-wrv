// Testes da interpretação das respostas do ELM327 e dos códigos de falha. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limparResposta, montarRespostas, dadosModo01, decodificarDtcs, codigoDtc, litrosHoraPelaMaf, acumularSessao, lerSuportados } from '../obd.js';
import { descreverDtc } from '../dtc.js';

test('limpa a resposta crua', () => {
  assert.deepEqual(limparResposta('SEARCHING...\r7E8 06 41 00 BE 3F A8 13 00\r\r'), ['7E8 06 41 00 BE 3F A8 13 00']);
  assert.deepEqual(limparResposta('\0ATZ\r\r\rELM327 v1.5\r\r'), ['ATZ', 'ELM327 v1.5']);
});

test('quadro único, vários módulos e 29 bits', () => {
  const linhas = ['7E9 06 41 00 80 00 00 01 00', '7E8 04 41 0C 1A F8 00 00 00'];
  const r = montarRespostas(linhas);
  assert.deepEqual([...r.keys()], ['7E8', '7E9']);
  assert.deepEqual(r.get('7E8'), [0x41, 0x0c, 0x1a, 0xf8]);
  assert.deepEqual(dadosModo01(linhas, 0x0c), [0x1a, 0xf8]);   // (0x1A×256+0xF8)/4 = 1726 rpm
  assert.equal(dadosModo01(['NO DATA'], 0x0c), null);
  assert.deepEqual(dadosModo01(['18 DA F1 10 03 41 0D 3C 00 00 00 00'], 0x0d), [0x3c]);
});

test('mensagem longa (ISO-TP) com os códigos de falha', () => {
  const linhas = [
    '7E8 10 0A 43 04 01 33 03 01',
    '7E9 04 43 01 07 00 00 00 00',
    '7E8 21 04 20 C1 00 00 00 00',
  ];
  assert.deepEqual(decodificarDtcs(linhas, 0x43), [
    { codigo: 'P0133', modulo: 'Motor' },
    { codigo: 'P0301', modulo: 'Motor' },
    { codigo: 'P0420', modulo: 'Motor' },
    { codigo: 'U0100', modulo: 'Motor' },
    { codigo: 'P0700', modulo: 'Transmissão' },
  ]);
  assert.deepEqual(decodificarDtcs(['7E8 02 43 00 00 00 00 00 00'], 0x43), []);
  assert.equal(codigoDtc(0x41, 0x23), 'C0123');
  assert.equal(codigoDtc(0x9a, 0xbc), 'B1ABC');
});

test('PIDs suportados juntando os módulos e as faixas', async () => {
  const respostas = {
    '0100': ['7E8 06 41 00 88 1B 80 01 00', '7E9 06 41 00 80 00 00 00 00'],
    '0120': ['7E8 06 41 20 00 02 00 01 00'],
    '0140': ['7E8 06 41 40 00 00 00 04 00'],
  };
  const elm = { comando: async (cmd) => respostas[cmd] };
  const s = await lerSuportados(elm);
  assert.deepEqual([...s].sort((a, b) => a - b), [0x01, 0x05, 0x0c, 0x0d, 0x0f, 0x10, 0x11, 0x20, 0x2f, 0x40, 0x5e]);
});

test('consumo pela MAF e acumulado da viagem', () => {
  // 2,5 g/s de ar com gasolina: 2,5 × 3600 / (13 × 750) ≈ 0,92 L/h (marcha lenta)
  assert.ok(Math.abs(litrosHoraPelaMaf(2.5, 'gasolina') - 0.923) < 0.001);
  assert.ok(litrosHoraPelaMaf(2.5, 'etanol') > litrosHoraPelaMaf(2.5, 'gasolina'));
  const sessao = { km: 0, litros: 0, ultimoMs: null };
  acumularSessao(sessao, 60, 6, 0);
  acumularSessao(sessao, 60, 6, 1000);        // 1 s a 60 km/h e 6 L/h
  assert.ok(Math.abs(sessao.km - 60 / 3600) < 1e-12);
  assert.ok(Math.abs(sessao.km / sessao.litros - 10) < 1e-9);
  acumularSessao(sessao, 60, 6, 61000);       // buraco de 60 s conta só 5 s
  assert.ok(Math.abs(sessao.km - 6 * (60 / 3600)) < 1e-12);
});

test('descrição dos códigos', () => {
  assert.equal(descreverDtc('P0420'), 'Catalisador com eficiência abaixo do limite (banco 1)');
  assert.equal(descreverDtc('P0303'), 'Falha de combustão no cilindro 3');
  assert.equal(descreverDtc('P0204'), 'Bico injetor do cilindro 4 – circuito');
  assert.equal(descreverDtc('P0141'), 'Sonda lambda (banco 1, sensor 2) – aquecedor – circuito');
  assert.equal(descreverDtc('P0268'), 'Bico injetor do cilindro 3 – sinal alto');
  assert.match(descreverDtc('P1456'), /específico da Honda/);
  assert.match(descreverDtc('P0599'), /velocidade, marcha lenta/);
  assert.match(descreverDtc('C0040'), /Chassi/);
});
