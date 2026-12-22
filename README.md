# Carro WR-V

App (PWA) para acompanhar o Honda WR-V no celular: abastecimentos e consumo real, etanol × gasolina
pelo consumo medido, manutenção e documentos com lembrete, painel de gastos e OBD-II ao vivo por um
adaptador ELM327 BLE. Funciona sem internet; os dados ficam só no aparelho (IndexedDB).

## Instalar no celular (Android, Chrome)

1. Abra o endereço do app no **Chrome** (precisa ser `https://`).
2. Menu ⋮ → **Adicionar à tela inicial** → **Instalar**.
3. Abra pelo ícone. Depois da primeira abertura ele funciona sem internet.
4. Segure o ícone para os atalhos **Abastecer** e **OBD ao vivo**.

## Parear o adaptador OBD (ELM327 BLE)

O adaptador precisa ser **BLE** (Bluetooth 4.0/“Low Energy”). O ELM327 “Bluetooth” comum (clássico)
e o Wi-Fi não aparecem no Chrome. Dica: se a caixa diz que funciona no iPhone, é BLE
(ex.: Vgate iCar Pro BLE, Veepeak OBDCheck BLE, vLinker BLE).

1. Encaixe o adaptador na tomada OBD do WR-V: embaixo do painel, do lado do motorista, perto dos pedais.
2. Ligue a ignição (ou o motor).
3. No celular: Bluetooth e Localização ligados. **Não** pareie pelas configurações do Android
   (se já pareou, toque em “Esquecer”); quem conecta é o app.
4. No app: aba **OBD** → **Conectar adaptador** → escolha o adaptador na lista (o nome costuma ser
   `OBDII`, `V-LINK`, `IOS-Vlink`…). Na primeira vez o Chrome pede a permissão “Dispositivos por perto”.
5. Os medidores que o carro não fornece não aparecem. O consumo vem do PID 5E (vazão de combustível)
   quando existe; senão é estimado pela MAF com o combustível dos últimos abastecimentos.

Apagar códigos de falha também zera os testes de prontidão: o carro precisa rodar alguns dias para
refazê-los (uma vistoria pode reprovar nesse meio-tempo).

## Uso

- **Abastecer**: data, odômetro, litros, preço por litro *ou* total (o outro é calculado),
  combustível e se encheu o tanque. O consumo sai pelo método tanque a tanque: encha o tanque
  sempre que puder; parciais entram na conta do próximo tanque cheio.
- **Etanol ou gasolina?** (Painel): compara custo por km com o km/l **medido** de cada um no seu carro.
  Precisa de pelo menos um trecho tanque cheio → tanque cheio com cada combustível.
- **Manutenção**: lembretes por data e/ou km (revisão a cada 10.000 km ou 12 meses; IPVA,
  licenciamento, seguro). “Feito/Paguei” registra a despesa e passa o lembrete para o próximo.
  “Avisar no celular” liga notificações diárias (só com o app instalado).
- **Backup**: Painel → Exportar JSON (vai para Downloads). Guarde fora do celular. Importar
  substitui tudo pelo conteúdo do arquivo, depois de conferir cada registro.

## Código

| Arquivo | O que faz |
|---|---|
| `index.html` | telas e estilo |
| `app.js` | interação das telas |
| `calculos.js` | regras e contas (consumo, comparador, lembretes, painel, backup) |
| `dados.js` | IndexedDB |
| `obd.js` | ELM327 BLE: conexão, PIDs, códigos de falha |
| `dtc.js` | descrição dos códigos de falha |
| `sw.js` | offline e avisos em segundo plano |

**Ao mudar qualquer arquivo, aumente `VERSAO` no `sw.js`** — é assim que o celular baixa a versão nova
(ela entra na abertura seguinte do app).

Testes:

```bash
node --test testes/
python3 testes/e2e.py
```

O `e2e.py` roda o app num Chromium com tela de celular e um ELM327 simulado (`testes/elm-simulado.js`).
