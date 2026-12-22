// obd.js — adaptador ELM327 BLE pelo Web Bluetooth: conexão, leitura de PIDs e códigos de falha.
//
// Só BLE (Bluetooth 4.0+). Adaptador "Bluetooth clássico" (SPP) e Wi-Fi não aparecem para o Chrome.
// O WR-V fala CAN (ISO 15765-4); o app liga os cabeçalhos (ATH1) para separar a resposta de cada
// módulo (motor 7E8, transmissão 7E9...) e monta as mensagens longas (ISO-TP) ele mesmo.

// Serviços GATT dos ELM327 BLE conhecidos. O Web Bluetooth só deixa acessar os que estão nesta lista.
const SERVICOS_BLE = [
  0xfff0,                                   // a maioria dos clones e o Veepeak BLE
  0xffe0,                                   // módulos HM-10 e clones
  0x18f0,                                   // vLinker e clones mais novos
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',   // Vgate iCar Pro BLE e parecidos
];

const TAMANHO_PACOTE = 20;   // bytes por escrita BLE (MTU padrão)

// ============================================================ adaptador

export class Elm327 {
  constructor() {
    this.fila = Promise.resolve();   // um comando por vez: o ELM327 não aceita dois juntos
    this.pendente = null;            // comando esperando o prompt ">"
    this.buffer = '';
    this.conectado = false;
    this.aoCair = null;              // chamado quando o adaptador desconecta sozinho
  }

  async conectar(aoEtapa) {
    if (!navigator.bluetooth) throw new Error('Este navegador não tem Web Bluetooth. Use o Chrome no Android.');
    aoEtapa('Escolha o adaptador na lista…');
    try {
      this.aparelho = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICOS_BLE });
    } catch (erro) {
      if (erro.name === 'NotFoundError') throw new Error('Nenhum adaptador escolhido.');
      throw erro;
    }
    this.nome = this.aparelho.name || 'adaptador';
    this.aparelho.addEventListener('gattserverdisconnected', () => this.caiu());

    aoEtapa(`Conectando a ${this.nome}…`);
    const servidor = await this.aparelho.gatt.connect();
    const { leitura, escrita } = await acharCanalSerial(servidor);
    this.escrita = escrita;
    leitura.addEventListener('characteristicvaluechanged', (e) => this.receber(e.target.value));
    await leitura.startNotifications();
    this.conectado = true;

    aoEtapa('Iniciando o ELM327…');
    const apresentacao = await this.comando('ATZ', 6000);
    this.versao = apresentacao.find((l) => /ELM/i.test(l)) ?? 'ELM327';
    for (const cmd of ['ATE0', 'ATL0', 'ATS1', 'ATH1', 'ATSP0']) exigirOk(cmd, await this.comando(cmd));

    aoEtapa('Procurando o protocolo do carro (ignição ligada)…');
    const resposta = await this.comando('0100', 20000);
    const protocolo = (await this.comando('ATDPN')).join('').replace(/^A/, '');
    if (montarRespostas(resposta).size === 0) {
      throw new Error(`O carro não respondeu (${resposta.join(' ')}). Ligue a ignição ou o motor e tente de novo.`);
    }
    // 6 a 9 = CAN 11/29 bits, 500/250 kbps. Os outros protocolos são de carros antigos.
    if (!['6', '7', '8', '9'].includes(protocolo)) {
      throw new Error(`O carro respondeu no protocolo ${protocolo}, que não é CAN. Este app só lê CAN (o do WR-V).`);
    }
  }

  // Envia um comando e devolve as linhas da resposta (sem o ">").
  comando(cmd, limiteMs = 3000) {
    const execucao = this.fila.then(() => this.enviar(cmd, limiteMs));
    this.fila = execucao.catch(() => {});
    return execucao;
  }

  enviar(cmd, limiteMs) {
    if (!this.conectado) return Promise.reject(new Error('Adaptador desconectado.'));
    return new Promise((ok, falha) => {
      this.buffer = '';
      const timer = setTimeout(() => {
        this.pendente = null;
        falha(new Error(`O adaptador não respondeu a ${cmd}.`));
      }, limiteMs);
      this.pendente = { ok, falha, timer };
      this.escrever(`${cmd}\r`).catch((erro) => {
        clearTimeout(timer);
        this.pendente = null;
        falha(erro);
      });
    });
  }

  async escrever(texto) {
    const bytes = new TextEncoder().encode(texto);
    const semResposta = this.escrita.properties.writeWithoutResponse;
    for (let i = 0; i < bytes.length; i += TAMANHO_PACOTE) {
      const parte = bytes.slice(i, i + TAMANHO_PACOTE);
      if (semResposta) await this.escrita.writeValueWithoutResponse(parte);
      else await this.escrita.writeValueWithResponse(parte);
    }
  }

  // A resposta chega em pedaços de até 20 bytes; termina quando aparece o prompt ">".
  receber(valor) {
    this.buffer += new TextDecoder().decode(valor);
    const fim = this.buffer.indexOf('>');
    if (fim < 0 || !this.pendente) return;
    const texto = this.buffer.slice(0, fim);
    this.buffer = this.buffer.slice(fim + 1);
    const { ok, timer } = this.pendente;
    this.pendente = null;
    clearTimeout(timer);
    ok(limparResposta(texto));
  }

  caiu() {
    const estava = this.conectado;
    this.conectado = false;
    if (this.pendente) {
      clearTimeout(this.pendente.timer);
      this.pendente.falha(new Error('O adaptador desconectou.'));
      this.pendente = null;
    }
    if (estava) this.aoCair?.();
  }

  desconectar() {
    this.aoCair = null;
    this.conectado = false;
    if (this.aparelho?.gatt.connected) this.aparelho.gatt.disconnect();
  }
}

