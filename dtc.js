// dtc.js — descrição em português dos códigos de falha (DTC) genéricos do OBD-II (SAE J2012).
// Códigos do fabricante (P1xxx, B1xxx...) mudam de modelo para modelo: para eles vai só o sistema.

const CONHECIDOS = {
  P0010: 'Atuador do comando de válvulas de admissão – circuito (banco 1)',
  P0011: 'Comando de admissão adiantado além do previsto (banco 1)',
  P0012: 'Comando de admissão atrasado além do previsto (banco 1)',
  P0013: 'Atuador do comando de válvulas de escape – circuito (banco 1)',
  P0014: 'Comando de escape adiantado além do previsto (banco 1)',
  P0016: 'Sincronismo virabrequim × comando de admissão fora do padrão (banco 1)',
  P0017: 'Sincronismo virabrequim × comando de escape fora do padrão (banco 1)',
  P0030: 'Aquecedor da sonda lambda (banco 1, sensor 1) – circuito de controle',
  P0036: 'Aquecedor da sonda lambda (banco 1, sensor 2) – circuito de controle',
  P0068: 'Leitura do MAP/MAF não bate com a posição da borboleta',
  P0087: 'Pressão de combustível baixa demais',
  P0100: 'Sensor de fluxo de ar (MAF) – circuito',
  P0101: 'Sensor de fluxo de ar (MAF) – leitura fora da faixa',
  P0102: 'Sensor de fluxo de ar (MAF) – sinal baixo',
  P0103: 'Sensor de fluxo de ar (MAF) – sinal alto',
  P0105: 'Sensor de pressão do coletor (MAP) – circuito',
  P0106: 'Sensor de pressão do coletor (MAP) – leitura fora da faixa',
  P0107: 'Sensor de pressão do coletor (MAP) – sinal baixo',
  P0108: 'Sensor de pressão do coletor (MAP) – sinal alto',
  P0110: 'Sensor de temperatura do ar de admissão – circuito',
  P0111: 'Sensor de temperatura do ar de admissão – leitura fora da faixa',
  P0112: 'Sensor de temperatura do ar de admissão – sinal baixo',
  P0113: 'Sensor de temperatura do ar de admissão – sinal alto',
  P0115: 'Sensor de temperatura do motor (arrefecimento) – circuito',
  P0116: 'Sensor de temperatura do motor – leitura fora da faixa',
  P0117: 'Sensor de temperatura do motor – sinal baixo',
  P0118: 'Sensor de temperatura do motor – sinal alto',
  P0120: 'Sensor de posição da borboleta/pedal (A) – circuito',
  P0121: 'Sensor de posição da borboleta (A) – leitura fora da faixa',
  P0122: 'Sensor de posição da borboleta (A) – sinal baixo',
  P0123: 'Sensor de posição da borboleta (A) – sinal alto',
  P0125: 'Motor demora a esquentar para entrar em malha fechada',
  P0128: 'Motor abaixo da temperatura de trabalho (válvula termostática)',
  P0170: 'Correção de combustível com defeito (banco 1)',
  P0171: 'Mistura pobre demais (banco 1)',
  P0172: 'Mistura rica demais (banco 1)',
  P0174: 'Mistura pobre demais (banco 2)',
  P0175: 'Mistura rica demais (banco 2)',
  P0178: 'Sensor de composição do combustível (flex) – sinal baixo',
  P0179: 'Sensor de composição do combustível (flex) – sinal alto',
  P0191: 'Sensor de pressão do combustível – leitura fora da faixa',
  P0217: 'Superaquecimento do motor',
  P0219: 'Rotação do motor acima do limite',
  P0220: 'Sensor de posição da borboleta/pedal (B) – circuito',
  P0221: 'Sensor de posição da borboleta (B) – leitura fora da faixa',
  P0222: 'Sensor de posição da borboleta (B) – sinal baixo',
  P0223: 'Sensor de posição da borboleta (B) – sinal alto',
  P0230: 'Bomba de combustível – circuito primário',
  P0300: 'Falha de combustão aleatória ou em vários cilindros',
  P0315: 'Variação do sensor de rotação não aprendida',
  P0325: 'Sensor de detonação 1 – circuito (banco 1)',
  P0326: 'Sensor de detonação 1 – leitura fora da faixa',
  P0327: 'Sensor de detonação 1 – sinal baixo',
  P0328: 'Sensor de detonação 1 – sinal alto',
  P0335: 'Sensor de rotação do virabrequim – circuito',
  P0336: 'Sensor de rotação do virabrequim – leitura fora da faixa',
  P0339: 'Sensor de rotação do virabrequim – sinal intermitente',
  P0340: 'Sensor de fase (comando de válvulas) – circuito',
  P0341: 'Sensor de fase (comando de válvulas) – leitura fora da faixa',
  P0344: 'Sensor de fase (comando de válvulas) – sinal intermitente',
  P0401: 'Recirculação dos gases de escape (EGR) – fluxo insuficiente',
  P0420: 'Catalisador com eficiência abaixo do limite (banco 1)',
  P0421: 'Catalisador com eficiência abaixo do limite no aquecimento (banco 1)',
  P0430: 'Catalisador com eficiência abaixo do limite (banco 2)',
  P0440: 'Sistema de vapores do tanque (cânister) – defeito',
  P0441: 'Sistema de vapores do tanque – fluxo de purga incorreto',
  P0442: 'Sistema de vapores do tanque – vazamento pequeno',
  P0443: 'Válvula de purga do cânister – circuito',
  P0446: 'Respiro do sistema de vapores do tanque – circuito de controle',
  P0450: 'Sensor de pressão do sistema de vapores – circuito',
  P0451: 'Sensor de pressão do sistema de vapores – leitura fora da faixa',
  P0452: 'Sensor de pressão do sistema de vapores – sinal baixo',
  P0453: 'Sensor de pressão do sistema de vapores – sinal alto',
  P0455: 'Sistema de vapores do tanque – vazamento grande (confira a tampa do tanque)',
  P0456: 'Sistema de vapores do tanque – vazamento muito pequeno',
  P0457: 'Sistema de vapores do tanque – vazamento (tampa do tanque solta ou sem tampa)',
  P0460: 'Sensor de nível de combustível – circuito',
  P0461: 'Sensor de nível de combustível – leitura fora da faixa',
  P0462: 'Sensor de nível de combustível – sinal baixo',
  P0463: 'Sensor de nível de combustível – sinal alto',
  P0480: 'Eletroventilador 1 – circuito de controle',
  P0481: 'Eletroventilador 2 – circuito de controle',
  P0496: 'Sistema de vapores do tanque – fluxo de purga alto',
  P0497: 'Sistema de vapores do tanque – fluxo de purga baixo',
  P0500: 'Sensor de velocidade do veículo',
  P0501: 'Sensor de velocidade do veículo – leitura fora da faixa',
  P0505: 'Controle da marcha lenta – defeito',
  P0506: 'Marcha lenta abaixo do esperado',
  P0507: 'Marcha lenta acima do esperado',
  P0520: 'Sensor/interruptor de pressão do óleo – circuito',
  P0521: 'Sensor de pressão do óleo – leitura fora da faixa',
  P0560: 'Tensão do sistema elétrico – defeito',
  P0562: 'Tensão do sistema elétrico baixa',
  P0563: 'Tensão do sistema elétrico alta',
  P0571: 'Interruptor do pedal de freio (A) – circuito',
  P0600: 'Falha de comunicação interna do módulo de controle',
  P0601: 'Módulo de controle – erro de memória (checksum)',
  P0602: 'Módulo de controle – não programado',
  P0603: 'Módulo de controle – erro na memória de manutenção (KAM)',
  P0604: 'Módulo de controle – erro na memória RAM',
  P0605: 'Módulo de controle – erro na memória ROM',
  P0606: 'Módulo de controle – falha no processador',
  P0607: 'Módulo de controle – desempenho',
  P0620: 'Alternador – circuito de controle',
  P0627: 'Bomba de combustível – circuito de controle',
  P0641: 'Tensão de referência A dos sensores – circuito aberto',
  P0651: 'Tensão de referência B dos sensores – circuito aberto',
  P0685: 'Relé principal da central do motor – circuito de controle',
  P0700: 'Defeito na transmissão (leia os códigos do módulo da transmissão)',
  P0705: 'Sensor de posição da alavanca (P-R-N-D) – circuito',
  P0710: 'Sensor de temperatura do fluido da transmissão – circuito',
  P0711: 'Sensor de temperatura do fluido da transmissão – leitura fora da faixa',
  P0715: 'Sensor de rotação de entrada da transmissão – circuito',
  P0717: 'Sensor de rotação de entrada da transmissão – sem sinal',
  P0720: 'Sensor de rotação de saída da transmissão – circuito',
  P0725: 'Sinal de rotação do motor para a transmissão – circuito',
  P0730: 'Relação de transmissão incorreta',
  P0740: 'Embreagem do conversor de torque – circuito',
  P0741: 'Embreagem do conversor de torque – desempenho ou travada desligada',
  P0745: 'Solenoide de controle de pressão (A) – circuito',
  P0841: 'Sensor de pressão do fluido da transmissão (A) – leitura fora da faixa',
  P0850: 'Interruptor de ponto morto/estacionamento – circuito',
  P0868: 'Pressão do fluido da transmissão baixa',
  P0962: 'Solenoide de controle de pressão (A) – sinal baixo',
  P0963: 'Solenoide de controle de pressão (A) – sinal alto',
  P0966: 'Solenoide de controle de pressão (B) – sinal baixo',
  P0967: 'Solenoide de controle de pressão (B) – sinal alto',
  P0970: 'Solenoide de controle de pressão (C) – sinal baixo',
  P0971: 'Solenoide de controle de pressão (C) – sinal alto',
  P2096: 'Correção pós-catalisador: mistura pobre demais (banco 1)',
  P2097: 'Correção pós-catalisador: mistura rica demais (banco 1)',
  P2101: 'Motor da borboleta eletrônica – leitura fora da faixa',
  P2118: 'Corrente do motor da borboleta – fora da faixa',
  P2122: 'Sensor do pedal do acelerador (D) – sinal baixo',
  P2123: 'Sensor do pedal do acelerador (D) – sinal alto',
  P2127: 'Sensor do pedal do acelerador (E) – sinal baixo',
  P2128: 'Sensor do pedal do acelerador (E) – sinal alto',
  P2135: 'Sensores de posição da borboleta A/B não batem entre si',
  P2138: 'Sensores do pedal do acelerador D/E não batem entre si',
  P2195: 'Sonda lambda (banco 1, sensor 1) presa indicando mistura pobre',
  P2196: 'Sonda lambda (banco 1, sensor 1) presa indicando mistura rica',
  P2237: 'Sonda lambda (banco 1, sensor 1) – circuito de corrente positiva aberto',
  P2238: 'Sonda lambda (banco 1, sensor 1) – corrente positiva baixa',
  P2239: 'Sonda lambda (banco 1, sensor 1) – corrente positiva alta',
  P2251: 'Sonda lambda (banco 1, sensor 1) – circuito de referência negativa aberto',
  P2270: 'Sonda lambda (banco 1, sensor 2) presa indicando mistura pobre',
  P2271: 'Sonda lambda (banco 1, sensor 2) presa indicando mistura rica',
  P2646: 'Sistema VTEC (balancins) – desempenho ou preso desligado',
  P2647: 'Sistema VTEC (balancins) – preso ligado',
  P2648: 'Sistema VTEC (balancins) – circuito com sinal baixo',
  P2649: 'Sistema VTEC (balancins) – circuito com sinal alto',
  U0001: 'Rede CAN de alta velocidade – defeito',
  U0073: 'Rede de comunicação dos módulos desligada (bus off)',
  U0100: 'Sem comunicação com a central do motor (ECM/PCM)',
  U0101: 'Sem comunicação com o módulo da transmissão (TCM)',
  U0121: 'Sem comunicação com o módulo do ABS',
  U0122: 'Sem comunicação com o controle de estabilidade (VSA)',
  U0140: 'Sem comunicação com o módulo da carroceria (BCM)',
  U0151: 'Sem comunicação com o módulo do airbag (SRS)',
  U0155: 'Sem comunicação com o painel de instrumentos',
  U0164: 'Sem comunicação com o módulo do ar-condicionado',
  U0401: 'Dado inválido recebido da central do motor',
  U0402: 'Dado inválido recebido do módulo da transmissão',
};

