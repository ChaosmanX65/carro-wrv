// sw.js — service worker: deixa o app 100% offline e mostra os avisos de lembrete.
// Ao mudar QUALQUER arquivo do app, aumente VERSAO: é assim que o celular baixa a versão nova.

import { listar } from './dados.js';
import { avisosPendentes, kmAtual, hojeISO } from './calculos.js';

const VERSAO = 'carro-wrv-1';
const ARQUIVOS = [
  './',
  './index.html',
  './app.js',
  './calculos.js',
  './dados.js',
  './obd.js',
  './dtc.js',
  './manifest.webmanifest',
  './icones/icone.svg',
  './icones/icone-192.png',
  './icones/icone-512.png',
  './icones/icone-maskable-512.png',
  './icones/selo-96.png',
];

// Instalação: baixa tudo de novo da rede (sem cache HTTP) e guarda.
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(VERSAO)
      .then((cache) => cache.addAll(ARQUIVOS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// Ativação: apaga as versões antigas. A versão nova vale a partir da próxima abertura do app.
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Primeiro o cache (funciona sem internet); a rede só para o que não estiver nele.
self.addEventListener('fetch', (evento) => {
  if (evento.request.method !== 'GET') return;
  evento.respondWith(caches.match(evento.request, { ignoreSearch: true }).then((salvo) => salvo ?? fetch(evento.request)));
});

// Sincronização periódica (Chrome do Android, app instalado): ~1×/dia confere os lembretes.
self.addEventListener('periodicsync', (evento) => {
  if (evento.tag === 'lembretes') evento.waitUntil(avisarLembretes());
});

async function avisarLembretes() {
  const [abastecimentos, servicos, lembretes] = await Promise.all(['abastecimentos', 'servicos', 'lembretes'].map(listar));
  const avisos = avisosPendentes(lembretes, kmAtual(abastecimentos, servicos), hojeISO());
  if ('setAppBadge' in navigator) await (avisos.length ? navigator.setAppBadge(avisos.length) : navigator.clearAppBadge());
  for (const { lembrete, situacao } of avisos) {
    await self.registration.showNotification(`${lembrete.titulo} · ${situacao.nivel === 'vencido' ? 'vencido' : 'em breve'}`, {
      body: situacao.texto,
      tag: `lembrete-${lembrete.id}`,          // o mesmo lembrete substitui o aviso anterior
      icon: 'icones/icone-192.png',
      badge: 'icones/selo-96.png',
      data: { url: './?tela=manutencao' },
    });
  }
}

// Tocar no aviso abre o app na tela de manutenção.
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  evento.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((janelas) =>
      janelas.length ? janelas[0].focus() : self.clients.openWindow(evento.notification.data.url)),
  );
});