// Acha o par de características que faz o papel de porta serial: uma que notifica, outra que escreve.
async function acharCanalSerial(servidor) {
  for (const servico of await servidor.getPrimaryServices()) {
    const caracteristicas = await servico.getCharacteristics();
    const leitura = caracteristicas.find((c) => c.properties.notify || c.properties.indicate);
    const escrita = caracteristicas.find((c) => c.properties.write || c.properties.writeWithoutResponse);
    if (leitura && escrita) return { leitura, escrita };
  }
  throw new Error('Esse aparelho não parece um ELM327 BLE (não tem o canal serial conhecido).');
}

function exigirOk(cmd, linhas) {
  if (!linhas.some((l) => /OK$/.test(l))) {
    throw new Error(`O adaptador recusou ${cmd} (${linhas.join(' ')}). Não parece um ELM327 compatível.`);
  }
}

// ============================================================ interpretação das respostas

// Texto cru → linhas úteis (tira lixo, "SEARCHING..." e linhas vazias).
export function limparResposta(texto) {
  return texto
    .replace(/[^\x20-\x7E\r\n]/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^SEARCHING/i.test(l) && !/^BUS INIT/i.test(l));
}

// Com cabeçalhos ligados (ATH1, ATS1) cada linha é um quadro CAN:
//   11 bits: "7E8 06 41 0C 1A F8 00 00 00"     29 bits: "18 DA F1 10 06 41 0C 1A F8 00 00 00"
// O 1º byte de dados é o PCI do ISO-TP: 0x = quadro único (x bytes), 1x xx = primeiro de vários
// (tamanho em 12 bits), 2x = continuação. Junta tudo por módulo: Map(cabeçalho → bytes da mensagem).
export function montarRespostas(linhas) {
  const porModulo = new Map();
  for (const linha of linhas) {
    const partes = linha.split(/\s+/);
    if (!partes.every((p) => /^[0-9A-F]+$/i.test(p))) continue;        // NO DATA, ?, STOPPED...
    let cabecalho;
    let dados;
    if (partes[0].length === 3) {
      cabecalho = partes[0].toUpperCase();
      dados = partes.slice(1);
    } else if (partes.length > 5 && partes.slice(0, 4).every((p) => p.length === 2)) {
      cabecalho = partes.slice(0, 4).join('').toUpperCase();
      dados = partes.slice(4);
    } else {
      continue;
    }
    const bytes = dados.map((h) => parseInt(h, 16));
    const tipo = bytes[0] >> 4;
    if (tipo === 0) {
      porModulo.set(cabecalho, { total: bytes[0] & 0x0f, bytes: bytes.slice(1) });
    } else if (tipo === 1) {
      porModulo.set(cabecalho, { total: ((bytes[0] & 0x0f) << 8) | bytes[1], bytes: bytes.slice(2) });
    } else if (tipo === 2 && porModulo.has(cabecalho)) {
      porModulo.get(cabecalho).bytes.push(...bytes.slice(1));
    }
  }
  const mensagens = new Map();
  for (const cabecalho of [...porModulo.keys()].sort()) {   // 7E8 (motor) vem antes de 7E9
    const { total, bytes } = porModulo.get(cabecalho);
    mensagens.set(cabecalho, bytes.slice(0, total));
  }
  return mensagens;
}