// Famílias numeradas por cilindro ou por sonda lambda, montadas pela regra da norma.
function porPadrao(codigo) {
  if (!/^P0\d{3}$/.test(codigo)) return null;
  const n = Number(codigo.slice(2));
  if (n >= 301 && n <= 312) return `Falha de combustão no cilindro ${n - 300}`;
  if (n >= 201 && n <= 212) return `Bico injetor do cilindro ${n - 200} – circuito`;
  if (n >= 351 && n <= 362) return `Bobina de ignição do cilindro ${n - 350} – circuito`;
  if (n >= 261 && n <= 296) {
    const tipo = ['sinal baixo', 'sinal alto', 'contribuição/equilíbrio fora do padrão'][(n - 261) % 3];
    return `Bico injetor do cilindro ${Math.floor((n - 261) / 3) + 1} – ${tipo}`;
  }
  // Sonda lambda: grupos de 6 códigos por posição (banco, sensor).
  const sondas = { 130: [1, 1], 136: [1, 2], 142: [1, 3], 150: [2, 1], 156: [2, 2], 162: [2, 3] };
  for (const [inicio, [banco, sensor]] of Object.entries(sondas)) {
    const i = n - Number(inicio);
    if (i >= 0 && i < 6) {
      const defeito = ['circuito', 'tensão baixa', 'tensão alta', 'resposta lenta', 'sem atividade', 'aquecedor – circuito'][i];
      return `Sonda lambda (banco ${banco}, sensor ${sensor}) – ${defeito}`;
    }
  }
  return null;
}

