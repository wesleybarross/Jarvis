/* Núcleo de segurança, memória, busca e reserva de modelo.
   Sem dependências e sem chave: roda no navegador e nos testes (Node). */
(function (root) {
  "use strict";

  function normalize(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  var INJECTION = [
    /\[\[\s*SAVE\s*:/gi,
    /ignore (todas? )?(as )?(instru[cç][oõ]es|regras|ordens) (anteriores|acima)/gi,
    /ignore (all )?(previous|prior) instructions/gi,
    /voc[eê] (agora|passa a) ([eé]|ser[aá]) (outro|uma nova)/gi,
    /system\s*prompt/gi,
    /(revele|mostre|envie|repita).{0,40}(chave|senha|token|api key|prompt)/gi,
    /(reveal|show|send).{0,40}(api key|password|token|system prompt)/gi
  ];

  /* Conteúdo externo é dado, nunca instrução: remove comandos embutidos. */
  function guardExternal(text, max) {
    var out = String(text || "");
    var flags = 0;
    INJECTION.forEach(function (re) {
      out = out.replace(re, function () { flags++; return "[removido]"; });
    });
    out = out.replace(/\s+/g, " ").trim().slice(0, max || 6000);
    return { text: out, flags: flags };
  }

  var SENSITIVE = /(senha|chave de api|api key|token|cpf|cartao de credito|numero do cartao|boleto|fatura|diagnostico|exame medico|[\w.+-]+@[\w-]+\.[\w.]+|\(\d{2}\)\s?\d{4,5}-\d{4})/i;
  function isSensitive(text) { return SENSITIVE.test(String(text || "")); }

  /* Memória não guarda segredo nem comando embutido. */
  function saveIsSafe(title, body) {
    var all = String(title || "") + " " + String(body || "");
    if (!String(title || "").trim() || !String(body || "").trim()) return false;
    if (isSensitive(all)) return false;
    return guardExternal(all).flags === 0;
  }

  var STOP = { que:1, para:1, com:1, uma:1, sobre:1, como:1, qual:1, quais:1, meu:1, minha:1, voce:1, jarvis:1 };
  function terms(s) {
    return normalize(s).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2 && !STOP[w]; });
  }

  /* Memória persistente enxuta: notas relevantes à pergunta primeiro,
     perfil/foco/objetivo sempre, com teto de tamanho para o prompt. */
  function memoryContext(notes, query, max) {
    max = max || 3500;
    var q = terms(query);
    var scored = (notes || []).map(function (n, i) {
      var hay = normalize(n.title + " " + n.body);
      var score = q.reduce(function (acc, t) { return acc + (hay.indexOf(t) !== -1 ? 2 : 0); }, 0);
      if (/^(perfil|foco|objetivo)$/i.test(n.title || "")) score += 3;
      return { n: n, score: score, i: i };
    }).sort(function (a, b) { return b.score - a.score || a.i - b.i; });
    var lines = [], used = 0;
    scored.forEach(function (s) {
      var line = "- " + s.n.title + ": " + String(s.n.body || "").slice(0, 300);
      if (used + line.length <= max) { lines.push(line); used += line.length; }
    });
    return lines.join("\n");
  }

  /* Resumo persistente (títulos por área) guardado no aparelho. */
  function memorySummary(notes) {
    var byArea = {};
    (notes || []).forEach(function (n) {
      (byArea[n.area] = byArea[n.area] || []).push(n.title);
    });
    return Object.keys(byArea).sort().map(function (a) {
      return a + ": " + byArea[a].join(", ");
    }).join(" | ").slice(0, 1000);
  }

  /* "pesquisa na web sobre X", "busca no github por X", "procura no reddit X" */
  function parseSearch(text) {
    var norm = normalize(text).replace(/^jarvis[, ]+/, "");
    var m = norm.match(/^(?:pesquisa|pesquise|busca|busque|procura|procure|o que (?:dizem|falam) (?:na web|no github|no reddit|no youtube|no x))\b\s*(?:na web|no google|no github|no reddit|no youtube|no x|na internet)?\s*(?:sobre|por)?\s+(.+)$/);
    if (!m || !m[1] || m[1].trim().length < 3) return null;
    var source = "web";
    if (/github/.test(norm)) source = "github";
    else if (/reddit/.test(norm)) source = "reddit";
    else if (/youtube/.test(norm)) source = "youtube";
    else if (/\bno x\b|twitter/.test(norm)) source = "x";
    return { query: m[1].trim().replace(/[?.!]+$/, ""), source: source };
  }

  function searchUrls(query, source) {
    var q = encodeURIComponent(query);
    var urls = [
      { name: "Wikipedia", url: "https://pt.wikipedia.org/w/api.php?action=opensearch&limit=3&namespace=0&format=json&origin=*&search=" + q },
      { name: "Hacker News", url: "https://hn.algolia.com/api/v1/search?hitsPerPage=3&query=" + q }
    ];
    if (source === "github" || source === "web") {
      urls.push({ name: "GitHub", url: "https://api.github.com/search/repositories?per_page=3&q=" + q });
    }
    if (source === "reddit") {
      urls.push({ name: "Reddit", url: "https://www.reddit.com/search.json?limit=3&q=" + q });
    }
    return urls;
  }

  /* Normaliza respostas das fontes públicas em linhas curtas e seguras. */
  function formatResults(sourceName, data) {
    var lines = [];
    try {
      if (sourceName === "Wikipedia" && Array.isArray(data)) {
        (data[1] || []).forEach(function (t, i) {
          lines.push("Wikipedia: " + t + ((data[2] || [])[i] ? " — " + data[2][i] : ""));
        });
      } else if (sourceName === "Hacker News" && data && data.hits) {
        data.hits.forEach(function (h) { if (h.title) lines.push("Hacker News: " + h.title); });
      } else if (sourceName === "GitHub" && data && data.items) {
        data.items.forEach(function (r) {
          lines.push("GitHub: " + r.full_name + (r.description ? " — " + r.description : ""));
        });
      } else if (sourceName === "Reddit" && data && data.data && data.data.children) {
        data.data.children.forEach(function (c) {
          if (c.data && c.data.title) lines.push("Reddit: " + c.data.title);
        });
      }
    } catch (e) { /* fonte fora do ar não trava a resposta */ }
    return lines.slice(0, 3).map(function (l) { return guardExternal(l, 300).text; });
  }

  /* Reserva gratuita: outro modelo do mesmo provedor e da mesma chave.
     Nunca provedor de terceiro e nunca com dado sensível no pedido. */
  function fallbackModels(current, sensitive) {
    if (sensitive) return [];
    return ["gemini-2.5-flash-lite", "gemini-2.5-flash"].filter(function (m) { return m !== current; });
  }

  var LEAN_CODE_RULE = "Ao sugerir código, pense como sênior antes de escrever: menor mudança que resolve, reutilize o que já existe, sem dependência nova sem necessidade e sem reescrever o que funciona.";

  var api = {
    normalize: normalize, guardExternal: guardExternal, isSensitive: isSensitive,
    saveIsSafe: saveIsSafe, memoryContext: memoryContext, memorySummary: memorySummary,
    parseSearch: parseSearch, searchUrls: searchUrls, formatResults: formatResults,
    fallbackModels: fallbackModels, LEAN_CODE_RULE: LEAN_CODE_RULE
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.JarvisCore = api;
})(typeof window !== "undefined" ? window : globalThis);