// Dados de um PID do modo 01 (sem o "41 PID"), preferindo o módulo do motor. null = sem resposta.
export function dadosModo01(linhas, pid) {
  for (const bytes of montarRespostas(linhas).values()) {
    if (bytes[0] === 0x41 && bytes[1] === pid) return bytes.slice(2);
  }
  return null;
}

export const comandoPid = (pid) => `01${pid.toString(16).toUpperCase().padStart(2, '0')}`;

// PIDs suportados: 0100 responde um mapa de 32 bits dos PIDs 01–20; o bit do 20 diz se vale
// perguntar 0120 (21–40), e assim por diante. Junta o que todos os módulos dizem.
export async function lerSuportados(elm) {
  const suportados = new Set();
  for (let base = 0x00; base <= 0x40; base += 0x20) {
    if (base > 0 && !suportados.has(base)) break;
    for (const bytes of montarRespostas(await elm.comando(comandoPid(base))).values()) {
      if (bytes[0] !== 0x41 || bytes[1] !== base) continue;
      for (let i = 0; i < 32; i++) {
        if (bytes[2 + (i >> 3)] & (0x80 >> (i & 7))) suportados.add(base + i + 1);
      }
    }
  }
  return suportados;
}

// ============================================================ painel ao vivo

// Medidas do painel. "rapido" = lida em toda volta; as outras, a cada 5 voltas.
export const MEDIDAS = [
  { chave: 'rpm', pid: 0x0c, bytes: 2, rotulo: 'Rotação', unidade: 'rpm', casas: 0, rapido: true, conta: (b) => (b[0] * 256 + b[1]) / 4 },
  { chave: 'velocidade', pid: 0x0d, bytes: 1, rotulo: 'Velocidade', unidade: 'km/h', casas: 0, rapido: true, conta: (b) => b[0] },
  { chave: 'acelerador', pid: 0x11, bytes: 1, rotulo: 'Acelerador', unidade: '%', casas: 0, rapido: true, conta: (b) => (b[0] * 100) / 255 },
  { chave: 'arrefecimento', pid: 0x05, bytes: 1, rotulo: 'Arrefecimento', unidade: '°C', casas: 0, rapido: false, conta: (b) => b[0] - 40 },
  { chave: 'admissao', pid: 0x0f, bytes: 1, rotulo: 'Ar de admissão', unidade: '°C', casas: 0, rapido: false, conta: (b) => b[0] - 40 },
  { chave: 'tanque', pid: 0x2f, bytes: 1, rotulo: 'Nível do tanque', unidade: '%', casas: 0, rapido: false, conta: (b) => (b[0] * 100) / 255 },
];
export const BATERIA = { chave: 'bateria', rotulo: 'Bateria', unidade: 'V', casas: 1 };   // ATRV: tensão no pino 16

