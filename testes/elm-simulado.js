// elm-simulado.js — ELM327 BLE de mentira, só para os testes (testes/e2e.py injeta na página).
// Imita um WR-V em CAN 11 bits: motor (7E8) e transmissão (7E9), códigos de falha em várias
// mensagens (ISO-TP) e um PID que o carro diz ter mas não responde (ar de admissão).
(() => {
  const config = (window.__elm = { fluxo: true, protocolo: 'A6' });
  const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
  // Quadro CAN com cabeçalho, byte de tamanho (PCI) e enchimento até 8 bytes.
  const quadro = (cabecalho, bytes) => {
    const dados = [bytes.length, ...bytes];
    while (dados.length < 8) dados.push(0);
    return `${cabecalho} ${dados.map(hex).join(' ')}`;
  };
  const pid = (n, bytes) => quadro('7E8', [0x41, n, ...bytes]);
  let apagados = false;

  function responder(cmd) {
    if (cmd === 'ATZ') return '\r\rELM327 v1.5';
    if (cmd === 'ATRV') return '12.6V';
    if (cmd === 'ATDPN') return config.protocolo;
    if (cmd.startsWith('AT')) return 'OK';
    switch (cmd) {
      case '0100': return `SEARCHING...\r${pid(0x00, [0x88, 0x1b, 0x80, 0x01])}\r${quadro('7E9', [0x41, 0x00, 0x80, 0, 0, 0])}`;
      case '0120': return pid(0x20, [0x00, 0x02, 0x00, 0x01]);
      case '0140': return pid(0x40, [0, 0, 0, config.fluxo ? 0x04 : 0x00]);
      case '010C': return pid(0x0c, [0x1f, 0x40]);   // 8000/4 = 2000 rpm
      case '010D': return pid(0x0d, [60]);
      case '0105': return pid(0x05, [130]);          // 90 °C
      case '010F': return 'NO DATA';
      case '0111': return pid(0x11, [51]);           // 20 %
      case '012F': return pid(0x2f, [128]);          // 50 %
      case '0110': return pid(0x10, [0x03, 0xe8]);   // 10 g/s
      case '015E': return pid(0x5e, [0x00, 0x78]);   // 6 L/h → a 60 km/h = 10 km/l
      case '0101': return pid(0x01, [apagados ? 0x00 : 0x84, 0x07, 0x65, 0x00]);
      case '03': return apagados
        ? quadro('7E8', [0x43, 0x00])
        : '7E8 10 0A 43 04 01 33 03 01\r7E9 04 43 01 07 00 00 00 00\r7E8 21 04 20 C1 00 00 00 00';
      case '07': return apagados ? quadro('7E8', [0x47, 0x00]) : quadro('7E8', [0x47, 0x01, 0x01, 0x71]);
      case '04':
        apagados = true;
        return quadro('7E8', [0x44]);
      default: return 'NO DATA';
    }
  }

  class Caracteristica extends EventTarget {
    constructor(properties) {
      super();
      this.properties = properties;
      this.value = null;
    }
    async startNotifications() { return this; }
  }
  const leitura = new Caracteristica({ notify: true });
  const escrita = new Caracteristica({ writeWithoutResponse: true });

  // Responde em pedaços de 20 bytes, como o BLE de verdade.
  function enviar(texto) {
    const bytes = new TextEncoder().encode(texto);
    for (let i = 0; i < bytes.length; i += 20) {
      leitura.value = new DataView(bytes.slice(i, i + 20).buffer);
      leitura.dispatchEvent(new Event('characteristicvaluechanged'));
    }
  }
  let entrada = '';
  escrita.writeValueWithoutResponse = async (bytes) => {
    entrada += new TextDecoder().decode(bytes);
    for (let fim = entrada.indexOf('\r'); fim >= 0; fim = entrada.indexOf('\r')) {
      const cmd = entrada.slice(0, fim).trim().toUpperCase();
      entrada = entrada.slice(fim + 1);
      setTimeout(() => enviar(`${responder(cmd)}\r\r>`), 10);
    }
  };

  const aparelho = new EventTarget();
  aparelho.name = 'OBDII';
  const servidor = { getPrimaryServices: async () => [{ getCharacteristics: async () => [leitura, escrita] }] };
  aparelho.gatt = {
    connected: false,
    async connect() { this.connected = true; return servidor; },
    disconnect() {
      this.connected = false;
      aparelho.dispatchEvent(new Event('gattserverdisconnected'));
    },
  };
  window.__elmDerrubar = () => aparelho.gatt.disconnect();
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: { requestDevice: async (opcoes) => { window.__elmOpcoes = opcoes; return aparelho; } },
  });
})();
