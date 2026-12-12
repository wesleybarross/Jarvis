# Jarvis — Assistente Pessoal

Assistente pessoal por voz, estilo Iron Man, que roda direto no navegador — no celular, no computador, no notebook e no tablet. Fale com ela pelo microfone ou digite, e ela responde por voz.

🌐 **Usar agora:** https://wesleybarross.github.io/Jarvis/

## O que ela faz

- **Conversa por voz** — diga "ei Jarvis" e fale; ela responde em português, com voz natural
- **Inteligência artificial** — respostas do Google Gemini
- **Second Brain** — memória em grafo: ela consulta suas notas antes de responder e salva fatos novos sozinha
- **Clima e notícias ao vivo** — temperatura de São Paulo e as manchetes do dia em cada resposta
- **Temas e vozes** — 5 temas de cor, voz do aparelho ou vozes do Gemini na nuvem (30 vozes, masculinas e femininas)
- **Nuvem** — notas e configurações sincronizadas com o Firebase, funcionam em qualquer aparelho. Entre com sua conta Google (chip da nuvem ou configurações); sem login, ela usa só o cache do aparelho
- **Backup** — nas configurações, "Exportar backup (JSON)" baixa os dados da nuvem e a cópia do aparelho (sem chaves nem PINs)
- **Modo admin** — configurações protegidas por PIN de 4 dígitos
- **App** — instale na tela inicial (PWA), com ícone do reator

## Como usar

1. Abra o site e toque em **ATIVAR SISTEMA**
2. Diga **"ei Jarvis"** e faça sua pergunta (ou toque no microfone)
3. Para configurar (nome, voz, tema, palavra de ativação), toque no 🔒, crie um PIN e depois no ⚙️

A chave da API do Gemini fica só no seu aparelho — cole uma vez por aparelho, no modo admin.

## Arquivos

- `jarvis.html` — a página do assistente
- `app.js` — toda a lógica (voz, IA, Second Brain, configurações)
- `style.css` — visual e temas
- `index.html` — redireciona para o assistente
- `manifest.json` + `icon-*.png` — instalação como app (PWA)
- `sw.js` — service worker: rede primeiro, cache de reserva, para abrir o app offline

## Segurança

- O PIN de admin e o PIN da tela de bloqueio ficam só no aparelho, guardados como hash (SHA-256). São travas de interface, não protegem contra quem abre o DevTools.
- As chaves de API (Gemini, Google TTS) ficam só no `localStorage` do aparelho e nunca vão para a nuvem.
- O app só acessa o Firestore com a conta Google conectada (Firebase Auth), mas quem protege os dados de verdade são as **regras do banco** (a config do Firebase é pública por natureza). As regras devem exigir o login e o e-mail do dono; enquanto estiverem abertas, qualquer pessoa pode ler e gravar na coleção `jarvis_notes`.

## Tecnologias

- HTML, CSS e JavaScript puros (sem build)
- Google Gemini API (texto e voz)
- Firebase Firestore (Second Brain e configurações na nuvem)
- Open-Meteo (clima) e Google News (notícias)
- GitHub Pages (hospedagem)

## Autor

Feito por **Wesley Barros** — https://github.com/wesleybarross