const PID_FLUXO = 0x5e;   // taxa de combustível do motor: ((A×256)+B)/20 L/h
const PID_MAF = 0x10;     // fluxo de ar: ((A×256)+B)/100 g/s
const FALHAS_PARA_ESCONDER = 3;

// Para estimar o combustível pela MAF: relação ar/combustível estequiométrica e densidade (g/L).
// Em malha fechada a central mantém a mistura nessa relação; na desaceleração com corte de
// injeção a MAF ainda mede ar, então a estimativa fica um pouco pessimista.
export const COMBUSTAO = {
  gasolina: { arCombustivel: 13.0, densidade: 750 },   // gasolina C (com ~30% de etanol)
  etanol: { arCombustivel: 8.4, densidade: 809 },      // etanol hidratado
  mistura: { arCombustivel: 10.7, densidade: 780 },    // meio a meio (aproximação)
};

export const litrosHoraPelaMaf = (gramasSegundo, combustivel) =>
  (gramasSegundo * 3600) / (COMBUSTAO[combustivel].arCombustivel * COMBUSTAO[combustivel].densidade);

// Soma distância e combustível da sessão pelo tempo entre leituras.
export function acumularSessao(sessao, velocidade, litrosHora, agoraMs) {
  if (sessao.ultimoMs !== null) {
    const horas = Math.min(agoraMs - sessao.ultimoMs, 5000) / 3_600_000;   // buraco grande = app pausado
    sessao.km += (velocidade ?? 0) * horas;
    sessao.litros += (litrosHora ?? 0) * horas;
  }
  sessao.ultimoMs = agoraMs;
  return sessao;
}

export class MonitorObd {
  // combustivel = o do último abastecimento (só importa quando o consumo vem da MAF).
  constructor(elm, suportados, combustivel, aoAtualizar, aoFalhar) {
    this.elm = elm;
    this.aoAtualizar = aoAtualizar;
    this.aoFalhar = aoFalhar;
    this.medidas = MEDIDAS.filter((m) => suportados.has(m.pid));
    this.combustivel = combustivel;
    if (suportados.has(PID_FLUXO)) this.fonte = 'fluxo';
    else if (suportados.has(PID_MAF) && combustivel) this.fonte = 'maf';
    else this.fonte = null;
    this.temBateria = true;
    this.valores = {};
    this.falhas = new Map();
    this.sessao = { km: 0, litros: 0, ultimoMs: null };
    this.ativo = false;
  }

  async iniciar() {
    this.ativo = true;
    try {
      for (let volta = 0; this.ativo; volta++) await this.volta(volta % 5 === 0);
    } catch (erro) {
      if (this.ativo) this.aoFalhar(erro);
    }
  }

  parar() {
    this.ativo = false;
  }

  async lerPid(pid, bytes) {
    const dados = dadosModo01(await this.elm.comando(comandoPid(pid)), pid);
    return dados && dados.length >= bytes ? dados : null;
  }

  // Um PID que falha 3 vezes seguidas some do painel (o carro não fornece, mesmo dizendo que sim).
  contarFalha(chave) {
    const n = (this.falhas.get(chave) ?? 0) + 1;
    this.falhas.set(chave, n);
    return n >= FALHAS_PARA_ESCONDER;
  }

