/**
 * Os sons curtos da conferencia (decisao da spec): um para bipe certo, um para linha completa, um para a venda conferida
 * e um para erro. Feitos na hora pelo Web Audio (sem arquivo de audio). A escolha de silenciar fica no navegador; sem
 * audio ou sem armazenamento, a conferencia so fica em silencio.
 */

const CHAVE = "rise:conferencia:som";

// [frequencia em Hz, duracao em s] de cada nota, tocadas em sequencia.
const NOTAS = {
  certo: [[880, 0.08]],
  linha: [[880, 0.08], [1320, 0.12]],
  concluida: [[660, 0.1], [880, 0.1], [1320, 0.18]],
  erro: [[220, 0.3]],
};

let contexto = null;

export function somLigado() {
  try {
    return window.localStorage.getItem(CHAVE) !== "0";
  } catch {
    return true;
  }
}

export function ligarSom(ligado) {
  try {
    window.localStorage.setItem(CHAVE, ligado ? "1" : "0");
  } catch {
    // Janela privada ou armazenamento cheio: vale so ate fechar a aba.
  }
}

/** @param {"certo"|"linha"|"concluida"|"erro"} tipo */
export function tocar(tipo) {
  if (!somLigado()) return;
  try {
    const Contexto = window.AudioContext ?? window.webkitAudioContext;
    if (!Contexto) return;
    contexto ??= new Contexto();
    let inicio = contexto.currentTime;
    for (const [frequencia, duracao] of NOTAS[tipo] ?? []) {
      const oscilador = contexto.createOscillator();
      const volume = contexto.createGain();
      // O erro e "aspero" (onda quadrada) para nao ser confundido com o bipe certo.
      oscilador.type = tipo === "erro" ? "square" : "sine";
      oscilador.frequency.value = frequencia;
      volume.gain.setValueAtTime(0.0001, inicio);
      volume.gain.exponentialRampToValueAtTime(0.2, inicio + 0.01);
      volume.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
      oscilador.connect(volume).connect(contexto.destination);
      oscilador.start(inicio);
      oscilador.stop(inicio + duracao + 0.02);
      inicio += duracao + 0.03;
    }
  } catch {
    // Navegador sem audio: a faixa e a cor continuam dizendo o que aconteceu.
  }
}
