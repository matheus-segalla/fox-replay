/*
 * ==============================================================================
 * FOX REPLAY — Firmware dos Botões de Quadra para Arduino (Nano / Uno) v3
 * ==============================================================================
 *
 * Função:
 * - Monitora de 1 a 4 botões físicos instalados nas quadras (contato seco NA
 *   ou saída de optoacopladores PC817).
 * - Realiza debounce independente por pino (50ms) para anular repiques.
 * - Implementa trava de cooldown independente de 5s por canal.
 * - Pisca o LED indicador da placa (Pino 13) de forma não bloqueante ao registrar
 *   qualquer toque, evitando perder acionamentos simultâneos em outras quadras.
 * - Protocolo USB Serial (115200 bps) 100% retrocompatível:
 *     Canal 1 (D2) -> "FOX_BOTAO_PRESSIONADO"
 *     Canal 2 (D3) -> "FOX_BOTAO_PRESSIONADO:2"
 *     Canal 3 (D4) -> "FOX_BOTAO_PRESSIONADO:3"
 *     Canal 4 (D5) -> "FOX_BOTAO_PRESSIONADO:4"
 *
 * Pinagem Padrão (INPUT_PULLUP; botão fecha para GND):
 * - Pino Digital 2 (D2): Canal 1 (obrigatório / legado single-camera)
 * - Pino Digital 3 (D3): Canal 2 (opcional multi-câmera)
 * - Pino Digital 4 (D4): Canal 3 (opcional multi-câmera)
 * - Pino Digital 5 (D5): Canal 4 (opcional multi-câmera)
 * - Pino GND: Referência de terra comum
 * - Pino 13: LED integrado para diagnóstico visual em campo
 * ==============================================================================
 */

const int NUM_CANAIS = 4;
const int PINOS_BOTAO[NUM_CANAIS] = {2, 3, 4, 5}; // D2=Canal 1 .. D5=Canal 4
const int LED_STATUS = 13;                        // LED onboard
const unsigned long DEBOUNCE_MS = 50;             // Filtro de ruído mecânico/elétrico
const unsigned long COOLDOWN_MS = 5000;           // Intervalo mínimo por canal (5s)
const unsigned long LED_PULSE_MS = 150;           // Duração do pulso visual no LED

unsigned long ultimoAcionamento[NUM_CANAIS] = {0, 0, 0, 0};
int ultimoEstadoEstavel[NUM_CANAIS] = {HIGH, HIGH, HIGH, HIGH};
int ultimoEstadoLido[NUM_CANAIS] = {HIGH, HIGH, HIGH, HIGH};
unsigned long tempoUltimaMudanca[NUM_CANAIS] = {0, 0, 0, 0};
bool canalJaAcionado[NUM_CANAIS] = {false, false, false, false};

unsigned long ledDesligarEm = 0;

void setup() {
  // Inicializa comunicação Serial a 115200 bps
  Serial.begin(115200);

  // Ativa resistor pull-up interno do ATmega328P em todos os 4 pinos.
  // Pinos não conectados permanecem em HIGH sem disparar falsos positivos.
  for (int i = 0; i < NUM_CANAIS; i++) {
    pinMode(PINOS_BOTAO[i], INPUT_PULLUP);
  }

  pinMode(LED_STATUS, OUTPUT);
  digitalWrite(LED_STATUS, LOW);

  // Aguarda estabilização da conexão USB Serial
  delay(500);
  Serial.println("FOX_ARDUINO_READY");
}

void loop() {
  unsigned long agora = millis();

  // Desliga LED de feedback após o pulso não bloqueante
  if (ledDesligarEm != 0 && (long)(agora - ledDesligarEm) >= 0) {
    digitalWrite(LED_STATUS, LOW);
    ledDesligarEm = 0;
  }

  for (int i = 0; i < NUM_CANAIS; i++) {
    int leituraAtual = digitalRead(PINOS_BOTAO[i]);

    // Se a leitura mudou, reseta o temporizador de debounce deste canal
    if (leituraAtual != ultimoEstadoLido[i]) {
      tempoUltimaMudanca[i] = agora;
    }
    ultimoEstadoLido[i] = leituraAtual;

    // Se o sinal permaneceu estável pelo tempo de debounce, processa transição
    if ((agora - tempoUltimaMudanca[i]) > DEBOUNCE_MS) {
      if (leituraAtual != ultimoEstadoEstavel[i]) {
        ultimoEstadoEstavel[i] = leituraAtual;

        // Botão pressionado (nível LOW quando fecha para GND)
        if (ultimoEstadoEstavel[i] == LOW) {
          if (!canalJaAcionado[i] || (agora - ultimoAcionamento[i]) > COOLDOWN_MS) {
            canalJaAcionado[i] = true;
            ultimoAcionamento[i] = agora;

            // Feedback visual imediato sem bloquear leitura dos outros canais
            digitalWrite(LED_STATUS, HIGH);
            ledDesligarEm = agora + LED_PULSE_MS;

            // Canal 1 mantém formato legado exato; Canais 2..4 incluem sufixo :<n>
            if (i == 0) {
              Serial.println("FOX_BOTAO_PRESSIONADO");
            } else {
              Serial.print("FOX_BOTAO_PRESSIONADO:");
              Serial.println(i + 1);
            }
          }
        }
      }
    }
  }
}