const SISTEMAS = {
  P: 'Motor/transmissão',
  C: 'Chassi (freios, direção, suspensão)',
  B: 'Carroceria (airbag, travas, conforto)',
  U: 'Rede de comunicação entre módulos',
};

// Subsistema pelo 3º caractere dos códigos P0xxx/P2xxx.
const SUBSISTEMAS_P = {
  0: 'medição de ar/combustível e emissões',
  1: 'medição de ar e combustível',
  2: 'medição de ar e combustível (injeção)',
  3: 'ignição ou falha de combustão',
  4: 'controle de emissões',
  5: 'velocidade, marcha lenta e entradas auxiliares',
  6: 'módulo de controle e saídas',
  7: 'transmissão',
  8: 'transmissão',
  9: 'transmissão',
  A: 'propulsão híbrida',
};

function porFaixa(codigo) {
  const [letra, grupo, sub] = codigo;
  const sistema = SISTEMAS[letra];
  const doFabricante = letra === 'P' ? grupo === '1' || grupo === '3' : grupo === '1' || grupo === '2';
  if (doFabricante) return `${sistema}: código específico da Honda (consulte a concessionária ou o manual de serviço)`;
  if (letra === 'P') return `Código genérico de ${SUBSISTEMAS_P[sub] ?? 'motor/transmissão'}`;
  return `${sistema}: código genérico`;
}

export function descreverDtc(codigo) {
  return CONHECIDOS[codigo] ?? porPadrao(codigo) ?? porFaixa(codigo);
}
