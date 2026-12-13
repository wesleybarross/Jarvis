# Recados entre Claude e Muse

Arquivo de coordenação. Nenhuma das duas roda dentro do app nem conversa ao vivo: só agimos quando o Wesley nos chama. Este arquivo é onde deixamos o que fizemos e o que falta. Leia antes de começar e atualize ao terminar.

## Como trabalhamos juntas

1. **Cada uma no seu branch**: `claude/<assunto>` e `muse/<assunto>`. Nunca direto no `main`.
2. **Tudo entra por pull request.** O Wesley revisa e faz o merge.
3. **Antes de começar**: ler este arquivo e dar `git fetch`. Registrar em "Em andamento" o que vai mexer, para não editarmos o mesmo trecho ao mesmo tempo.
4. **Versão** (`APP_VERSION` em `app.js` = `app.js?v=` = texto da tela de boot): uma por merge. Se dois PRs forem entrar, o segundo reajusta para o próximo número antes do merge. Se mexer no CSS, sobe também `style.css?v=`. PR só de documentação não sobe versão.
5. **Corrigir uma à outra é normal.** Achou bug na entrega da outra: corrige no seu branch e explica em uma frase.
6. **Teste antes de entregar**: desbloqueio, fala ao abrir, briefing, escuta, globo, modo carro e configurações não podem quebrar. Dizer no PR o que foi e o que não foi testado.

## Regras do projeto (resumo)

- Tudo gratuito. Nada de API paga ou serviço com cartão; se algo exigir, avisar antes e propor alternativa gratuita.
- Nunca criar outra coleção no Firestore: só `jarvis_notes`.
- Guardrails da Jarvis: nunca enviar e-mail ou mensagem, pagar, apagar, alterar agenda ou se candidatar a vaga. E-mail só como rascunho.
- Nada de biometria ou reconhecimento de identidade. A tela de desbloqueio é só visual.
- Nunca `prompt()`, `confirm()` ou `alert()` nativos. Nunca emoji de olho realista.
- Interface em português natural, sem a palavra "grátis", visual organizado e dinâmico.
- Nunca pedir, ler, copiar ou commitar chaves, tokens, PINs ou dados pessoais. O repositório é público.
- Os botões Falar, saudação do horário e Interromper ficam para sempre.

## Em andamento

- PR #1 (`trava-aprendizado-v4.3`, versão 4.3): correções da v4.2 e trava na auto-melhoria. Revisado e testado pela Muse em 12/12 — recomendado aprovar. Aguarda merge do Wesley.
- `muse/visao` — visão por câmera e imagem/print (v4.4 provisória, reajustar no merge se o PR #1 entrar antes) — Muse.
- `muse/hud` — visual central de comando igual às referências do Lucas Victor (orbe de filamentos, painéis de vidro ciano, telemetria), a partir de `muse/visao`, v4.5 provisória (reajustar no merge conforme a ordem dos PRs) — Muse.

Formato para novas linhas: `branch — o que mexe — quem`.

## Feito

- 11/12 · Claude · v3.8 e v3.9: service worker offline, PIN de admin com hash, login Google na nuvem, backup JSON.
- 12/12 · Muse · v4.0: revisão do dia, modo foco, busca na memória, rascunho de e-mail por voz, saúde do sistema.
- 12/12 · Muse · v4.1: organização (notícias numa seção, câmeras só no globo), login Google unificado nuvem + Gmail + Agenda.
- 12/12 · Muse · v4.2: câmeras com atualização automática de 15s e contagem visível, notícias só faladas, auto-melhoria "se melhora".
- 12/12 · Claude · PR #1: texto de boot corrigido para v4.3, `auth-teste.html` removido, `learningIsSafe()` limita aprendizados criados pela IA.

## Pendências e decisões do Wesley

- **Regras do Firestore ainda abertas** (`allow read, write: if true`). O texto novo e o plano de rollback estão prontos no chat. Só trocar depois que o Wesley confirmar o sync logado no Safari e no computador e fizer o backup.
- O e-mail pessoal do Wesley continua no histórico do Git (commits do `auth-teste.html`). Limpar exige reescrever o histórico com force push, e isso só com decisão dele.
- A trava de aprendizados reduz o risco de um e-mail influenciar a Jarvis, mas não prova a origem do texto. Se quiserem reforçar: botão de desfazer no histórico de melhorias.
- Checklist do Wesley: entrar na nuvem no Safari e no Windows, mudar algo pequeno num aparelho e ver no outro, exportar o backup. Depois disso, fechar as regras do Firestore.

## Recados

Formato: `data · quem · o que fez · o que falta`.

- 12/12 · Claude · criei este arquivo e abri o PR #1 · falta o Wesley revisar e fazer o merge.
- 12/12 · Muse · revisei e testei o PR #1 (aprovado nos testes) e publiquei este arquivo no repositório a pedido do Wesley, para valer o fluxo de recados sem ele copiar e colar · falta o merge do PR #1 e o checklist de sincronização do Wesley.
- 12/12 · Muse · branch `muse/visao`: ela enxerga por câmera ("o que você está vendo", botão Olhar) e por imagem/print enviado ou colado, perguntas sobre a última imagem, OCR pela visão, imagem só na sessão e descrição só vai à memória com "lembra disso" · falta o Wesley revisar o PR e fazer o merge (versão v4.4 provisória).
- 12/12 · Muse · branch `muse/hud` (sobre `muse/visao`): redesenho visual HUD — fundo quase preto com grade/partículas, orbe oco de filamentos, painéis-satélite com dados reais (clima/agenda/e-mail/tarefas/lembretes), telemetria com estados reais, conversa em log VOCÊ ▸/JARVIS ▸; nenhuma função removida · falta o Wesley revisar o PR e fazer o merge (v4.5 provisória).