  async volta(completa) {
    for (const medida of this.medidas.filter((m) => completa || m.rapido)) {
      if (!this.ativo) return;
      const dados = await this.lerPid(medida.pid, medida.bytes);
      if (dados) {
        this.falhas.set(medida.chave, 0);
        this.valores[medida.chave] = medida.conta(dados);
      } else if (this.contarFalha(medida.chave)) {
        this.medidas = this.medidas.filter((m) => m !== medida);
        delete this.valores[medida.chave];
      }
    }

    let litrosHora = null;
    if (this.fonte) {
      const dados = await this.lerPid(this.fonte === 'fluxo' ? PID_FLUXO : PID_MAF, 2);
      if (dados) {
        this.falhas.set('consumo', 0);
        const bruto = dados[0] * 256 + dados[1];
        litrosHora = this.fonte === 'fluxo' ? bruto / 20 : litrosHoraPelaMaf(bruto / 100, this.combustivel);
      } else if (this.contarFalha('consumo')) {
        this.fonte = null;
      }
    }

    if (completa && this.temBateria) {
      const tensao = /(\d+(?:\.\d+)?)\s*V/i.exec((await this.elm.comando('ATRV')).join(' '));
      if (tensao) this.valores.bateria = Number(tensao[1]);
      else this.temBateria = false;
    }

    const velocidade = this.valores.velocidade ?? null;
    if (litrosHora !== null) acumularSessao(this.sessao, velocidade, litrosHora, performance.now());
    this.aoAtualizar({
      valores: { ...this.valores },
      medidas: this.medidas,
      temBateria: this.temBateria,
      consumo: this.fonte && {
        fonte: this.fonte,
        litrosHora,
        kmPorLitro: litrosHora > 0 && velocidade > 3 ? velocidade / litrosHora : null,
        sessao: { ...this.sessao },
      },
    });
  }
}

// ============================================================ códigos de falha (DTC)

const NOMES_MODULO = { '7E8': 'Motor', '7E9': 'Transmissão', '18DAF110': 'Motor', '18DAF118': 'Transmissão' };
const nomeModulo = (cabecalho) => NOMES_MODULO[cabecalho] ?? `Módulo ${cabecalho}`;

// 2 bytes → "P0133": 2 bits da letra, 2 bits do 1º dígito e 3 dígitos hexadecimais.
export function codigoDtc(a, b) {
  return `${'PCBU'[a >> 6]}${(a >> 4) & 3}${(a & 0x0f).toString(16)}${b.toString(16).padStart(2, '0')}`.toUpperCase();
}

// Resposta do modo 03 (confirmados) ou 07 (pendentes) no CAN: [43|47, quantidade, pares de bytes...].
export function decodificarDtcs(linhas, modoResposta) {
  const lista = [];
  for (const [cabecalho, bytes] of montarRespostas(linhas)) {
    if (bytes[0] !== modoResposta) continue;
    for (let i = 0; i < bytes[1]; i++) {
      const a = bytes[2 + 2 * i];
      const b = bytes[3 + 2 * i];
      if (a === undefined || b === undefined) break;
      if (a === 0 && b === 0) continue;
      lista.push({ codigo: codigoDtc(a, b), modulo: nomeModulo(cabecalho) });
    }
  }
  return lista;
}

export async function lerDtcs(elm) {
  const confirmados = decodificarDtcs(await elm.comando('03', 8000), 0x43);
  const pendentes = decodificarDtcs(await elm.comando('07', 8000), 0x47);
  const status = dadosModo01(await elm.comando('0101'), 0x01);   // bit 7 do 1º byte = luz de injeção
  return { confirmados, pendentes, luzAcesa: status ? (status[0] & 0x80) !== 0 : null };
}

// Modo 04: apaga os códigos e zera os monitores de prontidão.
export async function apagarDtcs(elm) {
  const linhas = await elm.comando('04', 8000);
  const respostas = [...montarRespostas(linhas).values()];
  if (respostas.some((b) => b[0] === 0x44)) return;
  if (respostas.some((b) => b[0] === 0x7f)) {
    throw new Error('A central recusou apagar. Desligue o motor, deixe só a ignição ligada e tente de novo.');
  }
  throw new Error(`Resposta inesperada ao apagar (${linhas.join(' ')}).`);
}
