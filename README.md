# Jarvis — Assistente Pessoal

Assistente pessoal por voz, estilo Iron Man, que roda direto no navegador — no celular, no computador, no notebook e no tablet. Fale com ela pelo microfone ou digite, e ela responde por voz.

🌐 **Usar agora:** https://wesleybarross.github.io/Jarvis/

## O que ela faz

- **Conversa por voz** — diga "ei Jarvis" e fale; ela responde em português, com voz natural
- **Inteligência artificial** — respostas do Google Gemini (plano gratuito)
- **Second Brain** — memória em grafo: ela consulta suas notas antes de responder e salva fatos novos sozinha
- **Clima e notícias ao vivo** — temperatura de São Paulo e as manchetes do dia em cada resposta
- **Temas e vozes** — 5 temas de cor, voz do aparelho ou vozes do Gemini na nuvem (30 vozes, masculinas e femininas)
- **Nuvem** — notas e configurações sincronizadas com o Firebase, funcionam em qualquer aparelho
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

## Tecnologias

- HTML, CSS e JavaScript puros (sem build)
- Google Gemini API (texto e voz)
- Firebase Firestore (Second Brain e configurações na nuvem)
- Open-Meteo (clima) e Google News (notícias)
- GitHub Pages (hospedagem gratuita)

## Tudo grátis

O projeto usa só planos gratuitos: Gemini, Firebase Spark e GitHub Pages. Nenhum cartão é necessário.

## Autor

Feito por **Wesley Barros** — https://github.com/wesleybarross
