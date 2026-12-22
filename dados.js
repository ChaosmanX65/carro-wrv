// dados.js — guarda tudo no IndexedDB do próprio aparelho. Sem login, sem nuvem, sem servidor.
// Usado pela tela (app.js) e pelo service worker (avisos de lembrete).

const NOME_BANCO = 'carro-wrv';
const VERSAO_BANCO = 1;
export const LOJAS = ['abastecimentos', 'servicos', 'lembretes'];

let banco = null;

function abrir() {
  banco ??= new Promise((ok, falha) => {
    const pedido = indexedDB.open(NOME_BANCO, VERSAO_BANCO);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      for (const loja of LOJAS) db.createObjectStore(loja, { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('config');   // chave → valor (ex.: data do último backup)
    };
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(pedido.error);
    pedido.onblocked = () => falha(new Error('Feche as outras janelas do app e abra de novo.'));
  });
  return banco;
}

// Roda "agendar" numa transação e só resolve quando ela foi gravada de vez (oncomplete).
// "agendar" apenas cria os pedidos, sem await no meio (o IndexedDB fecha a transação sozinho).
async function transacao(lojas, modo, agendar) {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const tx = db.transaction(lojas, modo);
    const pedido = agendar(tx);
    tx.oncomplete = () => ok(pedido?.result);
    tx.onerror = () => falha(tx.error);
    tx.onabort = () => falha(tx.error ?? new Error('Gravação cancelada.'));
  });
}

export const listar = (loja) => transacao([loja], 'readonly', (tx) => tx.objectStore(loja).getAll());
export const salvar = (loja, registro) => transacao([loja], 'readwrite', (tx) => tx.objectStore(loja).put(registro));
export const excluir = (loja, id) => transacao([loja], 'readwrite', (tx) => tx.objectStore(loja).delete(id));
export const lerConfig = (chave) => transacao(['config'], 'readonly', (tx) => tx.objectStore('config').get(chave));
export const gravarConfig = (chave, valor) => transacao(['config'], 'readwrite', (tx) => tx.objectStore('config').put(valor, chave));

// Concluir um lembrete: grava o serviço e renova (ou apaga) o lembrete na mesma transação.
export function concluirLembrete(servico, lembrete, renovado) {
  return transacao(['servicos', 'lembretes'], 'readwrite', (tx) => {
    const pedido = tx.objectStore('servicos').put(servico);
    if (renovado) tx.objectStore('lembretes').put(renovado);
    else tx.objectStore('lembretes').delete(lembrete.id);
    return pedido;
  });
}

export async function exportarTudo() {
  const listas = await Promise.all(LOJAS.map(listar));
  return Object.fromEntries(LOJAS.map((loja, i) => [loja, listas[i]]));
}

// Restaurar backup: apaga tudo e grava o conteúdo do arquivo, numa transação só (ou tudo, ou nada).
export function substituirTudo(registros) {
  return transacao(LOJAS, 'readwrite', (tx) => {
    for (const loja of LOJAS) {
      const store = tx.objectStore(loja);
      store.clear();
      for (const registro of registros[loja]) store.put(registro);
    }
  });
}
