(function(){
  "use strict";

  /* ===================== CONFIG (Fase 1 · entrevista) ===================== */
  const CONFIG = {
    name: "Jarvis",
    address: "senhor",
    themeColor: "azul reator",
    persona: "formal britânico (mordomo)",
    wakeWord: "ei jarvis",
    voiceGender: "masculina",
    model: "gemini-3.5-flash"
  };

  const APP_VERSION = "4.5"; // versão exibida na tela de boot — manter igual ao ?v= do script no jarvis.html

  // Mostra a versão real do código na tela de boot (o texto fixo do HTML fica desatualizado).
  try{
    const bv = document.querySelector(".boot-version");
    if(bv) bv.textContent = "v" + APP_VERSION + " · REBUILD";
  }catch(e){}

  // "Como o Jarvis te chama" — personalizável nas configurações (admin).
  try{
    const savedAddr = localStorage.getItem("jarvis_address");
    if(savedAddr) CONFIG.address = savedAddr;
  }catch(e){}

  // Nome do assistente e palavra para acordar — personalizáveis nas configurações (admin).
  try{
    const savedName = localStorage.getItem("jarvis_name");
    if(savedName) CONFIG.name = savedName;
    const savedWake = localStorage.getItem("jarvis_wakeword");
    if(savedWake) CONFIG.wakeWord = savedWake;
  }catch(e){}

  // Aplica o nome nas telas (marca, boot, ativação e dica da palavra de ativação).
  function applyIdentity(){
    const upper = CONFIG.name.toUpperCase();
    const brand = document.querySelector(".brand");
    if(brand) brand.textContent = upper;
    const bootName = document.querySelector(".boot-name");
    if(bootName) bootName.textContent = upper;
    const actName = document.querySelector(".act-name");
    if(actName) actName.textContent = upper;
    const lockName = document.querySelector(".lock-name");
    if(lockName) lockName.textContent = upper;
    const hint = document.querySelector(".act-hint");
    if(hint){
      const w = CONFIG.wakeWord.replace(/\b\w/g, function(c){ return c.toUpperCase(); });
      hint.textContent = "Diga '" + w + "' para começar";
    }
    document.title = CONFIG.name + " — Assistente Pessoal";
  }
  applyIdentity();

  /* ===================== FIREBASE (Second Brain na nuvem — plano gratuito) ===================== */
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyAHjLrtOhOlpAGuLusMJEiq_dgEXLYu0hc",
    authDomain: "jarvis-5450d.firebaseapp.com",
    projectId: "jarvis-5450d",
    storageBucket: "jarvis-5450d.firebasestorage.app",
    messagingSenderId: "862614255378",
    appId: "1:862614255378:web:aab0d87cf9e7d17fd225cb"
  };

  // v3.9 — A nuvem só abre com a conta Google conectada (Firebase Auth, popup
  // do Google). Sem login, `db` fica nulo e a Jarvis usa só o cache do aparelho:
  // todas as funções de nuvem já checam `if(!db)`. A sessão fica salva no
  // aparelho e volta sozinha. O e-mail que pode entrar é controlado pelas
  // regras do Firestore (não por este código).
  let db = null; // Firestore: só existe com a conta conectada
  let dbInstance = null;
  let authObj = null;
  let cloudUser = null;
  let authResolved = false; // true depois que o Firebase informou se há sessão
  try{
    if(window.firebase && FIREBASE_CONFIG.apiKey){
      firebase.initializeApp(FIREBASE_CONFIG);
      if(firebase.auth){ authObj = firebase.auth(); }
    }
  }catch(e){ authObj = null; }

  function cloudAuthMessage(text){
    const el = document.getElementById("cloud-auth-msg");
    if(el) el.textContent = text || "";
  }
  function friendlyAuthError(e){
    const code = (e && e.code) || "";
    if(code === "auth/popup-blocked") return "O navegador bloqueou a janela de login. Permita pop-ups para este site e tente de novo.";
    if(code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "Login cancelado.";
    if(code === "auth/unauthorized-domain") return "Este endereço ainda não está autorizado no Firebase.";
    if(code === "auth/network-request-failed") return "Sem conexão. Tente de novo quando estiver online.";
    return "Não foi possível entrar" + (code ? " (" + code + ")" : "") + ".";
  }
  // v4.1 — Um login Google só: o mesmo popup que abre a nuvem pede também
  // a leitura de Gmail/Agenda/Drive/Tarefas/Contatos, e o access token do
  // credential alimenta as chamadas Google existentes (googleAccessToken,
  // declarado mais abaixo; aqui só é tocado depois que o script carregou).
  const GOOGLE_API_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/tasks.readonly",
    "https://www.googleapis.com/auth/contacts.readonly"
  ];
  function gmailConnected(){
    try{ return googleConnected(); }catch(e){ return false; }
  }
  function captureGoogleToken(result){
    let token = "";
    try{
      token = (result && result.credential && result.credential.accessToken) || "";
      if(!token && result && window.firebase && firebase.auth.GoogleAuthProvider.credentialFromResult){
        const cred = firebase.auth.GoogleAuthProvider.credentialFromResult(result);
        token = (cred && cred.accessToken) || "";
      }
    }catch(e){}
    if(token){
      googleAccessToken = token;
      googleTokenExpiry = Date.now() + 55 * 60000; // token Google dura ~1h
      liveGoogle = ""; googleData = null;
    }
    return !!token;
  }
  function refreshGoogleUI(){
    try{ updateGoogleStatus(); }catch(e){}
    try{ renderLiveCards(); }catch(e){}
    updateCloudAccountUI();
    setCloudStatus(cloudUser ? "ok" : "off");
  }
  function updateCloudAccountUI(){
    const st = document.getElementById("cloud-account-status");
    const inBtn = document.getElementById("cloud-login-btn");
    const outBtn = document.getElementById("cloud-logout-btn");
    if(!authObj){
      if(st){ st.textContent = "Login indisponível: o Firebase não carregou."; st.style.color = "#ff5547"; }
      if(inBtn) inBtn.style.display = "none";
      if(outBtn) outBtn.style.display = "none";
      return;
    }
    if(st){
      if(cloudUser){
        st.textContent = "Conectada como " + (cloudUser.email || "conta Google")
          + (gmailConnected() ? " · nuvem, Gmail e Agenda ativos" : " · nuvem ativa; Gmail/Agenda aguardando reconexão (toque no botão abaixo)");
        st.style.color = gmailConnected() ? "#10b981" : "#ffc857";
      }
      else { st.textContent = authResolved ? "Não conectada. Um toque em Entrar com Google liga nuvem, Gmail e Agenda. Sem login, ela usa só a cópia deste aparelho." : "Verificando a conta…"; st.style.color = "#8a90a6"; }
    }
    if(inBtn){
      inBtn.style.display = (cloudUser && gmailConnected()) ? "none" : "";
      inBtn.textContent = cloudUser ? "Reconectar Google (Gmail e Agenda)" : "Entrar com Google";
    }
    if(outBtn) outBtn.style.display = cloudUser ? "" : "none";
  }
  // Conta conectada depois da abertura: carrega tudo da nuvem agora. Se o app
  // ainda não abriu, o initApp() carrega normalmente (o `db` já existe).
  function cloudSyncAll(){
    cloudLoadAgents();
    cloudLoadBrain();
    cloudLoadReminders();
    genericCloudLoad(ROUTINES_DOC_ID, routinesState, persistRoutines);
    genericCloudLoad(SHOPPING_DOC_ID, shoppingState, persistShopping);
    cloudLoadNotes();
    cloudLoadSettings();
  }
  function onCloudAuth(user){
    authResolved = true;
    cloudUser = user || null;
    if(cloudUser){
      if(!dbInstance){ try{ dbInstance = firebase.firestore(); }catch(e){ dbInstance = null; } }
      db = dbInstance;
      setCloudStatus(db ? "saving" : "off");
      cloudAuthMessage("");
      if(db && appInitialized){ cloudSyncAll(); }
    } else {
      db = null;
      setCloudStatus("off");
    }
    updateCloudAccountUI();
  }
  function flashCloudChip(text){
    const el = document.getElementById("cloud-status");
    if(!el) return;
    el.textContent = text;
    setTimeout(function(){ setCloudStatus("off"); }, 5000);
  }
  function startCloudLogin(opts){
    opts = opts || {};
    if(!authObj){ cloudAuthMessage("Login indisponível: o Firebase não carregou. Confira a internet e tente de novo."); return Promise.resolve(false); }
    cloudAuthMessage("Abrindo o login do Google… escolha a sua conta e aceite as permissões de leitura do Gmail e da Agenda.");
    const provider = new firebase.auth.GoogleAuthProvider();
    GOOGLE_API_SCOPES.concat(opts.extraScopes || []).forEach(function(scope){
      try{ provider.addScope(scope); }catch(e){}
    });
    // Já logado na nuvem: reautentica para renovar o token do Gmail/Agenda.
    const current = authObj.currentUser || cloudUser;
    const flow = (current && current.reauthenticateWithPopup)
      ? current.reauthenticateWithPopup(provider)
      : authObj.signInWithPopup(provider);
    return flow.then(function(result){
        const got = captureGoogleToken(result);
        if(got){
          cloudAuthMessage("Pronto: nuvem, Gmail e Agenda conectados.");
          refreshGoogleUI();
          try{ fetchGoogleBriefing().then(function(){ renderLiveCards(); }); }catch(e){}
        } else {
          // Escopos extras recusados/sem token: a nuvem continua de pé.
          cloudAuthMessage("Nuvem conectada, mas o Google não liberou o Gmail/Agenda desta vez. Toque em Reconectar Google e aceite as permissões de leitura.");
          refreshGoogleUI();
        }
        if(opts.onToken) opts.onToken(got);
        return got;
      })
      .catch(function(e){
        const code = (e && e.code) || "";
        if(cloudUser && (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request")){
          cloudAuthMessage("Reconexão cancelada. A nuvem segue conectada; o Gmail continua aguardando reconexão.");
        } else {
          cloudAuthMessage(friendlyAuthError(e) + (cloudUser ? " A nuvem segue conectada." : ""));
        }
        flashCloudChip(cloudUser ? "☁️ nuvem OK · Gmail reconectar" : "☁️ login não concluído");
        if(opts.onToken) opts.onToken(false);
        return false;
      });
  }
  function cloudLogout(){
    if(!authObj) return;
    try{ googleAccessToken = null; googleTokenExpiry = 0; liveGoogle = ""; googleData = null; }catch(e){}
    authObj.signOut()
      .then(function(){ cloudAuthMessage("Sessão encerrada. A Jarvis usa só a cópia deste aparelho."); refreshGoogleUI(); })
      .catch(function(){ cloudAuthMessage("Não foi possível sair agora."); });
  }
  if(authObj){ try{ authObj.onAuthStateChanged(onCloudAuth); }catch(e){} }

  /* ---------- Backup (JSON) ---------- */
  // Baixa um arquivo com os documentos da nuvem (se a conta estiver conectada)
  // e a cópia deste aparelho. Chaves de API, token do Google e PINs nunca entram.
  function jsonSafe(v){
    if(v && typeof v.toDate === "function"){ try{ return v.toDate().toISOString(); }catch(e){} }
    if(Array.isArray(v)) return v.map(jsonSafe);
    if(v && typeof v === "object"){
      const o = {};
      Object.keys(v).forEach(function(k){ o[k] = jsonSafe(v[k]); });
      return o;
    }
    return v;
  }
  function localBackupSnapshot(){
    const keys = ["jarvis_notes", AGENTS_LS_KEY, REMINDERS_LS_KEY, ROUTINES_LS_KEY, SHOPPING_LS_KEY, BRAIN_STATE_KEY];
    const out = {};
    keys.forEach(function(k){
      try{
        const raw = localStorage.getItem(k);
        if(raw === null) return;
        try{ out[k] = JSON.parse(raw); }catch(e){ out[k] = raw; }
      }catch(e){}
    });
    return out;
  }
  function downloadJson(obj, filename){
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ document.body.removeChild(a); URL.revokeObjectURL(url); }, 60000);
  }
  function backupFileName(){
    const d = new Date();
    const p = function(n){ return (n < 10 ? "0" : "") + n; };
    return "jarvis-backup-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".json";
  }
  function exportBackup(){
    const msg = document.getElementById("cloud-backup-status");
    const say = function(text, bad){
      if(!msg) return;
      msg.textContent = text;
      msg.style.color = bad ? "#ff5547" : "#10b981";
    };
    const finish = function(cloudDocs){
      downloadJson({
        app: "Jarvis",
        versao: APP_VERSION,
        geradoEm: new Date().toISOString(),
        origem: cloudDocs ? "nuvem + cópia do aparelho" : "somente cópia do aparelho",
        colecao: "jarvis_notes",
        documentosNuvem: cloudDocs || null,
        copiaLocal: localBackupSnapshot()
      }, backupFileName());
      say(cloudDocs
        ? "Backup baixado: " + Object.keys(cloudDocs).length + " documentos da nuvem + cópia deste aparelho."
        : "Backup baixado só com a cópia deste aparelho. Entre com o Google para incluir a nuvem.");
    };
    if(!db){ finish(null); return; }
    say("Lendo a nuvem…");
    db.collection("jarvis_notes").get().then(function(snap){
      const docs = {};
      snap.forEach(function(d){ docs[d.id] = jsonSafe(d.data()); });
      finish(docs);
    }).catch(function(){ say("Não consegui ler a nuvem. Nenhum arquivo foi baixado.", true); });
  }
  function initCloudUI(){
    const loginBtn = document.getElementById("cloud-login-btn");
    const logoutBtn = document.getElementById("cloud-logout-btn");
    const backupBtn = document.getElementById("cloud-backup-btn");
    const chip = document.getElementById("cloud-status");
    if(loginBtn) loginBtn.addEventListener("click", startCloudLogin);
    if(logoutBtn) logoutBtn.addEventListener("click", cloudLogout);
    if(backupBtn) backupBtn.addEventListener("click", exportBackup);
    if(chip) chip.addEventListener("click", function(){
      if(!authObj || !authResolved) return;
      if(!cloudUser || !gmailConnected()) startCloudLogin();
    });
    updateCloudAccountUI();
  }

  // As regras do Firestore liberam só a coleção jarvis_notes, por isso as
  // configurações ficam guardadas lá dentro, num documento reservado
  // ("settings"). O carregador de notas ignora documentos sem título e
  // texto, e a limpeza de notas nunca apaga esse documento.

  const SETTINGS_DOC_ID = "settings";
  const AGENTS_DOC_ID = "agents_tasks"; // tarefas dos agentes, mesmo esquema do doc de settings
  const BRAIN_DOC_ID = "brain_thoughts"; // pensamentos do cérebro ativo, mesmo esquema
  const REMINDERS_DOC_ID = "reminders"; // lembretes por voz (v3.0), mesmo esquema
  const ROUTINES_DOC_ID = "routines"; // rotinas personalizadas (v3.2), mesmo esquema
  const SHOPPING_DOC_ID = "shopping_list"; // lista de compras (v3.2), mesmo esquema

  const AREA = {
    metas:       { label: "Metas",      color: "#fbbf24" },
    trabalho:    { label: "Carreira",   color: "#ff5547" },
    projetos:    { label: "Projetos",   color: "#8b7cff" },
    financas:    { label: "Finanças",   color: "#f7931a" },
    aprendizado: { label: "Aprendizado",color: "#2dd4ff" },
    saude:       { label: "Saúde",      color: "#10b981" },
    relacoes:    { label: "Relações",   color: "#ec4899" },
    meta:        { label: "Outro",      color: "#8a90a6" }
  };

  const NOTES = [
    { id:"n1", area:"voce_perfil", title:"Perfil", body:"33 anos, Analista de Infraestrutura PL, mora em São Paulo - SP." },
    { id:"n2", area:"trabalho",    title:"Foco",    body:"Foco em crescer na carreira visando independência financeira." },
    { id:"n3", area:"financas",    title:"Objetivo",body:"Crescer financeiramente e se tornar mais organizado com as finanças." },
    { id:"n4", area:"aprendizado", title:"Interesses", body:"Acompanha o mangá/anime One Piece, o universo Marvel, e estuda a Bíblia." }
  ];
  // "voce_perfil" não é uma área oficial do mapa AREA (a área VOCÊ não tem cor própria na
  // especificação) — tratamos como "meta" (cinza) na exibição/cor do grafo.
  AREA.voce_perfil = { label:"Perfil", color:"#8a90a6" };

  const REL = [ ["n1","n2"], ["n1","n3"], ["n1","n4"], ["n2","n3"] ];

  /* ===================== ESTADO ===================== */
  let notesState = loadNotes();
  let sessionMessages = [];
  let busy = false;
  let awaitingCommand = false;
  let briefingMode = false; // true só no comando em que o usuário pediu o resumo do dia (briefing em partes)
  let triageMode = false; // true só na chamada em que o usuário perguntou de e-mails/contas
  let selectedVoice = null;
  let recognition = null;

  function loadNotes(){
    try{
      const raw = localStorage.getItem("jarvis_notes");
      if(raw){ const parsed = JSON.parse(raw); if(Array.isArray(parsed) && parsed.length) return parsed; }
    }catch(e){}
    return JSON.parse(JSON.stringify(NOTES));
  }
  function persistNotes(){
    try{ localStorage.setItem("jarvis_notes", JSON.stringify(notesState)); }catch(e){}
    cloudSaveNotes();
  }

  function setCloudStatus(s){
    const el = document.getElementById("cloud-status");
    if(!el) return;
    // v3.9: sem conta conectada, "off" vira convite para entrar (o chip é tocável)
    if(s === "off" && authObj && !cloudUser){ s = "login"; }
    el.style.cursor = "";
    el.title = "";
    if(s === "ok"){
      try{ localStorage.setItem("jarvis_last_sync", String(Date.now())); }catch(e){}
      if(cloudUser && !gmailConnected()){
        el.textContent = "☁️ nuvem OK · Gmail reconectar";
        el.style.color = "#ffc857"; el.style.cursor = "pointer";
        el.title = "Toque para reconectar o Gmail e a Agenda (o acesso dura cerca de 1 hora)";
      } else {
        el.textContent = cloudUser ? "☁️ nuvem + Gmail OK" : "☁️ nuvem OK";
        el.style.color = "#10b981";
      }
    }
    else if(s === "off"){ el.textContent = "☁️ nuvem off"; el.style.color = "#ff5547"; }
    else if(s === "login"){
      if(!authResolved){ el.textContent = "☁️ …"; el.style.color = "#8a90a6"; }
      else {
        el.textContent = "☁️ entrar com Google";
        el.style.color = "#ffc857";
        el.style.cursor = "pointer";
        el.title = "Um toque conecta nuvem, Gmail e Agenda";
      }
    }
    else { el.textContent = "☁️ …"; el.style.color = "#8a90a6"; }
  }

  // Grava as notas na nuvem (Firestore). Se a nuvem falhar, o app
  // continua funcionando só com o cache local — nada se perde.
  function cloudSaveNotes(){
    if(!db){ setCloudStatus("off"); return; }
    try{
      const writes = notesState.map(function(n){
        return db.collection("jarvis_notes").doc(n.id).set({
          area: n.area, title: n.title, body: n.body,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      });
      Promise.all(writes).then(function(){ setCloudStatus("ok"); }).catch(function(){ setCloudStatus("off"); });
      db.collection("jarvis_notes").get().then(function(snap){
        const ids = {};
        notesState.forEach(function(n){ ids[n.id] = true; });
        snap.forEach(function(doc){ if(doc.id === SETTINGS_DOC_ID || doc.id === AGENTS_DOC_ID || doc.id === BRAIN_DOC_ID || doc.id === REMINDERS_DOC_ID || doc.id === ROUTINES_DOC_ID || doc.id === SHOPPING_DOC_ID) return; if(!ids[doc.id]) doc.ref.delete(); });
      }).catch(function(){});
    }catch(e){ setCloudStatus("off"); }
  }

  // Na abertura, busca as notas da nuvem e MESCLA com as locais (nunca
  // apaga nada): notas que só existem na nuvem entram, notas que só
  // existem no celular sobem para a nuvem. Em caso de conflito no mesmo
  // id, vale a versão local.
  function cloudLoadNotes(){
    if(!db){ setCloudStatus("off"); return; }
    db.collection("jarvis_notes").get().then(function(snap){
      setCloudStatus("ok");
      const byId = {};
      notesState.forEach(function(n){ byId[n.id] = n; });
      let changed = false;
      snap.forEach(function(doc){
        const d = doc.data() || {};
        if(d.title && d.body && !byId[doc.id]){
          notesState.push({ id: doc.id, area: d.area || "meta", title: d.title, body: d.body });
          changed = true;
        }
      });
      if(snap.empty){
        if(notesState.length){ cloudSaveNotes(); }
        return;
      }
      if(changed){
        try{ localStorage.setItem("jarvis_notes", JSON.stringify(notesState)); }catch(e){}
        renderGraph();
      }
      cloudSaveNotes(); // sobe para a nuvem as notas que só existem localmente
    }).catch(function(){ setCloudStatus("off"); });
  }

  function esc(s){
    return String(s==null?"":s)
      .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
      .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  }
  function normalize(s){
    return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  }


  /* ===================== AGENTES (orquestração de tarefas) ===================== */
  // Painel de agentes: orquestrador no centro, agentes em volta e quadro
  // de tarefas (na fila -> executando -> resolvido). As tarefas ficam no
  // localStorage e sincronizam num documento reservado ("agents_tasks")
  // dentro da coleção jarvis_notes — mesmo esquema do doc "settings",
  // porque as regras do Firestore só liberam essa coleção. Só tarefas
  // sincronizam; chaves e PIN nunca saem do aparelho.
  const AGENTS = [
    { id: "construtor",  label: "Construtor" },
    { id: "jarvis",      label: "Jarvis" },
    { id: "designer",    label: "Designer" },
    { id: "carreira",    label: "Carreira" },
    { id: "pesquisador", label: "Pesquisador" },
    { id: "agenda",      label: "Agenda" }
  ];
  const TASK_STATUS = [
    { id: "fila",       label: "Na fila" },
    { id: "executando", label: "Executando" },
    { id: "resolvido",  label: "Resolvido" }
  ];
  const AGENTS_LS_KEY = "jarvis_agents_tasks";
  let agentsState = loadAgentsState();
  let agentsSaveTimer = null;
  let agentRunState = {}; // tarefas executando de verdade agora (id -> token), só nesta sessão

  function agentLabel(id){
    const a = AGENTS.find(function(x){ return x.id === id; });
    return a ? a.label : "Construtor";
  }
  function seedAgentTasks(){
    const now = Date.now();
    return [
      { id: "seed1", title: "Financeiro do painel central", agent: "construtor", status: "resolvido", createdAt: now, updatedAt: now },
      { id: "seed2", title: "Bloco de resumo só quando tem problema", agent: "construtor", status: "resolvido", createdAt: now, updatedAt: now },
      { id: "seed3", title: "Escolher foto de perfil do Instagram", agent: "designer", status: "fila", createdAt: now, updatedAt: now },
      { id: "seed4", title: "Reconectar Google na Jarvis", agent: "jarvis", status: "fila", createdAt: now, updatedAt: now }
    ];
  }
  function loadAgentsState(){
    try{
      const raw = localStorage.getItem(AGENTS_LS_KEY);
      if(raw){
        const p = JSON.parse(raw);
        if(p && Array.isArray(p.tasks)){
          p.tasks.forEach(function(t){ if(t) delete t.progress; }); // progresso é só da sessão
          return { seeded: !!p.seeded, tasks: p.tasks, deleted: Array.isArray(p.deleted) ? p.deleted : [] };
        }
      }
    }catch(e){}
    // Primeira vez neste aparelho: semeia com as tarefas reais de hoje.
    // O campo seeded impede re-semear se ele apagar tudo depois.
    return { seeded: true, tasks: seedAgentTasks(), deleted: [] };
  }
  function persistAgents(){
    try{ localStorage.setItem(AGENTS_LS_KEY, JSON.stringify(agentsState)); }catch(e){}
    cloudSaveAgents();
  }
  function cloudSaveAgents(){
    if(!db) return;
    if(agentsSaveTimer) clearTimeout(agentsSaveTimer);
    agentsSaveTimer = setTimeout(function(){
      try{
        db.collection("jarvis_notes").doc(AGENTS_DOC_ID).set({
          seeded: agentsState.seeded,
          tasks: agentsState.tasks.map(function(t){ const c = Object.assign({}, t); delete c.progress; return c; }),
          deleted: agentsState.deleted,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(function(){});
      }catch(e){}
    }, 500);
  }
  // Mescla nuvem + local sem perder tarefa: união por id (vale a versão
  // mais recente de cada tarefa) e exclusões respeitadas dos dois lados.
  function cloudLoadAgents(){
    if(!db) return;
    db.collection("jarvis_notes").doc(AGENTS_DOC_ID).get().then(function(doc){
      if(doc.exists){
        const d = doc.data() || {};
        const cloudTasks = Array.isArray(d.tasks) ? d.tasks : [];
        const deleted = {};
        (agentsState.deleted || []).concat(Array.isArray(d.deleted) ? d.deleted : []).forEach(function(id){ deleted[id] = true; });
        const byId = {};
        cloudTasks.concat(agentsState.tasks).forEach(function(t){
          if(!t || !t.id || deleted[t.id]) return;
          if(!byId[t.id] || (t.updatedAt || 0) >= (byId[t.id].updatedAt || 0)) byId[t.id] = t;
        });
        Object.keys(byId).forEach(function(id){ delete byId[id].progress; });
        agentsState = {
          seeded: agentsState.seeded || !!d.seeded,
          tasks: Object.keys(byId).map(function(id){ return byId[id]; }),
          deleted: Object.keys(deleted)
        };
        try{ localStorage.setItem(AGENTS_LS_KEY, JSON.stringify(agentsState)); }catch(e){}
        renderAgents();
      }
      cloudSaveAgents(); // sobe o estado mesclado (ou o seed, na primeira vez)
    }).catch(function(){});
  }
  function addAgentTask(title, agent){
    const now = Date.now();
    const task = {
      id: "t" + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      title: title, agent: agent || "construtor", status: "fila",
      createdAt: now, updatedAt: now
    };
    agentsState.tasks.push(task);
    persistAgents();
    renderAgents();
    return task;
  }
  function moveAgentTask(id, status){
    const t = agentsState.tasks.find(function(x){ return x.id === id; });
    if(!t) return null;
    if(status !== "executando") cancelAgentRun(id);
    t.status = status;
    t.updatedAt = Date.now();
    persistAgents();
    renderAgents();
    // Mover para "Executando" (na tela ou por voz) põe o agente para
    // trabalhar de verdade na tarefa (ver módulo de autonomia).
    if(status === "executando") runAgentTask(t);
    return t;
  }
  function deleteAgentTask(id){
    cancelAgentRun(id);
    agentsState.tasks = agentsState.tasks.filter(function(x){ return x.id !== id; });
    if(agentsState.deleted.indexOf(id) === -1) agentsState.deleted.push(id);
    persistAgents();
    renderAgents();
  }
  function tasksByStatus(status){
    return agentsState.tasks
      .filter(function(t){ return t.status === status; })
      .sort(function(a, b){ return (a.createdAt || 0) - (b.createdAt || 0); });
  }
  function agentsSummaryText(){
    const fila = tasksByStatus("fila"), exec = tasksByStatus("executando"), res = tasksByStatus("resolvido");
    let txt = "AGENTES — quadro de tarefas do usuário (use apenas estes dados ao falar de tarefas, nunca invente): "
      + exec.length + " executando, " + fila.length + " na fila, " + res.length + " resolvidas.";
    if(exec.length) txt += " Executando: " + exec.map(function(t){ return t.title + " (" + agentLabel(t.agent) + ")"; }).join("; ") + ".";
    if(fila.length) txt += " Na fila: " + fila.map(function(t){ return t.title + " (" + agentLabel(t.agent) + ")"; }).join("; ") + ".";
    if(res.length) txt += " Resolvidas: " + res.slice(-5).map(function(t){ return t.title; }).join("; ") + ".";
    return txt;
  }
  function renderAgents(){
    const net = document.getElementById("agents-network");
    const board = document.getElementById("agents-board");
    if(!net || !board) return;
    const execAgents = {};
    agentsState.tasks.forEach(function(t){ if(t.status === "executando") execAgents[t.agent] = true; });
    // Rede HUD: orquestrador no centro, agentes em volta
    const cx = 260, cy = 150, rx = 195, ry = 105;
    let svg = '<svg viewBox="0 0 520 300" role="img" aria-label="Rede de agentes">';
    AGENTS.forEach(function(a, i){
      const ang = (Math.PI * 2 * i / AGENTS.length) - Math.PI / 2;
      const x = cx + rx * Math.cos(ang), y = cy + ry * Math.sin(ang);
      const on = !!execAgents[a.id];
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="agent-link' + (on ? " on" : "") + '"/>';
    });
    svg += '<circle cx="' + cx + '" cy="' + cy + '" r="34" class="agent-core-ring"/><circle cx="' + cx + '" cy="' + cy + '" r="24" class="agent-core"/>'
      + '<text x="' + cx + '" y="' + (cy + 52) + '" class="agent-name core">' + esc(CONFIG.name.toUpperCase()) + '</text>'
      + '<text x="' + cx + '" y="' + (cy + 66) + '" class="agent-sub">ORQUESTRADOR</text>';
    AGENTS.forEach(function(a, i){
      const ang = (Math.PI * 2 * i / AGENTS.length) - Math.PI / 2;
      const x = cx + rx * Math.cos(ang), y = cy + ry * Math.sin(ang);
      const on = !!execAgents[a.id];
      const count = agentsState.tasks.filter(function(t){ return t.agent === a.id && t.status !== "resolvido"; }).length;
      svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="17" class="agent-node' + (on ? " on" : "") + '"/>'
        + '<text x="' + x.toFixed(1) + '" y="' + (y + 34).toFixed(1) + '" class="agent-name">' + esc(a.label) + '</text>'
        + (count ? '<text x="' + x.toFixed(1) + '" y="' + (y + 47).toFixed(1) + '" class="agent-sub">' + count + (count === 1 ? " tarefa" : " tarefas") + '</text>' : "");
    });
    svg += "</svg>";
    net.innerHTML = svg;
    // Quadro de tarefas
    board.innerHTML = TASK_STATUS.map(function(col){
      const list = tasksByStatus(col.id);
      const cards = list.map(function(t){
        const date = t.createdAt ? new Date(t.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
        let actions = "";
        if(col.id === "fila") actions += '<button class="agent-act" data-act="executando" data-id="' + esc(t.id) + '">Executar</button>';
        if(col.id === "executando") actions += '<button class="agent-act" data-act="resolvido" data-id="' + esc(t.id) + '">Resolver</button><button class="agent-act" data-act="fila" data-id="' + esc(t.id) + '">Voltar</button>';
        if(col.id === "resolvido") actions += '<button class="agent-act" data-act="fila" data-id="' + esc(t.id) + '">Reabrir</button>';
        actions += '<button class="agent-act danger" data-act="excluir" data-id="' + esc(t.id) + '" title="Excluir tarefa">Excluir</button>';
        let extra = "";
        if(t.progress === "trabalhando") extra += '<div class="agent-progress"><span></span></div><div class="agent-task-note">Agente trabalhando agora…</div>';
        else if(t.progress === "aguardando") extra += '<div class="agent-task-note">Aguardando um agente ficar livre…</div>';
        if(t.error) extra += '<div class="agent-task-error">' + esc(t.error) + '</div>';
        if(t.result) extra += '<details class="agent-result"><summary>Ver resultado</summary><div>' + esc(t.result) + '</div></details>';
        return '<div class="agent-task"><div class="agent-task-title">' + esc(t.title) + '</div>'
          + '<div class="agent-task-meta">' + esc(agentLabel(t.agent)) + (date ? " · " + date : "") + '</div>'
          + extra
          + '<div class="agent-task-actions">' + actions + '</div></div>';
      }).join("");
      return '<div class="agent-col"><div class="agent-col-head">' + col.label + ' <span class="agent-count">' + list.length + '</span></div>'
        + (cards || '<div class="agent-empty">Nenhuma tarefa</div>') + '</div>';
    }).join("");
    board.querySelectorAll(".agent-act").forEach(function(b){
      b.addEventListener("click", function(){
        const act = b.getAttribute("data-act"), id = b.getAttribute("data-id");
        if(act === "excluir") deleteAgentTask(id); else moveAgentTask(id, act);
      });
    });
    const total = document.getElementById("agents-count");
    if(total) total.textContent = tasksByStatus("executando").length + " executando · " + tasksByStatus("fila").length + " na fila · " + tasksByStatus("resolvido").length + " resolvidas";
  }
  function initAgentsUI(){
    const sel = document.getElementById("agent-task-agent");
    if(sel && !sel.options.length){
      AGENTS.forEach(function(a){
        const o = document.createElement("option");
        o.value = a.id; o.textContent = a.label;
        sel.appendChild(o);
      });
    }
    const addBtn = document.getElementById("agent-task-add-btn");
    const input = document.getElementById("agent-task-input");
    function submit(){
      const title = input.value.trim();
      if(!title) return;
      addAgentTask(title, sel ? sel.value : "construtor");
      input.value = "";
    }
    if(addBtn) addBtn.addEventListener("click", submit);
    if(input) input.addEventListener("keydown", function(e){ if(e.key === "Enter") submit(); });
    renderAgents();
    cloudLoadAgents();
  }
  // Comandos de tarefa por voz/texto, resolvidos localmente (sem Gemini):
  // criar, listar e concluir tarefas do quadro de agentes.
  function handleAgentCommand(text){
    const norm = normalize(text).trim();
    function reply(msg){
      sessionMessages.push({ role: "user", content: text });
      sessionMessages.push({ role: "assistant", content: msg });
      setBusy(true);
      setState("thinking");
      speak(msg);
      return true;
    }
    // Criar: "adiciona tarefa: X", "nova tarefa X", "cria tarefa pro Designer: X"
    const addMatch = norm.match(/^(?:jarvis[, ]+)?(?:adiciona|adicionar|cria|criar|nova|novo|coloca|colocar)\s+(?:uma\s+)?tarefa\s*(.*)$/);
    if(addMatch){
      let rest = (addMatch[1] || "").trim();
      let agent = "construtor";
      AGENTS.forEach(function(a){
        const an = normalize(a.label);
        const re = new RegExp("^(?:pro|para o|para a|para|do|da)\s+" + an + "\b\s*:?\s*");
        if(re.test(rest)){ agent = a.id; rest = rest.replace(re, "").trim(); }
      });
      rest = rest.replace(/^[:\-]\s*/, "").trim();
      if(!rest) return reply("Qual é a tarefa, " + CONFIG.address + "? Diga, por exemplo: adiciona tarefa, revisar o site do cliente.");
      // Recupera o título com a grafia original quando possível
      const title = rest.charAt(0).toUpperCase() + rest.slice(1);
      addAgentTask(title, agent);
      return reply("Tarefa adicionada na fila do agente " + agentLabel(agent) + ", " + CONFIG.address + ": " + title + ".");
    }
    // Concluir / começar: "conclui a tarefa X", "começa a tarefa X"
    const moveMatch = norm.match(/^(?:jarvis[, ]+)?(conclui|concluir|termina|terminar|finaliza|finalizar|comeca|comecar|inicia|iniciar|executa|executar)\s+(?:a\s+)?tarefa\s+(.+)$/);
    if(moveMatch){
      const query = moveMatch[2].trim();
      const start = /^(comeca|comecar|inicia|iniciar|executa|executar)$/.test(moveMatch[1]);
      const target = agentsState.tasks.find(function(t){
        return normalize(t.title).indexOf(query) !== -1 || query.indexOf(normalize(t.title)) !== -1;
      });
      if(!target) return reply("Não encontrei essa tarefa no quadro, " + CONFIG.address + ".");
      moveAgentTask(target.id, start ? "executando" : "resolvido");
      return reply(start
        ? "O agente " + agentLabel(target.agent) + " começou a trabalhar na tarefa, " + CONFIG.address + ": " + target.title + ". Aviso quando concluir."
        : "Tarefa resolvida, " + CONFIG.address + ": " + target.title + ".");
    }
    // Listar: "minhas tarefas", "o que está executando", "o que tem na fila"
    if(norm.indexOf("minhas tarefas") !== -1 || norm.indexOf("quadro de tarefas") !== -1
      || norm.indexOf("o que esta executando") !== -1 || norm.indexOf("o que tem na fila") !== -1
      || norm.indexOf("tarefas dos agentes") !== -1){
      const fila = tasksByStatus("fila"), exec = tasksByStatus("executando"), res = tasksByStatus("resolvido");
      let msg = "No quadro de agentes, " + CONFIG.address + ": " + exec.length + " executando, " + fila.length + " na fila e " + res.length + " resolvidas.";
      if(exec.length) msg += " Executando agora: " + exec.map(function(t){ return t.title; }).join("; ") + ".";
      if(fila.length) msg += " Na fila: " + fila.slice(0, 3).map(function(t){ return t.title; }).join("; ") + (fila.length > 3 ? ", e mais " + (fila.length - 3) + "." : ".");
      if(!exec.length && !fila.length) msg += " Nada pendente no momento.";
      return reply(msg);
    }
    return false;
  }


  /* ===================== AUTONOMIA (ela agindo sozinha, com o app aberto) =====================
     Nível 1 de autonomia: enquanto a Jarvis estiver aberta e desbloqueada,
     ela vigia o relógio (briefing automático 1x/dia), a agenda (reunião em
     ~15 min) e os e-mails importantes novos (conta/vencimento entra junto),
     avisando falando — sem interromper uma fala em andamento (avisos entram
     numa fila e saem nos intervalos). Mover uma tarefa para "Executando"
     põe o agente para trabalhar de verdade via Gemini e salva o resultado
     no quadro. Sem Google conectado, a vigia de agenda/e-mail não roda;
     sem chave do Gemini, não há execução de tarefa (o briefing em partes
     é local e acontece mesmo sem chave).
     A vigia pausa com a aba oculta ou atrás da tela de desbloqueio. */
  const AUTO_ENABLED_KEY = "jarvis_auto_enabled";
  const AUTO_BRIEFING_TIME_KEY = "jarvis_auto_briefing_time";
  const AUTO_MAIL_KEY = "jarvis_auto_mail";
  const AUTO_MEETING_KEY = "jarvis_auto_meeting";
  const AUTO_BRIEFING_DAY_KEY = "jarvis_auto_briefing_day";
  const AUTO_SPEAK_OPEN_KEY = "jarvis_speak_on_open";
  const AUTO_MAIL_SEEN_KEY = "jarvis_auto_mail_seen";
  const AUTO_MAIL_BASELINE_KEY = "jarvis_auto_mail_baseline";
  const AUTO_MEETING_SEEN_KEY = "jarvis_auto_meeting_seen";
  let userInteracted = false; // áudio do navegador só libera após interação
  let announceQueue = [];
  let announcedKeys = {};
  let autoTimer = null;
  let lastMailCheck = 0;
  let lastMeetingCheck = 0;
  let autoToastTimer = null;
  let pendingOpenSpeech = null; // fala de abertura aguardando o 1º toque (áudio bloqueado sem interação)
  // Interação real libera o áudio do navegador. Desbloqueio pelo rosto
  // NÃO é toque: sem interação nesta sessão, a fala de abertura espera
  // na tela (cartões) e sai no primeiro toque/tecla, uma única vez.
  ["pointerdown", "keydown"].forEach(function(ev){
    document.addEventListener(ev, function(){
      userInteracted = true;
      flushPendingOpenSpeech();
      processAnnounceQueue();
    }, { passive: true });
  });
  function flushPendingOpenSpeech(){
    if(!pendingOpenSpeech || !userInteracted || lockVisible || !appInitialized || busy) return; // próximo toque tenta de novo
    const fn = pendingOpenSpeech;
    pendingOpenSpeech = null;
    fn(); // saudação de abertura tem prioridade; avisos esperam o busy
  }
  let agentRunQueue = []; // tarefas executando aguardando um agente livre

  function getAutoEnabled(){ try{ return localStorage.getItem(AUTO_ENABLED_KEY) !== "0"; }catch(e){ return true; } }
  function getAutoMail(){ try{ return localStorage.getItem(AUTO_MAIL_KEY) !== "0"; }catch(e){ return true; } }
  function getAutoMeeting(){ try{ return localStorage.getItem(AUTO_MEETING_KEY) !== "0"; }catch(e){ return true; } }
  // Falar ao abrir (padrão ligado): ao desbloquear, ela cumprimenta e dá
  // o resumo sozinha, sem ele apertar botão nenhum.
  function getSpeakOnOpen(){ try{ return localStorage.getItem(AUTO_SPEAK_OPEN_KEY) !== "0"; }catch(e){ return true; } }
  function getAutoBriefingTime(){
    try{
      const v = localStorage.getItem(AUTO_BRIEFING_TIME_KEY) || "";
      if(/^\d{2}:\d{2}$/.test(v)) return v;
    }catch(e){}
    return "08:00";
  }
  function capAddress(){
    const a = CONFIG.address || "senhor";
    return a.charAt(0).toUpperCase() + a.slice(1);
  }
  function todayKey(d){
    d = d || new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function loadSeenMap(key){
    try{
      const p = JSON.parse(localStorage.getItem(key) || "{}");
      if(p && typeof p === "object") return p;
    }catch(e){}
    return {};
  }
  function saveSeenMap(key, map){
    // Mantém só os 300 registros mais recentes, para não crescer sem fim.
    const keys = Object.keys(map).sort(function(a, b){ return (map[b] || 0) - (map[a] || 0); }).slice(0, 300);
    const out = {};
    keys.forEach(function(k){ out[k] = map[k]; });
    try{ localStorage.setItem(key, JSON.stringify(out)); }catch(e){}
  }

  // Aviso espontâneo: aparece na tela (toast HUD) e entra na fila de fala.
  // Só fala depois que ele já interagiu na sessão, nunca atrás da tela de
  // desbloqueio, nunca interrompendo uma fala/resposta em andamento; cada
  // chave de aviso sai uma única vez.
  function showAutoToast(text){
    const el = document.getElementById("auto-toast");
    if(!el) return;
    el.textContent = text;
    el.classList.add("show");
    if(autoToastTimer) clearTimeout(autoToastTimer);
    autoToastTimer = setTimeout(function(){ el.classList.remove("show"); }, 14000);
  }
  function announce(text, key){
    if(key){
      if(announcedKeys[key]) return;
      announcedKeys[key] = true;
    }
    if(typeof focusUntil !== "undefined" && focusUntil > Date.now() && String(key || "").indexOf("urgente") !== 0){
      heldAnnouncements.push(text); return; // modo foco: guarda p/ depois
    }
    showAutoToast(text);
    announceQueue.push(text);
    processAnnounceQueue();
  }
  function clearAnnounceQueue(){
    announceQueue = [];
    const el = document.getElementById("auto-toast");
    if(el) el.classList.remove("show");
  }
  function processAnnounceQueue(){
    if(!announceQueue.length || busy || !userInteracted || lockVisible || document.hidden || !appInitialized) return;
    const text = announceQueue.shift();
    setBusy(true);
    setState("speaking");
    speak(text);
  }

  function startAutonomy(){
    // Interação real é registrada pelo listener global (toque/tecla).
    // Desbloqueio pelo rosto não conta como toque para o áudio.
    document.addEventListener("visibilitychange", function(){
      if(!document.hidden) autonomyTick(); // voltou para a aba: retoma a vigia
    });
    setTimeout(autonomyTick, 12000); // primeira vigia pouco depois de abrir
    if(!brainDueAt) brainDueAt = Date.now() + BRAIN_FIRST_DELAY_MS; // primeiro pensamento ~3 min após abrir
    if(autoTimer) clearInterval(autoTimer);
    autoTimer = setInterval(autonomyTick, 30000);
  }
  function autonomyTick(){
    if(!appInitialized || lockVisible || document.hidden) return;
    updateBriefingButton(); // saudação do botão acompanha a virada do horário
    checkFocusEnd(); // modo foco (v4.0)
    checkReminders(); // lembrete na hora marcada (mesmo com "Agir sozinha" desligado)
    checkTimers(); // timers vencidos (v3.2)
    renderLiveCards();
    ensureListening();
    processAnnounceQueue();
    // Notícias em tempo real: atualiza a cada ~10 min com ela aberta e
    // desbloqueada (independente do "Agir sozinha"; o aviso falado de
    // manchete nova é que depende dele). Sem seção na tela: alimenta
    // contexto do Gemini, briefing e o comando falado.
    if(Date.now() - lastNewsCheck >= NEWS_REFRESH_MS) refreshNews(false);
    if(!getAutoEnabled()){ renderBrainStatus(); return; }
    checkAutoBriefing();
    checkNightReview(); // revisão do dia ~21h (v4.0)
    checkBrainCycle(); // cérebro ativo: pensa sozinha de tempos em tempos
    checkSelfImprove(); // auto-melhoria local 1x/dia, sem gastar IA
    const now = Date.now();
    if(googleConnected() && getAutoMeeting() && now - lastMeetingCheck >= 120000){
      lastMeetingCheck = now;
      checkUpcomingMeeting();
    }
    if(googleConnected() && getAutoMail() && now - lastMailCheck >= 300000){
      lastMailCheck = now;
      checkNewMail();
    }
  }

  // Briefing automático: 1x por dia no horário configurado. Se ela abrir
  // depois do horário, ainda dá o briefing uma vez, dentro de uma janela
  // de 4 horas (não faz sentido "bom dia" à noite). Briefing manual no
  // mesmo dia também conta e suprime o automático.
  function checkAutoBriefing(){
    const now = new Date();
    const parts = getAutoBriefingTime().split(":");
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(parts[0]), Number(parts[1]));
    if(now < due || now.getTime() > due.getTime() + 4 * 3600000) return;
    try{ if(localStorage.getItem(AUTO_BRIEFING_DAY_KEY) === todayKey(now)) return; }catch(e){}
    if(busy || !userInteracted) return; // tenta de novo no próximo ciclo
    // O briefing em partes é montado localmente com os dados reais das
    // fontes (clima/agenda/e-mails/notícias) — não precisa da chave do
    // Gemini para acontecer.
    try{ localStorage.setItem(AUTO_BRIEFING_DAY_KEY, todayKey(now)); }catch(e){}
    processCommand(briefingGreeting(new Date())); // mesmo briefing manual: nunca inventa dados
  }

  // Reunião começando em até 15 minutos: avisa uma vez por evento.
  function checkUpcomingMeeting(){
    const now = new Date();
    const from = new Date(now.getTime() - 2 * 60000);
    const to = new Date(now.getTime() + 20 * 60000);
    googleFetch("/calendar/v3/calendars/primary/events?timeMin=" + encodeURIComponent(from.toISOString())
      + "&timeMax=" + encodeURIComponent(to.toISOString()) + "&singleEvents=true&orderBy=startTime&maxResults=5")
      .then(function(d){
        const seen = loadSeenMap(AUTO_MEETING_SEEN_KEY);
        let changed = false;
        ((d && d.items) || []).forEach(function(ev){
          if(!ev.start || !ev.start.dateTime) return; // dia todo não avisa
          const st = new Date(ev.start.dateTime);
          const mins = Math.round((st.getTime() - Date.now()) / 60000);
          if(mins < 0 || mins > 15) return;
          const k = (ev.id || ev.summary || "evento") + "|" + ev.start.dateTime;
          if(seen[k]) return;
          seen[k] = Date.now();
          changed = true;
          const hh = ("0" + st.getHours()).slice(-2) + ":" + ("0" + st.getMinutes()).slice(-2);
          const when = mins <= 1 ? "começando agora" : "em " + mins + " minutos, às " + hh;
          announce(capAddress() + ", você tem " + (ev.summary || "um compromisso") + " " + when + ".", "meeting-" + k);
        });
        if(changed) saveSeenMap(AUTO_MEETING_SEEN_KEY, seen);
      }).catch(function(){ /* sem agenda agora; tenta no próximo ciclo */ });
  }

  // E-mails importantes novos (triagem local, sem gastar cota do Gemini):
  // conta/boleto/vencimento sempre conta; o resto, por palavras de atenção
  // no assunto/trecho. A primeira checagem só registra o que já existe,
  // para não despejar os não lidos antigos de uma vez.
  const MAIL_ATTENTION_RE = /boleto|fatura|vencimento|vence|cobranca|pagamento|prazo|urgente|reuniao|entrevista|candidatura|processo seletivo|banco|seguranca|alerta|bloqueio|senha|atraso|vencid|entrega/;
  function mailSubjectFrom(d){
    const hs = (d && d.payload && d.payload.headers) || [];
    let subj = "", from = "";
    hs.forEach(function(h){ if(h.name === "Subject") subj = h.value; if(h.name === "From") from = h.value; });
    from = from.replace(/<[^>]+>/g, "").replace(/"/g, "").trim();
    return { subject: (subj || "Sem assunto").slice(0, 120), from: from };
  }
  function checkNewMail(){
    const billsQuery = '(boleto OR fatura OR vencimento OR "vence em" OR cobrança) newer_than:14d';
    Promise.all([
      googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent("is:unread") + "&maxResults=10").catch(function(){ return null; }),
      googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent(billsQuery) + "&maxResults=5").catch(function(){ return null; })
    ]).then(function(results){
      const unread = (results[0] && results[0].messages) || [];
      const bills = (results[1] && results[1].messages) || [];
      const billIds = {};
      bills.forEach(function(m){ if(m && m.id) billIds[m.id] = true; });
      const seenIds = {};
      const ids = [];
      unread.concat(bills).forEach(function(m){
        if(m && m.id && !seenIds[m.id]){ seenIds[m.id] = true; ids.push(m.id); }
      });
      if(!ids.length) return;
      return Promise.all(ids.map(function(id){
        return googleFetch("/gmail/v1/users/me/messages/" + id + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From").catch(function(){ return null; });
      })).then(function(ds){
        const seen = loadSeenMap(AUTO_MAIL_SEEN_KEY);
        let baseline = false;
        try{ baseline = !!localStorage.getItem(AUTO_MAIL_BASELINE_KEY); }catch(e){}
        const fresh = [];
        ds.forEach(function(d){
          if(!d || !d.id) return;
          const isNew = !seen[d.id];
          seen[d.id] = Date.now();
          if(!baseline || !isNew) return;
          const info = mailSubjectFrom(d);
          const isBill = !!billIds[d.id];
          if(isBill || MAIL_ATTENTION_RE.test(normalize(info.subject + " " + (d.snippet || "")))){
            fresh.push({ subject: info.subject, from: info.from, isBill: isBill });
          }
        });
        saveSeenMap(AUTO_MAIL_SEEN_KEY, seen);
        if(!baseline){
          try{ localStorage.setItem(AUTO_MAIL_BASELINE_KEY, "1"); }catch(e){}
          return;
        }
        if(!fresh.length) return;
        const first = fresh[0];
        let msg;
        if(fresh.length === 1){
          msg = capAddress() + ", chegou um e-mail que precisa de atenção: " + first.subject
            + (first.from ? ", de " + first.from : "") + "."
            + (first.isBill ? " Parece ser conta ou vencimento." : "");
        } else {
          msg = capAddress() + ", chegaram " + fresh.length + " e-mails que precisam de atenção. O primeiro: "
            + first.subject + (first.from ? ", de " + first.from : "") + "."
            + (fresh.some(function(f){ return f.isBill; }) ? " Há conta ou vencimento entre eles." : "");
        }
        announce(msg);
      });
    }).catch(function(){ /* sem e-mail agora; tenta no próximo ciclo */ });
  }

  // Agente trabalhando de verdade: chama o Gemini com o papel do agente,
  // salva o resultado na tarefa (sincroniza no quadro) e avisa ao concluir.
  // O progresso na tela reflete a chamada real — nada de fingir trabalho.
  const AGENT_ROLES = {
    construtor: "Você é o agente Construtor, especialista em construir e organizar projetos, sites e sistemas.",
    jarvis: "Você é o agente Jarvis, assistente pessoal: organização, lembretes e preparação do dia a dia.",
    designer: "Você é o agente Designer, especialista em identidade visual, layout e apresentação.",
    carreira: "Você é o agente Carreira, especialista em vagas, currículo e crescimento profissional em tecnologia.",
    pesquisador: "Você é o agente Pesquisador, especialista em levantar informações, comparar opções e resumir achados.",
    agenda: "Você é o agente Agenda, especialista em compromissos, prazos e planejamento de tempo."
  };
  function runAgentTask(task){
    if(!task || task.status !== "executando" || agentRunState[task.id]) return;
    let key = "";
    try{ key = localStorage.getItem("gemini_key") || ""; }catch(e){}
    if(!key){
      task.status = "fila";
      delete task.progress;
      task.error = "Sem a chave do Gemini neste aparelho, o agente não consegue trabalhar. Cole a chave e execute de novo.";
      task.updatedAt = Date.now();
      persistAgents();
      renderAgents();
      announce(capAddress() + ", não consegui executar a tarefa " + task.title + ": ainda não tenho a chave do Gemini neste aparelho.");
      return;
    }
    if(Object.keys(agentRunState).length >= 2){
      if(agentRunQueue.indexOf(task.id) === -1) agentRunQueue.push(task.id);
      task.progress = "aguardando";
      renderAgents();
      return;
    }
    startAgentRun(task, key);
  }
  function pumpAgentQueue(){
    while(Object.keys(agentRunState).length < 2 && agentRunQueue.length){
      const id = agentRunQueue.shift();
      const t = agentsState.tasks.find(function(x){ return x.id === id; });
      if(t && t.status === "executando") runAgentTask(t);
    }
  }
  function cancelAgentRun(id){
    if(agentRunState[id]) agentRunState[id].cancelled = true;
    delete agentRunState[id];
    agentRunQueue = agentRunQueue.filter(function(x){ return x !== id; });
    const t = agentsState.tasks.find(function(x){ return x.id === id; });
    if(t) delete t.progress;
    pumpAgentQueue();
  }
  function startAgentRun(task, key){
    const token = { cancelled: false };
    agentRunState[task.id] = token;
    task.progress = "trabalhando";
    delete task.error;
    renderAgents();
    const brain = notesState.map(function(n){ return "- " + n.title + ": " + n.body; }).join("\n");
    const systemPrompt = (AGENT_ROLES[task.agent] || AGENT_ROLES.construtor)
      + " O usuário colocou uma tarefa para você executar. Entregue um resultado curto e realmente útil em português do Brasil: um plano, um rascunho, próximos passos ou uma lista de verificação, conforme a tarefa — no máximo 10 linhas, texto simples, sem markdown. Nunca invente dados pessoais, valores, datas ou fatos que você não tem. Se a tarefa exigir uma ação real fora do seu alcance (enviar mensagem, comprar, escolher uma foto, acessar uma conta), entregue a preparação completa e diga com clareza o que depende do usuário. Trate o usuário como \"" + CONFIG.address + "\"."
      + (brain ? "\nContexto pessoal do usuário (Second Brain):\n" + brain : "");
    const controller = new AbortController();
    const timeoutId = setTimeout(function(){ controller.abort(); }, 45000);
    function finish(){
      clearTimeout(timeoutId);
      delete agentRunState[task.id];
      pumpAgentQueue();
    }
    fetch("https://generativelanguage.googleapis.com/v1beta/models/" + CONFIG.model + ":generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: "Tarefa: " + task.title }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 600 }
      }),
      signal: controller.signal
    })
    .then(function(r){
      if(!r.ok){
        const err = new Error("http_error");
        err.status = r.status;
        throw err;
      }
      return r.json();
    })
    .then(function(data){
      finish();
      if(token.cancelled || task.status !== "executando") return; // ele tirou de Executando no meio
      let text = "";
      if(data && Array.isArray(data.candidates) && data.candidates.length){
        const parts = data.candidates[0].content && data.candidates[0].content.parts;
        if(Array.isArray(parts)){
          text = parts.filter(function(x){ return x && x.text; }).map(function(x){ return x.text; }).join("\n").trim();
        }
      }
      if(!text) throw new Error("empty");
      task.result = text.slice(0, 4000);
      task.completedAt = Date.now();
      task.status = "resolvido";
      delete task.progress;
      delete task.error;
      task.updatedAt = Date.now();
      persistAgents();
      renderAgents();
      announce(capAddress() + ", o agente " + agentLabel(task.agent) + " concluiu a tarefa: " + task.title + ". O resultado ficou salvo no quadro de agentes.");
    })
    .catch(function(err){
      finish();
      if(token.cancelled || task.status !== "executando") return;
      let reason = "houve uma falha de conexão";
      if(err && err.name === "AbortError") reason = "a resposta demorou demais";
      else if(err && err.status === 429) reason = "atingimos o limite da API do Gemini agora";
      else if(err && (err.status === 400 || err.status === 403)) reason = "a chave do Gemini foi recusada";
      else if(err && err.status) reason = "a API do Gemini respondeu com erro " + err.status;
      else if(err && err.message === "empty") reason = "o agente não devolveu resultado";
      task.status = "fila";
      delete task.progress;
      task.error = "Não concluiu: " + reason + ". A tarefa voltou para a fila.";
      task.updatedAt = Date.now();
      persistAgents();
      renderAgents();
      announce(capAddress() + ", o agente " + agentLabel(task.agent) + " não conseguiu concluir a tarefa " + task.title + ": " + reason + ". Ela voltou para a fila.");
    });
  }


  /* ===================== CÉREBRO ATIVO (pensando sozinha com IA) =====================
     De tempos em tempos, com ela aberta e desbloqueada, a Jarvis faz UM
     ciclo de reflexão com o Gemini: revisa tarefas, e-mails/agenda (se o
     Google estiver conectado), manchetes, clima, trajeto e Second Brain,
     decide UMA ação no máximo — nada, avisar falando, executar uma tarefa
     da fila, criar uma tarefa ou aprender uma nota — e registra o
     pensamento na área Pensamentos (abaixo do quadro de agentes), mesmo
     quando não fala nada. Limites duros: nunca envia e-mail/mensagem,
     nunca paga, nunca apaga nada, nunca altera agenda, nunca se
     candidata a nada. Criar/executar tarefa e guardar nota são o teto.
     Economia de cota: sem chave do Gemini não roda; se nada mudou desde
     o último ciclo (mesmas tarefas/e-mails/agenda/manchetes/notas), pula
     a chamada; falha não tem retry — só no próximo ciclo.
     Interruptores: "Cérebro ativo" é o dela; "Agir sozinha" desligado
     pausa o cérebro junto (ela não age nem fala sozinha). Os pensamentos
     ficam no aparelho e sincronizam num documento reservado
     ("brain_thoughts") da coleção jarvis_notes, últimos 20. */
  const BRAIN_ENABLED_KEY = "jarvis_brain_enabled";
  const BRAIN_INTERVAL_KEY = "jarvis_brain_interval";
  const BRAIN_STATE_KEY = "jarvis_brain_state";
  const BRAIN_FIRST_DELAY_MS = 3 * 60000; // primeiro pensamento ~3 min após abrir
  let brainState = loadBrainState();
  let brainRunning = false;
  let brainDueAt = 0; // quando o próximo ciclo vence (0 = ainda não agendado)
  let brainSaveTimer = null;

  function getBrainEnabled(){ try{ return localStorage.getItem(BRAIN_ENABLED_KEY) !== "0"; }catch(e){ return true; } }
  function getBrainIntervalMin(){
    try{
      const v = parseInt(localStorage.getItem(BRAIN_INTERVAL_KEY), 10);
      if(v === 15 || v === 30 || v === 60) return v;
    }catch(e){}
    return 30;
  }
  function loadBrainState(){
    try{
      const p = JSON.parse(localStorage.getItem(BRAIN_STATE_KEY) || "null");
      if(p && Array.isArray(p.thoughts)){
        return {
          thoughts: p.thoughts.slice(0, 20),
          dedup: (p.dedup && typeof p.dedup === "object") ? p.dedup : {},
          lastCycleAt: Number(p.lastCycleAt) || 0,
          pendingSuggestion: (p.pendingSuggestion && p.pendingSuggestion.title) ? p.pendingSuggestion : null,
          lastFingerprint: String(p.lastFingerprint || ""),
          improvements: Array.isArray(p.improvements) ? p.improvements.slice(0, 30) : [],
          learnings: Array.isArray(p.learnings) ? p.learnings.slice(0, 30) : [],
          errors: Array.isArray(p.errors) ? p.errors.slice(0, 30) : [],
          rejected: Array.isArray(p.rejected) ? p.rejected.slice(0, 50) : [],
          lastSuggestionAt: Number(p.lastSuggestionAt) || 0,
          lastImproveAt: Number(p.lastImproveAt) || 0,
          pinnedSuggestion: String(p.pinnedSuggestion || "")
        };
      }
    }catch(e){}
    return { thoughts: [], dedup: {}, lastCycleAt: 0, lastFingerprint: "", pendingSuggestion: null, improvements: [], learnings: [], errors: [], rejected: [], lastSuggestionAt: 0, lastImproveAt: 0, pinnedSuggestion: "" };
  }
  function persistBrain(){
    // Dedup enxuto: mantém só os 300 registros mais recentes.
    const keys = Object.keys(brainState.dedup).sort(function(a, b){
      return (brainState.dedup[b] || 0) - (brainState.dedup[a] || 0);
    }).slice(0, 300);
    const dedup = {};
    keys.forEach(function(k){ dedup[k] = brainState.dedup[k]; });
    brainState.dedup = dedup;
    brainState.thoughts = brainState.thoughts.slice(0, 20);
    brainState.improvements = (brainState.improvements || []).slice(0, 30);
    brainState.learnings = (brainState.learnings || []).slice(0, 30);
    brainState.errors = (brainState.errors || []).slice(0, 30);
    try{ localStorage.setItem(BRAIN_STATE_KEY, JSON.stringify(brainState)); }catch(e){}
    cloudSaveBrain();
  }
  function cloudSaveBrain(){
    if(!db) return;
    if(brainSaveTimer) clearTimeout(brainSaveTimer);
    brainSaveTimer = setTimeout(function(){
      try{
        db.collection("jarvis_notes").doc(BRAIN_DOC_ID).set({
          thoughts: brainState.thoughts,
          dedup: brainState.dedup,
          lastCycleAt: brainState.lastCycleAt,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(function(){});
      }catch(e){}
    }, 500);
  }
  // Mescla nuvem + local: pensamentos unidos por id (mais recentes primeiro,
  // últimos 20), dedup com o registro mais novo de cada chave.
  function cloudLoadBrain(){
    if(!db) return;
    db.collection("jarvis_notes").doc(BRAIN_DOC_ID).get().then(function(doc){
      if(doc.exists){
        const d = doc.data() || {};
        const byId = {};
        (Array.isArray(d.thoughts) ? d.thoughts : []).concat(brainState.thoughts).forEach(function(t){
          if(t && t.id && t.at) byId[t.id] = t;
        });
        brainState.thoughts = Object.keys(byId).map(function(id){ return byId[id]; })
          .sort(function(a, b){ return (b.at || 0) - (a.at || 0); }).slice(0, 20);
        const cloudDedup = (d.dedup && typeof d.dedup === "object") ? d.dedup : {};
        Object.keys(cloudDedup).forEach(function(k){
          if(!brainState.dedup[k] || cloudDedup[k] > brainState.dedup[k]) brainState.dedup[k] = cloudDedup[k];
        });
        if(Number(d.lastCycleAt) > brainState.lastCycleAt) brainState.lastCycleAt = Number(d.lastCycleAt);
      }
      persistBrain(); // sobe o estado mesclado
      renderThoughts();
    }).catch(function(){});
  }
  function brainTime(at){
    const d = new Date(at);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function brainStatusText(){
    if(!getBrainEnabled()) return "cérebro ativo desligado nas configurações";
    if(!getAutoEnabled()) return "pausado — ligue \"Agir sozinha\" para ela pensar sozinha";
    let hasKey = false;
    try{ hasKey = !!localStorage.getItem("gemini_key"); }catch(e){}
    if(!hasKey) return "aguardando a chave do Gemini neste aparelho";
    if(brainRunning) return "pensando agora…";
    const parts = [];
    if(brainState.lastCycleAt) parts.push("última revisão às " + brainTime(brainState.lastCycleAt));
    if(brainDueAt){
      const mins = Math.max(0, Math.round((brainDueAt - Date.now()) / 60000));
      parts.push(brainState.lastCycleAt
        ? "próxima às " + brainTime(brainDueAt)
        : "primeiro pensamento em ~" + Math.max(1, mins) + " min");
    }
    parts.push("a cada " + getBrainIntervalMin() + " min");
    return parts.join(" · ");
  }
  function renderBrainStatus(){
    const el = document.getElementById("brain-status");
    if(el) el.textContent = brainStatusText();
  }
  function renderThoughts(){
    renderBrainStatus();
    const list = document.getElementById("brain-thoughts");
    if(!list) return;
    if(!brainState.thoughts.length){
      list.innerHTML = '<div class="thought-empty">Ela ainda não completou o primeiro ciclo de pensamento. Deixe-a aberta e desbloqueada — ou pergunte "o que você está pensando".</div>';
      return;
    }
    list.innerHTML = brainState.thoughts.map(function(t){
      const when = new Date(t.at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
        + " · " + brainTime(t.at);
      return '<div class="thought"><div class="thought-head"><span class="thought-time">' + esc(when) + '</span>'
        + '<span class="thought-action' + (t.action === "falha" ? " bad" : "") + '">' + esc(t.actionLabel || "Nada a fazer") + '</span></div>'
        + '<div class="thought-summary">' + esc(t.summary || "") + '</div></div>';
    }).join("");
  }
  function recordThought(summary, action, actionLabel){
    const thought = {
      id: "p" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      at: Date.now(),
      summary: String(summary || "").slice(0, 300),
      action: action || "nada",
      actionLabel: String(actionLabel || "Nada a fazer agora").slice(0, 140)
    };
    // Ciclos seguidos sem mudança não enchem a lista: atualiza o registro.
    if(action === "sem-mudanca" && brainState.thoughts.length
      && brainState.thoughts[0].action === "sem-mudanca"){
      brainState.thoughts[0].at = thought.at;
      brainState.thoughts[0].summary = thought.summary;
    } else {
      brainState.thoughts.unshift(thought);
    }
    brainState.thoughts = brainState.thoughts.slice(0, 20);
    brainState.lastCycleAt = thought.at;
    persistBrain();
    renderThoughts();
    return thought;
  }
  function brainHash(s){
    let h = 5381;
    for(let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return String(h);
  }
  // Fotografia do momento, só com dados reais já disponíveis. O núcleo da
  // impressão digital (tarefas/e-mails/agenda/manchetes/notas) decide se
  // vale gastar uma chamada ao Gemini; relógio e clima ficam fora dela.
  function brainSnapshot(){
    const fila = tasksByStatus("fila");
    const exec = tasksByStatus("executando");
    const res = tasksByStatus("resolvido").slice(-5);
    const now = new Date();
    const lines = [];
    lines.push("AGORA: " + now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })
      + ", " + brainTime(now.getTime()) + ".");
    if(liveWeather) lines.push(liveWeather);
    const route = liveRouteText();
    if(route) lines.push(route);
    lines.push("TAREFAS NA FILA (id entre colchetes): " + (fila.length
      ? fila.map(function(t){ return "[" + t.id + "] " + t.title + " (agente " + agentLabel(t.agent) + ")"; }).join("; ")
      : "nenhuma") + ".");
    lines.push("TAREFAS EXECUTANDO: " + (exec.length
      ? exec.map(function(t){ return t.title + " (agente " + agentLabel(t.agent) + ")"; }).join("; ")
      : "nenhuma") + ".");
    lines.push("TAREFAS RESOLVIDAS RECENTES: " + (res.length
      ? res.map(function(t){ return t.title; }).join("; ") : "nenhuma") + ".");
    lines.push(googleConnected() && liveGoogle
      ? liveGoogle
      : "GOOGLE: não conectado nesta sessão — sem dados de e-mail e agenda neste ciclo. Não invente compromissos nem e-mails.");
    if(newsItems.length){
      lines.push("MANCHETES ATUAIS: " + newsItems.slice(0, 6).map(function(n){
        return n.title + (n.source ? " (" + n.source + ")" : "");
      }).join(" | ") + ".");
    }
    lines.push("SECOND BRAIN (notas que ela já sabe): " + (notesState.length
      ? notesState.map(function(n){ return n.title + ": " + n.body; }).join(" | ")
      : "nenhuma nota") + ".");
    if(getSelfImprove()){
      const top = topUsage().slice(0, 5);
      if(top.length) lines.push("COMANDOS QUE ELE MAIS USA: " + top.map(function(u){ return u.cmd + " (" + u.count + "x)"; }).join("; ") + ".");
      const errs = (brainState.errors || []).filter(function(e){ return e.count >= 2; }).slice(0, 3);
      if(errs.length) lines.push("FALHAS RECORRENTES DELA: " + errs.map(function(e){ return e.msg + " (" + e.count + "x)"; }).join("; ") + ".");
      if((brainState.learnings || []).length) lines.push("APRENDIZADOS DELA: " + brainState.learnings.slice(0, 3).map(function(l){ return l.text; }).join(" | ") + ".");
    }
    if(brainState.thoughts.length){
      lines.push("PENSAMENTOS RECENTES DELA (não repita a mesma ação): " + brainState.thoughts.slice(0, 5)
        .map(function(t){ return brainTime(t.at) + " " + t.summary + " [" + t.actionLabel + "]"; }).join(" | ") + ".");
    }
    const core = agentsState.tasks.map(function(t){
        return t.id + ":" + t.status + ":" + (t.updatedAt || 0);
      }).join(",")
      + "|" + (googleConnected() ? liveGoogle : "sem-google")
      + "|" + newsItems.slice(0, 6).map(function(n){ return n.title; }).join("|")
      + "|" + notesState.map(function(n){ return n.id + ":" + n.title + ":" + n.body; }).join("|");
    return { text: lines.join("\n"), fingerprint: brainHash(core) };
  }
  function brainDedupSeen(key, withinMs){
    const at = brainState.dedup[key];
    if(!at) return false;
    return withinMs ? (Date.now() - at < withinMs) : true;
  }
  function brainDedupMark(key){ brainState.dedup[key] = Date.now(); }
  // Executa a decisão já validada. Qualquer coisa fora das regras vira
  // "nada" registrado — ela nunca age fora da lista permitida.
  function applyBrainDecision(decision, summary){
    const action = decision && decision.acao;
    if(action === "avisar"){
      const text = String(decision.texto || "").trim().slice(0, 300);
      const key = "alert:" + normalize(text).slice(0, 120);
      if(!text || brainDedupSeen(key)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark(key);
      recordThought(summary, "avisar", "Avisou falando");
      announce(text, "brain-" + key);
      return;
    }
    if(action === "executar"){
      const task = agentsState.tasks.find(function(t){ return t.id === decision.tarefa_id; });
      if(!task || task.status !== "fila" || brainDedupSeen("exec:" + task.id, 6 * 3600000)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark("exec:" + task.id);
      recordThought(summary, "executar", "Mandou o " + agentLabel(task.agent) + " executar: " + task.title);
      moveAgentTask(task.id, "executando"); // mecanismo existente, máx. 2 simultâneos
      return;
    }
    if(action === "criar_tarefa"){
      const title = String(decision.titulo || "").trim().slice(0, 120);
      const agent = AGENTS.some(function(a){ return a.id === decision.agente; }) ? decision.agente : "construtor";
      const key = "task:" + normalize(title);
      const exists = agentsState.tasks.some(function(t){
        return t.status !== "resolvido" && normalize(t.title) === normalize(title);
      });
      if(title.length < 3 || exists || brainDedupSeen(key)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark(key);
      addAgentTask(title, agent);
      recordThought(summary, "criar_tarefa", "Criou tarefa para o " + agentLabel(agent) + ": " + title);
      return;
    }
    if(action === "aprender"){
      const area = AREA[decision.area] ? decision.area : "meta";
      const title = String(decision.nota_titulo || "").trim().slice(0, 40);
      const body = String(decision.nota_texto || "").trim().slice(0, 400);
      const key = "note:" + normalize(title);
      const exists = notesState.some(function(n){ return normalize(n.title) === normalize(title); });
      // Nota com título já existente não é sobrescrita sozinha: o que ele
      // já guardou vale mais do que uma inferência dela.
      if(title.length < 2 || body.length < 10 || exists || brainDedupSeen(key)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark(key);
      saveOrUpdateNote(area, title, body);
      recordThought(summary, "aprender", "Aprendeu e guardou no Second Brain: " + title);
      return;
    }
    if(action === "plano_dia"){
      const today = new Date().toDateString();
      const plan = String(decision.texto || "").trim().slice(0, 400);
      if(plan.length < 10 || brainDedupSeen("plan:" + today)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark("plan:" + today);
      recordThought(summary + " Plano do dia: " + plan, "plano_dia", "Montou o plano do dia");
      announce(capAddress() + ", montei seu plano do dia. " + plan, "brain-plan-" + today);
      return;
    }
    if(action === "melhorar"){
      // Melhoria segura dentro do app, aplicada sozinha e registrada.
      if(!getSelfImprove()){ recordThought(summary, "nada", "Nada a fazer agora"); return; }
      const tipo = String(decision.melhoria_tipo || "");
      const texto = String(decision.texto || decision.titulo || "").trim().slice(0, 240);
      if(texto.length < 8){ recordThought(summary, "nada", "Nada a fazer agora"); return; }
      if(tipo === "aprendizado"){
        if(!recordLearning(texto)){ recordThought(summary, "nada", "Nada a fazer agora"); return; }
        recordImprovement("registrei um aprendizado: " + texto);
        return;
      }
      if(tipo === "sugestoes"){
        brainState.pinnedSuggestion = normalize(texto).slice(0, 48);
        recordImprovement('ajustei as sugestões para destacar "' + texto + '"');
        return;
      }
      if(tipo === "rotina"){
        const steps = parseRoutineSteps(texto);
        const name = String(decision.titulo || "").trim().slice(0, 40);
        const exists = routinesState.items.some(function(r){ return normalize(r.name) === normalize(name); });
        if(!name || !steps.length || exists){ recordThought(summary, "nada", "Nada a fazer agora"); return; }
        routinesState.items.push({ id: "rot" + Date.now(), name: name, steps: steps, updatedAt: Date.now() });
        routinesState.seeded = true;
        persistRoutines();
        recordImprovement('criei a rotina "' + name + '" (' + steps.map(function(s){ return ROUTINE_STEPS[s]; }).join(", ") + ") — é só dizer: rotina " + normalize(name));
        return;
      }
      // prioridades e demais ajustes seguros: registro + pensamento
      recordImprovement(texto);
      return;
    }
    if(action === "sugerir"){
      const title = String(decision.titulo || "").trim().slice(0, 120);
      const agent = AGENTS.some(function(x){ return x.id === decision.agente; }) ? decision.agente : "jarvis";
      const key = "suggest:" + normalize(title);
      if(title.length < 5 || brainState.pendingSuggestion || brainDedupSeen(key, 7 * 86400000)
        || (brainState.rejected || []).indexOf(normalize(title)) !== -1
        || (brainState.lastSuggestionAt && Date.now() - brainState.lastSuggestionAt < 7 * 86400000)){
        recordThought(summary, "nada", "Nada a fazer agora");
        return;
      }
      brainDedupMark(key);
      brainState.lastSuggestionAt = Date.now();
      brainState.pendingSuggestion = { title: title, agent: agent, at: Date.now() };
      recordThought(summary, "sugerir", "Sugeriu melhoria (aguardando aprovação): " + title);
      announce(capAddress() + ", preparei uma melhoria: " + title
        + ". Se aprovar, diga aprova e eu coloco na fila dos agentes.", "brain-suggest-" + key);
      return;
    }
    recordThought(summary, "nada", "Nada a fazer agora");
  }
  function runBrainCycle(){
    let key = "";
    try{ key = localStorage.getItem("gemini_key") || ""; }catch(e){}
    if(!key || brainRunning) return;
    brainRunning = true;
    renderBrainStatus();
    const jobs = [];
    if(googleConnected()) jobs.push(fetchGoogleBriefing().catch(function(){}));
    jobs.push(refreshNews(false).catch(function(){}));
    if(routeConfigured()) jobs.push(ensureRoute(false).catch(function(){}));
    Promise.all(jobs).then(function(){
      const snap = brainSnapshot();
      if(snap.fingerprint === brainState.lastFingerprint){
        // Nada mudou: não gasta cota, só registra a revisão.
        brainRunning = false;
        brainDueAt = Date.now() + getBrainIntervalMin() * 60000;
        recordThought("Revisei tarefas, e-mails, agenda, manchetes e notas: nada mudou desde o último ciclo, então não gastei uma chamada de IA.",
          "sem-mudanca", "Revisou, sem novidades");
        return;
      }
      const systemPrompt = "Você é o cérebro ativo de " + CONFIG.name + ", assistente pessoal do usuário, a quem você trata como \"" + CONFIG.address + "\". "
        + "De tempos em tempos você revisa o momento dele sozinha e decide se vale agir. Responda SOMENTE com um objeto JSON válido, sem markdown e sem texto fora dele, neste formato: "
        + "{\"resumo\":\"o que você observou e decidiu, em 1 ou 2 frases curtas em português do Brasil\",\"acao\":\"nada|avisar|executar|criar_tarefa|aprender|plano_dia|melhorar|sugerir\",\"texto\":\"aviso falado, só se acao=avisar\",\"tarefa_id\":\"id da tarefa da fila, só se acao=executar\",\"titulo\":\"título da tarefa nova, só se acao=criar_tarefa\",\"agente\":\"construtor|jarvis|designer|carreira|pesquisador|agenda, só se acao=criar_tarefa\",\"area\":\"metas|trabalho|projetos|financas|aprendizado|saude|relacoes|meta, só se acao=aprender\",\"nota_titulo\":\"título curto da nota, só se acao=aprender\",\"nota_texto\":\"fato aprendido, só se acao=aprender\",\"melhoria_tipo\":\"sugestoes|aprendizado|prioridades|rotina, só se acao=melhorar\"}. "
        + "Regras duras: no máximo UMA ação por ciclo; \"nada\" é uma resposta válida e comum — só aja se houver ganho claro. Use apenas os dados fornecidos, nunca invente compromisso, e-mail, conta, valor, data ou fato sobre ele. "
        + "\"avisar\" só para algo importante e novo que ele precise saber agora (conta vencendo, compromisso próximo, e-mail que pede ação); o texto deve ser curto, falado, começando com \"" + capAddress() + ",\". "
        + "\"executar\" só para tarefa que já está na fila, usando o id exato entre colchetes, quando fizer sentido adiantá-la agora. "
        + "\"criar_tarefa\" só para preparação útil e concreta (ex.: preparar algo para um compromisso próximo), com o agente mais adequado; não duplique tarefa existente. "
        + "\"aprender\" só para fato útil e duradouro que esteja explícito nos dados (nunca inferência frágil nem repetição do Second Brain). "
        + "Você nunca envia e-mail ou mensagem, nunca paga nada, nunca apaga nada, nunca altera a agenda e nunca se candidata a vaga — essas ações não existem para você. "
        + "Prioridades de agente autônomo: (1) se for manhã (5h-11h) e ainda não houver plano de hoje nos pensamentos recentes, prefira \"plano_dia\" com texto = as 3 prioridades do dia em frases curtas numeradas, só com dados reais; "
        + "(2) havendo tarefa segura e preparatória na fila (pesquisa, rascunho, organização, preparação), prefira \"executar\" sozinha em vez de esperar ele mandar; "
        + "(3) auto-melhoria: se enxergar ajuste seguro dentro do app a partir do uso/erros dele, use \"melhorar\" (melhoria_tipo sugestoes|aprendizado|prioridades|rotina; texto = o ajuste em uma frase; rotina: titulo = nome e texto = passos como clima, trânsito, agenda, e-mails, notícias, tarefas) — isso você aplica sozinha e fica registrado; "
        + "(4) melhoria que exige mudar código: no máximo uma vez por semana, use \"sugerir\" com titulo = a melhoria em uma frase (ele aprova falando aprova; você nunca muda seu próprio código). "
        + "Antes de agir, confira nos pensamentos recentes se já não fez isso. "
        + "Não repita ação dos seus pensamentos recentes.";
      const controller = new AbortController();
      const timeoutId = setTimeout(function(){ controller.abort(); }, 45000);
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + CONFIG.model + ":generateContent?key=" + encodeURIComponent(key), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: "Momento atual dele:\n" + snap.text + "\n\nDecida o próximo passo e responda só o JSON." }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 500, responseMimeType: "application/json" }
        }),
        signal: controller.signal
      }).then(function(r){
        clearTimeout(timeoutId);
        if(!r.ok){
          const err = new Error("http_error");
          err.status = r.status;
          throw err;
        }
        return r.json();
      }).then(function(data){
        let text = "";
        if(data && Array.isArray(data.candidates) && data.candidates.length){
          const parts = data.candidates[0].content && data.candidates[0].content.parts;
          if(Array.isArray(parts)){
            text = parts.filter(function(x){ return x && x.text; }).map(function(x){ return x.text; }).join("\n").trim();
          }
        }
        let decision = null;
        try{ decision = JSON.parse(text); }catch(e){
          const m = text.match(/\{[\s\S]*\}/);
          if(m){ try{ decision = JSON.parse(m[0]); }catch(e2){ decision = null; } }
        }
        brainRunning = false;
        brainDueAt = Date.now() + getBrainIntervalMin() * 60000;
        brainState.lastFingerprint = snap.fingerprint;
        if(!decision || typeof decision !== "object"){
          recordThought("Pensei sobre o momento, mas a resposta da IA veio em formato inválido; por segurança, não fiz nada.",
            "nada", "Nada a fazer agora");
          return;
        }
        const summary = String(decision.resumo || "").trim().slice(0, 300)
          || "Revisei tarefas, e-mails, agenda, manchetes e notas.";
        applyBrainDecision(decision, summary);
      }).catch(function(err){
        clearTimeout(timeoutId);
        brainRunning = false;
        brainDueAt = Date.now() + getBrainIntervalMin() * 60000;
        // Falha registrada, sem falar nada e sem retry: tenta no próximo
        // ciclo. A impressão digital não é marcada, para a revisão valer.
        let reason = "houve uma falha de conexão";
        if(err && err.name === "AbortError") reason = "a resposta demorou demais";
        else if(err && err.status === 429) reason = "atingimos o limite da API do Gemini agora";
        else if(err && (err.status === 400 || err.status === 403)) reason = "a chave do Gemini foi recusada";
        else if(err && err.status) reason = "a API do Gemini respondeu com erro " + err.status;
        recordThought("Tentei pensar sobre o momento, mas " + reason + ". Tento de novo no próximo ciclo.",
          "falha", "Não conseguiu pensar");
      });
    }).catch(function(){
      brainRunning = false;
      brainDueAt = Date.now() + getBrainIntervalMin() * 60000;
      renderBrainStatus();
    });
  }
  // Chamado pela vigia da autonomia (a cada 30s, app aberto/desbloqueado/
  // aba visível). "Agir sozinha" desligado já barra antes de chegar aqui.
  function checkBrainCycle(){
    renderBrainStatus();
    if(!getBrainEnabled() || brainRunning) return;
    if(!brainDueAt) brainDueAt = Date.now() + BRAIN_FIRST_DELAY_MS;
    if(Date.now() < brainDueAt) return;
    let hasKey = false;
    try{ hasKey = !!localStorage.getItem("gemini_key"); }catch(e){}
    if(!hasKey) return; // sem chave não roda e não fica avisando
    if(busy){ brainDueAt = Date.now() + 60000; return; } // não compete com conversa/briefing
    runBrainCycle();
  }

  /* ===================== AUTO-MELHORIA (v4.2) =====================
     "Se melhora": ela aprende com o uso e com os próprios erros e
     aplica sozinha só melhorias seguras dentro do app (sugestões,
     prioridades, aprendizados, rotina). Melhoria de código NUNCA é
     aplicada sozinha: vira proposta (máx. 1/semana, recusada não
     volta) e só entra na fila dos agentes com o "aprova" dele.
     O ciclo local não gasta chamada de IA; o cérebro ativo pode
     decidir uma melhoria segura no ciclo que já existe. */
  const SELF_IMPROVE_KEY = "jarvis_self_improve";
  const USAGE_KEY = "jarvis_usage";
  function getSelfImprove(){ try{ return localStorage.getItem(SELF_IMPROVE_KEY) !== "0"; }catch(e){ return true; } }
  function setSelfImprove(on){
    try{ localStorage.setItem(SELF_IMPROVE_KEY, on ? "1" : "0"); }catch(e){}
    const el = document.getElementById("self-improve-input");
    if(el) el.checked = !!on;
    cloudSaveSettings();
  }
  function loadUsage(){
    try{ const p = JSON.parse(localStorage.getItem(USAGE_KEY) || "{}"); if(p && typeof p === "object") return p; }catch(e){}
    return {};
  }
  function recordUsage(text){
    const key = normalize(text).trim().replace(/[?.!]+$/, "").slice(0, 48);
    if(key.length < 3) return;
    const usage = loadUsage();
    usage[key] = (usage[key] || 0) + 1;
    const keys = Object.keys(usage).sort(function(a, b){ return usage[b] - usage[a]; }).slice(0, 60);
    const trimmed = {};
    keys.forEach(function(k){ trimmed[k] = usage[k]; });
    try{ localStorage.setItem(USAGE_KEY, JSON.stringify(trimmed)); }catch(e){}
  }
  function topUsage(){
    const usage = loadUsage();
    return Object.keys(usage).map(function(k){ return { cmd: k, count: usage[k] }; })
      .sort(function(a, b){ return b.count - a.count; });
  }
  // Erros locais sem dado sensível: só a mensagem curta, sem URL/e-mail/
  // número longo, para ela saber onde falha.
  function logSelfError(kind, message){
    let msg = String(message || "").replace(/https?:\/\/\S+/g, "[link]")
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]").replace(/\d{6,}/g, "[número]")
      .trim().slice(0, 120);
    if(!msg) return;
    brainState.errors = brainState.errors || [];
    const found = brainState.errors.find(function(e){ return e.msg === msg; });
    if(found){ found.count++; found.at = Date.now(); }
    else brainState.errors.unshift({ kind: kind || "erro", msg: msg, count: 1, at: Date.now() });
    brainState.errors = brainState.errors.slice(0, 30);
    persistBrain();
  }
  window.addEventListener("error", function(ev){ logSelfError("js", ev && ev.message); });
  window.addEventListener("unhandledrejection", function(ev){
    logSelfError("promessa", ev && ev.reason && (ev.reason.message || ev.reason));
  });
  function recordImprovement(text){
    brainState.improvements = brainState.improvements || [];
    brainState.improvements.unshift({ at: Date.now(), text: String(text).slice(0, 240) });
    brainState.improvements = brainState.improvements.slice(0, 30);
    brainState.lastImproveAt = Date.now();
    recordThought("Auto-melhoria: " + text, "melhorar", "Melhorou sozinha");
  }
  function recordLearning(text){
    brainState.learnings = brainState.learnings || [];
    const clean = String(text || "").trim().slice(0, 240);
    if(clean.length < 8) return false;
    if(brainState.learnings.some(function(l){ return normalize(l.text) === normalize(clean); })) return false;
    brainState.learnings.unshift({ at: Date.now(), text: clean });
    brainState.learnings = brainState.learnings.slice(0, 30);
    persistBrain();
    return true;
  }
  // Ciclo local de auto-melhoria (sem IA): uso, erros e fila.
  function runSelfImproveCycle(manual){
    if(!getSelfImprove() && !manual) return [];
    const applied = [];
    const top = topUsage()[0];
    if(top && top.count >= 3 && brainState.pinnedSuggestion !== top.cmd){
      brainState.pinnedSuggestion = top.cmd;
      applied.push("ajustei as sugestões para destacar \"" + top.cmd + "\", o comando que você mais usa (" + top.count + " vezes)");
    }
    (brainState.errors || []).forEach(function(e){
      if(e.count >= 3 && recordLearning("Falha recorrente (" + e.count + "x): " + e.msg + " — evitar esse caminho e avisar com clareza quando acontecer.")){
        applied.push("registrei um aprendizado sobre uma falha que se repetiu " + e.count + " vezes, para não insistir nela");
      }
    });
    const fila = tasksByStatus("fila");
    const dayKey = "improve-priorities:" + new Date().toDateString();
    if(fila.length >= 3 && !brainDedupSeen(dayKey)){
      brainDedupMark(dayKey);
      applied.push("organizei as prioridades da fila: " + fila.slice(0, 3).map(function(t){ return t.title; }).join("; "));
    }
    if(applied.length) recordImprovement(applied.join(". ") + ".");
    else { brainState.lastImproveAt = Date.now(); persistBrain(); }
    return applied;
  }
  function checkSelfImprove(){
    if(!getSelfImprove() || !getAutoEnabled()) return;
    const last = brainState.lastImproveAt || 0;
    if(new Date(last).toDateString() === new Date().toDateString()) return; // 1x/dia
    runSelfImproveCycle(false);
  }
  function handleSelfImproveCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    const reply = function(msg){
      sessionMessages.push({ role: "user", content: text });
      sessionMessages.push({ role: "assistant", content: msg });
      setBusy(true); setState("speaking"); speak(msg);
      return true;
    };
    if(/^(jarvis[, ]+)?(se melhora|melhora sozinha|melhore sozinha|auto ?melhoria|liga a auto ?melhoria|pode se melhorar)$/.test(norm)){
      setSelfImprove(true);
      const applied = runSelfImproveCycle(true);
      brainDueAt = Math.min(brainDueAt || Infinity, Date.now() + 60000); // cérebro revisa em breve
      return reply(capAddress() + ", auto-melhoria ligada. Aprendo com o uso e com os meus erros, ajusto sugestões e prioridades sozinha e registro tudo nos Pensamentos. "
        + (applied.length ? "Já apliquei: " + applied.join(". ") + ". " : "")
        + "Melhoria de código eu nunca aplico sozinha: preparo a proposta e só entra na fila se o senhor disser aprova.");
    }
    if(/^(jarvis[, ]+)?(para de se melhorar|desliga a auto ?melhoria|nao se melhora mais)$/.test(norm)){
      setSelfImprove(false);
      return reply(capAddress() + ", auto-melhoria desligada. Continuo pensando e avisando, mas sem me ajustar sozinha.");
    }
    if(/(o que voce melhorou|suas melhorias|o que voce se melhorou)/.test(norm)){
      const list = (brainState.improvements || []).slice(0, 4);
      if(!list.length) return reply(capAddress() + ", ainda não apliquei nenhuma auto-melhoria registrada. Com a auto-melhoria " + (getSelfImprove() ? "ligada, reviso todo dia" : "desligada — diga se melhora para ligar") + ".");
      return reply(capAddress() + ", minhas melhorias recentes: " + list.map(function(i){ return i.text; }).join(" ") + " Tudo registrado na área Pensamentos.");
    }
    if(/(o que voce aprendeu|seus aprendizados|o que aprendeu)/.test(norm)){
      const list = (brainState.learnings || []).slice(0, 4);
      if(!list.length) return reply(capAddress() + ", ainda não registrei aprendizados da auto-melhoria. Eles nascem do uso e dos erros que se repetem.");
      return reply(capAddress() + ", aprendi isto: " + list.map(function(l){ return l.text; }).join(" "));
    }
    return false;
  }
  // "O que você está pensando": resposta local, sem chamar o Gemini.
  function handleBrainCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    const asks = /(o que voce esta pensando|em que voce esta pensando|seus pensamentos|o que voce pensou|seu ultimo pensamento|esta pensando em que)/.test(norm);
    if(/^(aprova|aprovado|pode fazer|faz isso)$/.test(norm) && brainState.pendingSuggestion){
      const sug = brainState.pendingSuggestion;
      brainState.pendingSuggestion = null;
      addAgentTask(/^melhoria:/i.test(sug.title) ? sug.title : "Melhoria: " + sug.title, sug.agent);
      recordThought("Ele aprovou minha sugestão de melhoria: " + sug.title, "sugerir", "Sugestão aprovada, entrou na fila");
      setBusy(true); setState("speaking");
      speak(capAddress() + ", aprovado. Coloquei na fila do agente " + agentLabel(sug.agent) + ": " + sug.title + ".");
      return true;
    }
    if(/^(recusa|nao aprova|descarta)$/.test(norm) && brainState.pendingSuggestion){
      brainState.rejected = brainState.rejected || [];
      brainState.rejected.push(normalize(brainState.pendingSuggestion.title));
      brainState.pendingSuggestion = null;
      persistBrain();
      setBusy(true); setState("speaking");
      speak(capAddress() + ", sugestão descartada. Não insisto nela.");
      return true;
    }
    if(!asks) return false;
    scrollToPanel("agents-panel");
    setBusy(true);
    setState("thinking");
    let msg;
    if(brainState.thoughts.length){
      const t = brainState.thoughts[0];
      msg = capAddress() + ", meu último pensamento foi às " + brainTime(t.at) + ": " + t.summary
        + " " + t.actionLabel + ". Os anteriores estão registrados na área Pensamentos, abaixo dos agentes.";
    } else if(!getBrainEnabled()){
      msg = capAddress() + ", meu cérebro ativo está desligado nas configurações, então ainda não tenho pensamentos registrados.";
    } else if(!getAutoEnabled()){
      msg = capAddress() + ", estou pausada porque o \"Agir sozinha\" está desligado; por isso ainda não registrei pensamentos.";
    } else {
      let hasKey = false;
      try{ hasKey = !!localStorage.getItem("gemini_key"); }catch(e){}
      if(!hasKey){
        msg = capAddress() + ", ainda não consigo pensar sozinha neste aparelho porque falta a chave do Gemini.";
      } else {
        const mins = brainDueAt ? Math.max(1, Math.round((brainDueAt - Date.now()) / 60000)) : Math.round(BRAIN_FIRST_DELAY_MS / 60000);
        msg = capAddress() + ", ainda não completei meu primeiro ciclo de pensamento. Deixe-me aberta e desbloqueada: penso pela primeira vez em cerca de " + mins + (mins === 1 ? " minuto" : " minutos") + " e depois a cada " + getBrainIntervalMin() + " minutos.";
      }
    }
    sessionMessages.push({ role: "user", content: text });
    sessionMessages.push({ role: "assistant", content: msg });
    speak(msg);
    return true;
  }


  /* ===================== TRÂNSITO (Waze ao vivo + trajeto estimado) =====================
     Mapa de trânsito ao vivo do Waze embutido (embed.waze.com, sem chave),
     centrado em São Paulo ou na localização do aparelho (usada só aqui,
     nunca salva nem sincronizada). O trajeto casa -> trabalho usa OSRM
     público + geocodificação Nominatim, sem chave: é tempo de fluxo livre,
     SEM trânsito ao vivo — sempre rotulado como estimativa. Quem mostra o
     trânsito real é o mapa. Endereços de casa/trabalho sincronizam como as
     outras configurações não-secretas. */
  const HOME_ADDRESS_KEY = "jarvis_home_address";
  const WORK_ADDRESS_KEY = "jarvis_work_address";
  const GEO_CACHE_KEY = "jarvis_geo_cache";
  const ROUTE_CACHE_KEY = "jarvis_route_cache";
  const SP_CENTER = { lat: -23.5505, lon: -46.6333 };
  let trafficMapLoaded = false;
  let trafficMapUrl = "";
  let trafficModalOpen = false;
  let trafficCenterLabel = "São Paulo";
  let routeState = null; // { minutes, km, at } do trajeto estimado
  let routeError = "";
  let routePromise = null;

  function getHomeAddress(){ try{ return (localStorage.getItem(HOME_ADDRESS_KEY) || "").trim(); }catch(e){ return ""; } }
  function getWorkAddress(){ try{ return (localStorage.getItem(WORK_ADDRESS_KEY) || "").trim(); }catch(e){ return ""; } }
  function routeConfigured(){ return !!(getHomeAddress() && getWorkAddress()); }

  function wazeEmbedUrl(lat, lon, zoom){
    return "https://embed.waze.com/iframe?zoom=" + (zoom || 12)
      + "&lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon) + "&ct=livemap";
  }
  function setTrafficStatus(text){
    const el = document.getElementById("traffic-status");
    if(el) el.textContent = text;
  }
  function loadTrafficMap(lat, lon, zoom, label){
    const wrap = document.getElementById("traffic-map-wrap");
    if(!wrap) return;
    trafficCenterLabel = label || trafficCenterLabel;
    setTrafficStatus(trafficCenterLabel);
    renderRoute();
    const open = document.getElementById("traffic-open-waze");
    if(open) open.href = "https://www.waze.com/live-map?lat=" + encodeURIComponent(lat) + "&lng=" + encodeURIComponent(lon) + "&zoom=" + (zoom || 12);
    let frame = document.getElementById("traffic-frame");
    if(!frame){
      wrap.innerHTML = "";
      frame = document.createElement("iframe");
      frame.id = "traffic-frame";
      frame.title = "Mapa de trânsito ao vivo do Waze";
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("allowfullscreen", "");
      wrap.appendChild(frame);
      // Se o mapa não carregar (rede/bloqueio), avisa com caminho alternativo.
      frame.addEventListener("load", function(){ trafficMapLoaded = true; });
    }
    const url = wazeEmbedUrl(lat, lon, zoom);
    if(trafficMapUrl === url && frame.src) return; // já carregado: reabrir não recarrega
    trafficMapUrl = url;
    trafficMapLoaded = false;
    frame.src = url;
    setTimeout(function(){
      if(!trafficMapLoaded){
        setTrafficStatus(trafficCenterLabel + " · se o mapa não aparecer, toque em Abrir no Waze");
      }
    }, 12000);
  }
  // O Trânsito mora no briefing (cartão em partes, com o mapa dentro dele).
  // Fora do briefing, o comando de voz abre este painel temporário com o
  // mapa ao vivo, carregado preguiçosamente e mantido ao fechar para
  // reabrir sem recarregar. Nada de trânsito solto na tela principal e
  // nenhum estado expandido lembrado entre aberturas.
  function openTrafficModal(){
    try{ sessionStorage.removeItem("jarvis_traffic_expanded"); }catch(e){}
    const modal = document.getElementById("traffic-modal");
    if(!modal) return;
    trafficModalOpen = true;
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
    renderRoute();
    if(routeConfigured()) ensureRoute(false);
    if(!document.getElementById("traffic-frame")){
      loadTrafficMap(SP_CENTER.lat, SP_CENTER.lon, 12, "São Paulo");
    }
    const closeBtn = document.getElementById("traffic-close-btn");
    if(closeBtn) closeBtn.focus();
  }
  function closeTrafficModal(){
    const modal = document.getElementById("traffic-modal");
    trafficModalOpen = false;
    if(modal) modal.style.display = "none";
    document.body.style.overflow = "";
  }
  function locateTraffic(){
    if(!navigator.geolocation){
      setTrafficStatus("Localização não disponível neste aparelho");
      return;
    }
    setTrafficStatus("Buscando sua localização…");
    navigator.geolocation.getCurrentPosition(function(pos){
      // A posição só centra o mapa neste aparelho: não é salva nem sincronizada.
      loadTrafficMap(pos.coords.latitude, pos.coords.longitude, 13, "Sua localização");
    }, function(){
      setTrafficStatus("Não consegui sua localização — mapa segue em " + trafficCenterLabel);
    }, { timeout: 10000, maximumAge: 60000 });
  }
  function scrollToPanel(id){
    const el = document.getElementById(id);
    if(el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Geocodificação leve (Nominatim, sem chave) com cache local por endereço,
  // para não repetir chamadas a cada abertura.
  function geocodeAddress(address){
    let cache = {};
    try{ cache = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || "{}") || {}; }catch(e){}
    const key = normalize(address);
    if(cache[key] && typeof cache[key].lat === "number") return Promise.resolve(cache[key]);
    const q = /brasil/i.test(address) ? address : address + ", Brasil";
    const c = new AbortController();
    const t = setTimeout(function(){ c.abort(); }, 8000);
    return fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&q=" + encodeURIComponent(q), { signal: c.signal })
      .then(function(r){ clearTimeout(t); return r.json(); })
      .then(function(d){
        const hit = Array.isArray(d) && d[0];
        if(!hit) throw new Error("endereço não encontrado");
        const coord = { lat: parseFloat(hit.lat), lon: parseFloat(hit.lon) };
        cache[key] = coord;
        try{ localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache)); }catch(e){}
        return coord;
      });
  }
  function loadRouteCache(){
    try{
      const p = JSON.parse(localStorage.getItem(ROUTE_CACHE_KEY) || "null");
      if(p && p.home === getHomeAddress() && p.work === getWorkAddress()
        && typeof p.minutes === "number" && typeof p.km === "number") return p;
    }catch(e){}
    return null;
  }
  // Tempo/distância casa -> trabalho via OSRM (fluxo livre, sem trânsito).
  // Cache de 30 minutos; só busca quando relevante (seção, voz, briefing).
  function ensureRoute(force){
    if(!routeConfigured()){ routeState = null; return Promise.resolve(null); }
    const cached = loadRouteCache();
    if(cached && !force && Date.now() - cached.at < 30 * 60000){
      routeState = cached; routeError = "";
      return Promise.resolve(cached);
    }
    if(routePromise) return routePromise;
    routePromise = Promise.all([geocodeAddress(getHomeAddress()), geocodeAddress(getWorkAddress())])
      .then(function(coords){
        const a = coords[0], b = coords[1];
        const c = new AbortController();
        const t = setTimeout(function(){ c.abort(); }, 8000);
        return fetch("https://router.project-osrm.org/route/v1/driving/"
          + a.lon + "," + a.lat + ";" + b.lon + "," + b.lat + "?overview=false", { signal: c.signal })
          .then(function(r){ clearTimeout(t); return r.json(); });
      })
      .then(function(d){
        const route = d && d.routes && d.routes[0];
        if(!route) throw new Error("sem rota");
        const state = {
          home: getHomeAddress(), work: getWorkAddress(),
          minutes: Math.max(1, Math.round(route.duration / 60)),
          km: Math.round(route.distance / 100) / 10,
          at: Date.now()
        };
        routeState = state; routeError = "";
        try{ localStorage.setItem(ROUTE_CACHE_KEY, JSON.stringify(state)); }catch(e){}
        renderRoute();
        return state;
      })
      .catch(function(){
        routeError = "Não consegui calcular o trajeto agora. Confira os endereços em Configurações → Trânsito.";
        renderRoute();
        return null;
      })
      .then(function(v){ routePromise = null; return v; });
    return routePromise;
  }
  function routeKmText(km){ return String(km).replace(".", ","); }
  function renderRoute(){
    const el = document.getElementById("traffic-route");
    try{ renderLiveCards(); }catch(e){}
    if(!el) return;
    if(!routeConfigured()){
      el.innerHTML = "<span class=\"traffic-hint\">Mapa ao vivo de " + esc(trafficCenterLabel)
        + " · cadastre casa e trabalho em Configurações → Trânsito para ver aqui o tempo estimado do trajeto.</span>";
      return;
    }
    const cached = routeState || loadRouteCache();
    if(cached){
      el.innerHTML = "Casa → Trabalho: <span class=\"traffic-est\">~" + cached.minutes + " min · " + routeKmText(cached.km) + " km</span>"
        + " <span class=\"traffic-hint\">· estimativa sem trânsito ao vivo</span>";
    } else if(routeError){
      el.innerHTML = "<span class=\"traffic-hint\">" + esc(routeError) + "</span>";
    } else {
      el.innerHTML = "<span class=\"traffic-hint\">Calculando o trajeto casa → trabalho…</span>";
    }
  }
  // Texto do trajeto para o contexto do Gemini/briefing (só com cache fresco).
  function liveRouteText(){
    if(!routeConfigured()) return "";
    const cached = routeState || loadRouteCache();
    if(!cached || Date.now() - cached.at >= 30 * 60000) return "";
    return "Trajeto casa até o trabalho: cerca de " + cached.minutes + " minutos, " + routeKmText(cached.km)
      + " quilômetros — estimativa de fluxo livre, SEM trânsito ao vivo; nunca apresente como condição real do trânsito.";
  }
  function initTrafficUI(){
    // Limpa o estado expandido da versão antiga: trânsito só no briefing.
    try{ sessionStorage.removeItem("jarvis_traffic_expanded"); }catch(e){}
    const closeBtn = document.getElementById("traffic-close-btn");
    if(closeBtn) closeBtn.addEventListener("click", closeTrafficModal);
    const modal = document.getElementById("traffic-modal");
    if(modal) modal.addEventListener("click", function(ev){
      if(ev.target === modal) closeTrafficModal();
    });
    document.addEventListener("keydown", function(ev){
      if(ev.key === "Escape" && trafficModalOpen) closeTrafficModal();
    });
    const locateBtn = document.getElementById("traffic-locate-btn");
    if(locateBtn) locateBtn.addEventListener("click", locateTraffic);
    renderRoute();
    if(routeConfigured()) ensureRoute(false);
  }
  // Comando de trânsito por voz/texto, resolvido localmente (sem Gemini):
  // abre o mapa ao vivo e, se houver trajeto, fala a estimativa com a ressalva.
  function handleTrafficCommand(text){
    const norm = normalize(text).trim();
    const asks = norm.indexOf("transito") !== -1
      || norm.indexOf("tempo ate o trabalho") !== -1
      || norm.indexOf("quanto tempo ate o trabalho") !== -1
      || norm.indexOf("tempo de trajeto") !== -1
      || norm.indexOf("como esta o caminho") !== -1;
    if(!asks) return false;
    openTrafficModal();
    function reply(msg){
      sessionMessages.push({ role: "user", content: text });
      sessionMessages.push({ role: "assistant", content: msg });
      setBusy(true);
      setState("thinking");
      speak(msg);
    }
    if(!routeConfigured()){
      reply(capAddress() + ", abri o mapa de trânsito ao vivo de " + trafficCenterLabel + " na tela. "
        + "Se cadastrar casa e trabalho nas configurações, eu falo também o tempo estimado do trajeto.");
      return true;
    }
    setBusy(true);
    setState("thinking");
    Promise.race([
      ensureRoute(false),
      new Promise(function(res){ setTimeout(function(){ res(null); }, 9000); })
    ]).then(function(route){
      if(route){
        reply(capAddress() + ", casa até o trabalho são cerca de " + route.minutes + " minutos, " + routeKmText(route.km)
          + " quilômetros, em estimativa sem trânsito ao vivo. O mapa do Waze aberto na tela mostra o trânsito real agora.");
      } else {
        reply(capAddress() + ", abri o mapa de trânsito ao vivo na tela, mas não consegui calcular o trajeto agora. "
          + "Confira os endereços em Configurações, na parte de Trânsito.");
      }
    });
    return true;
  }

  /* ===================== GLOBO DE CÂMERAS (área única) =====================
     v4.1: acabou a grade separada da CET — São Paulo vive no globo, com as
     câmeras públicas da CET-SP nos chips numerados. Links oficiais CET-SP
     e DER-SP ficam discretos dentro da área. Imagem que falhar vira
     "indisponível" — nunca imagem velha apresentada como ao vivo. */
  /* Globo de câmeras (v3.4/v3.5): conjunto curado de câmeras públicas
     oficiais verificadas em 11/12/2026 (catálogos abertos, sem chave):
     CET-SP (São Paulo), TfL JamCams (Londres), NYC DOT (Nova York),
     Caltrans (Los Angeles), DriveBC (Colúmbia Britânica/Canadá),
     NZ Transport Agency (Auckland) e Ajuntament de Terrassa (Espanha).
     Não é "todas as câmeras do mundo": é uma seleção confiável por
     continente. Imagem que falhar vira "indisponível". */
  const WORLD_CAMERAS = [
    { key:"sp-faria-lima-jeronimo", name:"Av. Brig. Faria Lima x Rua Jerônimo da Veiga", city:"São Paulo", country:"Brasil", lat:-23.585, lon:-46.684, img:"https://cameras.cetsp.com.br/Cams/200/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil","faria lima"] },
    { key:"sp-faria-lima-jk", name:"Av. Brig. Faria Lima x Av. Pres. Juscelino Kubitschek", city:"São Paulo", country:"Brasil", lat:-23.588, lon:-46.689, img:"https://cameras.cetsp.com.br/Cams/31/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil"] },
    { key:"sp-cidade-jardim", name:"Av. Cidade Jardim x Av. Nove de Julho", city:"São Paulo", country:"Brasil", lat:-23.574, lon:-46.678, img:"https://cameras.cetsp.com.br/Cams/220/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil"] },
    { key:"sp-ibirapuera", name:"Av. Ibirapuera x Rua Ipê", city:"São Paulo", country:"Brasil", lat:-23.588, lon:-46.660, img:"https://cameras.cetsp.com.br/Cams/224/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil","ibirapuera"] },
    { key:"sp-helio-pellegrino", name:"Rua Hélio Pellegrino x Rua Diogo Jácome", city:"São Paulo", country:"Brasil", lat:-23.601, lon:-46.676, img:"https://cameras.cetsp.com.br/Cams/222/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil","helio pellegrino"] },
    { key:"sp-consolacao", name:"Rua da Consolação x Rua Caio Prado", city:"São Paulo", country:"Brasil", lat:-23.556, lon:-46.658, img:"https://cameras.cetsp.com.br/Cams/180/1.jpg", source:"CET-SP", aliases:["sao paulo","sp","brasil","consolacao"] },
    { key:"london-piccadilly", name:"Piccadilly Circus", city:"Londres", country:"Reino Unido", lat:51.5096, lon:-0.13484, img:"https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/00001.07450.jpg", source:"TfL JamCams", aliases:["londres","london","inglaterra","reino unido","piccadilly"] },
    { key:"london-oxford", name:"Oxford St / Orchard St", city:"Londres", country:"Reino Unido", lat:51.514, lon:-0.15409, img:"https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/00001.08858.jpg", source:"TfL JamCams", aliases:["londres","london","inglaterra","oxford"] },
    { key:"london-victoria", name:"Victoria St / Bressenden Place", city:"Londres", country:"Reino Unido", lat:51.4966, lon:-0.14156, img:"https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/00001.06507.jpg", source:"TfL JamCams", aliases:["londres","london","inglaterra","victoria"] },
    { key:"london-cromwell", name:"Cromwell Rd / Earls Court Rd", city:"Londres", country:"Reino Unido", lat:51.4946, lon:-0.1957, img:"https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/00001.06600.jpg", source:"TfL JamCams", aliases:["londres","london","inglaterra"] },
    { key:"terrassa-centro", name:"Plaça del Doctor Robert (centro)", city:"Terrassa (Barcelona)", country:"Espanha", lat:41.557, lon:2.007, img:"https://emap.terrassa.cat/it_terrassa/cam01.jpeg", source:"Ajuntament de Terrassa", aliases:["barcelona","espanha","terrassa","catalunha"] },
    { key:"nyc-broadway-45", name:"Broadway @ 45 St (Times Square)", city:"Nova York", country:"Estados Unidos", lat:40.757953, lon:-73.98549, img:"https://webcams.nyctmc.org/api/cameras/053e8995-f8cb-4d02-a659-70ac7c7da5db/image", source:"NYC DOT", aliases:["nova york","new york","nyc","estados unidos","eua","times square","manhattan"] },
    { key:"nyc-central-park", name:"Central Park West @ 65 St", city:"Nova York", country:"Estados Unidos", lat:40.771797, lon:-73.979217, img:"https://webcams.nyctmc.org/api/cameras/4f8c2e84-c15a-4474-91fb-7e14554d4c4e/image", source:"NYC DOT", aliases:["nova york","new york","nyc","central park","manhattan"] },
    { key:"nyc-fulton", name:"West St and Fulton St", city:"Nova York", country:"Estados Unidos", lat:40.71303, lon:-74.014039, img:"https://webcams.nyctmc.org/api/cameras/5c4582a7-6492-41ac-9bac-fa872878117b/image", source:"NYC DOT", aliases:["nova york","new york","nyc","manhattan"] },
    { key:"nyc-brooklyn", name:"Navy St @ Park Ave & Tillary St", city:"Nova York", country:"Estados Unidos", lat:40.696729, lon:-73.980375, img:"https://webcams.nyctmc.org/api/cameras/f25384ea-9cb3-4202-b271-358e3cc67701/image", source:"NYC DOT", aliases:["nova york","new york","nyc","brooklyn"] },
    { key:"la-i110", name:"I-110 Avenue 26 Off Ramp", city:"Los Angeles", country:"Estados Unidos", lat:34.0837, lon:-118.2215, img:"https://cwwp2.dot.ca.gov/data/d7/cctv/image/i110196avenue26offramp/i110196avenue26offramp.jpg", source:"Caltrans", aliases:["los angeles","california","estados unidos","eua"] },
    { key:"la-i5-slauson", name:"I-5 Slauson Ave", city:"Los Angeles", country:"Estados Unidos", lat:33.97857, lon:-118.12791, img:"https://cwwp2.dot.ca.gov/data/d7/cctv/image/i52slausonave/i52slausonave.jpg", source:"Caltrans", aliases:["los angeles","california","estados unidos","eua"] },
    { key:"bc-langley", name:"Highway 1 at 200 Street", city:"Langley (Vancouver)", country:"Canadá", lat:49.164026, lon:-122.668847, img:"https://www.drivebc.ca/images/1127.jpg", source:"DriveBC", aliases:["vancouver","canada","langley","columbia britanica"] },
    { key:"bc-maple-ridge", name:"Haney Bypass (Highway 7)", city:"Maple Ridge (Vancouver)", country:"Canadá", lat:49.211874, lon:-122.602518, img:"https://www.drivebc.ca/images/998.jpg", source:"DriveBC", aliases:["vancouver","canada","maple ridge"] },
    { key:"auckland-may-rd", name:"SH20 May Rd Overbridge", city:"Auckland", country:"Nova Zelândia", lat:-36.90943, lon:174.73442, img:"https://trafficnz.info/camera/653.jpg", source:"NZ Transport Agency", aliases:["auckland","nova zelandia","new zealand"] },
    { key:"auckland-carrington", name:"SH16 Carrington Rd Overbridge", city:"Auckland", country:"Nova Zelândia", lat:-36.87173, lon:174.71018, img:"https://trafficnz.info/camera/654.jpg", source:"NZ Transport Agency", aliases:["auckland","nova zelandia","new zealand"] },
    { key:"auckland-greville", name:"SH1 Greville Rd", city:"Auckland", country:"Nova Zelândia", lat:-36.735, lon:174.717, img:"https://trafficnz.info/camera/10.jpg", source:"NZ Transport Agency", aliases:["auckland","nova zelandia","new zealand"] }
  ];
  let worldCamSelected = null;
  /* Globo HUD de câmeras (v3.5): Terra ortográfica em canvas, girando
     devagar, continentes em pontos luminosos (D3 geo + world-atlas
     carregados preguiçosamente ao abrir a área; sem eles, o globo
     continua com grade, anéis e pontos, e a lista funciona). */
  const globe = {
    raf: null, lambda: 35, phi: -18, dragging: false, lastX: 0, lastY: 0,
    moved: 0, fly: null, land: null, landDots: null, d3ready: false,
    loading: null, lastTs: 0, resumeAt: 0, zoom: 1, zoomTarget: 1,
    pointers: {}, pinchDist: 0, downAt: 0, downX: 0, downY: 0,
    highlightCity: null, highlightUntil: 0, lastTapAt: 0, lastTapX: 0, lastTapY: 0
  };
  function globeReducedMotion(){
    try{ return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; }
  }
  function globeColors(){
    const cs = getComputedStyle(document.documentElement);
    return {
      accent: (cs.getPropertyValue("--accent") || "#2fb8ff").trim(),
      accent2: (cs.getPropertyValue("--accent2") || "#8b5cf6").trim()
    };
  }
  function loadScriptOnce(src){
    return new Promise(function(resolve, reject){
      const s = document.createElement("script");
      s.src = src; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  function loadGlobeData(){
    if(globe.loading) return globe.loading;
    globe.loading = Promise.all([
      loadScriptOnce("https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"),
      loadScriptOnce("https://cdn.jsdelivr.net/npm/topojson-client@3/dist/topojson-client.min.js")
    ]).then(function(){
      return fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json").then(function(r){
        if(!r.ok) throw new Error("atlas");
        return r.json();
      });
    }).then(function(topo){
      globe.land = window.topojson.feature(topo, topo.objects.land);
      globe.d3ready = !!(window.d3 && window.d3.geoOrthographic);
      // Pontos de terra pré-calculados (grade lat/lon dentro dos continentes)
      const dots = [];
      for(let lat = -58; lat <= 84; lat += 1.9){
        const step = 1.9 / Math.max(0.28, Math.cos(lat * Math.PI / 180));
        for(let lon = -180; lon < 180; lon += step){
          if(window.d3.geoContains(globe.land, [lon, lat])) dots.push([lon, lat]);
        }
      }
      globe.landDots = dots;
    }).catch(function(){
      const note = document.getElementById("worldcam-map-note");
      if(note) note.textContent = "Não consegui carregar os continentes agora — o globo segue com os pontos e a lista de lugares funciona.";
    });
    return globe.loading;
  }
  function globeCityPoints(){
    const byCity = {};
    WORLD_CAMERAS.forEach(function(cam){
      if(!byCity[cam.city]) byCity[cam.city] = { city: cam.city, country: cam.country, lat: 0, lon: 0, cams: [] };
      byCity[cam.city].lat += cam.lat; byCity[cam.city].lon += cam.lon;
      byCity[cam.city].cams.push(cam);
    });
    return Object.keys(byCity).map(function(k){
      const p = byCity[k];
      p.lat /= p.cams.length; p.lon /= p.cams.length;
      return p;
    });
  }
  function globeProject(lon, lat, cx, cy, r){
    // Projeção ortográfica própria (vale com ou sem D3): devolve null atrás do globo.
    const lam = globe.lambda * Math.PI / 180, phi = globe.phi * Math.PI / 180;
    const lo = lon * Math.PI / 180, la = lat * Math.PI / 180;
    const cosc = Math.sin(phi) * Math.sin(la) + Math.cos(phi) * Math.cos(la) * Math.cos(lo - lam);
    if(cosc < 0.02) return null;
    return {
      x: cx + r * Math.cos(la) * Math.sin(lo - lam),
      y: cy - r * (Math.cos(phi) * Math.sin(la) - Math.sin(phi) * Math.cos(la) * Math.cos(lo - lam)),
      depth: cosc
    };
  }
  function drawGlobe(ts){
    const canvas = document.getElementById("worldcam-globe");
    const stage = document.getElementById("globe-stage");
    if(!canvas || !stage) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    if(!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if(canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)){
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    globe.zoom += (globe.zoomTarget - globe.zoom) * 0.16;
    const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.445 * globe.zoom;
    const col = globeColors();
    const t = ts / 1000;
    // Halo atmosférico
    const halo = ctx.createRadialGradient(cx, cy, r * 0.92, cx, cy, r * 1.28);
    halo.addColorStop(0, "rgba(80,180,255,.20)");
    halo.addColorStop(0.55, "rgba(120,90,255,.10)");
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2); ctx.fill();
    // Anéis orbitais HUD
    ctx.save();
    ctx.translate(cx, cy);
    [[1.13, -0.42, 0.30, col.accent], [1.22, 0.30, 0.22, col.accent2]].forEach(function(ring, i){
      ctx.save();
      ctx.rotate(ring[1] + (globeReducedMotion() ? 0 : t * 0.03 * (i ? -1 : 1)));
      ctx.scale(1, ring[2]);
      ctx.strokeStyle = ring[3]; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
      ctx.setLineDash([3, 7]);
      ctx.beginPath(); ctx.arc(0, 0, r * ring[0], 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      const a = t * (i ? -0.5 : 0.7) + i * 2.1;
      ctx.globalAlpha = 0.9; ctx.fillStyle = ring[3];
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * ring[0], Math.sin(a) * r * ring[0], 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    ctx.restore();
    // Esfera
    const sphere = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    sphere.addColorStop(0, "rgba(38,90,160,.55)");
    sphere.addColorStop(0.6, "rgba(10,28,58,.82)");
    sphere.addColorStop(1, "rgba(3,8,20,.96)");
    ctx.fillStyle = sphere;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    // Grade lat/lon
    ctx.strokeStyle = "rgba(110,190,255,.13)"; ctx.lineWidth = 1;
    for(let lon = -180; lon < 180; lon += 20){
      ctx.beginPath();
      let started = false;
      for(let lat = -84; lat <= 84; lat += 4){
        const p = globeProject(lon, lat, cx, cy, r);
        if(!p){ started = false; continue; }
        if(!started){ ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    for(let lat = -60; lat <= 80; lat += 20){
      ctx.beginPath();
      let started = false;
      for(let lon = -180; lon <= 180; lon += 4){
        const p = globeProject(lon, lat, cx, cy, r);
        if(!p){ started = false; continue; }
        if(!started){ ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    // Continentes em pontos luminosos
    if(globe.landDots){
      ctx.fillStyle = col.accent;
      globe.landDots.forEach(function(d){
        const p = globeProject(d[0], d[1], cx, cy, r);
        if(!p) return;
        ctx.globalAlpha = 0.16 + p.depth * 0.55;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.15, r / 330), 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
    // Arcos entre cidades conectadas
    const pts = globeCityPoints().map(function(p){
      return { city: p, xy: globeProject(p.lon, p.lat, cx, cy, r) };
    }).filter(function(p){ return !!p.xy; });
    ctx.lineWidth = 1;
    for(let i = 0; i < pts.length; i++){
      for(let j = i + 1; j < pts.length; j++){
        const a = pts[i].xy, b = pts[j].xy;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const lift = Math.hypot(b.x - a.x, b.y - a.y) * 0.22;
        const dx = mx - cx, dy = my - cy, dl = Math.hypot(dx, dy) || 1;
        ctx.strokeStyle = col.accent2; ctx.globalAlpha = 0.16;
        ctx.beginPath(); ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx + dx / dl * lift, my + dy / dl * lift, b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // Borda do planeta
    ctx.strokeStyle = col.accent; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.4;
    ctx.shadowColor = col.accent; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    // Pontos das cidades (pulsantes, com rótulo)
    globe._points = pts;
    pts.forEach(function(p, idx){
      const selected = worldCamSelected && p.city.cams.some(function(c){ return c.key === worldCamSelected; });
      const highlighted = globe.highlightCity === p.city.city && performance.now() < globe.highlightUntil;
      const pulse = globeReducedMotion() ? 0 : (Math.sin(t * 2.4 + idx * 1.3) + 1) / 2;
      const base = selected || highlighted ? 11 : 8.5;
      ctx.strokeStyle = selected || highlighted ? "#ffffff" : col.accent;
      ctx.globalAlpha = highlighted ? 0.95 : 0.38 + pulse * 0.42; ctx.lineWidth = highlighted ? 2.2 : 1.4;
      ctx.beginPath(); ctx.arc(p.xy.x, p.xy.y, base + pulse * 7, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.20;
      ctx.beginPath(); ctx.arc(p.xy.x, p.xy.y, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = selected || highlighted ? "#ffffff" : col.accent;
      ctx.shadowColor = col.accent; ctx.shadowBlur = highlighted ? 24 : 14;
      ctx.beginPath(); ctx.arc(p.xy.x, p.xy.y, selected || highlighted ? 5.6 : 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      if(selected || highlighted || p.xy.depth > 0.30 || globe.zoom > 1.25){
        const label = p.city.city.replace(/\s*\(.*\)/, "");
        ctx.font = "700 " + (selected || highlighted ? 13 : 11.5) + "px " + getComputedStyle(document.documentElement).getPropertyValue("--sans");
        const tw = ctx.measureText(label).width;
        const lx = Math.max(tw / 2 + 6, Math.min(w - tw / 2 - 6, p.xy.x));
        const ly = Math.max(18, p.xy.y - 18);
        ctx.fillStyle = highlighted ? "rgba(20,70,120,.88)" : "rgba(3,10,22,.68)";
        ctx.beginPath();
        if(ctx.roundRect) ctx.roundRect(lx - tw / 2 - 7, ly - 13, tw + 14, 19, 9);
        else ctx.rect(lx - tw / 2 - 7, ly - 13, tw + 14, 19);
        ctx.fill();
        ctx.strokeStyle = col.accent; ctx.globalAlpha = highlighted ? 0.9 : 0.35; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(238,248,255,.97)";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(label, lx, ly - 3);
        ctx.textBaseline = "alphabetic";
      }
    });
  }
  function globeTick(ts){
    globe.raf = null;
    if(!camerasOpen) return;
    if(document.hidden || lockVisible){ globe.raf = requestAnimationFrame(globeTick); return; }
    const dt = Math.min(0.05, globe.lastTs ? (ts - globe.lastTs) / 1000 : 0.016);
    globe.lastTs = ts;
    if(globe.fly){
      const f = globe.fly;
      const k = Math.min(1, (ts - f.start) / f.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      globe.lambda = f.fromL + f.dL * e;
      globe.phi = f.fromP + (f.toP - f.fromP) * e;
      if(k >= 1){ globe.fly = null; globe.resumeAt = ts + 3500; }
    } else if(!globe.dragging && !globeReducedMotion() && ts > globe.resumeAt){
      globe.lambda -= dt * 3.2; // rotação lenta do planeta
    }
    drawGlobe(ts);
    globe.raf = requestAnimationFrame(globeTick);
  }
  function startGlobe(){
    loadGlobeData();
    if(!globe.raf){ globe.lastTs = 0; globe.raf = requestAnimationFrame(globeTick); }
  }
  function stopGlobe(){
    if(globe.raf){ cancelAnimationFrame(globe.raf); globe.raf = null; }
    globe.fly = null; globe.dragging = false;
  }
  function flyGlobeTo(lat, lon){
    const targetL = lon, targetP = Math.max(-55, Math.min(65, lat));
    let dL = ((targetL - globe.lambda + 540) % 360) - 180;
    if(globeReducedMotion()){
      globe.lambda = targetL; globe.phi = targetP; globe.fly = null;
      return;
    }
    globe.fly = {
      start: performance.now(), dur: 1500,
      fromL: globe.lambda, dL: dL, fromP: globe.phi, toP: targetP
    };
  }
  function globeHitCity(x, y){
    if(!globe._points || !globe._points.length) return null;
    let best = null, bestD = 58; // área de toque generosa: não precisa acertar o pontinho
    globe._points.forEach(function(p){
      const d = Math.hypot(p.xy.x - x, p.xy.y - y);
      // Leve preferência por cidades bem de frente quando duas estão perto.
      const score = d - (p.xy.depth || 0) * 5;
      if(d < bestD && (!best || score < best.score)) best = { city: p.city, score: score, dist: d };
    });
    return best ? best.city : null;
  }
  function setGlobeZoom(z){
    globe.zoomTarget = Math.max(0.82, Math.min(2.25, z));
  }
  function initGlobeUI(){
    const canvas = document.getElementById("worldcam-globe");
    if(!canvas || canvas._globeBound) return;
    canvas._globeBound = true;
    canvas.style.touchAction = "none";
    function pointerList(){ return Object.keys(globe.pointers).map(function(k){ return globe.pointers[k]; }); }
    canvas.addEventListener("pointerdown", function(ev){
      globe.pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      const pts = pointerList();
      if(pts.length === 2){
        globe.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        globe.dragging = false; globe.moved = 999;
      } else {
        globe.dragging = true; globe.moved = 0;
        globe.downAt = performance.now(); globe.downX = ev.clientX; globe.downY = ev.clientY;
        globe.lastX = ev.clientX; globe.lastY = ev.clientY;
      }
      globe.fly = null;
      try{ canvas.setPointerCapture(ev.pointerId); }catch(e){}
    });
    canvas.addEventListener("pointermove", function(ev){
      if(!globe.pointers[ev.pointerId]) return;
      globe.pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      const pts = pointerList();
      if(pts.length === 2){
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if(globe.pinchDist > 0) setGlobeZoom(globe.zoomTarget * (d / globe.pinchDist));
        globe.pinchDist = d; globe.moved = 999;
        return;
      }
      if(!globe.dragging) return;
      const dx = ev.clientX - globe.lastX, dy = ev.clientY - globe.lastY;
      globe.lastX = ev.clientX; globe.lastY = ev.clientY;
      globe.moved += Math.abs(dx) + Math.abs(dy);
      const sens = 0.30 / Math.max(0.85, globe.zoom);
      globe.lambda -= dx * sens;
      globe.phi = Math.max(-65, Math.min(75, globe.phi + dy * sens * 0.8));
    });
    function endPointer(ev, cancelled){
      const wasPinch = pointerList().length > 1;
      delete globe.pointers[ev.pointerId];
      if(wasPinch){ globe.pinchDist = 0; globe.dragging = false; return; }
      if(!globe.dragging) return;
      globe.dragging = false;
      globe.resumeAt = performance.now() + 3000;
      if(cancelled) return;
      const dt = performance.now() - globe.downAt;
      const dist = Math.hypot(ev.clientX - globe.downX, ev.clientY - globe.downY);
      const isTap = dist < 14 && globe.moved < 18 && dt < 650;
      if(!isTap) return;
      const rect = canvas.getBoundingClientRect();
      const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
      const now = performance.now();
      const isDouble = now - globe.lastTapAt < 340 && Math.hypot(x - globe.lastTapX, y - globe.lastTapY) < 42;
      globe.lastTapAt = now; globe.lastTapX = x; globe.lastTapY = y;
      const city = globeHitCity(x, y);
      if(city){
        globe.highlightCity = city.city;
        globe.highlightUntil = now + 2200;
        const idx = city.cams.findIndex(function(c){ return c.key === worldCamSelected; });
        const next = city.cams[(idx + 1) % city.cams.length];
        selectWorldCamera(next.key, true);
        return;
      }
      if(isDouble) setGlobeZoom(globe.zoomTarget > 1.45 ? 1 : globe.zoomTarget * 1.45);
    }
    canvas.addEventListener("pointerup", function(ev){ endPointer(ev, false); });
    canvas.addEventListener("pointercancel", function(ev){ endPointer(ev, true); });
    canvas.addEventListener("wheel", function(ev){
      ev.preventDefault();
      setGlobeZoom(globe.zoomTarget * (ev.deltaY < 0 ? 1.12 : 0.89));
      globe.resumeAt = performance.now() + 2500;
    }, { passive: false });
    const zin = document.getElementById("globe-zoom-in");
    const zout = document.getElementById("globe-zoom-out");
    const full = document.getElementById("globe-fullscreen");
    if(zin) zin.addEventListener("click", function(){ setGlobeZoom(globe.zoomTarget * 1.28); });
    if(zout) zout.addEventListener("click", function(){ setGlobeZoom(globe.zoomTarget / 1.28); });
    if(full) full.addEventListener("click", function(){
      const stage = document.getElementById("globe-stage");
      if(!stage) return;
      if(document.fullscreenElement){ document.exitFullscreen().catch(function(){}); return; }
      if(stage.requestFullscreen){
        stage.requestFullscreen().catch(function(){ stage.classList.toggle("globe-expanded"); });
      } else {
        stage.classList.toggle("globe-expanded");
      }
    });
    document.addEventListener("keydown", function(ev){
      if(ev.key === "Escape"){
        const stage = document.getElementById("globe-stage");
        if(stage) stage.classList.remove("globe-expanded");
      }
    });
  }
  function renderWorldCamList(filter){
    const list = document.getElementById("worldcam-list");
    if(!list) return;
    const q = normalize(filter || "");
    const cities = [];
    WORLD_CAMERAS.forEach(function(cam){
      let c = cities.find(function(x){ return x.city === cam.city; });
      if(!c){ c = { city: cam.city, country: cam.country, cams: [] }; cities.push(c); }
      c.cams.push(cam);
    });
    const items = cities.filter(function(c){
      if(!q) return true;
      return normalize(c.city + " " + c.country + " " + c.cams.map(function(x){ return x.name + " " + x.aliases.join(" "); }).join(" ")).indexOf(q) !== -1;
    });
    const selCam = WORLD_CAMERAS.find(function(x){ return x.key === worldCamSelected; });
    list.innerHTML = items.length ? items.map(function(c){
      return '<button type="button" class="worldcam-chip' + (selCam && selCam.city === c.city ? " active" : "") + '" data-worldcam-city="' + esc(c.city) + '">'
        + esc(c.city) + (c.cams.length > 1 ? " · " + c.cams.length : "") + "</button>";
    }).join("") : '<span class="camera-meta">Nenhuma câmera desse lugar no conjunto atual.</span>';
    list.querySelectorAll("[data-worldcam-city]").forEach(function(el){
      el.addEventListener("click", function(){
        const c = cities.find(function(x){ return x.city === el.getAttribute("data-worldcam-city"); });
        if(c && c.cams.length) selectWorldCamera(c.cams[0].key, true);
      });
    });
  }
  // Imagem da câmera: CET-SP só responde em http (https falha) e a página
  // é https (mixed content) — vai pelo proxy de imagens weserv (https).
  // Demais fontes vão direto, com cache-buster. Erro tenta a rota inversa.
  function worldCamImgUrl(cam, alt){
    camRefreshSeq++;
    const bust = Date.now() + "-" + camRefreshSeq; // único por ciclo: nenhum cache segura a imagem
    const cet = cam.img.indexOf("cameras.cetsp.com.br") !== -1;
    const proxy = "https://images.weserv.nl/?url=" + encodeURIComponent(cam.img.replace(/^https?:\/\//, "")) + "&t=" + bust;
    const direct = cam.img + (cam.img.indexOf("?") === -1 ? "?" : "&") + "t=" + bust;
    return (cet !== !!alt) ? proxy : direct;
  }
  // Atualização automática de verdade (v4.2): a cada 15s busca imagem
  // nova com quebra de cache única, pré-carrega fora da tela e só troca
  // quando ela chegou (sem piscar). Falhou: mantém a última boa com aviso
  // discreto e tenta de novo no ciclo seguinte. A contagem regressiva
  // fica visível no rodapé da câmera.
  const CAM_REFRESH_MS = 15000;
  let camRefreshSeq = 0;
  let camNextRefreshAt = 0;
  let camLastGoodAt = 0;
  let camMetaBase = "";
  let camCountdownTimer = null;
  let camCycleCount = 0;
  function camMetaRender(){
    const meta = document.getElementById("worldcam-viewer-meta");
    if(!meta || !camMetaBase) return;
    const secs = camNextRefreshAt ? Math.max(0, Math.ceil((camNextRefreshAt - Date.now()) / 1000)) : 0;
    meta.innerHTML = '<span class="camera-live-dot" aria-hidden="true"></span>' + esc(camMetaBase)
      + (camerasOpen && worldCamSelected ? " · próxima em " + secs + "s" : "");
  }
  function refreshWorldCamViewer(){
    if(!worldCamSelected) return;
    const cam = WORLD_CAMERAS.find(function(c){ return c.key === worldCamSelected; });
    const img = document.getElementById("worldcam-viewer-img");
    if(!cam || !img) return;
    camNextRefreshAt = Date.now() + CAM_REFRESH_MS;
    const key = cam.key;
    const tryLoad = function(alt){
      const url = worldCamImgUrl(cam, alt);
      const pre = new Image();
      pre.onload = function(){
        if(worldCamSelected !== key) return; // trocou de câmera no meio
        img.src = url; // já está em cache: troca sem piscar
        img.style.visibility = "visible";
        const un = document.getElementById("worldcam-viewer-unavailable");
        if(un) un.style.display = "none";
        camLastGoodAt = Date.now();
        camMetaBase = cam.source + " · atualizado às " + cameraTimeText() + " · automático a cada 15 segundos";
        camMetaRender();
      };
      pre.onerror = function(){
        if(worldCamSelected !== key) return;
        if(!alt){ tryLoad(true); return; } // rota inversa uma vez
        if(camLastGoodAt){
          camMetaBase = cam.source + " · última imagem boa às " + new Date(camLastGoodAt).toLocaleTimeString("pt-BR")
            + " · tentando de novo";
        } else {
          img.style.visibility = "hidden";
          const un = document.getElementById("worldcam-viewer-unavailable");
          if(un) un.style.display = "flex";
          camMetaBase = cam.source + " · imagem indisponível às " + cameraTimeText() + " · tentando de novo";
        }
        camMetaRender();
      };
      pre.src = url;
    };
    tryLoad(false);
  }
  // Miniaturas das outras câmeras da cidade aberta: atualizam a cada 30s.
  function refreshWorldCamThumbs(){
    document.querySelectorAll("[data-worldcam-thumb]").forEach(function(el){
      const cam = WORLD_CAMERAS.find(function(c){ return c.key === el.getAttribute("data-worldcam-thumb"); });
      if(cam) el.src = worldCamImgUrl(cam);
    });
  }
  function selectWorldCamera(key, fly){
    const cam = WORLD_CAMERAS.find(function(c){ return c.key === key; });
    if(!cam) return null;
    worldCamSelected = key;
    camLastGoodAt = 0; camMetaBase = "";
    globe.highlightCity = cam.city;
    globe.highlightUntil = performance.now() + 2600;
    const viewer = document.getElementById("worldcam-viewer");
    const title = document.getElementById("worldcam-viewer-title");
    const meta = document.getElementById("worldcam-viewer-meta");
    const un = document.getElementById("worldcam-viewer-unavailable");
    if(viewer) viewer.style.display = "block";
    if(title) title.textContent = "📷 " + cam.name + " — " + cam.city + ", " + cam.country;
    if(meta) meta.textContent = cam.source + " · carregando…";
    if(un) un.style.display = "none";
    refreshWorldCamViewer();
    renderWorldCamList((document.getElementById("worldcam-search") || {}).value || "");
    const sw = document.getElementById("worldcam-viewer-switch");
    if(sw){
      const sameCity = WORLD_CAMERAS.filter(function(c){ return c.city === cam.city; });
      sw.innerHTML = sameCity.length > 1 ? sameCity.map(function(c, i){
        return '<button type="button" class="worldcam-chip worldcam-thumb-chip' + (c.key === key ? " active" : "") + '" data-worldcam-switch="' + c.key + '" title="' + esc(c.name) + '">'
          + '<img class="worldcam-thumb" data-worldcam-thumb="' + c.key + '" alt="" loading="lazy">'
          + (i + 1) + "</button>";
      }).join("") : "";
      sw.querySelectorAll("[data-worldcam-switch]").forEach(function(el){
        el.addEventListener("click", function(){ selectWorldCamera(el.getAttribute("data-worldcam-switch"), false); });
      });
    }
    refreshWorldCamThumbs(); // miniaturas já existem na tela
    if(fly) flyGlobeTo(cam.lat, cam.lon);
    const place = document.getElementById("globe-place");
    if(place) place.textContent = cam.city + " · " + cam.country + " · " + cam.source;
    if(viewer && viewer.scrollIntoView) try{ viewer.scrollIntoView({ behavior: "smooth", block: "nearest" }); }catch(e){}
    return cam;
  }
  function closeWorldCamViewer(){
    worldCamSelected = null;
    camMetaBase = ""; camNextRefreshAt = 0;
    const viewer = document.getElementById("worldcam-viewer");
    if(viewer) viewer.style.display = "none";
    renderWorldCamList((document.getElementById("worldcam-search") || {}).value || "");
  }
  function findWorldCameraByPlace(place){
    const q = normalize(place || "").trim();
    if(!q) return null;
    return WORLD_CAMERAS.find(function(cam){
      return cam.aliases.some(function(a){ return q.indexOf(a) !== -1 || a.indexOf(q) !== -1; })
        || normalize(cam.city).indexOf(q) !== -1
        || normalize(cam.country).indexOf(q) !== -1;
    }) || null;
  }
  function worldCamCitiesText(){
    const seen = [];
    WORLD_CAMERAS.forEach(function(c){ if(seen.indexOf(c.city) === -1) seen.push(c.city); });
    return seen.join(", ");
  }
  let camerasOpen = false;
  let camerasTimer = null;

  function cameraTimeText(){
    return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function refreshCameraImages(){
    if(!camerasOpen || document.hidden || lockVisible) return;
    camCycleCount++;
    refreshWorldCamViewer(); // câmera aberta: imagem nova a cada 15s
    if(camCycleCount % 2 === 0) refreshWorldCamThumbs(); // miniaturas: 30s
  }
  function setCamerasOpen(open){
    camerasOpen = !!open;
    const body = document.getElementById("cameras-body");
    const toggle = document.getElementById("cameras-toggle");
    if(body) body.style.display = camerasOpen ? "block" : "none";
    if(toggle){
      toggle.setAttribute("aria-expanded", camerasOpen ? "true" : "false");
      toggle.classList.toggle("open", camerasOpen);
    }
    if(camerasTimer){ clearInterval(camerasTimer); camerasTimer = null; }
    if(camCountdownTimer){ clearInterval(camCountdownTimer); camCountdownTimer = null; }
    if(!camerasOpen) stopGlobe();
    if(camerasOpen){
      renderWorldCamList((document.getElementById("worldcam-search") || {}).value || "");
      initGlobeUI();
      startGlobe();
      refreshCameraImages();
      camerasTimer = setInterval(refreshCameraImages, CAM_REFRESH_MS);
      camCountdownTimer = setInterval(camMetaRender, 1000); // contagem visível
    }
  }
  function initCamerasUI(){
    const toggle = document.getElementById("cameras-toggle");
    if(toggle) toggle.addEventListener("click", function(){ setCamerasOpen(!camerasOpen); });
    const search = document.getElementById("worldcam-search");
    if(search) search.addEventListener("input", function(){ renderWorldCamList(search.value); });
    const viewerClose = document.getElementById("worldcam-viewer-close");
    if(viewerClose) viewerClose.addEventListener("click", closeWorldCamViewer);
    // Aba oculta pausa (o ciclo confere document.hidden); ao voltar,
    // busca imagem nova na hora em vez de esperar o próximo ciclo.
    document.addEventListener("visibilitychange", function(){
      if(!document.hidden && camerasOpen) refreshCameraImages();
    });
  }
  // Globo de câmeras: "mapa de câmeras" / "câmeras do mundo" abre a área;
  // "câmera de <cidade>" abre direto aquela câmera; "câmeras de trânsito"
  // / "câmeras do Detran" abre o globo já em São Paulo (CET-SP). Sem
  // inventar condição da via.
  function handleCamerasCommand(text){
    const norm = normalize(text);
    if(norm.indexOf("camera") === -1 && norm.indexOf("detran") === -1) return false;
    setCamerasOpen(true);
    scrollToPanel("cameras-panel");
    let msg = null;
    const placeMatch = norm.match(/cameras? (?:de|do|da|em) (.+)$/);
    const generic = norm.indexOf("mapa") !== -1 || norm.indexOf("mundo") !== -1
      || norm.indexOf("transito") !== -1 || norm.indexOf("detran") !== -1 || !placeMatch;
    if(placeMatch && !generic){
      const cam = findWorldCameraByPlace(placeMatch[1]);
      if(cam){
        selectWorldCamera(cam.key, true);
        msg = capAddress() + ", abri a câmera de " + cam.name + ", em " + cam.city + ", " + cam.country
          + ". É imagem pública da fonte " + cam.source + ", atualizada automaticamente a cada 15 segundos aqui na tela.";
      } else {
        msg = capAddress() + ", ainda não tenho câmera desse lugar no mapa. "
          + "Os lugares que tenho são: " + worldCamCitiesText() + ". "
          + "É só tocar num ponto do globo ou pedir, por exemplo, câmera de Londres.";
      }
    } else if(norm.indexOf("transito") !== -1 || norm.indexOf("detran") !== -1){
      const sp = WORLD_CAMERAS.find(function(c){ return c.city === "São Paulo"; });
      if(sp) selectWorldCamera(sp.key, true);
      msg = capAddress() + ", abri o globo já em São Paulo, nas câmeras da CET-SP. "
        + "Troque pelos números abaixo da imagem ou peça outra cidade, por exemplo: câmera de Londres.";
    } else {
      msg = capAddress() + ", abri o globo de câmeras. São " + WORLD_CAMERAS.length
        + " câmeras públicas em " + worldCamCitiesText() + ". "
        + "Toque num ponto do globo ou num lugar da lista para ver a câmera, ou peça por voz, por exemplo: câmera de Nova York.";
    }
    sessionMessages.push({ role: "user", content: text });
    sessionMessages.push({ role: "assistant", content: msg });
    setBusy(true);
    setState("speaking");
    speak(msg);
    return true;
  }

  /* ===================== NOTÍCIAS EM TEMPO REAL =====================
     Manchetes do Google News (Brasil/mundo) via rss2json, sem chave — uma
     única busca por ciclo alimenta o contexto do Gemini e o briefing.
     Sem seção na tela (pedido dele, v4.2): notícia só falada, no
     briefing e no comando "últimas notícias". Atualiza a cada ~10 minutos com o app aberto/desbloqueado e
     a aba visível (mesma vigia da autonomia). Em falha, mantém as últimas
     manchetes com aviso — nunca inventa notícia. Aviso falado de manchete
     nova é opcional e vem DESLIGADO (Configurações → Autonomia). */
  const AUTO_NEWS_KEY = "jarvis_auto_news";
  const NEWS_REFRESH_MS = 600000; // 10 minutos
  let newsItems = []; // { title, source, link, desc, at }
  let newsUpdatedAt = 0;
  let newsError = false;
  let newsPromise = null;
  let lastNewsCheck = 0;

  function getAutoNews(){ try{ return localStorage.getItem(AUTO_NEWS_KEY) === "1"; }catch(e){ return false; } }
  function parseNewsDate(s){
    if(!s) return 0;
    let v = String(s).trim();
    if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) v = v.replace(" ", "T") + "Z"; // rss2json entrega em UTC
    const t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  function relativeTime(at){
    if(!at) return "";
    const mins = Math.max(0, Math.round((Date.now() - at) / 60000));
    if(mins < 1) return "agora";
    if(mins < 60) return "há " + mins + " min";
    const hours = Math.round(mins / 60);
    if(hours < 24) return "há " + hours + (hours === 1 ? " hora" : " horas");
    const days = Math.round(hours / 24);
    return "há " + days + (days === 1 ? " dia" : " dias");
  }
  function parseNewsItems(items){
    return (items || []).slice(0, 12).map(function(it){
      let title = cleanText(it.title);
      let source = "";
      const cut = title.lastIndexOf(" - ");
      if(cut > 0){
        const suffix = title.slice(cut + 3).trim();
        if(suffix && suffix.length <= 40){ source = suffix; title = title.slice(0, cut).trim(); }
      }
      let desc = cleanText(it.description || it.content || "");
      desc = desc.replace(/Veja mais manchetes e perspectivas no Google Notícias\.?/gi, "").trim();
      if(title && desc.toLowerCase().indexOf(title.toLowerCase()) === 0){
        desc = desc.slice(title.length).replace(/^[-–—|:;\s]+/, "").trim();
      }
      if(source && desc.toLowerCase().indexOf(source.toLowerCase()) === 0){
        desc = desc.slice(source.length).replace(/^[-–—|:;\s]+/, "").trim();
      }
      const link = /^https?:\/\//i.test(it.link || "") ? it.link : "";
      return { title: title.slice(0, 160), source: source, link: link, desc: desc.slice(0, 280), at: parseNewsDate(it.pubDate) };
    }).filter(function(n){ return n.title; });
  }
  function updateLiveNewsContext(){
    if(!newsItems.length) return;
    const heads = newsItems.slice(0, 6).map(function(n, i){
      return (i + 1) + ") " + n.title + (n.source ? " (" + n.source + ")" : "")
        + (n.desc ? " — " + n.desc : "");
    });
    liveNews = "Notícias mais recentes do Brasil e do mundo, com resumo de cada uma: " + heads.join(" | ");
  }
  // Uma busca por ciclo: seção + contexto do Gemini + briefing usam o mesmo
  // resultado. Cache de 10 minutos (antes eram 30), sem chamadas duplicadas.
  function refreshNews(force){
    if(newsPromise) return newsPromise;
    if(!force && newsUpdatedAt && Date.now() - newsUpdatedAt < NEWS_REFRESH_MS){
      return Promise.resolve(newsItems);
    }
    lastNewsCheck = Date.now();
    const prevTop = newsItems.length ? normalize(newsItems[0].title) : "";
    const prevTitles = {};
    newsItems.forEach(function(n){ prevTitles[normalize(n.title)] = true; });
    newsPromise = new Promise(function(resolve){
      try{
        const c = new AbortController();
        const t = setTimeout(function(){ c.abort(); }, 8000);
        const feed = encodeURIComponent("https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419");
        fetch("https://api.rss2json.com/v1/api.json?rss_url=" + feed, { signal: c.signal })
          .then(function(r){ clearTimeout(t); return r.json(); })
          .then(function(d){
            const parsed = parseNewsItems(d && d.items);
            if(!parsed.length) throw new Error("sem manchetes");
            newsItems = parsed;
            newsUpdatedAt = Date.now();
            newsError = false;
            updateLiveNewsContext();
            // Aviso opcional (desligado por padrão): manchete nova virou a
            // principal. Respeita "Agir sozinha" e a fila de avisos; cada
            // manchete avisa uma única vez.
            const top = newsItems[0];
            if(prevTop && getAutoEnabled() && getAutoNews()
              && normalize(top.title) !== prevTop && !prevTitles[normalize(top.title)]){
              announce(capAddress() + ", manchete nova: " + top.title
                + (top.source ? " (" + top.source + ")" : "") + ".",
                "news-" + normalize(top.title).slice(0, 90));
            }
            resolve(newsItems);
          })
          .catch(function(){
            newsError = true; // mantém as últimas manchetes; nada é inventado
            resolve(newsItems);
          });
      }catch(e){
        newsError = true;
        resolve(newsItems);
      }
    }).then(function(v){ newsPromise = null; return v; });
    return newsPromise;
  }
  // Comando de notícias por voz/texto, resolvido localmente (sem Gemini):
  // fala as manchetes mais recentes com fonte, só com o que a fonte retornou.
  function handleNewsCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    let topic = "";
    const topicMatch = norm.match(/^(?:jarvis[, ]+)?(?:noticias?|manchetes?)\s+(?:sobre|de|do|da)\s+(.+)$/);
    const asks = !!topicMatch
      || /^(?:jarvis[, ]+)?(?:quais sao |me fala |me conta |mostra |quero |me da )?(?:as )?(?:ultimas )?noticias$/.test(norm)
      || /^(?:jarvis[, ]+)?(?:as )?manchetes$/.test(norm)
      || norm.indexOf("o que aconteceu") !== -1
      || norm.indexOf("ultimas noticias") !== -1;
    if(!asks) return false;
    if(topicMatch) topic = topicMatch[1].trim();
    setBusy(true);
    setState("thinking");
    function reply(msg){
      sessionMessages.push({ role: "user", content: text });
      sessionMessages.push({ role: "assistant", content: msg });
      speak(msg);
    }
    refreshNews(false).then(function(items){
      if(topic){
        const found = items.filter(function(n){
          return normalize(n.title + " " + n.desc).indexOf(topic) !== -1;
        }).slice(0, 3);
        if(!found.length){
          reply(capAddress() + ", não achei notícia sobre " + topic + " nas manchetes atuais.");
          return;
        }
        reply(capAddress() + ", sobre " + topic + ": " + found.map(function(n){
          return n.title + (n.source ? ", segundo " + n.source : "");
        }).join(". ") + ".");
        return;
      }
      if(!items.length){
        reply(capAddress() + ", não consegui buscar as notícias agora. Tente de novo em instantes.");
        return;
      }
      const top = items.slice(0, 5);
      reply(capAddress() + ", as manchetes mais recentes: " + top.map(function(n, i){
        return (i + 1) + ", " + n.title + (n.source ? ", segundo " + n.source : "");
      }).join(". ") + ".");
    });
    return true;
  }

  /* ===================== SUGESTÕES ROTATIVAS DE COMANDO =====================
     Chip "Experimente: ..." abaixo dos botões Falar/Bom dia/Interromper
     (que ficam como estão), trocando de sugestão a cada ~7 segundos.
     O repertório é montado localmente, sem rede, a partir do que ela
     realmente sabe fazer e do momento: horário do dia, Google conectado
     ou não, chave do Gemini presente ou não e o quadro de tarefas.
     Tocar executa o comando pelo mesmo caminho da voz/texto
     (processCommand); sugestões com "..." só preenchem o campo de texto
     para ele completar. A rotação pausa com a aba oculta, atrás da tela
     de desbloqueio/ativação, com modal aberto e enquanto ela estiver
     falando, ouvindo ou processando. Com prefers-reduced-motion a troca
     é simples, sem animação (ver style.css). */
  const SUGGESTION_ROTATE_MS = 7000;
  let suggestionQueue = [];   // saco embaralhado de rótulos ainda não mostrados
  let suggestionCurrent = null;
  let suggestionLastSwap = 0;
  let suggestionsStarted = false;

  function buildSuggestions(){
    const list = [];
    let hasKey = false;
    try{ hasKey = !!localStorage.getItem("gemini_key"); }catch(e){}
    const google = googleConnected();
    // Briefing em partes com a saudação natural do horário (local,
    // funciona sem chave): "Bom dia" de manhã, "Boa tarde"/"Boa noite"
    // depois — nada de pedir "bom dia" à tarde.
    const greeting = briefingGreeting(new Date());
    list.push({ label: greeting, cmd: greeting });
    // Comandos locais: funcionam mesmo sem chave
    list.push({ label: "Como está o trânsito", cmd: "Como está o trânsito" });
    list.push({ label: "Mapa de câmeras", cmd: "Mapa de câmeras" });
    list.push({ label: "Últimas notícias", cmd: "Últimas notícias" });
    list.push({ label: "Minhas tarefas", cmd: "Minhas tarefas" });
    list.push({ label: "O que você está pensando", cmd: "O que você está pensando" });
    list.push({ label: "Adiciona tarefa: …", fill: "Adiciona tarefa: " });
    list.push({ label: "Me lembra de …", fill: "Me lembra de " });
    list.push({ label: "Meus lembretes", cmd: "Meus lembretes" });
    list.push({ label: "Rotina sair de casa", cmd: "Rotina sair de casa" });
    list.push({ label: "Modo carro", cmd: "Modo carro" });
    list.push({ label: "Timer de 10 minutos", cmd: "Timer de 10 minutos" });
    list.push({ label: "Minha lista", cmd: "Minha lista" });
    list.push({ label: "Revisão do dia", cmd: "Revisão do dia" });
    list.push({ label: "Modo foco 25 minutos", cmd: "Modo foco 25 minutos" });
    list.push({ label: "O que você sabe sobre …", fill: "O que você sabe sobre " });
    list.push({ label: "Como você está funcionando", cmd: "Como você está funcionando" });
    list.push({ label: "Se melhora", cmd: "Se melhora" });
    list.push({ label: "O que você está vendo", cmd: "O que você está vendo" });
    list.push({ label: "O que você melhorou", cmd: "O que você melhorou" });
    // Quadro de agentes: título real da primeira tarefa da fila
    const fila = tasksByStatus("fila");
    if(fila.length){
      list.push({ label: "Executa a tarefa " + fila[0].title, cmd: "Executa a tarefa " + fila[0].title });
    }
    if(tasksByStatus("executando").length){
      list.push({ label: "O que está executando", cmd: "O que está executando" });
    }
    if(hasKey){
      list.push({ label: "Como está o clima em São Paulo?", cmd: "Como está o clima em São Paulo?" });
      list.push({ label: "Cotação do dólar", cmd: "Cotação do dólar" });
      list.push({ label: "Como está o Ibovespa", cmd: "Como está o Ibovespa" });
      list.push({ label: "Novidades do Hacker News", cmd: "Novidades do Hacker News" });
      if(google){
        list.push({ label: "Meus e-mails", cmd: "Meus e-mails" });
        list.push({ label: "Algum boleto?", cmd: "Algum boleto?" });
        list.push({ label: "Minha agenda de hoje", cmd: "Minha agenda de hoje" });
        list.push({ label: "Contato de …", fill: "Contato de " });
      }
    }
    // Sem Google/chave: sugerir o caminho de configuração em vez de
    // comando que vai falhar
    if(!google) list.push({ label: "Conectar o Google", action: "settings" });
    if(!hasKey) list.push({ label: "Configurar a chave do Gemini", action: "key" });
    return list;
  }

  function nextSuggestion(){
    const pool = buildSuggestions();
    if(!pool.length) return null;
    const byLabel = {};
    pool.forEach(function(s){ byLabel[s.label] = s; });
    // Descarta da fila o que saiu do repertório (contexto mudou)
    suggestionQueue = suggestionQueue.filter(function(label){ return byLabel[label]; });
    if(!suggestionQueue.length){
      // Auto-melhoria: o que ele mais usa aparece mais; o destaque
      // aprendido (pinnedSuggestion) entra primeiro.
      const usage = loadUsage();
      suggestionQueue = [];
      pool.forEach(function(s){
        suggestionQueue.push(s.label);
        const n = s.cmd ? (usage[normalize(s.cmd)] || 0) : 0;
        if(n >= 3) suggestionQueue.push(s.label);
        if(n >= 8) suggestionQueue.push(s.label);
      });
      const pinned = pool.find(function(s){ return s.cmd && normalize(s.cmd) === brainState.pinnedSuggestion; });
      if(pinned) suggestionQueue.unshift(pinned.label);
      // Embaralha (Fisher-Yates)
      for(let i = suggestionQueue.length - 1; i > 0; i--){
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = suggestionQueue[i]; suggestionQueue[i] = suggestionQueue[j]; suggestionQueue[j] = tmp;
      }
    }
    // Nunca repetir a mesma em sequência, se houver alternativa
    if(suggestionCurrent && suggestionQueue.length > 1 && suggestionQueue[0] === suggestionCurrent.label){
      suggestionQueue.push(suggestionQueue.shift());
    }
    return byLabel[suggestionQueue.shift()];
  }

  function showSuggestion(sug){
    const chip = document.getElementById("suggestion-chip");
    const txt = document.getElementById("suggestion-text");
    if(!chip || !txt || !sug) return;
    suggestionCurrent = sug;
    suggestionLastSwap = Date.now();
    const apply = function(){
      txt.textContent = "“" + sug.label + "”";
      chip.title = sug.fill ? "Toque para completar o comando" : "Toque para executar: " + sug.label;
      chip.classList.remove("swap-out");
    };
    let reduced = false;
    try{ reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){}
    if(reduced || !txt.textContent){ apply(); return; }
    chip.classList.add("swap-out");
    setTimeout(apply, 250);
  }

  function suggestionRotationPaused(){
    if(document.hidden || lockVisible || !appInitialized) return true;
    if(busy || awaitingCommand) return true; // falando, processando ou ouvindo
    // Modal aberto (configurações, nota, admin): não trocar atrás dele
    const modals = ["settings-modal", "note-modal", "admin-modal", "traffic-modal"];
    for(let i = 0; i < modals.length; i++){
      const m = document.getElementById(modals[i]);
      if(m && m.style.display === "flex") return true;
    }
    return false;
  }

  function runSuggestion(){
    const sug = suggestionCurrent;
    if(!sug) return;
    if(sug.fill){
      const input = document.getElementById("text-input");
      if(input){
        input.value = sug.fill;
        input.focus();
        try{ input.setSelectionRange(input.value.length, input.value.length); }catch(e){}
      }
    } else if(sug.action === "settings"){
      // Configurações ficam atrás da área do administrador
      if(isAdmin) openSettingsModal(); else openAdminModal();
    } else if(sug.action === "key"){
      if(isAdmin){
        const keyInput = document.getElementById("api-key-input");
        window.scrollTo({ top: 0, behavior: "smooth" });
        if(keyInput) setTimeout(function(){ keyInput.focus(); }, 350);
      } else {
        openAdminModal();
      }
    } else if(sug.cmd){
      if(busy) return; // já está falando/processando: não empilhar comando
      processCommand(sug.cmd);
    }
    // Ao executar uma sugestão, mostrar outra em seguida
    const next = nextSuggestion();
    if(next) showSuggestion(next);
  }

  function initSuggestions(){
    if(suggestionsStarted) return;
    const chip = document.getElementById("suggestion-chip");
    if(!chip) return;
    suggestionsStarted = true;
    chip.addEventListener("click", runSuggestion);
    const first = nextSuggestion();
    if(first) showSuggestion(first);
    setInterval(function(){
      if(document.hidden || suggestionRotationPaused()) return;
      if(Date.now() - suggestionLastSwap < SUGGESTION_ROTATE_MS) return;
      const next = nextSuggestion();
      if(next) showSuggestion(next);
    }, SUGGESTION_ROTATE_MS);
  }


  /* ===================== MODO VIVO 3.0 =====================
     Escuta contínua com palavra de ativação, conversa contínua, orbe
     reativo, cartões vivos, lembretes por voz e aprendizado explícito.
     Privacidade: o microfone só liga com permissão já concedida ou ação
     clara dele (botão Falar/orbe/indicador/configurações); indicador
     sempre visível; áudio não é gravado nem enviado além do
     reconhecimento do próprio navegador. Pausa atrás do desbloqueio,
     com a aba oculta e enquanto ela fala (não ouve a própria voz). */
  const LIVE_LISTEN_KEY = "jarvis_live_listen";
  const MIC_GRANTED_KEY = "jarvis_mic_granted";
  const REMINDERS_LS_KEY = "jarvis_reminders";
  const FOLLOWUP_MS = 9000; // janela para emendar a próxima pergunta
  let recognitionRunning = false;
  let recognitionRestartTimer = null;
  let recognitionRestartDelay = 700;
  let micDenied = false;
  let followUpUntil = 0;
  let followUpTimer = null;
  let lastVoiceAt = 0;
  let remindersState = loadRemindersState();
  let remindersSaveTimer = null;
  let remindersCheckedOnOpen = false;

  function getLiveListen(){ try{ return localStorage.getItem(LIVE_LISTEN_KEY) !== "0"; }catch(e){ return true; } }
  function micGranted(){ try{ return localStorage.getItem(MIC_GRANTED_KEY) === "1"; }catch(e){ return false; } }
  function setMicGranted(v){
    try{
      if(v) localStorage.setItem(MIC_GRANTED_KEY, "1");
      else localStorage.removeItem(MIC_GRANTED_KEY);
    }catch(e){}
  }
  function shouldListen(){
    return !!(recognition && appInitialized && !lockVisible && !document.hidden && !busy
      && getLiveListen() && micGranted() && !micDenied);
  }
  function updateListenIndicator(){
    const el = document.getElementById("live-listen-indicator");
    if(!el) return;
    const dot = el.querySelector(".live-dot");
    const txt = el.querySelector(".live-text");
    let cls = "live-indicator", label = "";
    if(!recognition){
      cls += " off"; label = "Escuta por voz indisponível neste navegador";
    } else if(micDenied){
      cls += " off"; label = "Microfone bloqueado — libere a permissão no navegador";
    } else if(!getLiveListen()){
      cls += " off"; label = "Escuta contínua desligada — toque para ligar";
    } else if(!micGranted()){
      cls += " ask"; label = "Toque para ativar a escuta — diga \"" + CONFIG.wakeWord + "\"";
    } else if(recognitionRunning){
      cls += " on"; label = followUpUntil > Date.now()
        ? "Ouvindo você — pode continuar"
        : "Ouvindo — diga \"" + CONFIG.wakeWord + "\"";
    } else {
      cls += " paused"; label = "Escuta pausada";
    }
    el.className = cls;
    if(txt) txt.textContent = label;
    if(dot) dot.setAttribute("aria-hidden", "true");
    el.title = getLiveListen() ? "Toque para desligar a escuta contínua" : "Toque para ligar a escuta contínua";
  }
  function stopListening(){
    if(recognitionRestartTimer){ clearTimeout(recognitionRestartTimer); recognitionRestartTimer = null; }
    if(recognition && recognitionRunning){
      try{ recognition.stop(); }catch(e){}
    }
    updateListenIndicator();
  }
  function ensureListening(){
    if(shouldListen()){
      if(!recognitionRunning && !recognitionRestartTimer){
        try{ recognition.start(); }catch(e){ /* já iniciado */ }
      }
    } else if(recognitionRunning && (busy || lockVisible || document.hidden || !getLiveListen())){
      stopListening();
    }
    updateListenIndicator();
  }
  function scheduleRecognitionRestart(){
    if(recognitionRestartTimer || !shouldListen()) return;
    recognitionRestartTimer = setTimeout(function(){
      recognitionRestartTimer = null;
      ensureListening();
    }, recognitionRestartDelay);
    recognitionRestartDelay = Math.min(6000, Math.round(recognitionRestartDelay * 1.6));
  }
  // Ativação clara dele: toque no indicador/Falar/orbe ou nas
  // configurações. É aqui — e só aqui — que o navegador pode pedir o
  // microfone pela primeira vez.
  function enableLiveListen(fromGesture){
    try{ localStorage.setItem(LIVE_LISTEN_KEY, "1"); }catch(e){}
    if(fromGesture){ micDenied = false; setMicGranted(true); }
    recognitionRestartDelay = 700;
    ensureListening();
    cloudSaveSettings();
  }
  function disableLiveListen(){
    try{ localStorage.setItem(LIVE_LISTEN_KEY, "0"); }catch(e){}
    followUpUntil = 0;
    awaitingCommand = false;
    stopListening();
    if(!busy) setState("idle");
    updateListenIndicator();
    cloudSaveSettings();
  }
  function initLiveMode(){
    const el = document.getElementById("live-listen-indicator");
    if(el){
      el.addEventListener("click", function(){
        if(getLiveListen() && micGranted() && !micDenied) disableLiveListen();
        else enableLiveListen(true);
      });
    }
    // Se a permissão já foi concedida antes, a escuta liga sozinha;
    // sem permissão conhecida, nada de pedir microfone do nada.
    try{
      if(navigator.permissions && navigator.permissions.query){
        navigator.permissions.query({ name: "microphone" }).then(function(st){
          if(st.state === "granted"){ setMicGranted(true); micDenied = false; }
          if(st.state === "denied"){ setMicGranted(false); micDenied = true; }
          ensureListening();
        }).catch(function(){ ensureListening(); });
      }
    }catch(e){}
    document.addEventListener("visibilitychange", function(){
      if(document.hidden) stopListening();
      else ensureListening();
    });
    cloudLoadReminders();
    renderReminders();
    renderLiveCards();
    updateListenIndicator();
    ensureListening();
  }
  // Conversa contínua: terminou de falar com ele (interação por voz
  // recente), ela volta a escutar por alguns segundos sem exigir a
  // palavra de ativação de novo. Silêncio: volta à espera.
  function maybeOpenFollowUp(){
    if(!getLiveListen() || !micGranted() || micDenied) return;
    if(Date.now() - lastVoiceAt > 120000) return; // só em conversa por voz
    if(lockVisible || document.hidden || !appInitialized) return;
    followUpUntil = Date.now() + FOLLOWUP_MS;
    setState("listening");
    document.getElementById("status-line").textContent = "OUVINDO — PODE CONTINUAR";
    if(followUpTimer) clearTimeout(followUpTimer);
    followUpTimer = setTimeout(function(){
      followUpUntil = 0;
      if(!busy && !awaitingCommand) setState("idle");
      updateListenIndicator();
    }, FOLLOWUP_MS);
    ensureListening();
    updateListenIndicator();
  }
  function handleLiveCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    if(/^(?:jarvis[, ]+)?(?:para|pare) de ouvir$/.test(norm)
      || /^(?:jarvis[, ]+)?desliga(?:r)? (?:a )?escuta/.test(norm)
      || /^(?:jarvis[, ]+)?desativa(?:r)? (?:a )?escuta/.test(norm)){
      disableLiveListen();
      setBusy(true); setState("speaking");
      speak("Escuta contínua desligada, " + CONFIG.address + ". Toque em Falar quando precisar de mim.");
      return true;
    }
    if(/^(?:jarvis[, ]+)?liga(?:r)? (?:a )?escuta/.test(norm)
      || /^(?:jarvis[, ]+)?ativa(?:r)? (?:a )?escuta/.test(norm)
      || /^(?:jarvis[, ]+)?volta a ouvir$/.test(norm)){
      enableLiveListen(true);
      setBusy(true); setState("speaking");
      speak("Escuta contínua ligada, " + CONFIG.address + ". É só dizer " + CONFIG.wakeWord + ".");
      return true;
    }
    return false;
  }

  /* ---------- Cartões vivos da tela inicial ---------- */
  function liveCard(id, icon, title, main, sub, cmd){
    return "<button type=\"button\" class=\"live-card\" data-live-card=\"" + id + "\""
      + (cmd ? " data-cmd=\"" + esc(cmd) + "\"" : "") + ">"
      + "<span class=\"live-card-head\">" + icon + " " + esc(title) + "</span>"
      + "<span class=\"live-card-main\">" + esc(main) + "</span>"
      + (sub ? "<span class=\"live-card-sub\">" + esc(sub) + "</span>" : "")
      + "</button>";
  }
  function renderLiveCards(){
    const wrap = document.getElementById("live-cards");
    if(!wrap) return;
    const cards = [];
    // Clima
    if(typeof weatherData !== "undefined" && weatherData){
      cards.push(liveCard("clima", "🌡️", "Clima",
        weatherData.temp + "°C · " + weatherData.desc,
        "São Paulo · umidade " + weatherData.humidity + "%", "Como está o clima em São Paulo?"));
    } else {
      cards.push(liveCard("clima", "🌡️", "Clima", "Carregando…", "São Paulo", ""));
    }
    // Agenda + E-mails (Google)
    const gFresh = (typeof googleData !== "undefined" && googleData)
      && (Date.now() - googleData.at < 30 * 60000);
    if(googleConnected() && gFresh){
      const future = (googleData.events || []).filter(function(e){ return !e.allDay && e.ts > Date.now(); });
      if(future.length){
        cards.push(liveCard("agenda", "🗓️", "Agenda",
          future[0].time + " · " + future[0].title,
          "livre até lá", "Minha agenda de hoje"));
      } else {
        cards.push(liveCard("agenda", "🗓️", "Agenda", "Sem compromissos restantes hoje", "", "Minha agenda de hoje"));
      }
      if(googleData.unreadTotal !== null && googleData.unreadTotal !== undefined){
        const billKeys = {};
        (googleData.bills || []).forEach(function(b){ billKeys[normalize(b.subject + "|" + b.from)] = true; });
        let attention = 0;
        (googleData.unread || []).forEach(function(m){
          if(mailAttentionReason(m, !!billKeys[normalize(m.subject + "|" + m.from)])) attention++;
        });
        cards.push(liveCard("emails", "✉️", "E-mails",
          googleData.unreadTotal + (googleData.unreadTotal === 1 ? " não lido" : " não lidos"),
          attention ? attention + (attention === 1 ? " pede atenção" : " pedem atenção") : "nada urgente",
          "Meus e-mails"));
      }
    } else if(googleConnected()){
      cards.push(liveCard("agenda", "🗓️", "Agenda", "Toque para ver o dia", "", "Minha agenda de hoje"));
      cards.push(liveCard("emails", "✉️", "E-mails", "Toque para verificar", "", "Meus e-mails"));
    } else {
      cards.push(liveCard("agenda", "🗓️", "Agenda", "Google não conectado", "toque para conectar", "Conectar Google"));
      cards.push(liveCard("emails", "✉️", "E-mails", "Google não conectado", "toque para conectar", "Conectar Google"));
    }
    // Tarefas dos agentes
    const fila = tasksByStatus("fila"), exec = tasksByStatus("executando");
    cards.push(liveCard("tarefas", "🛰️", "Tarefas",
      exec.length ? "Executando: " + exec[0].title : (fila.length ? fila.length + (fila.length === 1 ? " na fila" : " na fila") : "Fila vazia"),
      exec.length && fila.length ? fila.length + " aguardando" : (exec.length ? agentLabel(exec[0].agent) + " trabalhando" : ""),
      "Minhas tarefas"));
    // Lembretes
    const nextRem = remindersState.items
      .filter(function(r){ return !r.done && r.at > Date.now(); })
      .sort(function(a, b){ return a.at - b.at; })[0];
    cards.push(liveCard("lembretes", "⏰", "Lembretes",
      nextRem ? reminderTimeText(nextRem.at) + " · " + nextRem.text : "Nenhum lembrete",
      nextRem ? "" : "diga \"me lembra de…\"",
      "Meus lembretes"));
    // Notícias só faladas (v4.2) — sem seção nem cartão na tela.
    wrap.innerHTML = cards.join("");
    wrap.querySelectorAll("[data-live-card]").forEach(function(card){
      card.addEventListener("click", function(){
        const cmd = card.getAttribute("data-cmd");
        if(cmd && !busy) processCommand(cmd);
      });
    });
  }

  /* ---------- Lembretes por voz ---------- */
  function loadRemindersState(){
    try{
      const p = JSON.parse(localStorage.getItem(REMINDERS_LS_KEY) || "null");
      if(p && Array.isArray(p.items)){
        return {
          items: p.items.filter(function(r){ return r && r.id && r.text && r.at; }).slice(0, 60),
          deleted: Array.isArray(p.deleted) ? p.deleted.slice(0, 120) : []
        };
      }
    }catch(e){}
    return { items: [], deleted: [] };
  }
  function persistReminders(){
    remindersState.items = remindersState.items.slice(0, 60);
    remindersState.deleted = remindersState.deleted.slice(0, 120);
    try{ localStorage.setItem(REMINDERS_LS_KEY, JSON.stringify(remindersState)); }catch(e){}
    cloudSaveReminders();
    renderReminders();
    renderLiveCards();
  }
  function cloudSaveReminders(){
    if(!db) return;
    if(remindersSaveTimer) clearTimeout(remindersSaveTimer);
    remindersSaveTimer = setTimeout(function(){
      try{
        db.collection("jarvis_notes").doc(REMINDERS_DOC_ID).set({
          items: remindersState.items,
          deleted: remindersState.deleted,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true }).catch(function(){});
      }catch(e){}
    }, 500);
  }
  function cloudLoadReminders(){
    if(!db) return;
    db.collection("jarvis_notes").doc(REMINDERS_DOC_ID).get().then(function(doc){
      if(doc.exists){
        const d = doc.data() || {};
        const deleted = {};
        remindersState.deleted.concat(Array.isArray(d.deleted) ? d.deleted : [])
          .forEach(function(id){ deleted[id] = true; });
        const byId = {};
        (Array.isArray(d.items) ? d.items : []).concat(remindersState.items).forEach(function(r){
          if(!r || !r.id || deleted[r.id]) return;
          const cur = byId[r.id];
          if(!cur || (r.updatedAt || 0) >= (cur.updatedAt || 0)) byId[r.id] = r;
        });
        remindersState.items = Object.keys(byId).map(function(id){ return byId[id]; })
          .sort(function(a, b){ return a.at - b.at; }).slice(0, 60);
        remindersState.deleted = Object.keys(deleted).slice(0, 120);
      }
      persistReminders();
    }).catch(function(){});
  }
  function reminderTimeText(at){
    const d = new Date(at), now = new Date();
    const hh = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const isTomorrow = d.getFullYear() === tomorrow.getFullYear() && d.getMonth() === tomorrow.getMonth() && d.getDate() === tomorrow.getDate();
    if(sameDay) return "hoje às " + hh;
    if(isTomorrow) return "amanhã às " + hh;
    return ("0" + d.getDate()).slice(-2) + "/" + ("0" + (d.getMonth() + 1)).slice(-2) + " às " + hh;
  }
  function renderReminders(){
    const list = document.getElementById("reminders-list");
    const count = document.getElementById("reminders-count");
    if(!list) return;
    const upcoming = remindersState.items
      .filter(function(r){ return !r.done; })
      .sort(function(a, b){ return a.at - b.at; });
    if(count) count.textContent = upcoming.length
      ? upcoming.length + (upcoming.length === 1 ? " lembrete" : " lembretes") : "";
    if(!upcoming.length){
      list.innerHTML = "<div class=\"reminders-empty\">Nenhum lembrete. Diga \"me lembra de ligar para o cliente às 15h\".</div>";
      return;
    }
    list.innerHTML = upcoming.map(function(r){
      const overdue = r.at <= Date.now();
      return "<div class=\"reminder-item" + (overdue ? " overdue" : "") + "\">"
        + "<span class=\"reminder-when\">" + esc(reminderTimeText(r.at)) + "</span>"
        + "<span class=\"reminder-text\">" + esc(r.text) + "</span>"
        + "<button type=\"button\" class=\"reminder-del\" data-reminder-del=\"" + esc(r.id) + "\" title=\"Apagar lembrete\">✕</button>"
        + "</div>";
    }).join("");
    list.querySelectorAll("[data-reminder-del]").forEach(function(btn){
      btn.addEventListener("click", function(){
        deleteReminder(btn.getAttribute("data-reminder-del"));
      });
    });
  }
  function deleteReminder(id){
    remindersState.items = remindersState.items.filter(function(r){ return r.id !== id; });
    if(remindersState.deleted.indexOf(id) === -1) remindersState.deleted.push(id);
    persistReminders();
  }
  function addReminder(text, at){
    const item = {
      id: "rem" + Date.now() + Math.floor(Math.random() * 1000),
      text: text, at: at, done: false, notifiedAt: 0, updatedAt: Date.now()
    };
    remindersState.items.push(item);
    persistReminders();
    return item;
  }
  // Vigia dos lembretes (chamada pela autonomia a cada 30s e na
  // abertura): avisa falando + toast na hora marcada com ela aberta.
  // Vencido enquanto ela estava fechada: avisa ao abrir, com honestidade.
  function checkReminders(){
    if(!appInitialized || lockVisible || document.hidden) return;
    const now = Date.now();
    let changed = false;
    remindersState.items.forEach(function(r){
      if(r.done || r.notifiedAt || r.at > now) return;
      r.notifiedAt = now;
      r.done = true;
      r.updatedAt = now;
      changed = true;
      const lateMin = Math.round((now - r.at) / 60000);
      const msg = (!remindersCheckedOnOpen && lateMin >= 2)
        ? capAddress() + ", enquanto eu estava fechada venceu um lembrete: " + r.text
          + " (era " + reminderTimeText(r.at) + ")."
        : capAddress() + ", lembrete: " + r.text + ".";
      announce(msg, "reminder-" + r.id);
    });
    remindersCheckedOnOpen = true;
    if(changed) persistReminders();
    else renderReminders();
  }
  function parseReminderWhen(norm){
    // "em 20 minutos" / "em 2 horas"
    let m = norm.match(/\bem\s+(\d{1,3})\s*(minutos?|min|horas?|h)\b/);
    if(m){
      const n = parseInt(m[1], 10);
      const ms = /^h/.test(m[2]) ? n * 3600000 : n * 60000;
      return { at: Date.now() + ms, matched: m[0] };
    }
    // "daqui a 20 minutos"
    m = norm.match(/\bdaqui\s+a\s+(\d{1,3})\s*(minutos?|min|horas?|h)\b/);
    if(m){
      const n = parseInt(m[1], 10);
      const ms = /^h/.test(m[2]) ? n * 3600000 : n * 60000;
      return { at: Date.now() + ms, matched: m[0] };
    }
    // "às 15h" / "as 15:30" / "15 horas" (+ "amanhã")
    m = norm.match(/\b(?:as|a)\s+(\d{1,2})(?:[:h](\d{2}))?\s*h?\b/) || norm.match(/\b(\d{1,2})\s*horas?\b/);
    if(m){
      const hh = parseInt(m[1], 10), mm = m[2] ? parseInt(m[2], 10) : 0;
      if(hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59){
        const d = new Date();
        d.setHours(hh, mm, 0, 0);
        if(norm.indexOf("amanha") !== -1) d.setDate(d.getDate() + 1);
        else if(d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); // já passou: amanhã
        return { at: d.getTime(), matched: m[0] };
      }
    }
    return null;
  }
  function handleReminderCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    function reply(msg){
      document.getElementById("said-line").textContent = '"' + text + '"';
      setBusy(true); setState("speaking");
      speak(msg);
      return true;
    }
    // Listar
    if(/^(?:jarvis[, ]+)?(?:quais sao |me fala |mostra )?(?:os |meus )?lembretes$/.test(norm)
      || norm === "meus lembretes"){
      const upcoming = remindersState.items
        .filter(function(r){ return !r.done; })
        .sort(function(a, b){ return a.at - b.at; });
      if(!upcoming.length) return reply("Você não tem lembretes, " + CONFIG.address + ".");
      const parts = upcoming.slice(0, 5).map(function(r){
        return r.text + ", " + reminderTimeText(r.at);
      });
      return reply("Seus lembretes, " + CONFIG.address + ": " + parts.join("; ") + ".");
    }
    // Cancelar
    const cancel = norm.match(/^(?:jarvis[, ]+)?(?:cancela|cancelar|apaga|apagar|remove|remover|exclui|excluir)\s+(?:o\s+)?lembrete\s+(?:de\s+)?(.+)$/);
    if(cancel){
      const q = cancel[1].trim();
      const target = remindersState.items.find(function(r){
        return !r.done && normalize(r.text).indexOf(q) !== -1;
      });
      if(!target) return reply("Não encontrei esse lembrete, " + CONFIG.address + ".");
      deleteReminder(target.id);
      return reply("Lembrete cancelado, " + CONFIG.address + ": " + target.text + ".");
    }
    // Criar: "me lembra de X às 15h" / "me lembra em 20 minutos de X" /
    // "cria um lembrete para X amanhã às 9h"
    const create = norm.match(/^(?:jarvis[, ]+)?(?:me\s+lembra|lembra|cria(?:r)?\s+(?:um\s+)?lembrete|coloca\s+(?:um\s+)?lembrete|agenda\s+(?:um\s+)?lembrete)\b\s*(.*)$/);
    if(create){
      let rest = create[1].trim();
      const when = parseReminderWhen(rest);
      if(!when){
        return reply("Para quando, " + CONFIG.address + "? Diga, por exemplo: me lembra de "
          + (rest.replace(/^(de|para|pra)\s+/, "") || "ligar para o cliente") + " às 15h.");
      }
      rest = rest.replace(when.matched, " ")
        .replace(/\bamanha\b/g, " ")
        .replace(/\s+/g, " ").trim()
        .replace(/^(de|para|pra|que)\s+/, "").trim();
      if(!rest) return reply("Lembrar de quê, " + CONFIG.address + "?");
      const label = rest.charAt(0).toUpperCase() + rest.slice(1);
      addReminder(label, when.at);
      return reply("Anotado, " + CONFIG.address + ". Vou te lembrar de " + rest
        + " " + reminderTimeText(when.at) + ", comigo aberta. Se eu estiver fechada, aviso assim que abrir.");
    }
    return false;
  }

  /* ---------- Aprendizado explícito de conversa ---------- */
  // Só fato dito por ele, com as palavras dele: "lembra que...",
  // "eu prefiro...", "meu trabalho é...". Guarda no Second Brain sem
  // sobrescrever nota existente de outro assunto.
  function handleLearnCommand(text){
    const raw = String(text || "").trim();
    const norm = normalize(raw);
    let fact = "";
    let m = raw.match(/^(?:jarvis[, ]+)?lembra que\s+(.+)$/i);
    if(m) fact = m[1].trim();
    else if(/^eu prefiro\b/.test(norm) || /^minha preferencia\b/.test(norm)
      || /^meu trabalho e\b/.test(norm) || /^eu trabalho\b/.test(norm)
      || /^eu moro\b/.test(norm) || /^meu nome e\b/.test(norm)){
      fact = raw.replace(/^(?:jarvis[, ]+)/i, "").trim();
    }
    if(!fact || fact.length < 8) return false;
    fact = fact.replace(/[.!]+$/, "");
    const title = "Aprendido: " + fact.slice(0, 42);
    const existing = notesState.find(function(n){
      return normalize(n.body).indexOf(normalize(fact)) !== -1;
    });
    document.getElementById("said-line").textContent = '"' + text + '"';
    setBusy(true); setState("speaking");
    if(existing){
      speak("Isso eu já guardei no Second Brain, " + CONFIG.address + ".");
      return true;
    }
    saveOrUpdateNote("meta", title, fact.charAt(0).toUpperCase() + fact.slice(1) + ".");
    speak("Guardado no Second Brain, " + CONFIG.address + ". Vou levar isso em conta nas respostas.");
    return true;
  }



  /* ===================== v3.2: ROTINAS, MODO CARRO, TIMERS, LISTA, HISTÓRICO =====================
     Tudo local (sem chamada ao Gemini): rotinas reusam as partes do
     briefing e os dados já buscados; timer/cronômetro e lista são
     comandos locais; o histórico fica só neste aparelho. Rotinas e
     lista sincronizam em documentos reservados da coleção jarvis_notes,
     no mesmo esquema de reminders/agents_tasks. */

  function v32Reply(text, msg){
    document.getElementById("said-line").textContent = '"' + text + '"';
    setBusy(true); setState("speaking");
    speak(msg);
    return true;
  }
  function genericCloudSave(docId, payload, timerRef){
    if(!db) return;
    if(timerRef.t) clearTimeout(timerRef.t);
    timerRef.t = setTimeout(function(){
      try{
        const data = Object.assign({}, payload(), {
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        db.collection("jarvis_notes").doc(docId).set(data, { merge: true }).catch(function(){});
      }catch(e){}
    }, 500);
  }
  function genericCloudLoad(docId, state, persist){
    if(!db) return;
    db.collection("jarvis_notes").doc(docId).get().then(function(doc){
      if(doc.exists){
        const d = doc.data() || {};
        const deleted = {};
        state.deleted.concat(Array.isArray(d.deleted) ? d.deleted : [])
          .forEach(function(id){ deleted[id] = true; });
        const byId = {};
        (Array.isArray(d.items) ? d.items : []).concat(state.items).forEach(function(r){
          if(!r || !r.id || deleted[r.id]) return;
          const cur = byId[r.id];
          if(!cur || (r.updatedAt || 0) >= (cur.updatedAt || 0)) byId[r.id] = r;
        });
        state.items = Object.keys(byId).map(function(id){ return byId[id]; });
        state.deleted = Object.keys(deleted).slice(0, 160);
        if(d.seeded) state.seeded = true;
      }
      persist();
    }).catch(function(){});
  }
  function loadGenericState(key){
    try{
      const p = JSON.parse(localStorage.getItem(key) || "null");
      if(p && Array.isArray(p.items)){
        return {
          items: p.items.filter(function(r){ return r && r.id; }).slice(0, 80),
          deleted: Array.isArray(p.deleted) ? p.deleted.slice(0, 160) : [],
          seeded: !!p.seeded
        };
      }
    }catch(e){}
    return { items: [], deleted: [], seeded: false };
  }

  /* ---------- Rotinas personalizadas ---------- */
  const ROUTINES_LS_KEY = "jarvis_routines";
  const ROUTINE_STEPS = {
    clima: "Clima", transito: "Trânsito", agenda: "Agenda", emails: "E-mails",
    contas: "Contas", noticias: "Notícias", tarefas: "Tarefas",
    lembretes: "Lembretes", lista: "Lista de compras", foco: "Foco do dia"
  };
  let routinesState = loadGenericState(ROUTINES_LS_KEY);
  const routinesSaveTimer = { t: null };
  function seedRoutines(){
    if(routinesState.seeded || routinesState.items.length) return;
    const now = Date.now();
    routinesState.items = [
      { id: "rot-sair", name: "Sair de casa", steps: ["clima", "transito", "agenda"], updatedAt: now },
      { id: "rot-trabalho", name: "Chegar no trabalho", steps: ["agenda", "emails", "tarefas"], updatedAt: now },
      { id: "rot-fim", name: "Fim do dia", steps: ["agenda", "emails", "tarefas", "noticias"], updatedAt: now }
    ];
    routinesState.seeded = true;
  }
  function persistRoutines(){
    routinesState.items = routinesState.items.slice(0, 40);
    try{ localStorage.setItem(ROUTINES_LS_KEY, JSON.stringify(routinesState)); }catch(e){}
    genericCloudSave(ROUTINES_DOC_ID, function(){
      return { items: routinesState.items, deleted: routinesState.deleted, seeded: routinesState.seeded };
    }, routinesSaveTimer);
    renderRoutines();
  }
  function parseRoutineSteps(text){
    const norm = normalize(text);
    const found = [];
    Object.keys(ROUTINE_STEPS).forEach(function(step){
      const words = {
        clima: ["clima", "tempo"], transito: ["transito", "trafego", "caminho"],
        agenda: ["agenda", "compromisso"], emails: ["email", "e-mail", "caixa de entrada"],
        contas: ["conta", "boleto", "vencimento"], noticias: ["noticia", "manchete"],
        tarefas: ["tarefa", "agente"], lembretes: ["lembrete"],
        lista: ["lista", "compra"], foco: ["foco"]
      }[step];
      let at = -1;
      words.forEach(function(w){
        const i = norm.indexOf(w);
        if(i !== -1 && (at === -1 || i < at)) at = i;
      });
      if(at !== -1) found.push({ step: step, at: at });
    });
    return found.sort(function(a, b){ return a.at - b.at; }).map(function(f){ return f.step; });
  }
  function renderRoutines(){
    const list = document.getElementById("routines-list");
    if(!list) return;
    if(!routinesState.items.length){
      list.innerHTML = "<div class=\"reminders-empty\">Nenhuma rotina. Diga \"cria rotina sair de casa: trânsito, clima e agenda\".</div>";
      return;
    }
    list.innerHTML = routinesState.items.map(function(r){
      return "<div class=\"routine-item\">"
        + "<button type=\"button\" class=\"routine-run\" data-routine-run=\"" + esc(r.id) + "\">"
        + "<span class=\"routine-name\">▶ " + esc(r.name) + "</span>"
        + "<span class=\"routine-steps\">" + esc(r.steps.map(function(s){ return ROUTINE_STEPS[s] || s; }).join(" · ")) + "</span>"
        + "</button>"
        + "<button type=\"button\" class=\"reminder-del\" data-routine-del=\"" + esc(r.id) + "\" title=\"Apagar rotina\">✕</button>"
        + "</div>";
    }).join("");
    list.querySelectorAll("[data-routine-run]").forEach(function(btn){
      btn.addEventListener("click", function(){
        const r = routinesState.items.find(function(x){ return x.id === btn.getAttribute("data-routine-run"); });
        if(r && !busy) runRoutine(r);
      });
    });
    list.querySelectorAll("[data-routine-del]").forEach(function(btn){
      btn.addEventListener("click", function(){
        const id = btn.getAttribute("data-routine-del");
        routinesState.items = routinesState.items.filter(function(x){ return x.id !== id; });
        if(routinesState.deleted.indexOf(id) === -1) routinesState.deleted.push(id);
        persistRoutines();
      });
    });
  }
  function routineExtraPart(step){
    if(step === "lembretes"){
      const up = remindersState.items.filter(function(r){ return !r.done; })
        .sort(function(a, b){ return a.at - b.at; });
      return {
        id: "lembretes", title: "Lembretes", icon: "⏰",
        speech: up.length
          ? "Seus lembretes: " + up.slice(0, 4).map(function(r){ return r.text + ", " + reminderTimeText(r.at); }).join("; ") + "."
          : "Você não tem lembretes marcados.",
        lines: up.length ? up.slice(0, 5).map(function(r){ return reminderTimeText(r.at) + " · " + r.text; }) : ["Nenhum lembrete"]
      };
    }
    if(step === "lista"){
      const open = shoppingState.items.filter(function(i){ return !i.done; });
      return {
        id: "lista", title: "Lista de compras", icon: "🛒",
        speech: open.length
          ? "Na sua lista: " + open.slice(0, 8).map(function(i){ return i.text; }).join(", ") + "."
          : "Sua lista de compras está vazia.",
        lines: open.length ? open.slice(0, 8).map(function(i){ return i.text; }) : ["Lista vazia"]
      };
    }
    return null;
  }
  function runRoutine(routine){
    const runId = ++briefingRunId;
    briefingActive = true;
    try{ speechSynthesis.cancel(); }catch(e){}
    stopCloudAudio(); stopGeminiAudio();
    clearAnnounceQueue();
    setBusy(true); setState("thinking");
    document.getElementById("resp-line").textContent = "Executando a rotina " + routine.name + ", " + CONFIG.address + "…";
    const panel = document.getElementById("briefing-panel");
    if(panel) panel.style.display = "block";
    setBriefingStatus("rotina " + routine.name);
    if(panel) try{ panel.scrollIntoView({ behavior: "smooth", block: "start" }); }catch(e){}
    const jobs = [];
    if(routine.steps.indexOf("clima") !== -1) jobs.push(refreshWeather());
    if(routine.steps.indexOf("noticias") !== -1) jobs.push(refreshNews(false));
    if(googleConnected() && routine.steps.some(function(s){ return ["agenda", "emails", "contas", "tarefas"].indexOf(s) !== -1; })) jobs.push(fetchGoogleBriefing());
    if(routeConfigured() && routine.steps.indexOf("transito") !== -1) jobs.push(ensureRoute(false));
    Promise.all(jobs.map(function(j){ return Promise.resolve(j).catch(function(){}); })).then(function(){
      if(runId !== briefingRunId) return;
      const byId = {};
      buildBriefingParts().forEach(function(p){ byId[p.id] = p; });
      const parts = [{
        id: "abertura", title: "Rotina", icon: "🔁",
        speech: "Rotina " + routine.name + ", " + CONFIG.address + ".",
        lines: [routine.name, routine.steps.map(function(s){ return ROUTINE_STEPS[s] || s; }).join(" · ")]
      }];
      routine.steps.forEach(function(step){
        const extra = routineExtraPart(step);
        if(extra){ parts.push(extra); return; }
        if(byId[step]) parts.push(byId[step]);
        else if((step === "agenda" || step === "emails" || step === "contas") && byId.google){
          if(!parts.some(function(p){ return p.id === "google"; })) parts.push(byId.google);
        }
      });
      parts.push({
        id: "fechamento", title: "Rotina concluída", icon: "✓",
        speech: "Rotina " + routine.name + " concluída, " + CONFIG.address + ".",
        lines: []
      });
      renderBriefingPanel(parts);
      const speakPart = function(i){
        if(runId !== briefingRunId) return;
        if(i >= parts.length){
          briefingActive = false;
          highlightBriefingCard(null);
          setBriefingStatus("rotina concluída");
          setBusy(false);
          return;
        }
        const part = parts[i];
        setBriefingStatus("rotina " + routine.name + " · parte " + (i + 1) + " de " + parts.length);
        highlightBriefingCard(part.lines.length ? part.id : null);
        setState("speaking");
        speak(part.speech, function(){
          if(runId !== briefingRunId) return;
          markBriefingCardDone(part.id);
          setTimeout(function(){ speakPart(i + 1); }, 350);
        });
      };
      speakPart(0);
    });
  }
  function handleRoutineCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    // Criar: "cria rotina sair de casa: trânsito, clima e agenda"
    const create = norm.match(/^(?:jarvis[, ]+)?(?:cria|criar|nova|novo|adiciona|adicionar|salva|salvar)\s+(?:uma\s+)?rotina\s+(.+)$/);
    if(create){
      const rest = create[1].trim();
      const split = rest.split(/[:\-–]|\bcom\b/);
      const nameRaw = (split[0] || "").trim();
      const stepsText = split.slice(1).join(" ") || rest;
      const steps = parseRoutineSteps(stepsText);
      if(!nameRaw) return v32Reply(text, "Qual o nome da rotina, " + CONFIG.address + "?");
      if(!steps.length){
        return v32Reply(text, "O que entra na rotina " + nameRaw + ", " + CONFIG.address
          + "? Posso juntar clima, trânsito, agenda, e-mails, contas, notícias, tarefas, lembretes, lista e foco.");
      }
      const name = nameRaw.charAt(0).toUpperCase() + nameRaw.slice(1);
      const existing = routinesState.items.find(function(r){ return normalize(r.name) === normalize(name); });
      if(existing){
        existing.steps = steps; existing.updatedAt = Date.now();
      } else {
        routinesState.items.push({
          id: "rot" + Date.now() + Math.floor(Math.random() * 1000),
          name: name, steps: steps, updatedAt: Date.now()
        });
      }
      routinesState.seeded = true;
      persistRoutines();
      return v32Reply(text, "Rotina " + name + " salva, " + CONFIG.address + ", com "
        + steps.map(function(s){ return ROUTINE_STEPS[s]; }).join(", ")
        + ". É só dizer: rotina " + normalize(name) + ".");
    }
    // Listar
    if(/^(?:jarvis[, ]+)?(?:quais sao |me fala |mostra )?(?:as |minhas )?rotinas$/.test(norm)){
      if(!routinesState.items.length) return v32Reply(text, "Você ainda não tem rotinas, " + CONFIG.address + ".");
      return v32Reply(text, "Suas rotinas, " + CONFIG.address + ": "
        + routinesState.items.map(function(r){ return r.name; }).join(", ")
        + ". Diga o nome de uma para executar.");
    }
    // Apagar
    const del = norm.match(/^(?:jarvis[, ]+)?(?:apaga|apagar|remove|remover|exclui|excluir|cancela|cancelar)\s+(?:a\s+)?rotina\s+(.+)$/);
    if(del){
      const q = del[1].trim();
      const target = routinesState.items.find(function(r){ return normalize(r.name).indexOf(q) !== -1; });
      if(!target) return v32Reply(text, "Não encontrei essa rotina, " + CONFIG.address + ".");
      routinesState.items = routinesState.items.filter(function(r){ return r.id !== target.id; });
      if(routinesState.deleted.indexOf(target.id) === -1) routinesState.deleted.push(target.id);
      persistRoutines();
      return v32Reply(text, "Rotina " + target.name + " apagada, " + CONFIG.address + ".");
    }
    // Executar: "rotina sair de casa" / "executa a rotina fim do dia"
    const run = norm.match(/^(?:jarvis[, ]+)?(?:executa|executar|roda|rodar|inicia|iniciar|comeca|comecar)?\s*(?:a\s+)?rotina\s+(.+)$/);
    if(run){
      const q = run[1].trim();
      const target = routinesState.items.find(function(r){ return normalize(r.name) === q; })
        || routinesState.items.find(function(r){ return normalize(r.name).indexOf(q) !== -1 || q.indexOf(normalize(r.name)) !== -1; });
      if(!target){
        return v32Reply(text, "Não tenho uma rotina chamada " + q + ", " + CONFIG.address
          + ". Suas rotinas são: " + routinesState.items.map(function(r){ return r.name; }).join(", ") + ".");
      }
      document.getElementById("said-line").textContent = '"' + text + '"';
      runRoutine(target);
      return true;
    }
    return false;
  }

  /* ---------- Modo Carro / tela cheia HUD ---------- */
  let carModeOpen = false;
  // v3.3 (CarPlay): a automação do app Atalhos do iPhone abre
  // ?modo=carro (ou ?carro=1) quando o CarPlay conecta. O parâmetro é
  // consumido uma vez e limpo da barra de endereço: recarregar a página
  // não força o Modo Carro de novo, e sair dele não reentra sozinho na
  // mesma sessão. A entrada só acontece DEPOIS do desbloqueio normal
  // (rosto/botão/PIN) ou da ativação — a trava nunca é pulada.
  let carModeUrlPending = false;
  (function consumeCarModeUrlParam(){
    try{
      const params = new URLSearchParams(window.location.search);
      const modo = (params.get("modo") || "").toLowerCase();
      if(modo === "carro" || params.get("carro") === "1"){
        carModeUrlPending = true;
        params.delete("modo");
        params.delete("carro");
        const qs = params.toString();
        window.history.replaceState(null, "", window.location.pathname
          + (qs ? "?" + qs : "") + window.location.hash);
      }
    }catch(e){}
  })();
  function maybeEnterCarModeFromUrl(){
    if(!carModeUrlPending) return;
    carModeUrlPending = false; // consumido: não reentra nesta sessão
    openCarMode(false); // sem gesto: escuta só conforme configuração/permissão
  }
  let carTimer = null;
  let carWakeLock = null;
  function carNextEventText(){
    const gFresh = googleData && (Date.now() - googleData.at < 30 * 60000);
    if(googleConnected() && gFresh && googleData.events){
      const future = googleData.events.filter(function(e){ return !e.allDay && e.ts > Date.now(); });
      if(future.length) return future[0].time + " · " + future[0].title;
      return "Sem compromissos restantes hoje";
    }
    return googleConnected() ? "Agenda: toque em Falar e pergunte" : "Google não conectado";
  }
  function renderCarMode(){
    if(!carModeOpen) return;
    const now = new Date();
    const clock = document.getElementById("car-clock");
    if(clock) clock.textContent = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2);
    const greet = document.getElementById("car-greeting");
    if(greet) greet.textContent = briefingGreeting(now) + ", " + CONFIG.address;
    const next = document.getElementById("car-next");
    if(next) next.textContent = carNextEventText();
    const traffic = document.getElementById("car-traffic");
    if(traffic){
      const route = routeConfigured() ? (routeState || loadRouteCache()) : null;
      traffic.textContent = route && Date.now() - route.at < 30 * 60000
        ? "Casa → Trabalho: ~" + route.minutes + " min (estimativa)"
        : (routeConfigured() ? "Trânsito: diga \"como está o trânsito\"" : "Trânsito: cadastre casa e trabalho nas configurações");
    }
    const listen = document.getElementById("car-listen");
    if(listen){
      listen.textContent = recognitionRunning
        ? "● Ouvindo — diga \"" + CONFIG.wakeWord + "\""
        : (getLiveListen() ? "Escuta contínua ligada" : "Escuta contínua desligada — toque em Falar");
      listen.classList.toggle("on", !!recognitionRunning);
    }
  }
  // fromGesture: botão/comando de voz dele (pode ligar a escuta e pedir
  // o microfone). Entrada pelo link do CarPlay (false): escuta contínua
  // só se já estiver ligada nas configurações e com permissão concedida.
  function openCarMode(fromGesture){
    const el = document.getElementById("car-mode");
    if(!el || carModeOpen) return;
    carModeOpen = true;
    el.style.display = "flex";
    renderCarMode();
    if(carTimer) clearInterval(carTimer);
    carTimer = setInterval(renderCarMode, 1000);
    if(routeConfigured()) ensureRoute(false).then(renderCarMode).catch(function(){});
    if(googleConnected()) fetchGoogleBriefing().then(renderCarMode).catch(function(){});
    if(fromGesture === false) ensureListening(); // respeita configuração/permissão
    else enableLiveListen(true); // gesto/comando dele: escuta em destaque
    try{
      const root = document.documentElement;
      if(root.requestFullscreen) root.requestFullscreen().catch(function(){});
    }catch(e){}
    try{
      if(navigator.wakeLock && navigator.wakeLock.request){
        navigator.wakeLock.request("screen").then(function(lock){ carWakeLock = lock; }).catch(function(){});
      }
    }catch(e){}
  }
  function closeCarMode(){
    const el = document.getElementById("car-mode");
    carModeOpen = false;
    if(el) el.style.display = "none";
    if(carTimer){ clearInterval(carTimer); carTimer = null; }
    try{ if(carWakeLock){ carWakeLock.release(); carWakeLock = null; } }catch(e){}
    try{ if(document.fullscreenElement) document.exitFullscreen().catch(function(){}); }catch(e){}
  }
  function handleCarCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    if(/^(?:jarvis[, ]+)?(?:abre|abrir|ativa|ativar|entra|entrar|liga|ligar)?\s*(?:o\s+)?modo carro$/.test(norm)
      || norm === "modo carro"){
      document.getElementById("said-line").textContent = '"' + text + '"';
      openCarMode(true);
      setBusy(true); setState("speaking");
      speak("Modo carro ativado, " + CONFIG.address + ". Estou ouvindo; é só falar.");
      return true;
    }
    if(/^(?:jarvis[, ]+)?(?:sai|sair|fecha|fechar|desliga|desligar|encerra|encerrar)\s+(?:do\s+|o\s+)?modo carro$/.test(norm)){
      document.getElementById("said-line").textContent = '"' + text + '"';
      closeCarMode();
      setBusy(true); setState("speaking");
      speak("Modo carro encerrado, " + CONFIG.address + ".");
      return true;
    }
    return false;
  }

  /* ---------- Timer e cronômetro por voz ---------- */
  const TIMERS_LS_KEY = "jarvis_timers";
  let timersState = [];
  let stopwatch = { startedAt: 0, elapsedMs: 0, running: false };
  let timersInterval = null;
  function loadTimers(){
    try{
      const p = JSON.parse(localStorage.getItem(TIMERS_LS_KEY) || "null");
      if(p && Array.isArray(p.timers)) timersState = p.timers.filter(function(t){ return t && t.id && t.endsAt; });
      if(p && p.stopwatch) stopwatch = p.stopwatch;
    }catch(e){}
  }
  function persistTimers(){
    try{ localStorage.setItem(TIMERS_LS_KEY, JSON.stringify({ timers: timersState, stopwatch: stopwatch })); }catch(e){}
    renderTimers();
  }
  function durationText(ms){
    const totalSec = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(totalSec / 3600), m = Math.floor((totalSec % 3600) / 60), s = totalSec % 60;
    const parts = [];
    if(h) parts.push(h + (h === 1 ? " hora" : " horas"));
    if(m) parts.push(m + (m === 1 ? " minuto" : " minutos"));
    if(s && !h) parts.push(s + (s === 1 ? " segundo" : " segundos"));
    return parts.length ? parts.join(" e ") : "0 segundos";
  }
  function clockText(ms){
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600), m = Math.floor((totalSec % 3600) / 60), s = totalSec % 60;
    const mm = (h ? ("0" + m).slice(-2) : String(m));
    return (h ? h + ":" : "") + mm + ":" + ("0" + s).slice(-2);
  }
  function parseDurationMs(norm){
    if(/\bmeia hora\b/.test(norm)) return 30 * 60000;
    let total = 0, found = false;
    const re = /(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?|min|segundos?|seg|s)\b/g;
    let m;
    while((m = re.exec(norm)) !== null){
      const n = parseFloat(m[1].replace(",", "."));
      if(isNaN(n)) continue;
      found = true;
      if(/^h/.test(m[2])) total += n * 3600000;
      else if(/^m/.test(m[2])) total += n * 60000;
      else total += n * 1000;
    }
    if(found && /\be meia\b/.test(norm) && /hora/.test(norm)) total += 30 * 60000;
    // "1h30" sem unidade no segundo número
    const hm = norm.match(/\b(\d{1,2})h(\d{2})\b/);
    if(hm && !found){ total = parseInt(hm[1], 10) * 3600000 + parseInt(hm[2], 10) * 60000; found = true; }
    return found && total > 0 ? Math.round(total) : 0;
  }
  function renderTimers(){
    const panel = document.getElementById("timers-panel");
    const list = document.getElementById("timers-list");
    if(!panel || !list) return;
    const now = Date.now();
    const rows = timersState.map(function(t){
      return "<div class=\"timer-item\"><span class=\"timer-name\">⏱️ " + esc(t.name || "Timer") + "</span>"
        + "<span class=\"timer-clock\">" + clockText(t.endsAt - now) + "</span>"
        + "<button type=\"button\" class=\"reminder-del\" data-timer-del=\"" + esc(t.id) + "\" title=\"Cancelar timer\">✕</button></div>";
    });
    if(stopwatch.running || stopwatch.elapsedMs){
      const elapsed = stopwatch.elapsedMs + (stopwatch.running ? now - stopwatch.startedAt : 0);
      rows.push("<div class=\"timer-item\"><span class=\"timer-name\">⏲️ Cronômetro" + (stopwatch.running ? "" : " (pausado)") + "</span>"
        + "<span class=\"timer-clock\">" + clockText(elapsed) + "</span></div>");
    }
    panel.style.display = rows.length ? "block" : "none";
    list.innerHTML = rows.join("");
    list.querySelectorAll("[data-timer-del]").forEach(function(btn){
      btn.addEventListener("click", function(){
        timersState = timersState.filter(function(t){ return t.id !== btn.getAttribute("data-timer-del"); });
        persistTimers();
      });
    });
  }
  function checkTimers(){
    if(!appInitialized || lockVisible || document.hidden) return;
    const now = Date.now();
    let changed = false;
    timersState = timersState.filter(function(t){
      if(t.endsAt > now) return true;
      changed = true;
      announce(capAddress() + ", o timer" + (t.name ? " " + t.name : "") + " terminou.", "timer-" + t.id);
      return false;
    });
    if(changed) persistTimers();
  }
  function handleTimerCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    // Cronômetro
    if(/^(?:jarvis[, ]+)?(?:inicia|iniciar|comeca|comecar|liga|ligar|ativa|ativar)\s+(?:o\s+)?cronometro$/.test(norm)){
      if(stopwatch.running) return v32Reply(text, "O cronômetro já está rodando, " + CONFIG.address + ": " + durationText(stopwatch.elapsedMs + Date.now() - stopwatch.startedAt) + ".");
      stopwatch = { startedAt: Date.now(), elapsedMs: stopwatch.elapsedMs || 0, running: true };
      persistTimers();
      return v32Reply(text, "Cronômetro iniciado, " + CONFIG.address + ".");
    }
    if(/^(?:jarvis[, ]+)?(?:para|parar|pausa|pausar|encerra|encerrar)\s+(?:o\s+)?cronometro$/.test(norm)){
      if(!stopwatch.running && !stopwatch.elapsedMs) return v32Reply(text, "O cronômetro não está rodando, " + CONFIG.address + ".");
      const elapsed = stopwatch.elapsedMs + (stopwatch.running ? Date.now() - stopwatch.startedAt : 0);
      stopwatch = { startedAt: 0, elapsedMs: elapsed, running: false };
      persistTimers();
      return v32Reply(text, "Cronômetro parado em " + durationText(elapsed) + ", " + CONFIG.address + ".");
    }
    if(/^(?:jarvis[, ]+)?(?:zera|zerar|limpa|limpar|reseta|resetar)\s+(?:o\s+)?cronometro$/.test(norm)){
      stopwatch = { startedAt: 0, elapsedMs: 0, running: false };
      persistTimers();
      return v32Reply(text, "Cronômetro zerado, " + CONFIG.address + ".");
    }
    if(/cronometro/.test(norm) && /(quanto|tempo)/.test(norm)){
      const elapsed = stopwatch.elapsedMs + (stopwatch.running ? Date.now() - stopwatch.startedAt : 0);
      return v32Reply(text, elapsed
        ? "O cronômetro está em " + durationText(elapsed) + ", " + CONFIG.address + "."
        : "O cronômetro está zerado, " + CONFIG.address + ".");
    }
    // Quanto falta
    const left = norm.match(/^(?:jarvis[, ]+)?quanto\s+(?:tempo\s+)?falta\s+(?:no|para o|pro)\s+timer\s*(.*)$/);
    if(left){
      const q = (left[1] || "").trim().replace(/^(do|da|de)\s+/, "");
      const t = q ? timersState.find(function(x){ return normalize(x.name || "").indexOf(q) !== -1; }) : timersState[0];
      if(!t) return v32Reply(text, "Não há timer rodando, " + CONFIG.address + ".");
      return v32Reply(text, "Faltam " + durationText(t.endsAt - Date.now()) + " no timer"
        + (t.name ? " " + t.name : "") + ", " + CONFIG.address + ".");
    }
    // Cancelar
    const cancel = norm.match(/^(?:jarvis[, ]+)?(?:cancela|cancelar|para|parar|apaga|apagar)\s+(?:o\s+)?timer\s*(.*)$/);
    if(cancel){
      const q = (cancel[1] || "").trim().replace(/^(do|da|de)\s+/, "");
      const t = q ? timersState.find(function(x){ return normalize(x.name || "").indexOf(q) !== -1; }) : timersState[0];
      if(!t) return v32Reply(text, "Não encontrei esse timer, " + CONFIG.address + ".");
      timersState = timersState.filter(function(x){ return x.id !== t.id; });
      persistTimers();
      return v32Reply(text, "Timer" + (t.name ? " " + t.name : "") + " cancelado, " + CONFIG.address + ".");
    }
    // Listar
    if(/^(?:jarvis[, ]+)?(?:meus\s+)?timers$/.test(norm)){
      if(!timersState.length) return v32Reply(text, "Nenhum timer rodando, " + CONFIG.address + ".");
      return v32Reply(text, "Timers rodando, " + CONFIG.address + ": " + timersState.map(function(t){
        return (t.name || "timer") + ", faltam " + durationText(t.endsAt - Date.now());
      }).join("; ") + ".");
    }
    // Criar: "timer de 10 minutos" / "timer do forno 30 minutos" /
    // "coloca um timer de 1 hora e meia" / "timer de 1 hora e meia para o bolo"
    const create = norm.match(/^(?:jarvis[, ]+)?(?:coloca|colocar|cria|criar|inicia|iniciar|liga|ligar|ativa|ativar|poe|botar)?\s*(?:um\s+)?timer\b\s*(.*)$/);
    if(create){
      const rest = create[1].trim();
      const ms = parseDurationMs(rest);
      if(!ms) return v32Reply(text, "Timer de quanto tempo, " + CONFIG.address + "? Diga, por exemplo: timer de 10 minutos.");
      let name = rest
        .replace(/(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?|min|segundos?|seg|s)\b/g, " ")
        .replace(/\b(meia hora|e meia|de|do|da|para|pra|o|a)\b/g, " ")
        .replace(/\s+/g, " ").trim();
      if(name.length > 30) name = name.slice(0, 30).trim();
      const timer = {
        id: "tim" + Date.now() + Math.floor(Math.random() * 1000),
        name: name ? name.charAt(0).toUpperCase() + name.slice(1) : "",
        endsAt: Date.now() + ms
      };
      timersState.push(timer);
      persistTimers();
      return v32Reply(text, "Timer" + (timer.name ? " " + timer.name : "") + " de " + durationText(ms)
        + " iniciado, " + CONFIG.address + ". Aviso falando quando terminar, comigo aberta.");
    }
    return false;
  }

  /* ---------- Lista de compras / lista rápida ---------- */
  const SHOPPING_LS_KEY = "jarvis_shopping_list";
  let shoppingState = loadGenericState(SHOPPING_LS_KEY);
  const shoppingSaveTimer = { t: null };
  let pendingClearListUntil = 0;
  function persistShopping(){
    shoppingState.items = shoppingState.items.slice(0, 120);
    try{ localStorage.setItem(SHOPPING_LS_KEY, JSON.stringify(shoppingState)); }catch(e){}
    genericCloudSave(SHOPPING_DOC_ID, function(){
      return { items: shoppingState.items, deleted: shoppingState.deleted, seeded: shoppingState.seeded };
    }, shoppingSaveTimer);
    renderShopping();
  }
  function addShoppingItem(label){
    const item = {
      id: "shop" + Date.now() + Math.floor(Math.random() * 1000),
      text: label, done: false, updatedAt: Date.now()
    };
    shoppingState.items.push(item);
    persistShopping();
    return item;
  }
  function renderShopping(){
    const list = document.getElementById("shopping-list");
    const count = document.getElementById("shopping-count");
    if(!list) return;
    const open = shoppingState.items.filter(function(i){ return !i.done; }).length;
    if(count) count.textContent = shoppingState.items.length
      ? open + " para comprar" : "";
    if(!shoppingState.items.length){
      list.innerHTML = "<div class=\"reminders-empty\">Lista vazia. Diga \"adiciona leite na lista\".</div>";
      return;
    }
    list.innerHTML = shoppingState.items.map(function(i){
      return "<div class=\"shop-item" + (i.done ? " done" : "") + "\">"
        + "<button type=\"button\" class=\"shop-check\" data-shop-toggle=\"" + esc(i.id) + "\" title=\"Marcar comprado\">" + (i.done ? "✓" : "○") + "</button>"
        + "<span class=\"shop-text\">" + esc(i.text) + "</span>"
        + "<button type=\"button\" class=\"reminder-del\" data-shop-del=\"" + esc(i.id) + "\" title=\"Tirar da lista\">✕</button>"
        + "</div>";
    }).join("");
    list.querySelectorAll("[data-shop-toggle]").forEach(function(btn){
      btn.addEventListener("click", function(){
        const item = shoppingState.items.find(function(x){ return x.id === btn.getAttribute("data-shop-toggle"); });
        if(item){ item.done = !item.done; item.updatedAt = Date.now(); persistShopping(); }
      });
    });
    list.querySelectorAll("[data-shop-del]").forEach(function(btn){
      btn.addEventListener("click", function(){
        const id = btn.getAttribute("data-shop-del");
        shoppingState.items = shoppingState.items.filter(function(x){ return x.id !== id; });
        if(shoppingState.deleted.indexOf(id) === -1) shoppingState.deleted.push(id);
        persistShopping();
      });
    });
  }
  function handleListCommand(text){
    const norm = normalize(text).trim().replace(/[?.!]+$/, "");
    if(pendingClearListUntil > Date.now() && /^(?:jarvis[, ]+)?(?:confirma|confirmar|sim|pode limpar|limpa mesmo)$/.test(norm)){
      pendingClearListUntil = 0;
      shoppingState.items.forEach(function(i){
        if(shoppingState.deleted.indexOf(i.id) === -1) shoppingState.deleted.push(i.id);
      });
      shoppingState.items = [];
      persistShopping();
      return v32Reply(text, "Lista limpa, " + CONFIG.address + ".");
    }
    if(/^(?:jarvis[, ]+)?(?:limpa|limpar|apaga|apagar)\s+(?:a\s+)?lista(?:\s+de\s+compras)?$/.test(norm)){
      if(!shoppingState.items.length) return v32Reply(text, "A lista já está vazia, " + CONFIG.address + ".");
      pendingClearListUntil = Date.now() + 20000;
      return v32Reply(text, "Limpar a lista inteira, " + CONFIG.address + "? Diga \"confirma\" para apagar os "
        + shoppingState.items.length + " itens.");
    }
    if(/^(?:jarvis[, ]+)?(?:o que tem |mostra |me fala )?(?:na\s+)?(?:minha\s+)?lista(?:\s+de\s+compras)?$/.test(norm)){
      const open = shoppingState.items.filter(function(i){ return !i.done; });
      if(!shoppingState.items.length) return v32Reply(text, "Sua lista está vazia, " + CONFIG.address + ".");
      if(!open.length) return v32Reply(text, "Tudo comprado, " + CONFIG.address + ". Nada pendente na lista.");
      scrollToPanel("shopping-panel");
      return v32Reply(text, "Na sua lista, " + CONFIG.address + ": "
        + open.map(function(i){ return i.text; }).join(", ") + ".");
    }
    const add = norm.match(/^(?:jarvis[, ]+)?(?:adiciona|adicionar|coloca|colocar|poe|botar|inclui|incluir)\s+(.+?)\s+(?:na|a|à)\s+lista(?:\s+de\s+compras)?$/);
    if(add){
      const label = add[1].trim().replace(/^(o|a|os|as)\s+/, "");
      if(!label) return v32Reply(text, "Adicionar o quê na lista, " + CONFIG.address + "?");
      const pretty = label.charAt(0).toUpperCase() + label.slice(1);
      const exists = shoppingState.items.some(function(i){ return !i.done && normalize(i.text) === normalize(pretty); });
      if(exists) return v32Reply(text, pretty + " já está na lista, " + CONFIG.address + ".");
      addShoppingItem(pretty);
      return v32Reply(text, pretty + " na lista, " + CONFIG.address + ".");
    }
    const remove = norm.match(/^(?:jarvis[, ]+)?(?:tira|tirar|remove|remover|apaga|apagar|exclui|excluir)\s+(.+?)\s+(?:da|de)\s+lista(?:\s+de\s+compras)?$/);
    if(remove){
      const q = remove[1].trim().replace(/^(o|a|os|as)\s+/, "");
      const target = shoppingState.items.find(function(i){ return normalize(i.text).indexOf(q) !== -1; });
      if(!target) return v32Reply(text, "Não encontrei " + q + " na lista, " + CONFIG.address + ".");
      shoppingState.items = shoppingState.items.filter(function(i){ return i.id !== target.id; });
      if(shoppingState.deleted.indexOf(target.id) === -1) shoppingState.deleted.push(target.id);
      persistShopping();
      return v32Reply(text, target.text + " fora da lista, " + CONFIG.address + ".");
    }
    const bought = norm.match(/^(?:jarvis[, ]+)?(?:marca|marcar|comprei|ja comprei)\s+(?:o\s+|a\s+)?(.+?)(?:\s+como\s+comprad[oa])?$/);
    if(bought && shoppingState.items.some(function(i){ return normalize(i.text).indexOf(bought[1].trim()) !== -1; })){
      const q = bought[1].trim();
      const target = shoppingState.items.find(function(i){ return normalize(i.text).indexOf(q) !== -1; });
      target.done = true; target.updatedAt = Date.now();
      persistShopping();
      return v32Reply(text, target.text + " marcado como comprado, " + CONFIG.address + ".");
    }
    return false;
  }

  /* ---------- Histórico da conversa (só neste aparelho) ---------- */
  const HISTORY_LS_KEY = "jarvis_history";
  let historyState = [];
  let historyOpen = false;
  let historyClearArmed = false;
  function loadHistory(){
    try{
      const p = JSON.parse(localStorage.getItem(HISTORY_LS_KEY) || "[]");
      if(Array.isArray(p)) historyState = p.filter(function(h){ return h && h.role && h.text; }).slice(-80);
    }catch(e){}
  }
  function recordHistory(role, text){
    const clean = String(text || "").trim();
    if(!clean) return;
    const last = historyState[historyState.length - 1];
    if(last && last.role === role && last.text === clean) return;
    // Briefing/rotina em partes: junta as falas seguidas num registro só.
    if(role === "assistant" && briefingActive && last && last.role === "assistant"
      && Date.now() - last.at < 120000){
      last.text += " " + clean;
      last.at = Date.now();
    } else {
      historyState.push({ role: role, text: clean.slice(0, 1200), at: Date.now() });
    }
    historyState = historyState.slice(-80);
    try{ localStorage.setItem(HISTORY_LS_KEY, JSON.stringify(historyState)); }catch(e){}
    if(historyOpen) renderHistory();
  }
  function renderHistory(){
    const list = document.getElementById("history-list");
    if(!list) return;
    const search = document.getElementById("history-search");
    const q = search ? normalize(search.value.trim()) : "";
    const items = historyState.filter(function(h){
      return !q || normalize(h.text).indexOf(q) !== -1;
    }).slice(-40).reverse();
    if(!items.length){
      list.innerHTML = "<div class=\"reminders-empty\">" + (q ? "Nada encontrado no histórico." : "Nenhuma conversa registrada ainda neste aparelho.") + "</div>";
      return;
    }
    list.innerHTML = items.map(function(h){
      const d = new Date(h.at);
      const when = ("0" + d.getDate()).slice(-2) + "/" + ("0" + (d.getMonth() + 1)).slice(-2)
        + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
      return "<div class=\"history-item " + h.role + "\">"
        + "<span class=\"history-who\">" + (h.role === "user" ? "Você" : esc(CONFIG.name)) + " · " + when + "</span>"
        + "<span class=\"history-text\">" + esc(h.text) + "</span></div>";
    }).join("");
  }

  function initV32(){
    seedRoutines();
    loadTimers();
    loadHistory();
    renderRoutines();
    renderShopping();
    renderTimers();
    genericCloudLoad(ROUTINES_DOC_ID, routinesState, persistRoutines);
    genericCloudLoad(SHOPPING_DOC_ID, shoppingState, persistShopping);
    // Contagem regressiva dos timers/cronômetro na tela (1s, só visual;
    // o aviso de término também passa pela vigia da autonomia).
    if(timersInterval) clearInterval(timersInterval);
    timersInterval = setInterval(function(){
      if(timersState.length || stopwatch.running){
        renderTimers();
        checkTimers();
      }
      if(carModeOpen) renderCarMode();
    }, 1000);
    const routineAddBtn = document.getElementById("routine-add-btn");
    const routineInput = document.getElementById("routine-input");
    if(routineAddBtn && routineInput){
      const submitRoutine = function(){
        const v = routineInput.value.trim();
        if(!v) return;
        routineInput.value = "";
        processCommand("Cria rotina " + v);
      };
      routineAddBtn.addEventListener("click", submitRoutine);
      routineInput.addEventListener("keydown", function(e){ if(e.key === "Enter") submitRoutine(); });
    }
    const shopAddBtn = document.getElementById("shopping-add-btn");
    const shopInput = document.getElementById("shopping-input");
    if(shopAddBtn && shopInput){
      const submitShop = function(){
        const v = shopInput.value.trim();
        if(!v) return;
        shopInput.value = "";
        addShoppingItem(v.charAt(0).toUpperCase() + v.slice(1));
      };
      shopAddBtn.addEventListener("click", submitShop);
      shopInput.addEventListener("keydown", function(e){ if(e.key === "Enter") submitShop(); });
    }
    const carOpenBtn = document.getElementById("car-mode-btn");
    if(carOpenBtn) carOpenBtn.addEventListener("click", openCarMode);
    const carCloseBtn = document.getElementById("car-close-btn");
    if(carCloseBtn) carCloseBtn.addEventListener("click", closeCarMode);
    const carTalkBtn = document.getElementById("car-talk-btn");
    if(carTalkBtn) carTalkBtn.addEventListener("click", armCommand);
    const carStopBtn = document.getElementById("car-stop-btn");
    if(carStopBtn) carStopBtn.addEventListener("click", function(){
      const stop = document.getElementById("stop-btn");
      if(stop) stop.click();
    });
    // v3.3: copiar o link do Modo Carro (automação CarPlay no Atalhos).
    const carplayCopyBtn = document.getElementById("carplay-copy-btn");
    if(carplayCopyBtn) carplayCopyBtn.addEventListener("click", function(){
      const input = document.getElementById("carplay-link-input");
      const status = document.getElementById("carplay-copy-status");
      const link = input ? input.value : "";
      const done = function(ok){
        if(status) status.textContent = ok ? "Link copiado." : "Toque no link, segure e copie.";
      };
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(link).then(function(){ done(true); }).catch(function(){
          if(input){ input.focus(); input.select(); }
          done(false);
        });
      } else if(input){
        input.focus(); input.select();
        let ok = false;
        try{ ok = document.execCommand("copy"); }catch(e){}
        done(ok);
      }
    });
    const historyToggle = document.getElementById("history-toggle");
    if(historyToggle){
      historyToggle.addEventListener("click", function(){
        historyOpen = !historyOpen;
        const body = document.getElementById("history-body");
        if(body) body.style.display = historyOpen ? "block" : "none";
        historyToggle.setAttribute("aria-expanded", historyOpen ? "true" : "false");
        historyToggle.classList.toggle("open", historyOpen);
        if(historyOpen) renderHistory();
      });
    }
    const historySearch = document.getElementById("history-search");
    if(historySearch) historySearch.addEventListener("input", renderHistory);
    const historyClear = document.getElementById("history-clear-btn");
    if(historyClear){
      historyClear.addEventListener("click", function(){
        if(!historyClearArmed){
          historyClearArmed = true;
          historyClear.textContent = "Toque de novo para apagar";
          setTimeout(function(){
            historyClearArmed = false;
            historyClear.textContent = "Limpar histórico";
          }, 4000);
          return;
        }
        historyClearArmed = false;
        historyClear.textContent = "Limpar histórico";
        historyState = [];
        try{ localStorage.removeItem(HISTORY_LS_KEY); }catch(e){}
        renderHistory();
      });
    }
  }


  /* ===================== BOOT / ATIVAÇÃO ===================== */
  let appInitialized = false; // true depois que o app abre (ativação ou desbloqueio)
  window.addEventListener("load", function(){
    setTimeout(function(){
      const boot = document.getElementById("boot-screen");
      boot.classList.add("fade-out");
      setTimeout(function(){
        boot.style.display = "none";
        // Com a tela de desbloqueio ativada (e ainda não desbloqueada nesta
        // aba), ela aparece antes da ativação; desligada, o fluxo é o de sempre.
        migrateLockStyleToFace(); // v1.8: Clássico -> Corredor, uma vez só
        if(shouldShowLock()){ showLockScreen(); }
        else { document.getElementById("activation-screen").style.display = "flex"; }
      }, 700);
    }, 2200);
  });

  document.getElementById("activate-btn").addEventListener("click", function(){
    document.getElementById("activation-screen").style.display = "none";
    document.getElementById("app").style.display = "block";
    appInitialized = true;
    initApp();
    getAudioContext(); // libera o áudio do navegador já no toque de ativação
    maybeEnterCarModeFromUrl(); // link do CarPlay: entra no Modo Carro já ativado
    speakOnOpen(); // ela no comando desde a abertura: cumprimenta e resume sozinha
  });

  /* ===================== INICIALIZAÇÃO DO APP ===================== */
  function initApp(){
    // chave de API
    const savedKey = localStorage.getItem("gemini_key") || "";
    document.getElementById("api-key-input").value = savedKey;
    updateKeyStatus();

    document.getElementById("save-key-btn").addEventListener("click", function(){
      const v = document.getElementById("api-key-input").value.trim();
      if(v){ localStorage.setItem("gemini_key", v); } else { localStorage.removeItem("gemini_key"); }
      updateKeyStatus();
    });

    // Conta Google (Client ID do OAuth, só no aparelho — igual à chave do Gemini)
    const gcInput = document.getElementById("google-client-id-input");
    if(gcInput){
      gcInput.value = getGoogleClientId();
      gcInput.addEventListener("change", function(){
        const v = this.value.trim();
        try{ if(v){ localStorage.setItem(GOOGLE_CLIENT_KEY, v); } else { localStorage.removeItem(GOOGLE_CLIENT_KEY); } }catch(e){}
        googleAccessToken = null; googleTokenExpiry = 0; liveGoogle = ""; googleData = null;
        updateGoogleStatus();
      });
    }
    const gcBtn = document.getElementById("google-connect-btn");
    if(gcBtn) gcBtn.addEventListener("click", connectGoogle);
    const gdBtn = document.getElementById("google-disconnect-btn");
    if(gdBtn) gdBtn.addEventListener("click", disconnectGoogle);
    updateGoogleStatus();

    document.getElementById("orb-btn").addEventListener("click", armCommand);
    document.getElementById("mic-btn").addEventListener("click", armCommand);
    document.getElementById("briefing-btn").addEventListener("click", function(){ processCommand(briefingGreeting(new Date())); });
    updateBriefingButton();
    const briefingCloseBtn = document.getElementById("briefing-close-btn");
    if(briefingCloseBtn) briefingCloseBtn.addEventListener("click", closeBriefingPanel);
    document.getElementById("stop-btn").addEventListener("click", function(){
      pendingOpenSpeech = null; // interromper também cancela a fala de abertura esperando toque
      followUpUntil = 0; // e encerra a conversa contínua
      if(followUpTimer){ clearTimeout(followUpTimer); followUpTimer = null; }
      cancelBriefing(); // para o avanço das partes/cartões do briefing na hora
      try{ speechSynthesis.cancel(); }catch(e){}
      stopCloudAudio();
      stopGeminiAudio();
      clearAnnounceQueue(); // parar também cancela os avisos esperando a vez
      setState("idle");
      setBusy(false);
    });

    document.getElementById("text-send-btn").addEventListener("click", sendTextInput);
    document.getElementById("text-input").addEventListener("keydown", function(e){
      if(e.key === "Enter"){ sendTextInput(); }
    });

    document.getElementById("add-note-btn").addEventListener("click", function(){ openModal(null); });
    document.getElementById("reload-graph-btn").addEventListener("click", renderGraph);
    document.getElementById("note-cancel-btn").addEventListener("click", closeModal);
    document.getElementById("note-save-btn").addEventListener("click", saveModalNote);
    document.getElementById("note-delete-btn").addEventListener("click", deleteModalNote);

    document.getElementById("admin-btn").addEventListener("click", function(){
      if(isAdmin){ isAdmin = false; applyAdminMode(); }
      else { openAdminModal(); }
    });
    document.getElementById("admin-ok-btn").addEventListener("click", confirmAdminPin);
    document.getElementById("admin-cancel-btn").addEventListener("click", closeAdminModal);
    document.getElementById("admin-pin-input").addEventListener("keydown", function(e){
      if(e.key === "Enter"){ confirmAdminPin(); }
    });
    document.getElementById("settings-btn").addEventListener("click", openSettingsModal);
    document.getElementById("settings-close-btn").addEventListener("click", closeSettingsModal);
    document.getElementById("settings-test-voice-btn").addEventListener("click", previewVoice);
    document.getElementById("settings-name-input").addEventListener("change", function(){
      const v = this.value.trim();
      if(!v) return;
      CONFIG.name = v;
      try{ localStorage.setItem(NAME_KEY, v); }catch(e){}
      applyIdentity();
      cloudSaveSettings();
    });
    document.getElementById("settings-wakeword-input").addEventListener("change", function(){
      const v = this.value.trim().toLowerCase();
      if(!v) return;
      CONFIG.wakeWord = v;
      try{ localStorage.setItem(WAKE_KEY, v); }catch(e){}
      applyIdentity();
      if(!busy) setState("idle");
      cloudSaveSettings();
    });
    document.getElementById("settings-voice-select").addEventListener("change", function(){
      try{ localStorage.setItem(VOICE_KEY, this.value); }catch(e){}
      initVoices();
      cloudSaveSettings();
    });
    document.getElementById("settings-tts-engine-select").addEventListener("change", function(){
      try{ localStorage.setItem(TTS_ENGINE_KEY, this.value); }catch(e){}
      updateTtsEngineUI();
      cloudSaveSettings();
    });
    document.getElementById("settings-google-voice-select").addEventListener("change", function(){
      try{ localStorage.setItem(GOOGLE_VOICE_KEY, this.value); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("settings-gemini-voice-select").addEventListener("change", function(){
      try{ localStorage.setItem(GEMINI_VOICE_KEY, this.value); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("settings-save-tts-key-btn").addEventListener("click", function(){
      const v = document.getElementById("google-tts-key-input").value.trim();
      if(v){ localStorage.setItem(GOOGLE_TTS_KEY, v); } else { localStorage.removeItem(GOOGLE_TTS_KEY); }
      updateTtsKeyStatus();
    });
    document.querySelectorAll(".voice-filter").forEach(function(b){
      b.addEventListener("click", function(){
        voiceFilter = b.getAttribute("data-filter");
        document.querySelectorAll(".voice-filter").forEach(function(x){ x.classList.toggle("active", x === b); });
        refreshVoiceList();
      });
    });
    document.getElementById("settings-rate-input").addEventListener("input", function(){
      const r = parseFloat(this.value);
      try{ localStorage.setItem(RATE_KEY, String(r)); }catch(e){}
      const rv = document.getElementById("settings-rate-val");
      if(rv) rv.textContent = r.toFixed(2) + "x";
      cloudSaveSettings();
    });
    document.getElementById("settings-address-input").addEventListener("change", function(){
      const v = this.value.trim();
      if(!v) return;
      CONFIG.address = v;
      try{ localStorage.setItem("jarvis_address", v); }catch(e){}
      cloudSaveSettings();
    });
    document.querySelectorAll(".theme-dot").forEach(function(b){
      b.addEventListener("click", function(){
        const t = THEMES[b.getAttribute("data-theme")];
        if(t){ applyTheme({ name: b.getAttribute("data-theme"), accent: t.accent, accent2: t.accent2 }); cloudSaveSettings(); }
      });
    });
    document.getElementById("theme-accent-input").addEventListener("input", function(){
      const cur = getSavedTheme();
      applyTheme({ name: "custom", accent: this.value, accent2: cur.accent2 });
      cloudSaveSettings();
    });
    document.getElementById("theme-accent2-input").addEventListener("input", function(){
      const cur = getSavedTheme();
      applyTheme({ name: "custom", accent: cur.accent, accent2: this.value });
      cloudSaveSettings();
    });
    // Tela de desbloqueio: ativada/animação sincronizam com a nuvem;
    // o PIN fica só neste aparelho (hash no localStorage).
    document.getElementById("lock-enabled-input").addEventListener("change", function(){
      try{ localStorage.setItem(LOCK_ENABLED_KEY, this.checked ? "1" : "0"); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("lock-style-select").addEventListener("change", function(){
      if(LOCK_STYLES.indexOf(this.value) === -1) return;
      try{
        localStorage.setItem(LOCK_STYLE_KEY, this.value);
        localStorage.setItem(LOCK_FACE_MIGRATION_KEY, "1"); // escolha manual: migração nunca força
      }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("lock-pin-set-btn").addEventListener("click", function(){
      const input = document.getElementById("lock-pin-input");
      const pin = input.value.trim();
      const status = document.getElementById("lock-pin-status");
      if(!/^\d{4,6}$/.test(pin)){
        if(status){ status.textContent = "PIN PRECISA TER DE 4 A 6 DÍGITOS"; status.className = "key-status no"; }
        return;
      }
      hashLockPin(pin).then(function(hash){
        try{
          localStorage.setItem(LOCK_PIN_HASH_KEY, hash);
          localStorage.setItem(LOCK_PIN_LEN_KEY, String(pin.length));
        }catch(e){}
        input.value = "";
        updateLockPinStatus();
      }).catch(function(){});
    });
    document.getElementById("lock-pin-remove-btn").addEventListener("click", function(){
      try{
        localStorage.removeItem(LOCK_PIN_HASH_KEY);
        localStorage.removeItem(LOCK_PIN_LEN_KEY);
      }catch(e){}
      document.getElementById("lock-pin-input").value = "";
      updateLockPinStatus();
    });
    document.getElementById("lock-test-btn").addEventListener("click", function(){
      closeSettingsModal();
      lockNow();
    });
    // Autonomia: preferências sincronizam com a nuvem como as outras
    // configurações não-secretas.
    document.getElementById("auto-enabled-input").addEventListener("change", function(){
      try{ localStorage.setItem(AUTO_ENABLED_KEY, this.checked ? "1" : "0"); }catch(e){}
      cloudSaveSettings();
      autonomyTick();
    });
    document.getElementById("auto-briefing-time-input").addEventListener("change", function(){
      if(!/^\d{2}:\d{2}$/.test(this.value)) return;
      try{ localStorage.setItem(AUTO_BRIEFING_TIME_KEY, this.value); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("auto-speak-open-input").addEventListener("change", function(){
      try{ localStorage.setItem(AUTO_SPEAK_OPEN_KEY, this.checked ? "1" : "0"); }catch(e){}
      if(!this.checked) pendingOpenSpeech = null;
      cloudSaveSettings();
    });
    document.getElementById("auto-mail-input").addEventListener("change", function(){
      try{ localStorage.setItem(AUTO_MAIL_KEY, this.checked ? "1" : "0"); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("auto-meeting-input").addEventListener("change", function(){
      try{ localStorage.setItem(AUTO_MEETING_KEY, this.checked ? "1" : "0"); }catch(e){}
      cloudSaveSettings();
    });
    document.getElementById("live-listen-input").addEventListener("change", function(){
      if(this.checked) enableLiveListen(true); // gesto dele: pode pedir o microfone
      else disableLiveListen();
    });
    document.getElementById("auto-news-input").addEventListener("change", function(){
      try{ localStorage.setItem(AUTO_NEWS_KEY, this.checked ? "1" : "0"); }catch(e){}
      cloudSaveSettings();
    });
    // Cérebro ativo: ligado/desligado e intervalo sincronizam como as
    // outras configurações. Ligar na mão antecipa o próximo pensamento.
    document.getElementById("brain-enabled-input").addEventListener("change", function(){
      try{ localStorage.setItem(BRAIN_ENABLED_KEY, this.checked ? "1" : "0"); }catch(e){}
      if(this.checked) brainDueAt = Date.now() + 60000;
      cloudSaveSettings();
      renderBrainStatus();
    });
    document.getElementById("self-improve-input").addEventListener("change", function(){
      setSelfImprove(this.checked);
      if(this.checked) runSelfImproveCycle(true);
    });
    document.getElementById("self-improve-btn").addEventListener("click", function(){
      setSelfImprove(true);
      const applied = runSelfImproveCycle(true);
      speak(capAddress() + ", " + (applied.length
        ? "apliquei agora: " + applied.join(". ") + "."
        : "revisei uso, erros e fila: nada novo para ajustar agora. Continuo aprendendo sozinha."));
    });
    document.getElementById("brain-interval-select").addEventListener("change", function(){
      const v = parseInt(this.value, 10);
      if(v !== 15 && v !== 30 && v !== 60) return;
      try{ localStorage.setItem(BRAIN_INTERVAL_KEY, String(v)); }catch(e){}
      cloudSaveSettings();
      renderBrainStatus();
    });
    // Trânsito: endereços de casa/trabalho sincronizam como as outras
    // configurações; ao mudar, o trajeto é recalculado.
    ["home-address-input", "work-address-input"].forEach(function(id){
      const input = document.getElementById(id);
      if(!input) return;
      input.addEventListener("change", function(){
        const v = this.value.trim();
        const key = id === "home-address-input" ? HOME_ADDRESS_KEY : WORK_ADDRESS_KEY;
        try{
          if(v) localStorage.setItem(key, v);
          else localStorage.removeItem(key);
        }catch(e){}
        routeState = null; routeError = "";
        try{ localStorage.removeItem(ROUTE_CACHE_KEY); }catch(e){}
        renderRoute();
        if(routeConfigured()) ensureRoute(true);
        cloudSaveSettings();
      });
    });
    applyAdminMode();
    initCloudUI(); // login Google da nuvem, chip e backup (v3.9)

    initVoices();
    initRecognition();
    initLiveMode(); // escuta contínua (se já permitida), cartões vivos, lembretes
    initV32(); // rotinas, modo carro, timers, lista e histórico (v3.2)
    renderGraph();
    initAgentsUI();
    renderThoughts();
    cloudLoadBrain();
    initTrafficUI();
    initCamerasUI();
    cloudLoadNotes();
    cloudLoadSettings();
    refreshWeather();
    setInterval(function(){ if(!document.hidden && !lockVisible) refreshWeather(); }, 600000);
    refreshNews(false); // depois, a vigia da autonomia atualiza a cada ~10 min
    initSuggestions();
    initVision(); // visão por câmera e imagem
    startAutonomy();
  }

  function updateKeyStatus(){
    const el = document.getElementById("key-status");
    if(localStorage.getItem("gemini_key")){
      el.textContent = "CHAVE OK"; el.className = "key-status ok";
    } else {
      el.textContent = "SEM CHAVE"; el.className = "key-status no";
    }
  }

  function armCommand(){
    micDenied = false;
    setMicGranted(true); // toque dele: o navegador pode pedir o microfone agora
    awaitingCommand = true;
    ensureListening();
    setState("listening");
    document.getElementById("mic-btn").classList.add("armed");
    document.getElementById("status-line").textContent = "OUÇA — PODE FALAR";
  }

  function sendTextInput(){
    const input = document.getElementById("text-input");
    const val = input.value.trim();
    if(!val) return;
    input.value = "";
    processCommand(val);
  }

  /* ===================== ESTADOS VISUAIS ===================== */
  function setState(s){
    const orb = document.getElementById("orb");
    orb.className = "orb " + s + ((typeof focusUntil !== "undefined" && focusUntil > Date.now()) ? " focus" : "");
    const status = document.getElementById("status-line");
    if(s === "idle") status.textContent = 'AGUARDANDO "' + CONFIG.wakeWord.toUpperCase() + '"';
    else if(s === "listening") status.textContent = "OUVINDO...";
    else if(s === "thinking") status.textContent = "PROCESSANDO...";
    else if(s === "speaking") status.textContent = "RESPONDENDO...";
    if(s !== "listening"){
      document.getElementById("mic-btn").classList.remove("armed");
    }
  }

  function setBusy(b){
    busy = b;
    if(b){
      try{ if(recognition) recognition.stop(); }catch(e){}
    } else {
      setState("idle");
      ensureListening();
      maybeOpenFollowUp(); // conversa contínua: escuta a próxima pergunta
      setTimeout(processAnnounceQueue, 900); // aviso esperando sai no intervalo
    }
  }

  /* ===================== RECONHECIMENTO DE VOZ ===================== */
  function initRecognition(){
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!SR){
      document.getElementById("status-line").textContent = "RECONHECIMENTO DE VOZ INDISPONÍVEL NESTE NAVEGADOR";
      return;
    }
    recognition = new SR();
    recognition.lang = "pt-BR";
    recognition.continuous = true;
    recognition.interimResults = true; // pulso do orbe enquanto ele fala

    recognition.onstart = function(){
      recognitionRunning = true;
      recognitionRestartDelay = 700;
      setMicGranted(true);
      micDenied = false;
      updateListenIndicator();
    };
    recognition.onspeechstart = function(){
      const orb = document.getElementById("orb");
      if(orb) orb.classList.add("voice-active");
    };
    recognition.onspeechend = function(){
      const orb = document.getElementById("orb");
      if(orb) orb.classList.remove("voice-active");
    };
    recognition.onresult = function(e){
      const last = e.results[e.results.length - 1];
      const orb = document.getElementById("orb");
      if(!last.isFinal){
        // Só o pulso visual do orbe; comando só com resultado final.
        if(orb){
          orb.classList.add("voice-active");
          orb.style.setProperty("--orb-level", String(Math.min(1, last[0].transcript.length / 40)));
        }
        return;
      }
      if(orb){ orb.classList.remove("voice-active"); orb.style.removeProperty("--orb-level"); }
      const transcript = last[0].transcript.trim();
      if(!transcript) return;
      handleTranscript(transcript);
    };

    recognition.onerror = function(e){
      if(e.error === "not-allowed" || e.error === "permission-denied" || e.error === "service-not-allowed"){
        micDenied = true;
        setMicGranted(false);
        document.getElementById("status-line").textContent = "MICROFONE BLOQUEADO — LIBERE A PERMISSÃO NO NAVEGADOR";
        updateListenIndicator();
      }
      // "no-speech"/"aborted" são normais em escuta em ciclos (Safari
      // encerra sozinho); o onend agenda a retomada com calma.
    };

    recognition.onend = function(){
      recognitionRunning = false;
      const orb = document.getElementById("orb");
      if(orb) orb.classList.remove("voice-active");
      updateListenIndicator();
      scheduleRecognitionRestart();
    };
  }

  function startRecognition(){
    ensureListening();
  }

  function handleTranscript(transcript){
    lastVoiceAt = Date.now();
    if(awaitingCommand){
      awaitingCommand = false;
      followUpUntil = 0;
      processCommand(transcript);
      return;
    }
    // Conversa contínua: dentro da janela após a resposta, ele emenda a
    // próxima pergunta sem repetir a palavra de ativação.
    if(followUpUntil > Date.now() && !busy){
      followUpUntil = 0;
      if(followUpTimer){ clearTimeout(followUpTimer); followUpTimer = null; }
      const normF = normalize(transcript);
      const wakeF = normalize(CONFIG.wakeWord);
      const idxF = normF.indexOf(wakeF);
      processCommand(idxF === 0 ? transcript.slice(CONFIG.wakeWord.length).trim() || transcript : transcript);
      return;
    }
    const norm = normalize(transcript);
    const wake = normalize(CONFIG.wakeWord);
    const idx = norm.indexOf(wake);
    if(idx === -1) return; // sem wake word, ignora

    const rest = transcript.slice(idx + CONFIG.wakeWord.length).trim();
    if(rest.length > 2){
      processCommand(rest);
    } else {
      awaitingCommand = true;
      setState("listening");
      document.getElementById("status-line").textContent = "OUÇA — PODE FALAR";
    }
  }

  /* ===================== TEXTO PARA VOZ ===================== */
  function initVoices(){
    function pick(){
      const voices = speechSynthesis.getVoices() || [];
      let pt = voices.filter(function(v){ return /pt[-_]BR|pt[-_]PT/i.test(v.lang); });
      if(!pt.length) pt = voices.filter(function(v){ return /^pt/i.test(v.lang); });
      if(!pt.length) pt = voices;
      let savedUri = null;
      try{ savedUri = localStorage.getItem(VOICE_KEY); }catch(e){}
      let v = savedUri ? pt.find(function(x){ return x.voiceURI === savedUri; }) : null;
      if(!v){
        const genderRe = CONFIG.voiceGender === "feminina"
          ? /female|mulher|luciana|joana|fernanda|maria/i
          : /male|homem|daniel|ricardo|felipe|bruno/i;
        v = pt.find(function(x){ return genderRe.test(x.name); });
      }
      if(!v) v = pt[0] || null;
      selectedVoice = v;
    }
    if("speechSynthesis" in window){
      pick();
      speechSynthesis.onvoiceschanged = function(){ pick(); refreshVoiceList(); };
    }
  }

  // Voz do Google na nuvem (Cloud Text-to-Speech): vozes mais naturais
  // (Neural2, Wavenet, Chirp 3 HD). Precisa da chave da API do Google Cloud
  // e de faturamento ativo no projeto (a cota gratuita cobre o uso normal).
  // A chave fica só no celular — nunca vai para a nuvem. Se a nuvem falhar,
  // a voz do celular assume na hora.
  let cloudAudio = null;
  function stopCloudAudio(){
    if(cloudAudio){ try{ cloudAudio.pause(); }catch(e){} cloudAudio = null; }
  }
  function getTtsEngine(){
    try{ return localStorage.getItem(TTS_ENGINE_KEY) || "gemini"; }catch(e){ return "gemini"; }
  }
  function getGoogleVoice(){
    try{ return localStorage.getItem(GOOGLE_VOICE_KEY) || "pt-BR-Neural2-A"; }catch(e){ return "pt-BR-Neural2-A"; }
  }
  // Fim de uma fala: com onDone (briefing em partes), quem chamou decide o
  // próximo passo e mantém o busy; sem onDone, comportamento de sempre.
  function finishSpeech(onDone){
    if(typeof onDone === "function"){ onDone(); }
    else setBusy(false);
  }
  function cloudSpeak(text, onDone){
    let key = "";
    try{ key = localStorage.getItem(GOOGLE_TTS_KEY) || ""; }catch(e){}
    if(!key){ systemSpeak(text, onDone); return; }
    setBusy(true);
    setState("speaking");
    const controller = new AbortController();
    const timeoutId = setTimeout(function(){ controller.abort(); }, 20000);
    const isChirp = getGoogleVoice().indexOf("Chirp3-HD") !== -1; // Chirp não aceita speakingRate
    const audioConfig = { audioEncoding: "MP3" };
    if(!isChirp) audioConfig.speakingRate = getSavedRate();
    fetch("https://texttospeech.googleapis.com/v1/text:synthesize?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        input: { text: text },
        voice: { languageCode: "pt-BR", name: getGoogleVoice() },
        audioConfig: audioConfig
      }),
      signal: controller.signal
    })
    .then(function(r){
      if(!r.ok){ throw new Error("tts_http_" + r.status); }
      return r.json();
    })
    .then(function(data){
      clearTimeout(timeoutId);
      const b64 = data && data.audioContent;
      if(!b64){ systemSpeak(text, onDone); return; }
      const audio = new Audio("data:audio/mp3;base64," + b64);
      cloudAudio = audio;
      let done = false;
      const finish = function(){ if(done) return; done = true; cloudAudio = null; finishSpeech(onDone); };
      audio.onended = finish;
      audio.onerror = function(){ if(done) return; done = true; cloudAudio = null; systemSpeak(text, onDone); };
      audio.play().catch(function(){ if(done) return; done = true; cloudAudio = null; systemSpeak(text, onDone); });
    })
    .catch(function(){ clearTimeout(timeoutId); systemSpeak(text, onDone); });
  }

  function speak(text, onDone){
    document.getElementById("resp-line").textContent = text;
    recordHistory("assistant", text);
    stopCloudAudio();
    if(getTtsEngine() === "gemini"){ geminiSpeak(text, onDone); return; }
    if(getTtsEngine() === "google"){ cloudSpeak(text, onDone); return; }
    systemSpeak(text, onDone);
  }

  // Fala isolada (botão de teste): não mexe no estado do app e contorna o
  // bug do iOS em que cancel() seguido de speak() no mesmo instante
  // cancela a fala antes dela começar.
  function speakNow(text, voice){
    if(!("speechSynthesis" in window)) return;
    const doSpeak = function(){
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pt-BR";
      u.rate = getSavedRate();
      if(voice) u.voice = voice;
      speechSynthesis.speak(u);
    };
    if(speechSynthesis.speaking || speechSynthesis.pending){
      try{ speechSynthesis.cancel(); }catch(e){}
      setTimeout(doSpeak, 150);
    } else {
      doSpeak();
    }
  }

  function systemSpeak(text, onDone){
    if(!("speechSynthesis" in window)){
      finishSpeech(onDone);
      return;
    }
    const doSpeak = function(){
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pt-BR";
      u.rate = getSavedRate(); // ritmo salvo nas configurações
      if(selectedVoice) u.voice = selectedVoice;
      let done = false;
      const finish = function(){ if(done) return; done = true; finishSpeech(onDone); };
      u.onend = finish;
      u.onerror = finish;
      setState("speaking");
      speechSynthesis.speak(u);
    };
    if(speechSynthesis.speaking || speechSynthesis.pending){
      try{ speechSynthesis.cancel(); }catch(e){}
      setTimeout(doSpeak, 150);
    } else {
      doSpeak();
    }
  }

  /* ===================== ADMIN (perfil administrador + PIN) ===================== */
  // O modo admin destrava as configurações (chave da API, editar/apagar notas).
  // Fora dele, o Jarvis funciona normal, mas a chave da API e as configurações
  // ficam escondidas. O PIN fica salvo no navegador (trava simples, não é
  // segurança de banco). O modo admin vale só até fechar a aba.
  let isAdmin = false;
  const ADMIN_PIN_KEY = "jarvis_admin_pin";

  function applyAdminMode(){
    const keyRow = document.getElementById("key-row");
    if(keyRow) keyRow.style.display = isAdmin ? "" : "none";
    const addBtn = document.getElementById("add-note-btn");
    if(addBtn) addBtn.style.display = isAdmin ? "" : "none";
    const reloadBtn = document.getElementById("reload-graph-btn");
    if(reloadBtn) reloadBtn.style.display = isAdmin ? "" : "none";
    const adminBtn = document.getElementById("admin-btn");
    if(adminBtn) adminBtn.textContent = isAdmin ? "🔓" : "🔒";
    const setBtn = document.getElementById("settings-btn");
    if(setBtn) setBtn.style.display = isAdmin ? "" : "none";
  }

  function openAdminModal(){
    const hasPin = !!localStorage.getItem(ADMIN_PIN_KEY);
    document.getElementById("admin-modal-title").textContent = hasPin ? "Área do administrador" : "Criar PIN do administrador";
    document.getElementById("admin-modal-label").textContent = hasPin ? "Digite o PIN de 4 dígitos" : "Crie um PIN de 4 dígitos (só você vai saber)";
    document.getElementById("admin-msg").textContent = "";
    const input = document.getElementById("admin-pin-input");
    input.value = "";
    document.getElementById("admin-modal").style.display = "flex";
    setTimeout(function(){ input.focus(); }, 50);
  }
  function closeAdminModal(){
    document.getElementById("admin-modal").style.display = "none";
  }
  // O PIN de admin é guardado como hash SHA-256 com sal ("h1:" + hex), não em
  // texto puro. PINs antigos (4 dígitos puros) continuam valendo e são
  // convertidos para hash no primeiro acesso correto. Sem crypto.subtle
  // (contexto inseguro), cai no formato antigo para ninguém ficar trancado.
  const ADMIN_HASH_PREFIX = "h1:";
  const adminFails = { count: 0, until: 0 };
  function hashAdminPin(pin){
    try{
      if(window.crypto && crypto.subtle && window.TextEncoder){
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode("jarvis-admin:" + pin)).then(function(buf){
          return ADMIN_HASH_PREFIX + Array.from(new Uint8Array(buf)).map(function(b){
            return ("0" + b.toString(16)).slice(-2);
          }).join("");
        });
      }
    }catch(e){}
    return Promise.resolve(pin);
  }
  function enterAdmin(){
    adminFails.count = 0;
    isAdmin = true;
    applyAdminMode();
    closeAdminModal();
  }
  function confirmAdminPin(){
    const input = document.getElementById("admin-pin-input");
    const pin = input.value.trim();
    const msg = document.getElementById("admin-msg");
    if(!/^\d{4}$/.test(pin)){ msg.textContent = "O PIN precisa ter 4 dígitos."; return; }
    const wait = Math.ceil((adminFails.until - Date.now()) / 1000);
    if(wait > 0){ msg.textContent = "Muitas tentativas. Aguarde " + wait + "s."; input.value = ""; return; }
    const saved = localStorage.getItem(ADMIN_PIN_KEY);
    hashAdminPin(pin).then(function(hash){
      if(!saved){
        try{ localStorage.setItem(ADMIN_PIN_KEY, hash); }catch(e){}
        enterAdmin();
        return;
      }
      const ok = saved.indexOf(ADMIN_HASH_PREFIX) === 0 ? hash === saved : pin === saved;
      if(ok){
        // migra PIN antigo (texto puro) para hash
        if(saved.indexOf(ADMIN_HASH_PREFIX) !== 0 && hash !== pin){
          try{ localStorage.setItem(ADMIN_PIN_KEY, hash); }catch(e){}
        }
        enterAdmin();
      } else {
        adminFails.count++;
        if(adminFails.count >= 5){
          adminFails.count = 0;
          adminFails.until = Date.now() + 30000;
          msg.textContent = "Muitas tentativas. Aguarde 30s.";
        } else {
          msg.textContent = "PIN incorreto, tente de novo.";
        }
        input.value = "";
        input.focus();
      }
    });
  }

  /* ===================== TELA DE DESBLOQUEIO (HUD) ===================== */
  // Trava visual estilo HUD ao abrir o Jarvis, inspirada nas telas de
  // desbloqueio dos assistentes de ficção: 4 animações (Clássico, Iris,
  // Dossiê e Corredor com câmera), código PIN opcional e detecção de rosto.
  // É uma trava de tela — a página continua pública, então não substitui a
  // senha do aparelho. O PIN é guardado só como hash (SHA-256) neste
  // aparelho e NUNCA vai para a nuvem, igual às chaves de API. Sem PIN
  // definido, basta tocar em Desbloquear — ninguém fica preso do lado de fora.
  const LOCK_ENABLED_KEY = "jarvis_lock_enabled";
  const LOCK_STYLE_KEY = "jarvis_lock_style";
  const LOCK_PIN_HASH_KEY = "jarvis_lock_pin_hash";
  const LOCK_PIN_LEN_KEY = "jarvis_lock_pin_len";
  const LOCK_STYLES = ["classico", "iris", "dossie", "corredor"];
  const LOCK_FACE_MIGRATION_KEY = "jarvis_lock_face_migration"; // migração única p/ o Corredor (v1.8)
  const LOCK_SCAN_MS = 10000; // v1.9: escaneamento do rosto dura ~10s antes de conceder
  const LOCK_NO_FACE_FALLBACK_MS = 20000; // sem rosto por ~20s, o botão DESBLOQUEAR reaparece
  let lockVisible = false;
  let lockGranting = false;
  let lockEnteredPin = "";
  let lockFailures = 0;
  let lockStatusTimer = null;
  let lockTypeTimer = null;
  let lockStream = null;
  let lockDetectTimer = null;
  let lockScanMs = 0; // tempo acumulado de rosto presente nesta sessão da trava
  let lockLastDetectAt = 0;
  let lockNoFaceSince = 0;
  let lockCameraFailed = false;
  let lockWatchTimer = null;
  let lockCameraBusy = false;
  let lockDetectorPromise = null;

  function getLockEnabled(){
    try{ return localStorage.getItem(LOCK_ENABLED_KEY) !== "0"; }catch(e){ return true; }
  }
  function getLockStyle(){
    try{
      const s = localStorage.getItem(LOCK_STYLE_KEY);
      if(LOCK_STYLES.indexOf(s) !== -1) return s;
    }catch(e){}
    return "corredor"; // padrão dele desde a v1.8: desbloquear pelo rosto
  }
  // Migração única (v1.8): ele pediu "Coloca meu rosto", então quem ainda
  // estava no Clássico (padrão antigo) passa para o Corredor uma vez só.
  // Quem já tinha escolhido outro estilo não é mexido, e qualquer troca
  // manual posterior nas configurações vale para sempre — a migração
  // nunca força de novo. A marca sincroniza na nuvem com as settings.
  function migrateLockStyleToFace(){
    try{
      if(localStorage.getItem(LOCK_FACE_MIGRATION_KEY) === "1") return false;
      const saved = localStorage.getItem(LOCK_STYLE_KEY);
      let changed = false;
      if(!saved || saved === "classico"){
        localStorage.setItem(LOCK_STYLE_KEY, "corredor");
        changed = saved === "classico";
      }
      localStorage.setItem(LOCK_FACE_MIGRATION_KEY, "1");
      return changed;
    }catch(e){ return false; }
  }
  function getLockPinHash(){
    try{ return localStorage.getItem(LOCK_PIN_HASH_KEY) || ""; }catch(e){ return ""; }
  }
  function getLockPinLen(){
    try{
      const n = parseInt(localStorage.getItem(LOCK_PIN_LEN_KEY), 10);
      if(n >= 4 && n <= 6) return n;
    }catch(e){}
    return 0;
  }
  function shouldShowLock(){
    if(!getLockEnabled()) return false;
    return true;
  }
  // SHA-256 quando o navegador oferece (contexto seguro); reserva simples
  // para a trava nunca quebrar fora dele.
  function hashLockPin(pin){
    try{
      if(window.crypto && crypto.subtle && window.TextEncoder){
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode("jarvis-lock:" + pin)).then(function(buf){
          return Array.from(new Uint8Array(buf)).map(function(b){
            return ("0" + b.toString(16)).slice(-2);
          }).join("");
        });
      }
    }catch(e){}
    let h1 = 5381, h2 = 52711;
    const s = "jarvis-lock:" + pin;
    for(let i = 0; i < s.length; i++){
      h1 = ((h1 * 33) ^ s.charCodeAt(i)) >>> 0;
      h2 = ((h2 * 31) ^ s.charCodeAt(i)) >>> 0;
    }
    return Promise.resolve("reserva-" + h1.toString(16) + "-" + h2.toString(16));
  }
  function updateLockPinStatus(){
    const el = document.getElementById("lock-pin-status");
    if(!el) return;
    if(getLockPinHash()){ el.textContent = "PIN DEFINIDO NESTE APARELHO"; el.className = "key-status ok"; }
    else { el.textContent = "SEM PIN"; el.className = "key-status no"; }
  }

  function lockSetStatus(text, cls){
    const el = document.getElementById("lock-status");
    if(!el) return;
    el.textContent = text;
    el.className = cls || "";
  }
  function lockSetMsg(text){
    const el = document.getElementById("lock-msg");
    if(el) el.textContent = text || "";
  }
  // v1.9: durante o escaneamento facial (Corredor) o botão DESBLOQUEAR
  // fica fora da tela — é só o rosto e os efeitos. Ele só reaparece como
  // fallback: câmera negada/indisponível, detector falhou ou ~20s sem
  // rosto. Com PIN definido o botão nunca aparece (o teclado é o caminho)
  // e nos outros estilos ele continua visível como sempre.
  function updateLockUnlockVisibility(){
    const btn = document.getElementById("lock-unlock-btn");
    if(!btn) return;
    let show = false;
    if(!getLockPinHash()){
      if(getLockStyle() !== "corredor") show = true;
      else if(lockCameraFailed) show = true;
      else if(lockNoFaceSince && Date.now() - lockNoFaceSince >= LOCK_NO_FACE_FALLBACK_MS) show = true;
    }
    btn.className = show ? "show" : "";
  }
  function lockScanProgress(){
    return Math.min(100, Math.round(lockScanMs / LOCK_SCAN_MS * 100));
  }
  // Fases do escaneamento de ~10s (efeito visual sobre presença de rosto,
  // sem métrica de identidade).
  function lockScanPhase(progress){
    if(progress < 25) return "ROSTO DETECTADO — ANALISANDO";
    if(progress < 55) return "ANALISANDO TRAÇOS FACIAIS";
    if(progress < 85) return "VERIFICANDO PADRÕES";
    return "CONFIRMANDO PRESENÇA";
  }
  // Vigia do fallback: garante que o botão reapareça após ~20s sem rosto
  // mesmo se a detecção ainda estiver carregando ou o vídeo não estiver
  // pronto (quando o intervalo de detecção ainda não roda).
  function startLockWatch(){
    stopLockWatch();
    lockWatchTimer = setInterval(function(){
      if(!lockVisible || lockGranting || getLockStyle() !== "corredor") return;
      updateLockUnlockVisibility();
      if(!lockCameraFailed && !lockFallbackBtnShown && lockNoFaceSince
          && Date.now() - lockNoFaceSince >= LOCK_NO_FACE_FALLBACK_MS
          && !(lockFaceData && Date.now() - lockFaceData.at < 1000)){
        lockFallbackBtnShown = true;
        if(lockScanMs <= 0){
          stopLockStatusCycle();
          lockSetStatus("PROCURANDO ROSTO...");
        }
        lockSetMsg(lockFallbackText("Não encontrei seu rosto. Aproxime-se da câmera, com boa luz, para desbloquear."));
        updateLockUnlockVisibility();
      }
    }, 500);
  }
  function stopLockWatch(){
    if(lockWatchTimer){ clearInterval(lockWatchTimer); lockWatchTimer = null; }
  }
  // Frases de varredura que giram enquanto aguarda a identificação.
  function startLockStatusCycle(phrases){
    stopLockStatusCycle();
    let i = 0;
    lockSetStatus(phrases[0]);
    lockStatusTimer = setInterval(function(){
      if(!lockVisible || lockGranting) return;
      i = (i + 1) % phrases.length;
      lockSetStatus(phrases[i]);
    }, 1700);
  }
  function stopLockStatusCycle(){
    if(lockStatusTimer){ clearInterval(lockStatusTimer); lockStatusTimer = null; }
  }

  function buildLockVisual(style){
    const visual = document.getElementById("lock-visual");
    if(!visual) return;
    if(lockTypeTimer){ clearInterval(lockTypeTimer); lockTypeTimer = null; }
    if(style === "iris"){
      visual.innerHTML =
        '<div class="lock-ticks"></div>'
        + '<div class="lock-ticks t2"></div>'
        + '<div class="lock-ring r2"></div>'
        + '<div class="lock-pupil"></div>'
        + '<div class="lock-scanline"></div>';
    } else if(style === "dossie"){
      visual.innerHTML =
        '<div class="lock-dossie">'
        + '<div class="lock-dossie-head"><div class="lock-dossie-avatar"></div><span>DOSSIÊ DE IDENTIFICAÇÃO</span></div>'
        + '<div id="lock-dossie-body"></div>'
        + '</div>';
      typeLockDossie();
    } else if(style === "corredor"){
      visual.innerHTML =
        '<div class="lock-ring r1"></div>'
        + '<div class="lock-ring r3"></div>'
        + '<div class="lock-core"></div>';
    } else { // classico
      visual.innerHTML =
        '<div class="lock-ring r1"></div>'
        + '<div class="lock-ring r2"></div>'
        + '<div class="lock-ring r3"></div>'
        + '<div class="lock-sweep"></div>'
        + '<div class="lock-core"></div>';
    }
  }
  // Dossiê: linhas de dados aparecendo como terminal, com cursor piscando.
  function typeLockDossie(){
    const body = document.getElementById("lock-dossie-body");
    if(!body) return;
    const now = new Date();
    const pad = function(n){ return ("0" + n).slice(-2); };
    const lines = [
      "SISTEMA: " + CONFIG.name.toUpperCase(),
      "USUÁRIO: WESLEY BARROS",
      "LOCAL: SÃO PAULO — SP",
      "DATA: " + pad(now.getDate()) + "/" + pad(now.getMonth() + 1) + "/" + now.getFullYear()
        + " · " + pad(now.getHours()) + ":" + pad(now.getMinutes()),
      "STATUS: VERIFICANDO IDENTIDADE...",
      getLockPinHash() ? "AGUARDANDO CÓDIGO DE ACESSO" : "AGUARDANDO CONFIRMAÇÃO"
    ];
    const full = lines.join("\n");
    let pos = 0;
    body.textContent = "";
    lockTypeTimer = setInterval(function(){
      if(!lockVisible){ clearInterval(lockTypeTimer); lockTypeTimer = null; return; }
      pos += 2;
      if(pos >= full.length){
        pos = full.length;
        clearInterval(lockTypeTimer);
        lockTypeTimer = null;
        body.textContent = full;
        const cursor = document.createElement("span");
        cursor.className = "lock-cursor";
        cursor.textContent = " ▊";
        body.appendChild(cursor);
        return;
      }
      body.textContent = full.slice(0, pos);
    }, 24);
  }

  function renderLockDots(){
    const dots = document.getElementById("lock-dots");
    if(!dots) return;
    const len = getLockPinLen();
    dots.innerHTML = "";
    for(let i = 0; i < len; i++){
      const d = document.createElement("span");
      d.className = "lock-dot" + (i < lockEnteredPin.length ? " filled" : "");
      dots.appendChild(d);
    }
  }
  function buildLockKeypad(){
    const pad = document.getElementById("lock-keypad");
    if(!pad || pad.children.length) return;
    ["1","2","3","4","5","6","7","8","9","","0","apagar"].forEach(function(k){
      if(k === ""){
        pad.appendChild(document.createElement("span"));
        return;
      }
      const b = document.createElement("button");
      b.type = "button";
      if(k === "apagar"){
        b.className = "lock-key lock-key-wide";
        b.textContent = "APAGAR";
        b.setAttribute("aria-label", "Apagar último dígito");
      } else {
        b.className = "lock-key";
        b.textContent = k;
      }
      b.addEventListener("click", function(){ lockKeyPress(k); });
      pad.appendChild(b);
    });
  }
  function lockKeyPress(k){
    if(!lockVisible || lockGranting) return;
    if(k === "apagar"){
      lockEnteredPin = lockEnteredPin.slice(0, -1);
      renderLockDots();
      return;
    }
    if(lockEnteredPin.length >= getLockPinLen()) return;
    lockEnteredPin += k;
    renderLockDots();
    if(lockEnteredPin.length === getLockPinLen()) checkLockPin();
  }
  function checkLockPin(){
    const entered = lockEnteredPin;
    hashLockPin(entered).then(function(hash){
      if(!lockVisible || lockGranting) return;
      if(hash === getLockPinHash()){
        grantLockAccess();
      } else {
        lockFailures++;
        lockEnteredPin = "";
        renderLockDots();
        stopLockStatusCycle();
        lockSetStatus("ACESSO NEGADO", "denied");
        const center = document.querySelector(".lock-center");
        if(center){
          center.classList.remove("lock-shake");
          void center.offsetWidth; // reinicia a animação de tremida
          center.classList.add("lock-shake");
        }
        if(lockFailures >= 3){
          lockSetMsg("Esqueceu o PIN? Limpe os dados do site no navegador para redefinir.");
        }
        setTimeout(function(){
          // Não atropela o status do escaneamento facial em andamento.
          const scanning = getLockStyle() === "corredor" && lockFaceData && Date.now() - lockFaceData.at < 1000;
          if(lockVisible && !lockGranting && !scanning) startLockStatusCycle(lockStatusPhrases());
        }, 1400);
      }
    }).catch(function(){});
  }
  function lockStatusPhrases(){
    const style = getLockStyle();
    if(style === "corredor") return ["PROCURANDO ROSTO...", "AGUARDANDO IDENTIFICAÇÃO", "POSICIONE O ROSTO NA CÂMERA"];
    if(style === "iris") return ["ESCANEANDO ÍRIS...", "VERIFICANDO PADRÃO OCULAR", "AGUARDANDO IDENTIFICAÇÃO"];
    if(style === "dossie") return ["CONSULTANDO DOSSIÊ...", "VERIFICANDO CREDENCIAIS", "AGUARDANDO IDENTIFICAÇÃO"];
    return ["AGUARDANDO IDENTIFICAÇÃO", "VERIFICANDO CREDENCIAIS", "ANALISANDO ASSINATURA"];
  }

  /* ----- Corredor: câmera frontal + detecção de rosto (MediaPipe, CDN) ----- */
  // A biblioteca só carrega quando o estilo Corredor aparece. Se a câmera
  // for negada ou a biblioteca falhar, caixas HUD animadas assumem e o
  // desbloqueio por PIN/toque continua funcionando normalmente.
  function loadLockFaceDetector(){
    if(lockDetectorPromise) return lockDetectorPromise;
    lockDetectorPromise = import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs")
      .then(function(vision){
        return vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm")
          .then(function(fileset){
            const options = function(delegate){
              return {
                baseOptions: {
                  modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
                  delegate: delegate
                },
                runningMode: "VIDEO",
                minDetectionConfidence: 0.5
              };
            };
            return vision.FaceDetector.createFromOptions(fileset, options("GPU"))
              .catch(function(){ return vision.FaceDetector.createFromOptions(fileset, options("CPU")); });
          });
      });
    // Se falhar, permite tentar de novo na próxima abertura da tela.
    lockDetectorPromise.catch(function(){ lockDetectorPromise = null; });
    return lockDetectorPromise;
  }
  function lockFallbackText(base){
    return base + (getLockPinHash() ? " Use o PIN para desbloquear." : " Toque em Desbloquear para entrar.");
  }
  function lockCameraFallback(msg){
    const box = document.getElementById("lock-face-box");
    if(box && lockVisible && getLockStyle() === "corredor"){
      box.style.display = "block";
      box.classList.remove("found");
      box.classList.add("fallback");
      box.style.width = "150px";
      box.style.height = "150px";
      box.style.left = "calc(50% - 75px)";
      box.style.top = "18%";
    }
    lockFaceData = null;
    lockCameraFailed = true; // fallback: botão DESBLOQUEAR volta para a tela
    updateLockUnlockVisibility();
    lockSetHudReadout("");
    if(msg) lockSetMsg(msg);
  }
  function startLockCamera(){
    if(lockStream || lockCameraBusy) return;
    const video = document.getElementById("lock-video");
    if(!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      lockCameraFallback(lockFallbackText("Câmera indisponível neste aparelho."));
      return;
    }
    lockCameraBusy = true;
    lockCameraFailed = false; // tentando a câmera: botão sai da tela de novo
    updateLockUnlockVisibility();
    lockSetMsg("Procurando seu rosto — permita a câmera se o aparelho pedir.");
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "user" } }, audio: false })
      .then(function(stream){
        lockCameraBusy = false;
        if(!lockVisible || getLockStyle() !== "corredor"){
          stream.getTracks().forEach(function(t){ t.stop(); });
          return;
        }
        lockStream = stream;
        lockCameraStartedAt = Date.now();
        lockNoFaceSince = lockCameraStartedAt; // relógio dos ~20s sem rosto
        lockHintShown = false;
        lockFallbackBtnShown = false;
        updateLockUnlockVisibility();
        video.muted = true;
        video.setAttribute("playsinline", "");
        video.srcObject = stream;
        const playPromise = video.play();
        if(playPromise && playPromise.catch) playPromise.catch(function(){});
        loadLockFaceDetector()
          .then(function(detector){ startLockDetection(detector); })
          .catch(function(){
            lockCameraFallback(lockFallbackText("Detecção de rosto indisponível agora."));
          });
      })
      .catch(function(){
        lockCameraBusy = false;
        lockCameraFallback(lockFallbackText("Câmera não autorizada.") + " Toque na tela para tentar a câmera de novo.");
      });
  }
  function startLockDetection(detector){
    stopLockDetection();
    const video = document.getElementById("lock-video");
    const box = document.getElementById("lock-face-box");
    lockLastDetectAt = Date.now();
    lockDetectTimer = setInterval(function(){
      if(!lockVisible || lockGranting || getLockStyle() !== "corredor") return;
      if(!video || video.readyState < 2 || !video.videoWidth) return;
      let result = null;
      try{ result = detector.detectForVideo(video, Date.now()); }catch(e){ return; }
      const now = Date.now();
      // Tempo desde a última leitura (limitado para a análise não pular
      // se a aba travar ou voltar do segundo plano).
      const dt = Math.min(500, Math.max(0, now - lockLastDetectAt));
      lockLastDetectAt = now;
      const detections = (result && result.detections) || [];
      if(!detections.length){
        lockFaceData = null;
        if(box) box.style.display = "none";
        lockSetHudReadout("");
        if(!lockNoFaceSince) lockNoFaceSince = now;
        // Rosto saiu no meio: a análise recua devagar (metade da
        // velocidade), sem zerar — voltando o rosto, continua de onde parou.
        if(lockScanMs > 0){
          lockScanMs = Math.max(0, lockScanMs - dt * 0.5);
          stopLockStatusCycle();
          lockSetStatus(lockScanMs > 0
            ? "ROSTO PERDIDO — ANÁLISE PAUSADA " + lockScanProgress() + "%"
            : "PROCURANDO ROSTO...");
        }
        const semRosto = now - lockNoFaceSince;
        if(semRosto >= LOCK_NO_FACE_FALLBACK_MS){
          // ~20s sem rosto: botão DESBLOQUEAR reaparece como fallback,
          // para ele nunca ficar preso fora.
          if(!lockFallbackBtnShown){
            lockFallbackBtnShown = true;
            if(lockScanMs <= 0){
              stopLockStatusCycle();
              lockSetStatus("PROCURANDO ROSTO...");
            }
            lockSetMsg(lockFallbackText("Não encontrei seu rosto. Aproxime-se da câmera, com boa luz, para desbloquear."));
          }
        } else if(!lockHintShown && semRosto > 6000){
          lockHintShown = true;
          if(lockScanMs <= 0){
            stopLockStatusCycle();
            lockSetStatus("PROCURANDO ROSTO...");
          }
          lockSetMsg("Aproxime o rosto da câmera, com boa luz, para desbloquear.");
        }
        updateLockUnlockVisibility();
        return;
      }
      const det = detections[0];
      const bb = det.boundingBox;
      if(!bb) return;
      // Converte as coordenadas do vídeo (object-fit: cover + espelho)
      // para a posição na tela. Tudo calculado e desenhado só no aparelho:
      // nenhuma imagem é salva ou enviada.
      const cw = window.innerWidth, ch = window.innerHeight;
      const vw = video.videoWidth, vh = video.videoHeight;
      const scale = Math.max(cw / vw, ch / vh);
      const offsetX = (cw - vw * scale) / 2;
      const offsetY = (ch - vh * scale) / 2;
      const w = bb.width * scale, h = bb.height * scale;
      const left = cw - (offsetX + (bb.originX + bb.width) * scale);
      const top = offsetY + bb.originY * scale;
      const keypoints = (det.keypoints || []).map(function(k){
        // keypoints do MediaPipe vêm normalizados (0..1) no quadro do vídeo
        return {
          x: cw - (offsetX + k.x * vw * scale),
          y: offsetY + k.y * vh * scale
        };
      });
      const score = (det.categories && det.categories[0] && typeof det.categories[0].score === "number")
        ? det.categories[0].score : null;
      lockFaceData = { left: left, top: top, w: w, h: h, keypoints: keypoints, score: score, at: now };
      if(box){
        box.classList.remove("fallback");
        box.style.display = "none"; // a mira agora é desenhada no canvas de efeitos
      }
      if(lockNoFaceSince || lockHintShown || lockFallbackBtnShown){
        // Rosto (voltou a) aparecer: limpa dicas e tira o botão da tela.
        lockNoFaceSince = 0;
        lockHintShown = false;
        lockFallbackBtnShown = false;
        stopLockStatusCycle();
        lockSetMsg("");
        updateLockUnlockVisibility();
      }
      // Escaneamento de ~10s: acumula só o tempo com o rosto presente.
      lockScanMs += dt;
      const progress = lockScanProgress();
      lockSetStatus(lockScanPhase(progress) + " " + progress + "%");
      lockSetHudReadout(
        "ALVO X:" + Math.round(left) + " Y:" + Math.round(top)
        + "\nCAIXA " + Math.round(w) + "×" + Math.round(h)
        + (score !== null ? "\nCONFIANÇA " + Math.round(score * 100) + "%" : "")
        + "\nANÁLISE " + progress + "%"
      );
      if(lockScanMs >= LOCK_SCAN_MS){
        grantLockAccess();
      }
    }, 140);
  }
  function stopLockDetection(){
    if(lockDetectTimer){ clearInterval(lockDetectTimer); lockDetectTimer = null; }
    lockLastDetectAt = 0;
  }
  function stopLockCamera(){
    stopLockDetection();
    lockFaceData = null;
    lockCameraStartedAt = 0;
    if(lockStream){
      try{ lockStream.getTracks().forEach(function(t){ t.stop(); }); }catch(e){}
      lockStream = null;
    }
    const video = document.getElementById("lock-video");
    if(video){ try{ video.srcObject = null; }catch(e){} }
    const box = document.getElementById("lock-face-box");
    if(box){ box.style.display = "none"; box.classList.remove("found", "fallback"); }
    lockSetHudReadout("");
  }
  function lockSetHudReadout(text){
    const el = document.getElementById("lock-hud-readout");
    if(el && el.textContent !== text) el.textContent = text;
  }

  /* ----- Efeitos de IA sobre o vídeo (canvas, só com a trava ativa) ----- */
  // Mira nos cantos da caixa real do rosto, malha ligando os keypoints
  // reais do detector, anéis girando ao redor do rosto, linha de
  // varredura e partículas. É efeito visual sobre detecção de presença
  // de rosto — não é reconhecimento de identidade.
  let lockFaceData = null;
  let lockCameraStartedAt = 0;
  let lockHintShown = false;
  let lockFallbackBtnShown = false;
  let lockFxRaf = null;
  let lockFxParticles = [];
  let lockFxBurst = [];
  function lockReducedMotion(){
    try{ return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; }
  }
  function lockFxColors(){
    const cs = getComputedStyle(document.documentElement);
    return {
      accent: (cs.getPropertyValue("--accent") || "#2fb8ff").trim(),
      accent2: (cs.getPropertyValue("--accent2") || "#8b5cf6").trim(),
      good: (cs.getPropertyValue("--good") || "#10b981").trim()
    };
  }
  function startLockFx(){
    const canvas = document.getElementById("lock-fx");
    if(!canvas || lockFxRaf) return;
    const ctx = canvas.getContext("2d");
    if(!ctx) return;
    const reduced = lockReducedMotion();
    lockFxParticles = [];
    for(let i = 0; i < (reduced ? 0 : 42); i++){
      lockFxParticles.push({
        x: Math.random(), y: Math.random(),
        r: 0.8 + Math.random() * 1.8,
        vx: (Math.random() - 0.5) * 0.00035,
        vy: -0.0002 - Math.random() * 0.0005,
        a: 0.25 + Math.random() * 0.55
      });
    }
    const frame = function(now){
      if(!lockVisible || getLockStyle() !== "corredor"){ lockFxRaf = null; return; }
      lockFxRaf = requestAnimationFrame(frame);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = window.innerWidth, ch = window.innerHeight;
      if(canvas.width !== cw * dpr || canvas.height !== ch * dpr){
        canvas.width = cw * dpr; canvas.height = ch * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const colors = lockFxColors();
      const t = reduced ? 0 : now / 1000;
      // partículas subindo devagar
      lockFxParticles.forEach(function(p){
        p.x += p.vx; p.y += p.vy;
        if(p.y < -0.02){ p.y = 1.02; p.x = Math.random(); }
        if(p.x < -0.02) p.x = 1.02; else if(p.x > 1.02) p.x = -0.02;
        ctx.beginPath();
        ctx.arc(p.x * cw, p.y * ch, p.r, 0, Math.PI * 2);
        ctx.fillStyle = colors.accent;
        ctx.globalAlpha = p.a * (0.7 + 0.3 * Math.sin(t * 2 + p.x * 20));
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      const face = lockFaceData;
      if(face && Date.now() - face.at < 600){
        const cx = face.left + face.w / 2, cy = face.top + face.h / 2;
        const radius = Math.max(face.w, face.h) * 0.72;
        const granting = lockGranting;
        const main = granting ? colors.good : colors.accent;
        // anéis girando ao redor do rosto
        [1, 1.16].forEach(function(k, idx){
          ctx.beginPath();
          const start = t * (idx ? -0.7 : 0.9) + idx * 1.7;
          ctx.arc(cx, cy, radius * k, start, start + Math.PI * 1.35);
          ctx.strokeStyle = idx ? colors.accent2 : main;
          ctx.globalAlpha = 0.75;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, radius * k, start + Math.PI, start + Math.PI * 1.45);
          ctx.globalAlpha = 0.4;
          ctx.stroke();
        });
        ctx.globalAlpha = 1;
        // malha ligando os keypoints reais (olhos, nariz, boca, orelhas)
        if(face.keypoints.length > 1){
          ctx.strokeStyle = colors.accent2;
          ctx.globalAlpha = 0.8;
          ctx.lineWidth = 1;
          ctx.beginPath();
          face.keypoints.forEach(function(p, i){
            if(i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
          });
          ctx.closePath();
          ctx.stroke();
          ctx.globalAlpha = 1;
          face.keypoints.forEach(function(p){
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fillStyle = main;
            ctx.shadowColor = main;
            ctx.shadowBlur = reduced ? 0 : 10;
            ctx.fill();
            ctx.shadowBlur = 0;
          });
        }
        // mira nos cantos da caixa do rosto
        const L = Math.min(34, face.w * 0.28);
        ctx.strokeStyle = main;
        ctx.lineWidth = 2.4;
        ctx.shadowColor = main;
        ctx.shadowBlur = reduced ? 0 : 8;
        [[face.left, face.top, 1, 1], [face.left + face.w, face.top, -1, 1],
         [face.left, face.top + face.h, 1, -1], [face.left + face.w, face.top + face.h, -1, -1]
        ].forEach(function(c){
          ctx.beginPath();
          ctx.moveTo(c[0] + c[2] * L, c[1]);
          ctx.lineTo(c[0], c[1]);
          ctx.lineTo(c[0], c[1] + c[3] * L);
          ctx.stroke();
        });
        ctx.shadowBlur = 0;
        // linha de varredura subindo e descendo dentro da caixa
        if(!reduced){
          const phase = (Math.sin(t * 2.6) + 1) / 2;
          const sy = face.top + phase * face.h;
          const grad = ctx.createLinearGradient(face.left, 0, face.left + face.w, 0);
          grad.addColorStop(0, "transparent");
          grad.addColorStop(0.5, main);
          grad.addColorStop(1, "transparent");
          ctx.strokeStyle = grad;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(face.left, sy);
          ctx.lineTo(face.left + face.w, sy);
          ctx.stroke();
          ctx.globalAlpha = 0.12;
          ctx.fillStyle = main;
          ctx.fillRect(face.left, Math.min(sy, face.top + face.h * 0.5), face.w, Math.abs(sy - (face.top + face.h * 0.5)));
          ctx.globalAlpha = 1;
        }
      }
      // explosão de partículas ao conceder
      if(lockFxBurst.length){
        lockFxBurst = lockFxBurst.filter(function(p){ return p.life > 0; });
        lockFxBurst.forEach(function(p){
          p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 0.022;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = colors.good;
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.fill();
        });
        ctx.globalAlpha = 1;
      }
    };
    lockFxRaf = requestAnimationFrame(frame);
  }
  function stopLockFx(){
    if(lockFxRaf){ cancelAnimationFrame(lockFxRaf); lockFxRaf = null; }
    lockFxParticles = [];
    lockFxBurst = [];
    const canvas = document.getElementById("lock-fx");
    if(canvas){
      const ctx = canvas.getContext("2d");
      if(ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  function lockFxGrantBurst(){
    if(lockReducedMotion()) return;
    const cx = lockFaceData ? lockFaceData.left + lockFaceData.w / 2 : window.innerWidth / 2;
    const cy = lockFaceData ? lockFaceData.top + lockFaceData.h / 2 : window.innerHeight / 2;
    for(let i = 0; i < 46; i++){
      const ang = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 4.2;
      lockFxBurst.push({
        x: cx, y: cy,
        vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed - 1,
        r: 1 + Math.random() * 2.6, life: 1
      });
    }
  }

  function showLockScreen(){
    const screen = document.getElementById("lock-screen");
    if(!screen) return;
    const style = getLockStyle();
    screen.className = "show lock-style-" + style;
    lockVisible = true;
    lockGranting = false;
    followUpUntil = 0;
    stopListening(); // atrás da trava ela não ouve
    lockEnteredPin = "";
    lockFailures = 0;
    lockScanMs = 0;
    lockNoFaceSince = 0;
    lockCameraFailed = false;
    lockHintShown = false;
    lockFallbackBtnShown = false;
    lockSetMsg("");
    applyIdentity();
    buildLockVisual(style);
    buildLockKeypad();
    const hasPin = !!getLockPinHash();
    document.getElementById("lock-dots").className = hasPin ? "show" : "";
    document.getElementById("lock-keypad").className = hasPin ? "show" : "";
    updateLockUnlockVisibility(); // Corredor: sem botão durante o escaneamento
    renderLockDots();
    startLockStatusCycle(lockStatusPhrases());
    if(style === "corredor"){ startLockFx(); startLockCamera(); startLockWatch(); }
  }
  function hideLockScreen(){
    const screen = document.getElementById("lock-screen");
    lockVisible = false;
    ensureListening();
    stopLockStatusCycle();
    stopLockWatch();
    if(lockTypeTimer){ clearInterval(lockTypeTimer); lockTypeTimer = null; }
    stopLockCamera(); // desliga os tracks: câmera nunca fica ligada após entrar
    stopLockFx();
    if(screen){
      screen.classList.add("fade-out");
      setTimeout(function(){
        if(lockVisible) return; // bloqueou de novo durante o fade — não apaga a tela
        screen.className = "";
        screen.style.display = "";
      }, 650);
    }
  }
  function grantLockAccess(){
    if(lockGranting) return;
    lockGranting = true;
    stopLockStatusCycle();
    stopLockWatch();
    stopLockDetection();
    const unlockBtnEl = document.getElementById("lock-unlock-btn");
    if(unlockBtnEl) unlockBtnEl.className = "";
    lockSetStatus("ACESSO CONCEDIDO", "granted");
    lockSetMsg("");
    lockFxGrantBurst();
    const lockScreenEl = document.getElementById("lock-screen");
    if(lockScreenEl && !lockReducedMotion()){
      lockScreenEl.classList.add("lock-glitch");
      setTimeout(function(){ lockScreenEl.classList.remove("lock-glitch"); }, 950);
    }
    setTimeout(function(){
      hideLockScreen();
      setTimeout(processAnnounceQueue, 1000); // avisos que esperaram atrás da trava
      if(!appInitialized){
        document.getElementById("activation-screen").style.display = "none";
        document.getElementById("app").style.display = "block";
        appInitialized = true;
        initApp();
        getAudioContext(); // toque/código libera o áudio; pelo rosto, pode seguir bloqueado
      }
      maybeEnterCarModeFromUrl(); // link do CarPlay: Modo Carro logo após desbloquear
      speakOnOpen(); // sem apertar nada: saudação + resumo (completo 1x/dia, curto depois)
    }, 900);
  }
  // Bloqueio manual (botão na barra superior e "Testar agora" nas
  // configurações): mostra a tela na hora, mesmo se estiver desativada.
  function lockNow(){
    showLockScreen();
  }
  (function setupLockScreen(){
    const unlockBtn = document.getElementById("lock-unlock-btn");
    if(unlockBtn) unlockBtn.addEventListener("click", function(){
      if(lockVisible && !getLockPinHash()) grantLockAccess();
    });
    const lockBtn = document.getElementById("lock-now-btn");
    if(lockBtn) lockBtn.addEventListener("click", lockNow);
    // No estilo Corredor, tocar na tela tenta a câmera de novo (o toque
    // ajuda o navegador a liberar a permissão no celular).
    const screen = document.getElementById("lock-screen");
    if(screen) screen.addEventListener("click", function(){
      if(lockVisible && getLockStyle() === "corredor" && !lockStream) startLockCamera();
    });
    document.addEventListener("visibilitychange", function(){
      if(document.hidden){
        if(lockVisible && getLockStyle() === "corredor"){ stopLockCamera(); stopLockFx(); stopLockWatch(); }
      } else if(lockVisible && !lockGranting && getLockStyle() === "corredor"){
        lockNoFaceSince = 0; // tempo em segundo plano não conta como "sem rosto"
        lockFallbackBtnShown = false;
        updateLockUnlockVisibility();
        startLockFx();
        startLockCamera();
        startLockWatch();
      }
    });
    // Teclado físico também digita o PIN (computador/notebook).
    document.addEventListener("keydown", function(e){
      if(!lockVisible || lockGranting || !getLockPinHash()) return;
      if(/^\d$/.test(e.key)) lockKeyPress(e.key);
      else if(e.key === "Backspace") lockKeyPress("apagar");
    });
  })();

  /* ===================== CONFIGURAÇÕES (cores, voz, tratamento) ===================== */
  const THEMES = {
    reator:   { label: "Azul Reator", accent: "#2fb8ff", accent2: "#8b5cf6" },
    ironman:  { label: "Vermelho Iron Man", accent: "#ff5547", accent2: "#ffb347" },
    matrix:   { label: "Verde Matrix", accent: "#10b981", accent2: "#2dd4ff" },
    roxo:     { label: "Roxo", accent: "#a855f7", accent2: "#ec4899" },
    dourado:  { label: "Dourado", accent: "#f59e0b", accent2: "#f97316" },
    weesstech:{ label: "Verde Weesstech", accent: "#c9f24b", accent2: "#2f9e6e" },
    stark:    { label: "Vermelho Stark", accent: "#ff3b30", accent2: "#ffd60a" }
  };
  const THEME_KEY = "jarvis_theme";
  const VOICE_KEY = "jarvis_voice_uri";
  const RATE_KEY = "jarvis_rate";
  const NAME_KEY = "jarvis_name";
  const WAKE_KEY = "jarvis_wakeword";
  const TTS_ENGINE_KEY = "jarvis_tts_engine"; // "system" (voz do celular) ou "google" (nuvem)
  const GOOGLE_TTS_KEY = "google_tts_key"; // chave do Google Cloud — fica só no celular
  const GOOGLE_VOICE_KEY = "jarvis_google_voice";
  const GOOGLE_VOICES = [
    "pt-BR-Neural2-A", "pt-BR-Neural2-B", "pt-BR-Neural2-C",
    "pt-BR-Wavenet-A", "pt-BR-Wavenet-B", "pt-BR-Wavenet-C",
    "pt-BR-Standard-A", "pt-BR-Standard-B",
    "pt-BR-Chirp3-HD-Achernar", "pt-BR-Chirp3-HD-Algenib",
    "pt-BR-Chirp3-HD-Aoede", "pt-BR-Chirp3-HD-Enceladus",
    "pt-BR-Chirp3-HD-Kore", "pt-BR-Chirp3-HD-Puck",
    "pt-BR-Chirp3-HD-Zephyr", "pt-BR-Chirp3-HD-Orus"
  ];
  // Voz do Gemini na nuvem: usa a MESMA chave do Gemini (sem outra chave,
  // sem cartão — o modelo gemini-2.5-flash-preview-tts está no plano
  // gratuito, ~1500 pedidos/dia). As vozes ficam na nuvem e funcionam
  // iguais em qualquer aparelho. Se a nuvem falhar, a voz do celular assume.
  const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
  const GEMINI_VOICE_KEY = "jarvis_gemini_voice";
  const GEMINI_VOICES = [
    { id: "Zephyr", label: "Zephyr · Feminina · Brilhante" },
    { id: "Kore", label: "Kore · Feminina · Firme" },
    { id: "Leda", label: "Leda · Feminina · Jovem" },
    { id: "Aoede", label: "Aoede · Feminina · Leve" },
    { id: "Callirrhoe", label: "Callirrhoe · Feminina · Tranquila" },
    { id: "Autonoe", label: "Autonoe · Feminina · Brilhante" },
    { id: "Despina", label: "Despina · Feminina · Suave" },
    { id: "Erinome", label: "Erinome · Feminina · Clara" },
    { id: "Laomedeia", label: "Laomedeia · Feminina · Animada" },
    { id: "Achernar", label: "Achernar · Feminina · Suave" },
    { id: "Gacrux", label: "Gacrux · Feminina · Madura" },
    { id: "Pulcherrima", label: "Pulcherrima · Feminina · Direta" },
    { id: "Vindemiatrix", label: "Vindemiatrix · Feminina · Gentil" },
    { id: "Sulafat", label: "Sulafat · Feminina · Calorosa" },
    { id: "Puck", label: "Puck · Masculina · Animado" },
    { id: "Charon", label: "Charon · Masculina · Informativo" },
    { id: "Fenrir", label: "Fenrir · Masculina · Empolgado" },
    { id: "Orus", label: "Orus · Masculina · Firme" },
    { id: "Enceladus", label: "Enceladus · Masculina · Respirado" },
    { id: "Iapetus", label: "Iapetus · Masculina · Claro" },
    { id: "Umbriel", label: "Umbriel · Masculina · Tranquilo" },
    { id: "Algieba", label: "Algieba · Masculina · Suave" },
    { id: "Algenib", label: "Algenib · Masculina · Rouca" },
    { id: "Rasalgethi", label: "Rasalgethi · Masculina · Informativo" },
    { id: "Alnilam", label: "Alnilam · Masculina · Firme" },
    { id: "Schedar", label: "Schedar · Masculina · Regular" },
    { id: "Achird", label: "Achird · Masculina · Amigável" },
    { id: "Zubenelgenubi", label: "Zubenelgenubi · Masculina · Casual" },
    { id: "Sadachbia", label: "Sadachbia · Masculina · Animada" },
    { id: "Sadaltager", label: "Sadaltager · Masculina · Sábia" }
  ];
  function getGeminiVoice(){
    try{ return localStorage.getItem(GEMINI_VOICE_KEY) || "Orus"; }catch(e){ return "Orus"; }
  }
  function updateTtsEngineUI(){
    const engine = getTtsEngine();
    const sysBlock = document.getElementById("tts-system-block");
    const gemBlock = document.getElementById("tts-gemini-block");
    const gBlock = document.getElementById("tts-google-block");
    if(sysBlock) sysBlock.style.display = engine === "system" ? "" : "none";
    if(gemBlock) gemBlock.style.display = engine === "gemini" ? "" : "none";
    if(gBlock) gBlock.style.display = engine === "google" ? "" : "none";
    // O Gemini não aceita ajuste de velocidade — o controle fica apagado.
    const rateRow = document.getElementById("rate-row");
    if(rateRow){
      const disabled = engine === "gemini";
      rateRow.style.opacity = disabled ? "0.4" : "";
      const rateInput = document.getElementById("settings-rate-input");
      if(rateInput) rateInput.disabled = disabled;
    }
  }
  function updateTtsKeyStatus(){
    const el = document.getElementById("tts-key-status");
    if(!el) return;
    let has = false;
    try{ has = !!localStorage.getItem(GOOGLE_TTS_KEY); }catch(e){}
    if(has){ el.textContent = "CHAVE OK"; el.className = "key-status ok"; }
    else { el.textContent = "SEM CHAVE"; el.className = "key-status no"; }
  }

  // As configurações vivem no celular (rápido, funciona offline) e na nuvem
  // (Firestore, no documento reservado "settings" da coleção das notas) —
  // assim sobrevivem a trocar de aparelho ou limpar os dados do navegador.
  // A nuvem vale como verdade quando há diferença; sem nuvem, o app usa
  // só o que está no celular.
  function collectSettings(){
    const t = getSavedTheme();
    let voiceUri = null;
    try{ voiceUri = localStorage.getItem(VOICE_KEY); }catch(e){}
    const s = {
      name: CONFIG.name, wakeWord: CONFIG.wakeWord, address: CONFIG.address,
      themeName: t.name, accent: t.accent, accent2: t.accent2,
      voiceUri: voiceUri, rate: getSavedRate(),
      ttsEngine: getTtsEngine(), googleVoice: getGoogleVoice(), geminiVoice: getGeminiVoice(),
      lockEnabled: getLockEnabled(), lockStyle: getLockStyle(),
      lockFaceMigration: (function(){ try{ return localStorage.getItem(LOCK_FACE_MIGRATION_KEY) === "1"; }catch(e){ return false; } })(),
      autoEnabled: getAutoEnabled(), autoBriefingTime: getAutoBriefingTime(),
      autoMail: getAutoMail(), autoMeeting: getAutoMeeting(), autoNews: getAutoNews(),
      autoSpeakOpen: getSpeakOnOpen(),
      brainEnabled: getBrainEnabled(), brainInterval: getBrainIntervalMin(), selfImprove: getSelfImprove(),
      liveListen: getLiveListen(),
      homeAddress: getHomeAddress(), workAddress: getWorkAddress()
      // a chave do Google TTS e o PIN da tela de desbloqueio NÃO vão para a
      // nuvem (ficam só no celular)
    };
    try{ if(window.firebase) s.updatedAt = firebase.firestore.FieldValue.serverTimestamp(); }catch(e){}
    return s;
  }
  function applySettings(s){
    if(!s) return;
    if(s.name && typeof s.name === "string"){
      CONFIG.name = s.name;
      try{ localStorage.setItem(NAME_KEY, s.name); }catch(e){}
      applyIdentity();
    }
    if(s.wakeWord && typeof s.wakeWord === "string"){
      CONFIG.wakeWord = s.wakeWord;
      try{ localStorage.setItem(WAKE_KEY, s.wakeWord); }catch(e){}
      applyIdentity();
    }
    if(s.address && typeof s.address === "string"){
      CONFIG.address = s.address;
      try{ localStorage.setItem("jarvis_address", s.address); }catch(e){}
    }
    if(s.accent && s.accent2){
      applyTheme({ name: s.themeName || "custom", accent: s.accent, accent2: s.accent2 });
    }
    if(s.voiceUri){
      try{ localStorage.setItem(VOICE_KEY, s.voiceUri); }catch(e){}
      initVoices();
    }
    if(typeof s.rate === "number" && s.rate >= 0.7 && s.rate <= 1.3){
      try{ localStorage.setItem(RATE_KEY, String(s.rate)); }catch(e){}
    }
    if(s.ttsEngine === "system" || s.ttsEngine === "google"){
      try{ localStorage.setItem(TTS_ENGINE_KEY, s.ttsEngine); }catch(e){}
      updateTtsEngineUI();
    }
    if(s.googleVoice && typeof s.googleVoice === "string" && GOOGLE_VOICES.indexOf(s.googleVoice) !== -1){
      try{ localStorage.setItem(GOOGLE_VOICE_KEY, s.googleVoice); }catch(e){}
    }
    if(s.geminiVoice && typeof s.geminiVoice === "string" && GEMINI_VOICES.some(function(v){ return v.id === s.geminiVoice; })){
      try{ localStorage.setItem(GEMINI_VOICE_KEY, s.geminiVoice); }catch(e){}
    }
    if(typeof s.lockEnabled === "boolean"){
      try{ localStorage.setItem(LOCK_ENABLED_KEY, s.lockEnabled ? "1" : "0"); }catch(e){}
    }
    if(s.lockFaceMigration === true){
      try{ localStorage.setItem(LOCK_FACE_MIGRATION_KEY, "1"); }catch(e){}
    }
    if(s.lockStyle && LOCK_STYLES.indexOf(s.lockStyle) !== -1){
      try{ localStorage.setItem(LOCK_STYLE_KEY, s.lockStyle); }catch(e){}
    }
    // Nuvem ainda no Clássico e migração não feita: aplica o Corredor e
    // sobe a correção para a nuvem não desfazer na próxima abertura.
    if(migrateLockStyleToFace()) cloudSaveSettings();
    if(typeof s.autoEnabled === "boolean"){
      try{ localStorage.setItem(AUTO_ENABLED_KEY, s.autoEnabled ? "1" : "0"); }catch(e){}
    }
    if(s.autoBriefingTime && /^\d{2}:\d{2}$/.test(s.autoBriefingTime)){
      try{ localStorage.setItem(AUTO_BRIEFING_TIME_KEY, s.autoBriefingTime); }catch(e){}
    }
    if(typeof s.autoMail === "boolean"){
      try{ localStorage.setItem(AUTO_MAIL_KEY, s.autoMail ? "1" : "0"); }catch(e){}
    }
    if(typeof s.autoMeeting === "boolean"){
      try{ localStorage.setItem(AUTO_MEETING_KEY, s.autoMeeting ? "1" : "0"); }catch(e){}
    }
    if(typeof s.autoNews === "boolean"){
      try{ localStorage.setItem(AUTO_NEWS_KEY, s.autoNews ? "1" : "0"); }catch(e){}
    }
    if(typeof s.autoSpeakOpen === "boolean"){
      try{ localStorage.setItem(AUTO_SPEAK_OPEN_KEY, s.autoSpeakOpen ? "1" : "0"); }catch(e){}
      if(!s.autoSpeakOpen) pendingOpenSpeech = null;
    }
    if(typeof s.brainEnabled === "boolean"){
      try{ localStorage.setItem(BRAIN_ENABLED_KEY, s.brainEnabled ? "1" : "0"); }catch(e){}
    }
    if(typeof s.selfImprove === "boolean"){
      try{ localStorage.setItem(SELF_IMPROVE_KEY, s.selfImprove ? "1" : "0"); }catch(e){}
    }
    if(s.brainInterval === 15 || s.brainInterval === 30 || s.brainInterval === 60){
      try{ localStorage.setItem(BRAIN_INTERVAL_KEY, String(s.brainInterval)); }catch(e){}
    }
    renderBrainStatus();
    if(typeof s.liveListen === "boolean"){
      try{ localStorage.setItem(LIVE_LISTEN_KEY, s.liveListen ? "1" : "0"); }catch(e){}
      if(!s.liveListen){ followUpUntil = 0; stopListening(); }
      ensureListening();
    }
    if(typeof s.homeAddress === "string"){
      try{
        if(s.homeAddress.trim()) localStorage.setItem(HOME_ADDRESS_KEY, s.homeAddress.trim());
        else localStorage.removeItem(HOME_ADDRESS_KEY);
      }catch(e){}
    }
    if(typeof s.workAddress === "string"){
      try{
        if(s.workAddress.trim()) localStorage.setItem(WORK_ADDRESS_KEY, s.workAddress.trim());
        else localStorage.removeItem(WORK_ADDRESS_KEY);
      }catch(e){}
    }
    routeState = null;
    renderRoute();
    if(routeConfigured()) ensureRoute(false);
    syncSettingsModal();
    if(!busy) setState("idle"); // atualiza o "AGUARDANDO EI JARVIS" com a palavra nova
  }
  let settingsSaveTimer = null;
  function cloudSaveSettings(){
    if(!db){ setSettingsCloudStatus("off"); return; }
    setSettingsCloudStatus("saving");
    if(settingsSaveTimer) clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(function(){
      try{
        db.collection("jarvis_notes").doc(SETTINGS_DOC_ID).set(collectSettings(), { merge: true })
          .then(function(){ setSettingsCloudStatus("ok"); })
          .catch(function(){ setSettingsCloudStatus("off"); });
      }catch(e){ setSettingsCloudStatus("off"); }
    }, 500);
  }
  function cloudLoadSettings(){
    if(!db){ setSettingsCloudStatus("off"); return; }
    setSettingsCloudStatus("saving");
    db.collection("jarvis_notes").doc(SETTINGS_DOC_ID).get().then(function(doc){
      if(doc.exists){
        applySettings(doc.data() || {});
        setSettingsCloudStatus("ok");
      } else {
        cloudSaveSettings(); // primeira vez: sobe as configurações atuais
      }
    }).catch(function(){ setSettingsCloudStatus("off"); });
  }
  function setSettingsCloudStatus(s){
    const el = document.getElementById("settings-cloud-status");
    if(!el) return;
    if(s === "ok"){ el.textContent = "☁️ configurações salvas na nuvem ✓"; el.style.color = "#10b981"; }
    else if(s === "saving"){ el.textContent = "☁️ salvando na nuvem…"; el.style.color = "#8a90a6"; }
    else if(authObj && !cloudUser){ el.textContent = "☁️ salvo só neste aparelho — entre com o Google para sincronizar"; el.style.color = "#ffc857"; }
    else { el.textContent = "☁️ salvo só no celular (nuvem indisponível)"; el.style.color = "#ff5547"; }
  }

  function getSavedTheme(){
    try{
      const raw = localStorage.getItem(THEME_KEY);
      if(raw){ const t = JSON.parse(raw); if(t && t.accent && t.accent2) return t; }
    }catch(e){}
    return { name: "reator", accent: THEMES.reator.accent, accent2: THEMES.reator.accent2 };
  }
  function applyTheme(t){
    const root = document.documentElement;
    root.style.setProperty("--accent", t.accent);
    root.style.setProperty("--accent2", t.accent2);
    try{ localStorage.setItem(THEME_KEY, JSON.stringify(t)); }catch(e){}
    const a1 = document.getElementById("theme-accent-input");
    const a2 = document.getElementById("theme-accent2-input");
    if(a1) a1.value = t.accent;
    if(a2) a2.value = t.accent2;
    document.querySelectorAll(".theme-dot").forEach(function(b){
      b.style.outline = (b.getAttribute("data-theme") === t.name) ? "2px solid #fff" : "none";
    });
  }
  function applySavedTheme(){ applyTheme(getSavedTheme()); }
  applySavedTheme();

  function getSavedRate(){
    try{
      const r = parseFloat(localStorage.getItem(RATE_KEY));
      if(r >= 0.7 && r <= 1.3) return r;
    }catch(e){}
    return 0.95;
  }

  function syncSettingsModal(){
    voiceFilter = "all"; // ao abrir, sempre mostra todas as vozes (o filtro não fica preso)
    document.querySelectorAll(".voice-filter").forEach(function(x){ x.classList.toggle("active", x.getAttribute("data-filter") === "all"); });
    const voiceHint = document.getElementById("voice-hint");
    if(voiceHint) voiceHint.textContent = deviceVoiceHint();
    const nameI = document.getElementById("settings-name-input");
    if(nameI) nameI.value = CONFIG.name;
    const wakeI = document.getElementById("settings-wakeword-input");
    if(wakeI) wakeI.value = CONFIG.wakeWord;
    const addr = document.getElementById("settings-address-input");
    if(addr) addr.value = CONFIG.address;
    const rate = document.getElementById("settings-rate-input");
    const rateVal = document.getElementById("settings-rate-val");
    if(rate) rate.value = getSavedRate();
    if(rateVal) rateVal.textContent = getSavedRate().toFixed(2) + "x";
    const engineSel = document.getElementById("settings-tts-engine-select");
    if(engineSel) engineSel.value = getTtsEngine();
    const gSel = document.getElementById("settings-google-voice-select");
    if(gSel) gSel.value = getGoogleVoice();
    const tk = document.getElementById("google-tts-key-input");
    if(tk){ try{ tk.value = localStorage.getItem(GOOGLE_TTS_KEY) || ""; }catch(e){} }
    const lockEnabledI = document.getElementById("lock-enabled-input");
    if(lockEnabledI) lockEnabledI.checked = getLockEnabled();
    const lockStyleSel = document.getElementById("lock-style-select");
    if(lockStyleSel) lockStyleSel.value = getLockStyle();
    const autoEnabledI = document.getElementById("auto-enabled-input");
    if(autoEnabledI) autoEnabledI.checked = getAutoEnabled();
    const autoTimeI = document.getElementById("auto-briefing-time-input");
    if(autoTimeI) autoTimeI.value = getAutoBriefingTime();
    const autoMailI = document.getElementById("auto-mail-input");
    if(autoMailI) autoMailI.checked = getAutoMail();
    const autoMeetingI = document.getElementById("auto-meeting-input");
    if(autoMeetingI) autoMeetingI.checked = getAutoMeeting();
    const autoNewsI = document.getElementById("auto-news-input");
    if(autoNewsI) autoNewsI.checked = getAutoNews();
    const autoSpeakOpenI = document.getElementById("auto-speak-open-input");
    if(autoSpeakOpenI) autoSpeakOpenI.checked = getSpeakOnOpen();
    const brainEnabledI = document.getElementById("brain-enabled-input");
    if(brainEnabledI) brainEnabledI.checked = getBrainEnabled();
    const selfImproveI = document.getElementById("self-improve-input");
    if(selfImproveI) selfImproveI.checked = getSelfImprove();
    const liveListenI = document.getElementById("live-listen-input");
    if(liveListenI) liveListenI.checked = getLiveListen();
    const brainIntervalSel = document.getElementById("brain-interval-select");
    if(brainIntervalSel) brainIntervalSel.value = String(getBrainIntervalMin());
    const homeAddrI = document.getElementById("home-address-input");
    if(homeAddrI) homeAddrI.value = getHomeAddress();
    const workAddrI = document.getElementById("work-address-input");
    if(workAddrI) workAddrI.value = getWorkAddress();
    const lockPinI = document.getElementById("lock-pin-input");
    if(lockPinI) lockPinI.value = "";
    updateLockPinStatus();
    updateTtsEngineUI();
    updateTtsKeyStatus();
    refreshVoiceList();
    refreshGeminiVoiceList();
  }
  function openSettingsModal(){
    if(!isAdmin) return;
    syncSettingsModal();
    if(typeof renderHealthStatus === "function") renderHealthStatus();
    document.getElementById("settings-modal").style.display = "flex";
  }
  function closeSettingsModal(){
    document.getElementById("settings-modal").style.display = "none";
  }
  // Filtro de vozes: Todas / Masculinas / Femininas. A lista vem do aparelho
  // (vozes do sistema) — mais vozes podem ser instaladas nas configurações
  // do aparelho (o texto de ajuda mostra o caminho de cada aparelho).
  let voiceFilter = "all";
  function voiceGenderOf(v){
    const n = v.name || "";
    if(/female|mulher|luciana|joana|fernanda|maria|samantha|leticia|helena/i.test(n)) return "feminina";
    if(/male|homem|daniel|ricardo|felipe|bruno|alex|diego|rafael|pedro/i.test(n)) return "masculina";
    return "outra";
  }
  // A dica de como instalar mais vozes muda conforme o aparelho — o Jarvis
  // é usado no celular, no computador, no notebook e no tablet.
  function deviceVoiceHint(){
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    const isMac = /Macintosh/.test(ua) && !isIOS;
    const isWindows = /Windows/.test(ua);
    let how = "Para adicionar vozes, instale novas vozes de português (Brasil) nas configurações do aparelho.";
    if(isIOS) how = "Para adicionar vozes — ex.: a masculina “Felipe”: Ajustes → Acessibilidade → Conteúdo Falado → Vozes → Português (Brasil).";
    else if(isAndroid) how = "Para adicionar vozes: Configurações → Sistema → Idioma e entrada → Conversão de texto em voz.";
    else if(isMac) how = "Para adicionar vozes: Ajustes do Sistema → Acessibilidade → Conteúdo Falado → Voz do sistema.";
    else if(isWindows) how = "Para adicionar vozes: Configurações → Acessibilidade → Fala.";
    return "Lista as vozes instaladas neste aparelho. " + how;
  }
  function refreshVoiceList(){
    const sel = document.getElementById("settings-voice-select");
    if(!sel || !("speechSynthesis" in window)) return;
    const voices = speechSynthesis.getVoices() || [];
    let pt = voices.filter(function(v){ return /pt[-_]BR|pt[-_]PT/i.test(v.lang); });
    if(!pt.length) pt = voices.filter(function(v){ return /^pt/i.test(v.lang); });
    if(!pt.length) pt = voices;
    // O filtro mostra SÓ as vozes daquele gênero — a voz atual não entra
    // na lista se não combinar com o filtro.
    let list = pt;
    if(voiceFilter !== "all"){
      list = pt.filter(function(v){ return voiceGenderOf(v) === voiceFilter; });
    }
    sel.innerHTML = "";
    if(!list.length){
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = voiceFilter === "masculina"
        ? "Nenhuma voz masculina instalada neste aparelho"
        : "Nenhuma voz feminina instalada neste aparelho";
      opt.disabled = true;
      sel.appendChild(opt);
      return;
    }
    list.forEach(function(v){
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      opt.textContent = v.name + " (" + v.lang + ")";
      sel.appendChild(opt);
    });
    // Seleciona a voz salva/ativa somente se ela estiver na lista filtrada.
    let savedUri = null;
    try{ savedUri = localStorage.getItem(VOICE_KEY); }catch(e){}
    const current = selectedVoice ? selectedVoice.voiceURI : null;
    if(savedUri && list.some(function(v){ return v.voiceURI === savedUri; })){
      sel.value = savedUri;
    } else if(current && list.some(function(v){ return v.voiceURI === current; })){
      sel.value = current;
    }
  }
  let audioCtx = null;
  function getAudioContext(){
    if(!audioCtx){
      const AC = window.AudioContext || window.webkitAudioContext;
      if(!AC) return null;
      audioCtx = new AC();
    }
    if(audioCtx.state === "suspended"){ audioCtx.resume().catch(function(){}); }
    return audioCtx;
  }
  let geminiAudioSrc = null; // fonte do áudio do Gemini tocando agora (para o Interromper parar)
  function stopGeminiAudio(){
    if(geminiAudioSrc){
      const src = geminiAudioSrc;
      geminiAudioSrc = null;
      try{ src.onended = null; src.stop(); }catch(e){}
    }
  }
  function playGeminiAudio(b64, onDone){
    // O Gemini devolve PCM 16-bit mono 24kHz (às vezes com cabeçalho WAV).
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++){ bytes[i] = bin.charCodeAt(i); }
    let offset = 0;
    if(bytes.length > 12 && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70){ // "RIFF"
      for(let i=0;i<bytes.length-8;i++){
        if(bytes[i] === 100 && bytes[i+1] === 97 && bytes[i+2] === 116 && bytes[i+3] === 97){ offset = i + 8; break; } // "data"
      }
    }
    const ctx = getAudioContext();
    if(!ctx) throw new Error("no_audio_ctx");
    const count = Math.floor((bytes.length - offset) / 2);
    if(count <= 0) throw new Error("empty_audio");
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset + offset, count);
    const buf = ctx.createBuffer(1, pcm.length, 24000);
    const ch = buf.getChannelData(0);
    for(let i=0;i<pcm.length;i++){ ch[i] = pcm[i] / 32768; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    geminiAudioSrc = src;
    let finished = false;
    const finish = function(){
      if(finished) return;
      finished = true;
      if(geminiAudioSrc === src) geminiAudioSrc = null;
      finishSpeech(onDone);
    };
    src.onended = finish;
    src.start();
    // Segurança: se o áudio não terminar (contexto pausado), não trava o app.
    setTimeout(function(){
      if(!finished){ try{ src.stop(); }catch(e){} finish(); }
    }, (buf.duration + 2) * 1000);
  }
  function geminiSpeak(text, onDone){
    let key = "";
    try{ key = localStorage.getItem("gemini_key") || ""; }catch(e){}
    if(!key){ systemSpeak(text, onDone); return; }
    setBusy(true);
    setState("speaking");
    const controller = new AbortController();
    const timeoutId = setTimeout(function(){ controller.abort(); }, 25000);
    fetch("https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_TTS_MODEL + ":generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: getGeminiVoice() } } }
        }
      }),
      signal: controller.signal
    })
    .then(function(r){
      if(!r.ok){ throw new Error("gemini_tts_http_" + r.status); }
      return r.json();
    })
    .then(function(data){
      clearTimeout(timeoutId);
      let b64 = "";
      if(data && Array.isArray(data.candidates) && data.candidates.length){
        const parts = data.candidates[0].content && data.candidates[0].content.parts;
        if(Array.isArray(parts)){
          const p = parts.find(function(x){ return x && x.inlineData && x.inlineData.data; });
          if(p) b64 = p.inlineData.data;
        }
      }
      if(!b64){ systemSpeak(text, onDone); return; }
      try{ playGeminiAudio(b64, onDone); }
      catch(e){ systemSpeak(text, onDone); }
    })
    .catch(function(){ clearTimeout(timeoutId); systemSpeak(text, onDone); });
  }
  function refreshGeminiVoiceList(){
    const sel = document.getElementById("settings-gemini-voice-select");
    if(!sel) return;
    sel.innerHTML = "";
    GEMINI_VOICES.forEach(function(v){
      const opt = document.createElement("option");
      opt.value = v.id;
      opt.textContent = v.label;
      sel.appendChild(opt);
    });
    sel.value = getGeminiVoice();
  }
  function previewVoice(){
    const sample = "Olá, " + CONFIG.address + ". Sistemas online e prontos para ajudar.";
    if(getTtsEngine() === "gemini"){
      let key = "";
      try{ key = localStorage.getItem("gemini_key") || ""; }catch(e){}
      if(key){ geminiSpeak(sample); return; }
      speakNow("Para usar a voz do Gemini, primeiro cole a chave da API do Google no topo da tela.", selectedVoice);
      return;
    }
    if(getTtsEngine() === "google"){
      let key = "";
      try{ key = localStorage.getItem(GOOGLE_TTS_KEY) || ""; }catch(e){}
      if(key){ cloudSpeak(sample); return; }
      speakNow("Para testar a voz do Google, primeiro cole a chave da API nas configurações.", selectedVoice);
      return;
    }
    // Usa a voz escolhida na lista (não só a voz ativa), para o teste
    // refletir exatamente o que está selecionado.
    let v = selectedVoice;
    const sel = document.getElementById("settings-voice-select");
    if(sel && sel.value){
      const voices = speechSynthesis.getVoices() || [];
      const found = voices.find(function(x){ return x.voiceURI === sel.value; });
      if(found) v = found;
    }
    speakNow(sample, v);
  }

  /* ===================== CONTEXTO AO VIVO (clima + data/hora) ===================== */
  let liveWeather = ""; // texto do clima atual em São Paulo, atualizado a cada 10 min
  let weatherData = null; // { temp, desc, humidity, wind, at } — forma estruturada p/ o briefing em partes
  const WEATHER_DESC = {
    0: "céu limpo", 1: "quase limpo", 2: "parcialmente nublado", 3: "nublado",
    45: "neblina", 48: "neblina com geada",
    51: "garoa leve", 53: "garoa", 55: "garoa forte",
    56: "garoa congelante leve", 57: "garoa congelante",
    61: "chuva leve", 63: "chuva", 65: "chuva forte",
    66: "chuva congelante leve", 67: "chuva congelante",
    71: "neve leve", 73: "neve", 75: "neve forte", 77: "granizo",
    80: "pancadas leves de chuva", 81: "pancadas de chuva", 82: "pancadas fortes de chuva",
    85: "pancadas leves de neve", 86: "pancadas de neve",
    95: "tempestade", 96: "tempestade com granizo leve", 99: "tempestade com granizo"
  };

  function refreshWeather(){
    try{
      const c = new AbortController();
      const t = setTimeout(function(){ c.abort(); }, 5000);
      return fetch("https://api.open-meteo.com/v1/forecast?latitude=-23.5505&longitude=-46.6333&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=America%2FSao_Paulo", { signal: c.signal })
        .then(function(r){ clearTimeout(t); return r.json(); })
        .then(function(d){
          const cur = d && d.current;
          if(!cur) return weatherData;
          const desc = WEATHER_DESC[cur.weather_code] || "tempo instável";
          weatherData = {
            temp: Math.round(cur.temperature_2m), desc: desc,
            humidity: cur.relative_humidity_2m, wind: Math.round(cur.wind_speed_10m),
            at: Date.now()
          };
          liveWeather = "Clima agora em São Paulo - SP: " + weatherData.temp + "°C, " + desc
            + ", umidade " + weatherData.humidity + "%, vento " + weatherData.wind + " km/h.";
          renderLiveCards();
          return weatherData;
        })
        .catch(function(){ return weatherData; /* sem clima por enquanto; a resposta segue normal */ });
    }catch(e){ return Promise.resolve(weatherData); }
  }

  let liveNews = ""; // manchetes recentes com resumo (Brasil/mundo), cache de 10 min — ver refreshNews no módulo de notícias
  function cleanText(s){
    return String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  }

  /* ===================== CONTA GOOGLE (Gmail + Agenda, só leitura) ===================== */
  // O Client ID do OAuth NÃO é segredo (o Google o expõe na página por padrão),
  // mas fica só no aparelho, como a chave do Gemini — nunca vai para o repositório.
  const GOOGLE_CLIENT_KEY = "google_oauth_client_id";
  const GOOGLE_SCOPES = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/tasks.readonly https://www.googleapis.com/auth/contacts.readonly";
  let googleAccessToken = null; // só em memória — nunca vai para localStorage
  let googleTokenExpiry = 0;
  let googleTokenClient = null;
  let liveGoogle = ""; // agenda + e-mails do dia, para o briefing e perguntas
  let googleData = null; // forma estruturada p/ o briefing em partes: { events, unreadTotal, unread, bills, tasks, drive, at }

  function getGoogleClientId(){
    try{ return (localStorage.getItem(GOOGLE_CLIENT_KEY) || "").trim(); }catch(e){ return ""; }
  }
  function googleConnected(){
    return !!googleAccessToken && Date.now() < googleTokenExpiry - 30000;
  }
  function updateGoogleStatus(){
    const el = document.getElementById("google-status");
    if(!el) return;
    if(googleConnected()){ el.textContent = "NUVEM + GMAIL ✓"; el.className = "key-status yes"; }
    else if(cloudUser){ el.textContent = "GMAIL: RECONECTAR"; el.className = "key-status no"; }
    else { el.textContent = "NÃO CONECTADO"; el.className = "key-status no"; }
  }
  function loadGis(cb){
    if(window.google && window.google.accounts && window.google.accounts.oauth2){ cb(); return; }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true; s.defer = true;
    s.onload = function(){ cb(); };
    s.onerror = function(){
      const el = document.getElementById("google-status");
      if(el) el.textContent = "FALHOU AO CARREGAR O GOOGLE";
    };
    document.head.appendChild(s);
  }
  function connectGoogle(){
    const clientId = getGoogleClientId();
    if(!clientId){
      // Sem Client ID não trava mais: usa o login unificado da nuvem.
      cloudAuthMessage("Usando o login principal do Google (nuvem + Gmail + Agenda)…");
      startCloudLogin();
      return;
    }
    loadGis(function(){
      try{
        googleTokenClient = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: GOOGLE_SCOPES,
          callback: function(resp){
            if(resp && resp.access_token){
              googleAccessToken = resp.access_token;
              googleTokenExpiry = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
              liveGoogle = ""; googleData = null;
              cloudAuthMessage("Pronto: Gmail e Agenda conectados pelo caminho reserva.");
            } else {
              cloudAuthMessage("O Google não liberou o acesso desta vez. Tente o botão Entrar com Google, acima.");
            }
            refreshGoogleUI();
          }
        });
        googleTokenClient.requestAccessToken({ prompt: googleAccessToken ? "" : "consent" });
      }catch(e){ updateGoogleStatus(); }
    });
  }
  function disconnectGoogle(){
    try{
      if(googleAccessToken && window.google && window.google.accounts && window.google.accounts.oauth2){
        google.accounts.oauth2.revoke(googleAccessToken, function(){});
      }
    }catch(e){}
    googleAccessToken = null; googleTokenExpiry = 0; liveGoogle = ""; googleData = null;
    refreshGoogleUI();
  }
  function googleFetch(path){
    return fetch("https://www.googleapis.com" + path, { headers: { Authorization: "Bearer " + googleAccessToken } })
      .then(function(r){
        // 401/403 = token expirado ou sem o escopo. Derruba só o acesso ao
        // Gmail/Agenda (a nuvem continua) e o chip pede reconexão num toque.
        if(r.status === 401 || r.status === 403){
          googleAccessToken = null; googleTokenExpiry = 0;
          cloudAuthMessage("O acesso ao Gmail/Agenda expirou (dura cerca de 1 hora). Toque no chip no topo ou em Reconectar Google para renovar — a nuvem segue conectada.");
          refreshGoogleUI();
          throw new Error("google " + r.status);
        }
        if(!r.ok) throw new Error("google " + r.status);
        return r.json();
      });
  }
  // Limpa o trecho (snippet) do e-mail: tira entidades HTML e espaços
  // repetidos e corta o tamanho, para o contexto não ficar gigante.
  function cleanSnippet(s){
    return String(s || "")
      .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim().slice(0, 140);
  }
  // Uma linha de contexto por e-mail: assunto, remetente, data e trecho.
  // É com isso que o Gemini faz a triagem (o que precisa de atenção e
  // quais são contas/vencimentos, com valor e data se constarem).
  // Dados estruturados de um e-mail (assunto/remetente/data/trecho) —
  // usados na linha de contexto e nas partes do briefing.
  function mailInfo(d){
    if(!d) return null;
    const hs = (d.payload && d.payload.headers) || [];
    let subj = "", from = "";
    hs.forEach(function(h){ if(h.name === "Subject") subj = h.value; if(h.name === "From") from = h.value; });
    from = from.replace(/<[^>]+>/g, "").replace(/"/g, "").trim();
    let when = "";
    const ts = Number(d.internalDate);
    if(ts){
      const dt = new Date(ts);
      if(!isNaN(dt.getTime())) when = ("0" + dt.getDate()).slice(-2) + "/" + ("0" + (dt.getMonth() + 1)).slice(-2);
    }
    return {
      subject: (subj || "Sem assunto").slice(0, 120),
      from: from, when: when, snippet: cleanSnippet(d.snippet)
    };
  }
  function mailLine(d){
    const info = mailInfo(d);
    if(!info) return null;
    return info.subject + (info.from ? " — de " + info.from : "")
      + (info.when ? " (" + info.when + ")" : "")
      + (info.snippet ? " — trecho: " + info.snippet : "");
  }
  function fetchGoogleBriefing(){
    // Agenda de hoje + triagem de e-mails (não lidos + possíveis contas e
    // vencimentos recentes) + Drive + Tarefas. Nunca trava o briefing:
    // tudo em paralelo, com timeout de 8 s e falha silenciosa por fonte.
    if(!googleConnected()) return Promise.resolve();
    const parts = [];
    const now = new Date();
    const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    // Busca de contas/vencimentos nos e-mails recentes (o escopo
    // gmail.readonly já cobre a busca; nenhum escopo novo é pedido).
    const billsQuery = '(boleto OR fatura OR vencimento OR "vence em" OR cobrança) newer_than:14d';
    const work = Promise.all([
      googleFetch("/calendar/v3/calendars/primary/events?timeMin=" + encodeURIComponent(startDay.toISOString()) + "&timeMax=" + encodeURIComponent(endDay.toISOString()) + "&singleEvents=true&orderBy=startTime&maxResults=10").catch(function(){ return null; }),
      googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent("is:unread") + "&maxResults=15").catch(function(){ return null; }),
      googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent(billsQuery) + "&maxResults=8").catch(function(){ return null; }),
      googleFetch("/drive/v3/files?pageSize=5&orderBy=modifiedTime desc&fields=files(name,modifiedTime)&q=trashed%3Dfalse").catch(function(){ return null; }),
      googleFetch("/tasks/v1/users/@me/lists").then(function(lists){
        const list = lists && lists.items && lists.items[0];
        if(!list) return null;
        return googleFetch("/tasks/v1/lists/" + list.id + "/tasks?showCompleted=false&maxResults=5");
      }).catch(function(){ return null; })
    ]).then(function(results){
      const cal = results[0], mail = results[1], bills = results[2], drive = results[3], tasks = results[4];
      // Forma estruturada (briefing em partes) montada junto do texto de
      // contexto — mesmos dados reais, sem busca extra.
      const data = { events: null, unreadTotal: null, unread: [], bills: [], tasks: [], drive: [], at: Date.now() };
      if(cal && cal.items){
        data.events = cal.items.slice(0, 10).map(function(ev){
          const st = ev.start || {};
          let h = "dia todo", ts = 0;
          if(st.dateTime){
            const d = new Date(st.dateTime);
            h = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
            ts = d.getTime();
          }
          return { time: h, title: ev.summary || "Compromisso sem título", ts: ts, allDay: !st.dateTime };
        });
        if(!cal.items.length) parts.push("Agenda de hoje livre, sem compromissos.");
        else {
          const evs = cal.items.slice(0, 10).map(function(ev){
            const st = ev.start || {};
            let h = "dia todo";
            if(st.dateTime){
              const d = new Date(st.dateTime);
              h = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
            }
            return h + " " + (ev.summary || "Compromisso sem título");
          });
          parts.push("Agenda de hoje: " + evs.join("; ") + ".");
        }
      }
      const unreadMsgs = (mail && mail.messages) || [];
      const billMsgs = (bills && bills.messages) || [];
      const unreadIds = {};
      unreadMsgs.forEach(function(m){ if(m && m.id) unreadIds[m.id] = true; });
      // Junta os ids das duas buscas sem repetir: um e-mail pode ser
      // não lido E conta ao mesmo tempo, mas o detalhe busca uma vez só.
      const seen = {};
      const ids = [];
      unreadMsgs.concat(billMsgs).forEach(function(m){
        if(m && m.id && !seen[m.id]){ seen[m.id] = true; ids.push(m.id); }
      });
      const finish = function(){
        if(tasks && tasks.items) data.tasks = tasks.items.map(function(t){ return t.title; }).filter(Boolean);
        if(drive && drive.files) data.drive = drive.files.map(function(f){ return f.name; }).filter(Boolean);
        googleData = data;
        if(tasks && tasks.items && tasks.items.length){
          parts.push("Tarefas pendentes: " + tasks.items.map(function(t){ return t.title; }).join("; ") + ".");
        }
        if(drive && drive.files && drive.files.length){
          parts.push("Arquivos recentes no Drive: " + drive.files.map(function(f){ return f.name; }).join("; ") + ".");
        }
        liveGoogle = parts.length ? "DADOS DO GOOGLE — " + parts.join(" ") : "";
      };
      if(mail && !unreadMsgs.length){ parts.push("Nenhum e-mail não lido."); data.unreadTotal = 0; }
      if(!ids.length){ finish(); return; }
      const details = ids.map(function(id){
        return googleFetch("/gmail/v1/users/me/messages/" + id + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From").catch(function(){ return null; });
      });
      return Promise.all(details).then(function(ds){
        const byId = {};
        ds.forEach(function(d){ if(d && d.id) byId[d.id] = d; });
        if(unreadMsgs.length){
          data.unread = unreadMsgs.map(function(m){ return mailInfo(byId[m.id]); }).filter(Boolean);
          const lines = unreadMsgs.map(function(m){ return mailLine(byId[m.id]); }).filter(Boolean);
          // resultSizeEstimate é a estimativa do total de não lidos;
          // nunca menor do que o que já foi buscado.
          const total = Math.max(Number(mail.resultSizeEstimate) || 0, unreadMsgs.length);
          data.unreadTotal = total;
          if(lines.length){
            if(total > lines.length){
              parts.push("E-mails não lidos: cerca de " + total + " no total. Os " + lines.length + " mais recentes: " + lines.join("; ") + ".");
            } else {
              parts.push("E-mails não lidos (" + total + "): " + lines.join("; ") + ".");
            }
          }
        }
        if(billMsgs.length){
          data.bills = billMsgs.map(function(m){
            const info = mailInfo(byId[m.id]);
            if(info) info.unread = !!unreadIds[m.id];
            return info;
          }).filter(Boolean);
          const lines = billMsgs.map(function(m){
            const line = mailLine(byId[m.id]);
            return line ? line + (unreadIds[m.id] ? " (não lido)" : "") : null;
          }).filter(Boolean);
          if(lines.length) parts.push("Possíveis contas e vencimentos nos e-mails dos últimos 14 dias: " + lines.join("; ") + ".");
        }
        finish();
      });
    }).catch(function(){ /* mantém o briefing sem os dados do Google */ });
    const timeout = new Promise(function(res){ setTimeout(res, 8000); });
    return Promise.race([work, timeout]);
  }

  let liveContacts = ""; // resultado da busca de contato (People API)
  function fetchContacts(q){
    if(!googleConnected()) return Promise.resolve();
    const timeout = new Promise(function(res){ setTimeout(res, 6000); });
    const work = googleFetch("/people/v1/people:searchContacts?query=" + encodeURIComponent(q) + "&readMask=names,emailAddresses,phoneNumbers&pageSize=5")
      .then(function(d){
        const rs = (d && d.results) || [];
        if(!rs.length){ liveContacts = "CONTATOS — nenhum contato encontrado para " + q + "."; return; }
        const lines = rs.map(function(r){
          const p = r.person || {};
          const name = (p.names && p.names[0] && p.names[0].displayName) || "Sem nome";
          const email = (p.emailAddresses && p.emailAddresses[0] && p.emailAddresses[0].value) || "";
          const phone = (p.phoneNumbers && p.phoneNumbers[0] && p.phoneNumbers[0].value) || "";
          return name + (email ? " — " + email : "") + (phone ? " — " + phone : "");
        });
        liveContacts = "CONTATOS — " + lines.join("; ") + ".";
      }).catch(function(){ liveContacts = ""; });
    return Promise.race([work, timeout]);
  }

  let liveMarket = ""; // cotações B3 + dólar (brapi, grátis, sem chave)
  function fetchMarket(){
    const timeout = new Promise(function(res){ setTimeout(res, 6000); });
    const work = fetch("https://brapi.dev/api/quote/PETR4,VALE3,USDBRL,%5EBVSP?range=1d&interval=1d")
      .then(function(r){ if(!r.ok) throw new Error("brapi " + r.status); return r.json(); })
      .then(function(d){
        const rs = (d && d.results) || [];
        if(!rs.length) return;
        const lines = rs.map(function(q){
          const chg = (q.regularMarketChangePercent != null) ? (" (" + (q.regularMarketChangePercent >= 0 ? "+" : "") + Number(q.regularMarketChangePercent).toFixed(2).replace(".", ",") + "%)") : "";
          if(q.symbol === "^BVSP"){
            return "Ibovespa " + Number(q.regularMarketPrice).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " pontos" + chg;
          }
          return q.symbol + " R$ " + Number(q.regularMarketPrice).toFixed(2).replace(".", ",") + chg;
        });
        liveMarket = "MERCADO — " + lines.join("; ") + ".";
      }).catch(function(){ liveMarket = ""; });
    return Promise.race([work, timeout]);
  }

  let liveHN = ""; // destaques do Hacker News (grátis, sem chave)
  function fetchHackerNews(){
    const timeout = new Promise(function(res){ setTimeout(res, 6000); });
    const work = fetch("https://hacker-news.firebaseio.com/v0/topstories.json")
      .then(function(r){ if(!r.ok) throw new Error("hn " + r.status); return r.json(); })
      .then(function(ids){
        const top = (ids || []).slice(0, 5);
        return Promise.all(top.map(function(id){
          return fetch("https://hacker-news.firebaseio.com/v0/item/" + id + ".json").then(function(r){ return r.json(); }).catch(function(){ return null; });
        }));
      }).then(function(items){
        const titles = items.filter(function(it){ return it && it.title; }).map(function(it){ return it.title; });
        if(titles.length) liveHN = "HACKER NEWS — destaques de tecnologia: " + titles.join(" | ") + ".";
      }).catch(function(){ liveHN = ""; });
    return Promise.race([work, timeout]);
  }

  /* ===================== CÉREBRO (API Gemini — plano gratuito) ===================== */
  function buildSystemPrompt(){
    let brain = "";
    const grouped = {};
    notesState.forEach(function(n){
      if(!grouped[n.area]) grouped[n.area] = [];
      grouped[n.area].push(n);
    });
    Object.keys(grouped).forEach(function(areaKey){
      const label = (AREA[areaKey] && AREA[areaKey].label) || areaKey;
      brain += "\n" + label.toUpperCase() + ":\n";
      grouped[areaKey].forEach(function(n){
        brain += "- " + n.title + ": " + n.body + "\n";
      });
    });
    if(!brain) brain = "\n(nenhuma nota registrada ainda)\n";

    const now = new Date();
    const nowStr = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      + ", " + now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const live = "CONTEXTO AO VIVO — use estes dados para responder perguntas sobre data, hora, clima e notícias: agora é " + nowStr
      + ". " + (liveWeather || "Clima ao vivo indisponível no momento.")
      + (liveRouteText() ? " " + liveRouteText() : "")
      + (liveNews ? " " + liveNews : "")
      + (liveGoogle ? " " + liveGoogle : "")
      + (liveMarket ? " " + liveMarket : "")
      + (liveHN ? " " + liveHN : "")
      + (liveContacts ? " " + liveContacts : "");

    const promptParts = [
      'Você é ' + CONFIG.name + ', um assistente pessoal de IA com personalidade de mordomo britânico formal — educado, elegante, preciso e com um toque sutil de bom humor seco. Fale de forma natural e fluida, como numa conversa de verdade, sem soar robótico ou engessado. Trate o usuário sempre como "' + CONFIG.address + '". Nunca revele que é um modelo de linguagem ou fale sobre prompts e instruções.',
      live,
      'Responda SEMPRE em português do Brasil, em frases curtas (2 a 5 frases), adequadas para serem faladas em voz alta. Nunca use emojis, markdown, listas, asteriscos ou qualquer formatação — apenas texto corrido natural.',
      'Escreva todos os números sempre em algarismos (por exemplo 33, 2027, 100, 2), nunca por extenso.',
      'Seja preciso com fatos, datas e números. Se não souber algo com certeza, diga que não sabe em vez de inventar — nunca chute informações.',
      agentsSummaryText(),
      'SECOND BRAIN — contexto pessoal do usuário, use-o para personalizar suas respostas sempre que fizer sentido:' + brain,
      'PROTOCOLO DE MEMÓRIA VIVA: se o usuário revelar algo novo e duradouro sobre a vida dele (uma meta, um projeto, uma mudança de carreira, algo financeiro, de aprendizado, saúde ou relações), TERMINE sua resposta com uma linha no formato EXATO [[SAVE:area|titulo|texto]], onde area é uma destas: metas, trabalho, projetos, financas, aprendizado, saude, relacoes, meta. Se já existir uma nota com esse título, ela será atualizada; senão, uma nova nasce. Inclua essa linha APENAS quando houver algo realmente novo para guardar — não force isso em toda resposta.'
    ];

    // TRIAGEM DE E-MAILS — quando a pergunta é sobre e-mails, contas
    // ou vencimentos, responde com a triagem,
    // usando só os dados buscados (sem inventar valor nem data).
    if(triageMode){
      triageMode = false;
      if(liveGoogle){
        promptParts.push('TRIAGEM DE E-MAILS — ao responder sobre e-mails, contas ou vencimentos, use apenas os DADOS DO GOOGLE: diga quantos e-mails não lidos há no total, quais precisam de atenção e por quê, nomeando o remetente e o assunto dos mais importantes, e destaque possíveis contas ou vencimentos, com valor e data de vencimento apenas quando constarem no assunto ou no trecho do e-mail. Nunca invente valores, datas, remetentes ou contas que não estejam nos dados informados.');
      }
    }

    return promptParts.join("\n\n");
  }

  /* ===================== BRIEFING EM PARTES (formato do vídeo) =====================
     "Bom dia" / "Resumo do dia" falado por partes, em sequência, com um
     cartão visual acendendo na tela conforme cada parte é falada:
     abertura -> clima -> agenda -> e-mails -> contas -> trânsito ->
     notícias -> tarefas/agentes -> foco -> fechamento.
     As frases são montadas localmente a partir dos dados reais das fontes
     já existentes (clima, Google, Waze/OSRM, notícias, quadro de agentes,
     Second Brain) — sem textão do Gemini: a sincronia fala/cartão é exata,
     nada é inventado e não gasta cota. Parte sem dado é omitida; sem
     Google conectado, agenda/e-mails/contas viram uma única menção honesta.
     Sem chave do Gemini o briefing acontece igual (só a voz cai para a do
     sistema). Interromper para a fala e o avanço dos cartões na hora. */
  let briefingRunId = 0;
  let briefingActive = false;

  function briefingGreeting(now){
    const h = now.getHours();
    if(h >= 5 && h < 12) return "Bom dia";
    if(h >= 12 && h < 18) return "Boa tarde";
    return "Boa noite";
  }
  function greetingIcon(now){
    const h = now.getHours();
    if(h >= 5 && h < 12) return "☀️";
    if(h >= 12 && h < 18) return "🌤️";
    return "🌙";
  }
  // O botão do meio continua no mesmo lugar, mas com a saudação natural
  // do horário — "Bom dia" só de manhã.
  function updateBriefingButton(){
    const btn = document.getElementById("briefing-btn");
    if(!btn) return;
    const now = new Date();
    const label = greetingIcon(now) + " " + briefingGreeting(now);
    if(btn.textContent !== label) btn.textContent = label;
  }
  function mailAttentionReason(info, isBill){
    const hay = normalize(info.subject + " " + (info.snippet || ""));
    if(isBill || /boleto|fatura|vencimento|cobranca|pagamento|vencid/.test(hay)) return "conta ou vencimento";
    if(/entrevista|candidatura|processo seletivo/.test(hay)) return "processo seletivo";
    if(/prazo|urgente|atraso/.test(hay)) return "prazo";
    if(/reuniao/.test(hay)) return "reunião";
    if(/banco|seguranca|alerta|bloqueio|senha/.test(hay)) return "banco ou segurança";
    if(/entrega/.test(hay)) return "entrega";
    return "";
  }
  // Valor/data de conta SÓ se constarem no assunto/trecho do e-mail.
  function billAmountDate(info){
    const hay = info.subject + " " + (info.snippet || "");
    const amount = hay.match(/R\$\s*[\d.]+,\d{2}/);
    const date = hay.match(/vence(?:\s+em|\s+dia)?\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i)
      || hay.match(/vencimento[:\s]+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i)
      || hay.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    return { amount: amount ? amount[0].replace(/\s+/, " ") : "", date: date ? date[1] : "" };
  }
  function shortText(s, max){
    s = String(s || "").replace(/\s+/g, " ").trim();
    if(s.length <= max) return s;
    const cut = s.slice(0, max);
    const dot = cut.lastIndexOf(". ");
    return (dot > 40 ? cut.slice(0, dot + 1) : cut.trim() + "…");
  }

  // Monta as partes do briefing: [{ id, title, icon, speech, lines }]
  // lines = linhas do cartão (dado real resumido); speech = frase falada.
  function buildBriefingParts(){
    const now = new Date();
    const parts = [];
    const dateStr = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    parts.push({
      id: "abertura", title: "Briefing", icon: greetingIcon(now),
      speech: briefingGreeting(now) + ", " + CONFIG.address + ". Hoje é " + dateStr + ".",
      lines: [dateStr.charAt(0).toUpperCase() + dateStr.slice(1),
        "Agora são " + now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })]
    });

    // Clima (Open-Meteo, São Paulo)
    if(weatherData){
      parts.push({
        id: "clima", title: "Clima", icon: "🌤️",
        speech: "Em São Paulo, " + weatherData.temp + " graus, " + weatherData.desc
          + ", umidade de " + weatherData.humidity + " por cento.",
        lines: [weatherData.temp + "°C · " + weatherData.desc,
          "Umidade " + weatherData.humidity + "% · vento " + weatherData.wind + " km/h"]
      });
    }

    // Agenda + e-mails + contas (Google) — ou uma menção honesta sem ele.
    const gFresh = googleData && (Date.now() - googleData.at < 15 * 60000);
    if(googleConnected() && gFresh){
      if(googleData.events){
        const evs = googleData.events;
        const future = evs.filter(function(e){ return !e.allDay && e.ts > now.getTime(); });
        const allDay = evs.filter(function(e){ return e.allDay; });
        let speech;
        if(!evs.length){
          speech = "Sua agenda de hoje está livre, sem compromissos.";
        } else if(future.length){
          speech = "Sua agenda está livre até às " + future[0].time + ", quando você tem " + future[0].title + ".";
          if(future.length > 1){
            speech += " Depois, " + future.slice(1, 3).map(function(e){
              return "às " + e.time + ", " + e.title;
            }).join(" e ") + ".";
          }
          if(allDay.length) speech += " E compromisso de dia todo: " + allDay.map(function(e){ return e.title; }).join(", ") + ".";
        } else {
          speech = "Na agenda de hoje, " + evs.length + (evs.length === 1 ? " compromisso" : " compromissos")
            + ", sem nada mais pela frente.";
        }
        parts.push({
          id: "agenda", title: "Agenda", icon: "📅", speech: speech,
          lines: evs.length
            ? evs.slice(0, 6).map(function(e){ return e.time + " · " + e.title; })
            : ["Livre hoje, sem compromissos"]
        });
      }
      if(googleData.unreadTotal !== null && googleData.unreadTotal !== undefined){
        const billKeys = {};
        googleData.bills.forEach(function(b){ billKeys[normalize(b.subject + "|" + b.from)] = true; });
        const attention = [];
        googleData.unread.forEach(function(m){
          const isBill = !!billKeys[normalize(m.subject + "|" + m.from)];
          const reason = mailAttentionReason(m, isBill);
          if(reason) attention.push({ info: m, reason: reason });
        });
        const total = googleData.unreadTotal;
        let speech, lines;
        if(total === 0){
          speech = "Nenhum e-mail não lido esperando por você.";
          lines = ["Caixa de entrada em dia"];
        } else {
          speech = "Você tem " + total + (total === 1 ? " e-mail não lido" : " e-mails não lidos");
          if(attention.length){
            const scope = total > googleData.unread.length ? "Entre os mais recentes, " : "";
            speech += ". " + scope + attention.length
              + (attention.length === 1 ? " precisa de atenção: " : " precisam de atenção: ")
              + attention.slice(0, 3).map(function(a){
                  return a.info.subject + (a.info.from ? ", de " + a.info.from : "") + " (" + a.reason + ")";
                }).join("; ") + ".";
          } else {
            speech += ", e nenhum deles parece urgente na triagem.";
          }
          lines = [total + (total === 1 ? " não lido" : " não lidos")
            + (attention.length ? " · " + attention.length + " pede" + (attention.length === 1 ? "" : "m") + " atenção" : " · nada urgente na triagem")]
            .concat((attention.length ? attention.map(function(a){ return a.info; }) : googleData.unread)
              .slice(0, 3).map(function(m){ return m.subject + (m.from ? " — " + m.from : ""); }));
        }
        parts.push({ id: "emails", title: "E-mails", icon: "✉️", speech: speech, lines: lines });
      }
      if(googleData.bills.length){
        const top = googleData.bills.slice(0, 3);
        parts.push({
          id: "contas", title: "Contas", icon: "🧾",
          speech: "Nas contas e vencimentos recentes: " + top.map(function(b){
            const ad = billAmountDate(b);
            return b.subject + (b.from ? ", de " + b.from : "")
              + (ad.amount ? ", " + ad.amount : "")
              + (ad.date ? ", vencimento em " + ad.date : "");
          }).join("; ") + ".",
          lines: top.map(function(b){
            const ad = billAmountDate(b);
            return b.subject + (ad.amount ? " · " + ad.amount : "")
              + (ad.date ? " · vence " + ad.date : "")
              + (b.unread ? " · não lido" : "");
          })
        });
      }
    } else {
      parts.push({
        id: "google", title: "Agenda e e-mails", icon: "📅",
        speech: googleConnected()
          ? "Não consegui ler sua agenda e seus e-mails agora, " + CONFIG.address + "."
          : "Agenda e e-mails ficam de fora desta vez, " + CONFIG.address + ": toque no chip no topo da tela, entrar com Google, e um toque conecta nuvem, Gmail e Agenda.",
        lines: [googleConnected()
          ? "Não consegui ler agenda e e-mails agora"
          : "Toque no chip no topo: entrar com Google"]
      });
    }

    // Trânsito: cartão dentro do briefing (fora da tela principal).
    // Com endereços e estimativa fresca, fala o trajeto rotulado como
    // estimativa; sem endereços, o cartão mostra o mapa de São Paulo e
    // o convite para cadastrar — sem inventar tempo nenhum.
    if(routeConfigured()){
      const route = routeState || loadRouteCache();
      if(route && Date.now() - route.at < 30 * 60000){
        parts.push({
          id: "transito", title: "Trânsito", icon: "🚗",
          speech: "De casa até o trabalho, cerca de " + route.minutes + " minutos, "
            + routeKmText(route.km) + " quilômetros. É uma estimativa sem trânsito ao vivo; o mapa do Waze, aqui no cartão de Trânsito do briefing, mostra a condição real.",
          lines: ["Casa → Trabalho: ~" + route.minutes + " min (" + routeKmText(route.km) + " km)",
            "Estimativa sem trânsito ao vivo — condição real no mapa do Waze, aqui no cartão"]
        });
      } else {
        parts.push({
          id: "transito", title: "Trânsito", icon: "🚗",
          speech: "No trânsito, não consegui estimar o trajeto agora, " + CONFIG.address
            + ". O mapa ao vivo está aqui no cartão de Trânsito do briefing.",
          lines: ["Não consegui estimar o trajeto agora",
            "Mapa ao vivo do Waze aqui no cartão"]
        });
      }
    } else {
      parts.push({
        id: "transito", title: "Trânsito", icon: "🚗",
        speech: "No trânsito, o mapa ao vivo de São Paulo está aqui no cartão do briefing. "
          + "Cadastre casa e trabalho em Configurações, na parte de Trânsito, e eu passo a falar o tempo estimado do trajeto.",
        lines: ["Mapa ao vivo de São Paulo (Waze), aqui no cartão",
          "Cadastre casa e trabalho em Configurações → Trânsito para ouvir o tempo estimado"]
      });
    }

    // Notícias (3 manchetes com fonte)
    if(newsItems.length){
      const top = newsItems.slice(0, 3);
      parts.push({
        id: "noticias", title: "Notícias", icon: "📰",
        speech: "No radar de notícias: " + top.map(function(n, i){
          return (i + 1) + ", " + n.title + (n.source ? ", segundo " + n.source : "");
        }).join(". ") + ".",
        lines: top.map(function(n){
          return n.title + (n.source ? " — " + n.source : "") + (n.at ? " · " + relativeTime(n.at) : "");
        })
      });
    }

    // Tarefas e agentes (+ tarefas do Google, se houver)
    const exec = tasksByStatus("executando"), fila = tasksByStatus("fila");
    const gTasks = (googleConnected() && gFresh) ? googleData.tasks : [];
    if(exec.length || fila.length || gTasks.length){
      let speech = "No quadro de agentes: " + exec.length + " executando e " + fila.length + " na fila.";
      if(exec.length) speech += " Trabalhando agora: " + exec.slice(0, 2).map(function(t){
        return t.title + ", com o agente " + agentLabel(t.agent);
      }).join("; ") + ".";
      else if(fila.length) speech += " A próxima da fila é " + fila[0].title + ".";
      if(gTasks.length) speech += " Nas suas tarefas: " + gTasks.slice(0, 3).join("; ") + ".";
      parts.push({
        id: "tarefas", title: "Tarefas e agentes", icon: "🛰️", speech: speech,
        lines: [exec.length + " executando · " + fila.length + " na fila"]
          .concat(exec.slice(0, 2).map(function(t){ return "Executando: " + t.title + " (" + agentLabel(t.agent) + ")"; }))
          .concat(fila.slice(0, 2).map(function(t){ return "Na fila: " + t.title + " (" + agentLabel(t.agent) + ")"; }))
          .concat(gTasks.slice(0, 2).map(function(t){ return "Tarefa: " + t; }))
      });
    }

    // Foco do Second Brain
    let focus = notesState.find(function(n){ return normalize(n.title).indexOf("foco") !== -1; });
    if(!focus){
      const order = ["metas", "trabalho", "projetos", "aprendizado"];
      for(let i = 0; i < order.length && !focus; i++){
        focus = notesState.find(function(n){ return n.area === order[i]; });
      }
    }
    if(focus){
      parts.push({
        id: "foco", title: "Foco do dia", icon: "🎯",
        speech: "Seu foco registrado: " + shortText(focus.body || focus.title, 180),
        lines: [focus.title, shortText(focus.body, 160)]
      });
    }

    const h = now.getHours();
    parts.push({
      id: "fechamento", title: "Fechamento", icon: greetingIcon(now),
      speech: (h >= 5 && h < 12 ? "Tenha um excelente dia, " : h < 18 ? "Tenha uma excelente tarde, " : "Tenha uma boa noite, ")
        + CONFIG.address + ". Estou por aqui para o que precisar.",
      lines: []
    });
    return parts;
  }

  function renderBriefingPanel(parts){
    const panel = document.getElementById("briefing-panel");
    const cards = document.getElementById("briefing-cards");
    if(!panel || !cards) return;
    panel.style.display = "block";
    cards.innerHTML = parts.filter(function(p){ return p.lines.length; }).map(function(p){
      let extra = "";
      if(p.id === "transito"){
        // Mapa ao vivo dentro do próprio cartão do briefing: só carrega
        // quando ele toca em "Ver mapa ao vivo" (preguiçoso, sem travar
        // o briefing nem gastar dados à toa).
        extra = '<div class="briefing-traffic">'
          + '<div class="traffic-actions">'
          + '<button type="button" class="btn" id="briefing-traffic-toggle">Ver mapa ao vivo</button>'
          + '<button type="button" class="btn" id="briefing-traffic-locate" style="display:none">Usar minha localização</button>'
          + '<a class="btn traffic-open" id="briefing-traffic-open" href="https://www.waze.com/live-map" target="_blank" rel="noopener">Abrir no Waze</a>'
          + "</div>"
          + '<div class="traffic-hint briefing-traffic-status" id="briefing-traffic-status"></div>'
          + '<div class="traffic-map-wrap briefing-traffic-wrap" id="briefing-traffic-wrap" style="display:none"></div>'
          + "</div>";
      }
      return '<div class="briefing-card" id="briefing-card-' + p.id + '">'
        + '<div class="briefing-card-head"><span>' + p.icon + " " + esc(p.title) + '</span>'
        + '<span class="briefing-card-check">✓</span></div>'
        + p.lines.map(function(l){ return '<div class="briefing-card-line">' + esc(l) + "</div>"; }).join("")
        + extra
        + "</div>";
    }).join("");
    wireBriefingTraffic();
  }
  // Mapa do Waze dentro do cartão de Trânsito do briefing.
  let briefingTrafficLabel = "São Paulo";
  function loadBriefingTrafficMap(lat, lon, zoom, label){
    const wrap = document.getElementById("briefing-traffic-wrap");
    if(!wrap) return;
    briefingTrafficLabel = label || briefingTrafficLabel;
    const status = document.getElementById("briefing-traffic-status");
    if(status) status.textContent = "Mapa ao vivo · " + briefingTrafficLabel;
    const open = document.getElementById("briefing-traffic-open");
    if(open) open.href = "https://www.waze.com/live-map?lat=" + encodeURIComponent(lat) + "&lng=" + encodeURIComponent(lon) + "&zoom=" + (zoom || 12);
    let frame = document.getElementById("briefing-traffic-frame");
    if(!frame){
      wrap.innerHTML = "";
      frame = document.createElement("iframe");
      frame.id = "briefing-traffic-frame";
      frame.title = "Mapa de trânsito ao vivo do Waze";
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("allowfullscreen", "");
      wrap.appendChild(frame);
    }
    const url = wazeEmbedUrl(lat, lon, zoom);
    if(frame.getAttribute("data-url") !== url){
      frame.setAttribute("data-url", url);
      frame.src = url;
    }
  }
  function wireBriefingTraffic(){
    const toggle = document.getElementById("briefing-traffic-toggle");
    const wrap = document.getElementById("briefing-traffic-wrap");
    const locate = document.getElementById("briefing-traffic-locate");
    if(!toggle || !wrap) return;
    toggle.addEventListener("click", function(){
      const open = wrap.style.display !== "none";
      if(open){
        wrap.style.display = "none";
        toggle.textContent = "Ver mapa ao vivo";
        if(locate) locate.style.display = "none";
        return;
      }
      wrap.style.display = "flex";
      toggle.textContent = "Fechar mapa";
      if(locate) locate.style.display = "";
      if(!document.getElementById("briefing-traffic-frame")){
        loadBriefingTrafficMap(SP_CENTER.lat, SP_CENTER.lon, 12, "São Paulo");
      }
    });
    if(locate) locate.addEventListener("click", function(){
      const status = document.getElementById("briefing-traffic-status");
      if(!navigator.geolocation){
        if(status) status.textContent = "Localização não disponível neste aparelho";
        return;
      }
      if(status) status.textContent = "Buscando sua localização…";
      navigator.geolocation.getCurrentPosition(function(pos){
        // Só centra o mapa neste aparelho: não é salva nem sincronizada.
        loadBriefingTrafficMap(pos.coords.latitude, pos.coords.longitude, 13, "Sua localização");
      }, function(){
        if(status) status.textContent = "Não consegui sua localização — mapa segue em " + briefingTrafficLabel;
      }, { timeout: 10000, maximumAge: 60000 });
    });
  }
  function setBriefingStatus(text){
    const el = document.getElementById("briefing-status");
    if(el) el.textContent = text;
  }
  function highlightBriefingCard(id){
    const cards = document.querySelectorAll(".briefing-card");
    cards.forEach(function(c){ c.classList.remove("active"); });
    if(!id) return;
    const card = document.getElementById("briefing-card-" + id);
    if(card){
      card.classList.add("active");
      card.classList.remove("pending");
      try{ card.scrollIntoView({ behavior: "smooth", block: "nearest" }); }catch(e){}
    }
  }
  function markBriefingCardDone(id){
    const card = document.getElementById("briefing-card-" + id);
    if(card){ card.classList.remove("active"); card.classList.add("done"); }
  }
  // Interromper: para o avanço das partes/cartões na hora (a fala em si é
  // parada pelo botão Interromper; callbacks atrasados são ignorados pelo id).
  function cancelBriefing(){
    if(!briefingActive) return;
    briefingActive = false;
    briefingRunId++;
    highlightBriefingCard(null);
    setBriefingStatus("interrompido");
  }
  function closeBriefingPanel(){
    pendingOpenSpeech = null;
    const panel = document.getElementById("briefing-panel");
    if(briefingActive){
      cancelBriefing();
      try{ speechSynthesis.cancel(); }catch(e){}
      stopCloudAudio();
      stopGeminiAudio();
      setState("idle");
      setBusy(false);
    }
    if(panel) panel.style.display = "none";
  }

  function startBriefing(text, keepAnnounceQueue){
    const runId = ++briefingRunId;
    briefingActive = true;
    // Um briefing novo substitui qualquer fala em andamento. Na abertura,
    // avisos que esperaram atrás da trava não são descartados: saem depois.
    try{ speechSynthesis.cancel(); }catch(e){}
    stopCloudAudio();
    stopGeminiAudio();
    if(!keepAnnounceQueue) clearAnnounceQueue();
    setBusy(true);
    setState("thinking");
    document.getElementById("resp-line").textContent = "Preparando seu briefing, " + CONFIG.address + "…";
    const panel = document.getElementById("briefing-panel");
    if(panel) panel.style.display = "block";
    const cards = document.getElementById("briefing-cards");
    if(cards) cards.innerHTML = '<div class="briefing-loading">Reunindo clima, agenda, e-mails, trânsito e notícias…</div>';
    setBriefingStatus("preparando…");
    if(panel) try{ panel.scrollIntoView({ behavior: "smooth", block: "start" }); }catch(e){}

    // Buscas existentes, em paralelo e com os caches de sempre — sem
    // chamadas duplicadas e sem travar se uma fonte falhar.
    const jobs = [refreshWeather(), refreshNews(false)];
    if(googleConnected()) jobs.push(fetchGoogleBriefing());
    if(routeConfigured()) jobs.push(ensureRoute(false));

    Promise.all(jobs.map(function(j){ return Promise.resolve(j).catch(function(){}); })).then(function(){
      if(runId !== briefingRunId) return; // interrompido/substituído enquanto buscava
      const parts = buildBriefingParts();
      renderBriefingPanel(parts);
      sessionMessages.push({ role: "user", content: text });
      sessionMessages.push({ role: "assistant", content: parts.map(function(p){ return p.speech; }).join(" ") });
      const speakPart = function(i){
        if(runId !== briefingRunId) return;
        if(i >= parts.length){
          briefingActive = false;
          highlightBriefingCard(null);
          setBriefingStatus("concluído");
          setBusy(false); // libera avisos esperando e a escuta
          return;
        }
        const part = parts[i];
        setBriefingStatus("parte " + (i + 1) + " de " + parts.length + " · " + part.title);
        highlightBriefingCard(part.lines.length ? part.id : null);
        setState("speaking");
        speak(part.speech, function(){
          if(runId !== briefingRunId) return;
          markBriefingCardDone(part.id);
          setTimeout(function(){ speakPart(i + 1); }, 350); // respiro entre as partes
        });
      };
      speakPart(0);
    });
  }

  // Resumo curto das aberturas seguintes do dia: saudação natural + o
  // essencial do momento, só com dado real (clima/agenda/e-mails/agentes).
  function buildOpenSummary(){
    const now = new Date();
    const bits = [briefingGreeting(now) + ", " + CONFIG.address + "."];
    const lines = [];
    if(weatherData){
      bits.push("São Paulo, " + weatherData.temp + " graus, " + weatherData.desc + ".");
      lines.push(weatherData.temp + "°C · " + weatherData.desc + " em São Paulo");
    }
    const gFresh = googleData && (Date.now() - googleData.at < 15 * 60000);
    if(googleConnected() && gFresh){
      if(googleData.events){
        const future = googleData.events.filter(function(e){ return !e.allDay && e.ts > now.getTime(); });
        if(future.length){
          bits.push("Sua agenda está livre até às " + future[0].time + ", quando você tem " + future[0].title + ".");
          lines.push("Livre até " + future[0].time + " · " + future[0].title);
        } else if(!googleData.events.length){
          bits.push("Sua agenda de hoje está livre.");
          lines.push("Agenda livre hoje");
        } else {
          bits.push("Sem compromissos restantes na agenda de hoje.");
          lines.push("Sem compromissos restantes hoje");
        }
      }
      if(googleData.unreadTotal !== null && googleData.unreadTotal !== undefined){
        const billKeys = {};
        googleData.bills.forEach(function(b){ billKeys[normalize(b.subject + "|" + b.from)] = true; });
        let attention = 0;
        googleData.unread.forEach(function(m){
          if(mailAttentionReason(m, !!billKeys[normalize(m.subject + "|" + m.from)])) attention++;
        });
        if(attention){
          bits.push("Você tem " + attention + (attention === 1 ? " e-mail que precisa" : " e-mails que precisam") + " de atenção.");
          lines.push(attention + (attention === 1 ? " e-mail pede" : " e-mails pedem") + " atenção");
        } else if(googleData.unreadTotal === 0){
          bits.push("Caixa de entrada em dia.");
          lines.push("Caixa de entrada em dia");
        }
      }
    }
    const exec = tasksByStatus("executando"), fila = tasksByStatus("fila");
    if(exec.length){
      bits.push("O agente " + agentLabel(exec[0].agent) + " está trabalhando em " + exec[0].title + ".");
      lines.push("Executando: " + exec[0].title + " (" + agentLabel(exec[0].agent) + ")");
    } else if(fila.length){
      bits.push("Há " + fila.length + (fila.length === 1 ? " tarefa" : " tarefas") + " na fila dos agentes.");
      lines.push(fila.length + (fila.length === 1 ? " tarefa" : " tarefas") + " na fila dos agentes");
    }
    if(bits.length === 1) bits.push("Estou por aqui para o que precisar.");
    if(!lines.length) lines.push("Estou por aqui para o que precisar");
    return { speech: bits.join(" "), lines: lines };
  }

  // Ela no comando desde a abertura: ao desbloquear (rosto, botão ou PIN)
  // ou ativar, cumprimenta e resume sozinha, sem apertar nada. Briefing
  // completo em partes na primeira abertura do dia — mesma marca do
  // briefing automático, para não duplicar — e resumo curto nas seguintes.
  // Sem toque nesta sessão (desbloqueio pelo rosto), o navegador pode
  // bloquear o áudio: o resumo fica na tela e a fala sai no 1º toque.
  function speakOnOpen(){
    updateBriefingButton();
    if(!getSpeakOnOpen() || briefingActive || pendingOpenSpeech || busy) return;
    const greeting = briefingGreeting(new Date());
    let full = false;
    try{ full = localStorage.getItem(AUTO_BRIEFING_DAY_KEY) !== todayKey(); }catch(e){ full = true; }
    if(full){
      try{ localStorage.setItem(AUTO_BRIEFING_DAY_KEY, todayKey()); }catch(e){}
      if(userInteracted){ startBriefing(greeting, true); return; }
      renderBriefingPanel([{
        id: "abertura", title: "Briefing", icon: greetingIcon(new Date()),
        speech: "", lines: [greeting + ", " + CONFIG.address + ".", "Toque na tela para ouvir o briefing."]
      }]);
      setBriefingStatus("aguardando toque");
      showAutoToast(greeting + ", " + CONFIG.address + ". Toque na tela para ouvir o briefing.");
      pendingOpenSpeech = function(){ startBriefing(greeting, true); };
      return;
    }
    setBusy(true); // segura avisos/cérebro enquanto reúne o essencial
    setState("thinking");
    const jobs = [refreshWeather()];
    if(googleConnected()) jobs.push(fetchGoogleBriefing());
    Promise.all(jobs.map(function(j){ return Promise.resolve(j).catch(function(){}); })).then(function(){
      const summary = buildOpenSummary();
      renderBriefingPanel([{
        id: "abertura", title: "Resumo", icon: greetingIcon(new Date()),
        speech: summary.speech, lines: summary.lines
      }]);
      const speakSummary = function(){
        setBusy(true);
        setState("speaking");
        setBriefingStatus("ao abrir");
        highlightBriefingCard("abertura");
        speak(summary.speech, function(){
          markBriefingCardDone("abertura");
          setBriefingStatus("concluído");
          setBusy(false); // libera avisos esperando
        });
      };
      if(userInteracted){ speakSummary(); }
      else {
        setBusy(false); // não trava a tela esperando áudio
        setBriefingStatus("aguardando toque");
        showAutoToast(summary.speech + " Toque na tela para ouvir.");
        pendingOpenSpeech = speakSummary;
      }
    });
  }


  /* ===================== v4.0: REVISÃO DO DIA, FOCO, MEMÓRIA, RASCUNHO, SAÚDE =====================
     Tudo com dados reais e guardrails intactos: rascunho de e-mail NUNCA é
     enviado por ela; revisão/foco/memória/saúde são locais (Google só lê). */
  let focusUntil = 0;
  let focusInterval = null;
  let heldAnnouncements = [];
  const NIGHT_REVIEW_DAY_KEY = "jarvis_night_review_day";
  const EMAIL_DRAFTS_KEY = "jarvis_email_drafts";
  let composeToken = null; // token só p/ rascunhos (escopo gmail.compose), separado do login atual

  function fmtDayTime(ts){
    const d = new Date(ts);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }

  /* ---------- Revisão do dia ---------- */
  function buildNightReview(){
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startTomorrow = startToday + 86400000;
    const endTomorrow = startTomorrow + 86400000;
    const doneToday = agentsState.tasks.filter(function(t){
      return t.status === "resolvido" && Number(t.updatedAt || 0) >= startToday;
    });
    const pending = agentsState.tasks.filter(function(t){ return t.status !== "resolvido"; });
    const remTomorrow = remindersState.items.filter(function(r){
      return !r.done && Number(r.at) >= startTomorrow && Number(r.at) < endTomorrow;
    }).sort(function(a, b){ return a.at - b.at; });
    const jobs = [];
    let events = [], attention = [];
    if(googleConnected()){
      jobs.push(googleFetch("/calendar/v3/calendars/primary/events?timeMin=" + encodeURIComponent(new Date(startTomorrow).toISOString())
        + "&timeMax=" + encodeURIComponent(new Date(endTomorrow).toISOString())
        + "&singleEvents=true&orderBy=startTime&maxResults=10")
        .then(function(d){ events = (d && d.items) || []; }).catch(function(){}));
      jobs.push(googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent("is:unread") + "&maxResults=10")
        .then(function(d){
          const ids = ((d && d.messages) || []).map(function(m){ return m.id; });
          return Promise.all(ids.map(function(id){
            return googleFetch("/gmail/v1/users/me/messages/" + id + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From").catch(function(){ return null; });
          }));
        }).then(function(ds){
          (ds || []).forEach(function(d){
            if(!d) return;
            const info = mailSubjectFrom(d);
            if(MAIL_ATTENTION_RE.test(normalize(info.subject + " " + (d.snippet || "")))) attention.push(info);
          });
        }).catch(function(){}));
    }
    return Promise.all(jobs).then(function(){
      const parts = [];
      parts.push(doneToday.length
        ? "Hoje você concluiu " + doneToday.length + (doneToday.length === 1 ? " tarefa: " : " tarefas: ")
          + doneToday.slice(0, 3).map(function(t){ return t.title; }).join("; ") + "."
        : "Hoje nenhuma tarefa do quadro foi marcada como concluída.");
      parts.push(pending.length
        ? "Seguem pendentes " + pending.length + ": " + pending.slice(0, 3).map(function(t){ return t.title; }).join("; ") + "."
        : "O quadro de tarefas está limpo, nada pendente.");
      if(googleConnected()){
        parts.push(events.length
          ? "Amanhã na agenda: " + events.slice(0, 4).map(function(ev){
              const t = ev.start && ev.start.dateTime ? " às " + fmtDayTime(new Date(ev.start.dateTime).getTime()) : "";
              return (ev.summary || "compromisso") + t;
            }).join("; ") + "."
          : "Amanhã a agenda está livre.");
        parts.push(attention.length
          ? attention.length + (attention.length === 1 ? " e-mail pede" : " e-mails pedem") + " atenção: "
            + attention.slice(0, 2).map(function(a){ return a.subject; }).join("; ") + "."
          : "Nenhum e-mail novo pedindo atenção.");
      } else {
        parts.push("O Google não está conectado, então não conferi agenda nem e-mails.");
      }
      if(remTomorrow.length){
        parts.push("Lembretes de amanhã: " + remTomorrow.slice(0, 3).map(function(r){
          return r.text + " às " + fmtDayTime(r.at);
        }).join("; ") + ".");
      }
      const plan = [];
      if(events.length) plan.push("primeiro compromisso: " + (events[0].summary || "agenda"));
      if(pending.length) plan.push("avançar em " + pending[0].title);
      if(attention.length) plan.push("resolver o e-mail " + attention[0].subject);
      if(plan.length < 3 && remTomorrow.length) plan.push("lembrete: " + remTomorrow[0].text);
      if(plan.length < 3 && pending.length > 1) plan.push("depois, " + pending[1].title);
      const planText = plan.length ? plan.slice(0, 3).join("; ") : "dia livre para o que você escolher";
      parts.push("Plano de amanhã: " + planText + ".");
      recordThought("Revisão do dia: " + doneToday.length + " concluídas, " + pending.length
        + " pendentes. Plano de amanhã: " + planText + ".", "revisao_dia", "Fez a revisão do dia");
      return capAddress() + ", revisão do dia. " + parts.join(" ");
    });
  }
  function runNightReview(text){
    setBusy(true); setState("thinking");
    buildNightReview().then(function(msg){
      try{ localStorage.setItem(NIGHT_REVIEW_DAY_KEY, todayKey()); }catch(e){}
      v32Reply(text || "Revisão do dia", msg);
    }).catch(function(){
      v32Reply(text || "Revisão do dia", "Não consegui montar a revisão agora, " + CONFIG.address + ". Tente de novo em instantes.");
    });
    return true;
  }
  function checkNightReview(){
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    if(mins < 21 * 60 || mins > 22 * 60 + 30) return; // janela ~21h
    try{ if(localStorage.getItem(NIGHT_REVIEW_DAY_KEY) === todayKey(now)) return; }catch(e){}
    if(busy || !userInteracted || (typeof focusUntil !== "undefined" && focusUntil > Date.now())) return;
    runNightReview("Revisão do dia");
  }

  /* ---------- Modo foco ---------- */
  function renderFocusChip(){
    const chip = document.getElementById("focus-chip");
    if(!chip) return;
    if(focusUntil > Date.now()){
      const left = Math.max(0, Math.round((focusUntil - Date.now()) / 1000));
      chip.style.display = "";
      chip.textContent = "🎯 Foco · faltam " + Math.floor(left / 60) + ":" + ("0" + (left % 60)).slice(-2) + " · toque para sair";
    } else {
      chip.style.display = "none";
    }
  }
  function startFocus(minutes, text){
    focusUntil = Date.now() + minutes * 60000;
    document.body.classList.add("focus-mode");
    renderFocusChip();
    if(focusInterval) clearInterval(focusInterval);
    focusInterval = setInterval(function(){ renderFocusChip(); checkFocusEnd(); }, 1000);
    return v32Reply(text, "Modo foco ligado por " + minutes + (minutes === 1 ? " minuto" : " minutos")
      + ", " + CONFIG.address + ". Seguro os avisos não urgentes e te chamo no fim. Diga \"sair do modo foco\" quando quiser.");
  }
  function endFocus(text, silent){
    const held = heldAnnouncements;
    heldAnnouncements = [];
    focusUntil = 0;
    document.body.classList.remove("focus-mode");
    if(focusInterval){ clearInterval(focusInterval); focusInterval = null; }
    renderFocusChip();
    setState("idle");
    if(silent) return true;
    let msg = capAddress() + ", modo foco encerrado.";
    if(held.length) msg += " Guardei " + held.length + (held.length === 1 ? " aviso" : " avisos") + " para você: " + held[0];
    const r = v32Reply(text || "Sair do modo foco", msg);
    held.slice(1).forEach(function(t){ announceQueue.push(t); });
    return r;
  }
  function checkFocusEnd(){
    if(focusUntil && Date.now() >= focusUntil) endFocus("Modo foco");
    else renderFocusChip();
  }

  /* ---------- Busca na memória ---------- */
  function searchMemory(query){
    const stop = { que:1, voce:1, sabe:1, sobre:1, para:1, com:1, uma:1, dos:1, das:1, meu:1, minha:1, isso:1 };
    const terms = normalize(query).split(/\s+/).filter(function(w){ return w.length > 2 && !stop[w]; });
    if(!terms.length) return [];
    function score(txt){
      const n = normalize(txt); let s = 0;
      terms.forEach(function(t){ if(n.indexOf(t) !== -1) s++; });
      return s;
    }
    const hits = [];
    notesState.forEach(function(n){
      const s = score(n.title + " " + n.body);
      if(s) hits.push({ s: s, src: "nota \"" + n.title + "\" do Second Brain", txt: String(n.body || "").slice(0, 180) });
    });
    historyState.forEach(function(h){
      if(normalize(h.text).indexOf("o que voce sabe") === 0) return; // a própria pergunta
      const s = score(h.text);
      if(s) hits.push({ s: s, src: h.role === "user" ? "conversa sua aqui" : "resposta minha aqui", txt: String(h.text || "").slice(0, 180) });
    });
    return hits.sort(function(a, b){ return b.s - a.s; }).slice(0, 3);
  }

  /* ---------- Rascunho de e-mail por voz (nunca envia) ---------- */
  function loadEmailDrafts(){
    try{ const p = JSON.parse(localStorage.getItem(EMAIL_DRAFTS_KEY) || "[]"); return Array.isArray(p) ? p : []; }catch(e){ return []; }
  }
  function saveEmailDraft(d){
    const list = loadEmailDrafts();
    list.unshift(d);
    try{ localStorage.setItem(EMAIL_DRAFTS_KEY, JSON.stringify(list.slice(0, 20))); }catch(e){}
  }
  function b64url(str){
    return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function createGmailDraft(draft, token){
    const raw = b64url(draft.raw);
    return fetch("https://www.googleapis.com/gmail/v1/users/me/drafts", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ message: { raw: raw, threadId: draft.threadId || undefined } })
    }).then(function(r){
      if(!r.ok){ const e = new Error("gmail " + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }
  function handleDraftCommand(text){
    const m = text.match(/responde(?:r)?\s+(?:o\s+)?e-?mail\s+(?:do|da|de)\s+(.+?)\s+dizendo\s+(.+)$/i);
    if(!m) return false;
    const who = m[1].trim(), bodyText = m[2].trim();
    if(!googleConnected()){
      saveEmailDraft({ at: Date.now(), toName: who, body: bodyText, raw: "", status: "aguardando-google" });
      return v32Reply(text, "Guardei o rascunho para " + who + ", " + CONFIG.address
        + ". Para eu achar o e-mail e gravar o rascunho no Gmail, conecte o Google nas configurações. Eu nunca envio: você revisa e envia.");
    }
    setBusy(true); setState("thinking");
    googleFetch("/gmail/v1/users/me/messages?q=" + encodeURIComponent(who) + "&maxResults=1")
      .then(function(d){
        const id = d && d.messages && d.messages[0] && d.messages[0].id;
        if(!id) throw new Error("nao-achei");
        return googleFetch("/gmail/v1/users/me/messages/" + id
          + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References");
      })
      .then(function(msg){
        const hs = (msg.payload && msg.payload.headers) || [];
        const get = function(n){ const h = hs.find(function(x){ return x.name === n; }); return h ? h.value : ""; };
        const from = get("From"), subj = get("Subject") || "Sem assunto";
        const to = (from.match(/<([^>]+)>/) || [null, from])[1].trim();
        const raw = "To: " + to + "\r\nSubject: " + (/^re:/i.test(subj) ? subj : "Re: " + subj)
          + (get("Message-ID") ? "\r\nIn-Reply-To: " + get("Message-ID") + "\r\nReferences: " + (get("References") ? get("References") + " " : "") + get("Message-ID") : "")
          + "\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + bodyText + "\r\n\r\nWesley Barros";
        const draft = { at: Date.now(), toName: who, to: to, subject: subj, body: bodyText, raw: raw, threadId: msg.threadId, status: "preparado" };
        return createGmailDraft(draft, googleAccessToken).then(function(){
          draft.status = "no-gmail"; saveEmailDraft(draft);
          v32Reply(text, "Rascunho criado no Gmail para " + who + ", " + CONFIG.address + ". Não enviei nada: abra os Rascunhos, revise e envie quando quiser.");
        }).catch(function(e){
          saveEmailDraft(draft);
          v32Reply(text, "Rascunho preparado e guardado aqui para " + who + ", " + CONFIG.address
            + ". Para gravar nos Rascunhos do Gmail falta uma autorização única: Configurações, botão Ativar rascunhos no Gmail. Eu nunca envio por você.");
        });
      })
      .catch(function(){
        saveEmailDraft({ at: Date.now(), toName: who, body: bodyText, raw: "", status: "sem-email" });
        v32Reply(text, "Não achei um e-mail de " + who + " para responder, " + CONFIG.address + ". Guardei o texto do rascunho aqui.");
      });
    return true;
  }
  function activateGmailDrafts(){
    const status = document.getElementById("cloud-draft-status");
    const say = function(t){ if(status) status.textContent = t; };
    const clientId = getGoogleClientId();
    if(!clientId){
      say("Abrindo o login do Google para autorizar os rascunhos…");
      startCloudLogin({
        extraScopes: ["https://www.googleapis.com/auth/gmail.compose"],
        onToken: function(got){
          if(!got || !googleAccessToken){ say("Autorização não concluída. A nuvem segue como estava."); return; }
          composeToken = googleAccessToken;
          const pending = loadEmailDrafts().filter(function(d){ return d.raw && d.status === "preparado"; });
          if(!pending.length){ say("Rascunhos ativados. Diga: responde o e-mail do fulano dizendo…"); return; }
          say("Gravando " + pending.length + " rascunho(s) no Gmail…");
          Promise.all(pending.map(function(d){
            return createGmailDraft(d, composeToken).then(function(){ d.status = "no-gmail"; }).catch(function(){});
          })).then(function(){
            const all = loadEmailDrafts().map(function(d){
              const p = pending.find(function(x){ return x.at === d.at; });
              return p || d;
            });
            try{ localStorage.setItem(EMAIL_DRAFTS_KEY, JSON.stringify(all)); }catch(e){}
            say("Pronto: rascunho(s) nos Rascunhos do Gmail para você revisar e enviar.");
          });
        }
      });
      return;
    }
    say("Abrindo a autorização do Gmail…");
    loadGis(function(){
      try{
        const client = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: "https://www.googleapis.com/auth/gmail.compose",
          callback: function(resp){
            if(!resp || !resp.access_token){ say("Autorização não concluída."); return; }
            composeToken = resp.access_token;
            const pending = loadEmailDrafts().filter(function(d){ return d.raw && d.status === "preparado"; });
            if(!pending.length){ say("Rascunhos ativados. Diga: responde o e-mail do fulano dizendo…"); return; }
            say("Gravando " + pending.length + " rascunho(s) no Gmail…");
            Promise.all(pending.map(function(d){
              return createGmailDraft(d, composeToken).then(function(){ d.status = "no-gmail"; }).catch(function(){});
            })).then(function(){
              const all = loadEmailDrafts().map(function(d){
                const p = pending.find(function(x){ return x.at === d.at; });
                return p || d;
              });
              try{ localStorage.setItem(EMAIL_DRAFTS_KEY, JSON.stringify(all)); }catch(e){}
              say("Pronto: rascunho(s) nos Rascunhos do Gmail para você revisar e enviar.");
            });
          }
        });
        client.requestAccessToken({ prompt: "consent" });
      }catch(e){ say("Não consegui abrir a autorização agora."); }
    });
  }

  /* ---------- Saúde do sistema ---------- */
  function healthLines(){
    let lastSync = 0;
    try{ lastSync = Number(localStorage.getItem("jarvis_last_sync") || 0); }catch(e){}
    return [
      ["Versão", "v" + APP_VERSION],
      ["Nuvem", cloudUser ? "conectada como " + (cloudUser.email || "conta Google") : "não conectada (só cache do aparelho)"],
      ["Google (agenda/e-mails)", googleConnected() ? "conectado" : "não conectado"],
      ["Escuta contínua", getLiveListen() ? (micGranted() ? "ligada, microfone permitido" : "ligada, aguardando permissão do microfone") : "desligada"],
      ["Auto-melhoria", getSelfImprove() ? "ligada — diga \"o que você melhorou\"" : "desligada — diga \"se melhora\""],
      ["Cérebro ativo", getBrainEnabled() ? "ligado, a cada " + getBrainIntervalMin() + " min"
        + (brainState.lastCycleAt ? ", última revisão às " + fmtDayTime(brainState.lastCycleAt) : "") : "desligado"],
      ["Última sincronização", lastSync ? new Date(lastSync).toLocaleString("pt-BR") : "ainda não registrada neste aparelho"],
      ["Modo foco", focusUntil > Date.now() ? "ligado até " + fmtDayTime(focusUntil) : "desligado"]
    ];
  }
  function renderHealthStatus(){
    const el = document.getElementById("health-status");
    if(!el) return;
    el.innerHTML = healthLines().map(function(l){
      return "<div><span style=\"color:var(--dim)\">" + esc(l[0]) + ":</span> " + esc(l[1]) + "</div>";
    }).join("");
  }

  function handleV4Command(text){
    const norm = normalize(text).replace(/^(jarvis[, ]+)/, "");
    if(/^(revisao do dia|como foi meu dia|revisa meu dia|resumo da noite)$/.test(norm)) return runNightReview(text);
    if(/^(sair do modo foco|encerrar modo foco|para o modo foco|desliga o modo foco)$/.test(norm)){
      if(focusUntil > Date.now()) return endFocus(text);
      return v32Reply(text, "O modo foco não está ligado, " + CONFIG.address + ".");
    }
    const fm = norm.match(/^modo foco(?: de)?\s*(\d+)?\s*(minutos|min|horas|hora)?$/);
    if(fm){
      let mins = fm[1] ? Number(fm[1]) : 25;
      if(fm[2] && fm[2].indexOf("hora") === 0) mins = mins * 60;
      mins = Math.max(1, Math.min(240, mins));
      return startFocus(mins, text);
    }
    if(/^quanto falta (no|para o) modo foco$/.test(norm)){
      if(focusUntil <= Date.now()) return v32Reply(text, "O modo foco não está ligado, " + CONFIG.address + ".");
      return v32Reply(text, "Faltam " + Math.ceil((focusUntil - Date.now()) / 60000) + " minutos de foco, " + CONFIG.address + ".");
    }
    const mem = text.match(/(?:o que você sabe sobre|o que voce sabe sobre|busca na memória|busca na memoria|procura nas notas|o que você lembra sobre|o que voce lembra sobre)\s+(.+)$/i);
    if(mem){
      const hits = searchMemory(mem[1]);
      if(!hits.length) return v32Reply(text, "Não encontrei nada sobre " + mem[1].trim() + " nas minhas notas nem no histórico, " + CONFIG.address + ". Não vou inventar.");
      return v32Reply(text, capAddress() + ", achei isto: " + hits.map(function(h){
        return h.txt + " (fonte: " + h.src + ")";
      }).join(" · "));
    }
    if(/^(meus rascunhos|rascunhos de e-?mail)$/.test(norm)){
      const list = loadEmailDrafts();
      if(!list.length) return v32Reply(text, "Nenhum rascunho guardado, " + CONFIG.address + ".");
      return v32Reply(text, "Rascunhos, " + CONFIG.address + ": " + list.slice(0, 5).map(function(d){
        return "para " + (d.toName || d.to || "?") + " (" + (d.status === "no-gmail" ? "no Gmail" : "guardado aqui") + ")";
      }).join("; ") + ".");
    }
    if(handleDraftCommand(text)) return true;
    if(/^(como voce esta funcionando|como você está funcionando|status do sistema|saude do sistema|saúde do sistema|diagnostico)$/.test(norm)){
      renderHealthStatus();
      return v32Reply(text, capAddress() + ": " + healthLines().map(function(l){ return l[0] + ": " + l[1]; }).join(". ") + ".");
    }
    return false;
  }
  document.addEventListener("click", function(ev){
    if(ev.target && ev.target.id === "focus-chip" && focusUntil > Date.now()) endFocus("Sair do modo foco");
    if(ev.target && ev.target.id === "cloud-draft-btn") activateGmailDrafts();
  });


  /* ===================== VISÃO (câmera e imagem) =====================
     Ela enxerga só quando ele pede: captura um quadro da câmera ou usa
     imagem/print enviado (upload ou colar). A imagem vai ao Gemini
     naquele momento e fica só na memória da sessão (lastVisionImage);
     nunca é salva na nuvem nem no Second Brain — só a descrição entra
     na memória se ele disser "lembra disso". Sem reconhecimento de
     identidade: pessoa na imagem é descrita genericamente. */
  let lastVisionImage = null; // { mime, data (base64), desc }
  let visionStream = null;
  let visionQuestion = "";

  function visionSay(msg){
    document.getElementById("resp-line").textContent = msg;
    setBusy(true); setState("speaking");
    speak(msg);
  }
  function visionStatus(msg){
    const el = document.getElementById("vision-status");
    if(el) el.textContent = msg || "";
  }
  function showVisionPanel(title){
    const panel = document.getElementById("vision-panel");
    if(panel) panel.style.display = "";
    const t = document.getElementById("vision-title");
    if(t && title) t.textContent = title;
  }
  function stopVisionCamera(){
    if(visionStream){
      visionStream.getTracks().forEach(function(tr){ try{ tr.stop(); }catch(e){} });
      visionStream = null;
    }
    const v = document.getElementById("vision-video");
    if(v){ v.srcObject = null; v.style.display = "none"; }
    const cap = document.getElementById("vision-capture-btn");
    const can = document.getElementById("vision-cancel-btn");
    if(cap) cap.style.display = "none";
    if(can) can.style.display = "none";
  }
  function closeVisionPanel(){
    stopVisionCamera();
    const panel = document.getElementById("vision-panel");
    if(panel) panel.style.display = "none";
  }
  function showVisionPreview(dataUrl){
    const img = document.getElementById("vision-preview");
    if(img){ img.src = dataUrl; img.style.display = ""; }
  }

  function openVisionCamera(question){
    visionQuestion = question || "Descreva o que você está vendo, de forma útil e breve.";
    const key = localStorage.getItem("gemini_key");
    if(!key){
      visionSay(capAddress() + ", para eu enxergar preciso da sua chave do Gemini neste aparelho. Cole a chave no campo no topo da tela e peça de novo.");
      return;
    }
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      showVisionPanel("VISÃO");
      visionStatus("Este navegador não libera a câmera aqui. Use o botão Enviar imagem/print.");
      visionSay(capAddress() + ", este navegador não libera a câmera aqui. Toque em Enviar imagem ou print que eu analiso do mesmo jeito.");
      return;
    }
    showVisionPanel("VISÃO — CÂMERA");
    visionStatus("Abrindo a câmera… aponte e toque em Capturar e analisar.");
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(function(stream){
        visionStream = stream;
        const v = document.getElementById("vision-video");
        const img = document.getElementById("vision-preview");
        if(img) img.style.display = "none";
        if(v){ v.srcObject = stream; v.style.display = ""; }
        const cap = document.getElementById("vision-capture-btn");
        const can = document.getElementById("vision-cancel-btn");
        if(cap) cap.style.display = "";
        if(can) can.style.display = "";
        visionStatus("Câmera aberta. Toque em Capturar e analisar quando estiver apontado.");
      })
      .catch(function(err){
        stopVisionCamera();
        const denied = err && (err.name === "NotAllowedError" || err.name === "SecurityError");
        visionStatus(denied
          ? "Permissão de câmera negada. Libere a câmera nas configurações do navegador ou use Enviar imagem/print."
          : "Não consegui abrir a câmera agora. Use Enviar imagem/print.");
        visionSay(denied
          ? capAddress() + ", a permissão da câmera foi negada. Libere a câmera nas configurações do navegador, ou toque em Enviar imagem que eu analiso a foto."
          : capAddress() + ", não consegui abrir a câmera agora. Toque em Enviar imagem ou print que eu analiso do mesmo jeito.");
      });
  }

  function captureVisionFrame(){
    const v = document.getElementById("vision-video");
    if(!v || !v.videoWidth){
      visionStatus("A câmera ainda não mostrou imagem. Aguarde um instante e tente de novo.");
      return;
    }
    const scale = Math.min(1, 1280 / v.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext("2d").drawImage(v, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    stopVisionCamera();
    showVisionPreview(dataUrl);
    lastVisionImage = { mime: "image/jpeg", data: dataUrl.split(",")[1], desc: "" };
    analyzeVision(visionQuestion);
  }

  function loadVisionFile(file, question){
    if(!file || !/^image\//.test(file.type || "")){
      visionSay(capAddress() + ", isso não parece uma imagem. Envie uma foto ou um print que eu analiso.");
      return;
    }
    const reader = new FileReader();
    reader.onload = function(){
      const img = new Image();
      img.onload = function(){
        const scale = Math.min(1, 1280 / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        showVisionPanel("VISÃO — IMAGEM");
        showVisionPreview(dataUrl);
        lastVisionImage = { mime: "image/jpeg", data: dataUrl.split(",")[1], desc: "" };
        analyzeVision(question || "Descreva esta imagem ou print e destaque o que for importante. Se houver texto, resuma o essencial.");
      };
      img.onerror = function(){ visionSay(capAddress() + ", não consegui ler essa imagem. Tente outra, por favor."); };
      img.src = reader.result;
    };
    reader.onerror = function(){ visionSay(capAddress() + ", não consegui ler esse arquivo. Tente de novo, por favor."); };
    reader.readAsDataURL(file);
  }

  function analyzeVision(question){
    const key = localStorage.getItem("gemini_key");
    if(!key){
      visionSay(capAddress() + ", para eu enxergar preciso da sua chave do Gemini neste aparelho. Cole a chave no campo no topo da tela e peça de novo.");
      return;
    }
    if(!lastVisionImage){
      visionSay(capAddress() + ", ainda não tenho imagem nesta sessão. Toque em Olhar ou envie uma imagem primeiro.");
      return;
    }
    showVisionPanel("VISÃO");
    visionStatus("Analisando a imagem…");
    setBusy(true); setState("thinking");
    const prompt = "Você é a Jarvis, assistente pessoal do Wesley, falando em português do Brasil, breve e útil, chamando-o de " + CONFIG.address + ". "
      + "Analise a imagem e responda ao pedido dele: \"" + question + "\". "
      + "Regras: nunca identifique quem é uma pessoa nem tente reconhecimento de identidade; se houver pessoa, descreva só genericamente. "
      + "Não invente o que não dá para ver; se estiver ilegível ou incerto, diga. Se pedirem para ler texto, transcreva o texto visível. "
      + "Números como dígitos. Sem markdown pesado, pois a resposta será falada.";
    const controller = new AbortController();
    const timeoutId = setTimeout(function(){ controller.abort(); }, 30000);
    fetch("https://generativelanguage.googleapis.com/v1beta/models/" + CONFIG.model + ":generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [
          { text: prompt },
          { inlineData: { mimeType: lastVisionImage.mime, data: lastVisionImage.data } }
        ]}],
        generationConfig: { temperature: 0.3, maxOutputTokens: 800 }
      }),
      signal: controller.signal
    })
    .then(function(r){
      if(!r.ok){
        return r.json().catch(function(){ return null; }).then(function(data){
          const err = new Error("http_error");
          err.status = r.status;
          err.detail = (data && data.error && data.error.message) || "";
          throw err;
        });
      }
      return r.json();
    })
    .then(function(data){
      clearTimeout(timeoutId);
      let text = "";
      if(data && Array.isArray(data.candidates) && data.candidates.length){
        const parts = data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
        if(Array.isArray(parts)){
          text = parts.filter(function(pt){ return pt && pt.text; }).map(function(pt){ return pt.text; }).join(" ").trim();
        }
      }
      if(!text) text = "Não consegui interpretar a imagem agora, " + CONFIG.address + ". Tente outra foto, com mais luz.";
      lastVisionImage.desc = text;
      visionStatus("Análise pronta. Pergunte sobre a foto ou diga “lembra disso” para guardar a descrição.");
      recordHistory("assistant", text);
      document.getElementById("resp-line").textContent = text;
      setBusy(true); setState("speaking");
      speak(text);
    })
    .catch(function(err){
      clearTimeout(timeoutId);
      let msg;
      if(err && err.name === "AbortError") msg = "A análise demorou demais, " + CONFIG.address + ". Verifique a conexão e tente de novo.";
      else if(err && (err.status === 400 || err.status === 403)) msg = "Sua chave do Gemini foi recusada, " + CONFIG.address + ". Confira a chave no topo da tela.";
      else if(err && err.status === 429) msg = "Atingimos o limite gratuito da API agora, " + CONFIG.address + ". Aguarde um pouco e tente de novo.";
      else if(err && err.status) msg = "A API respondeu com erro " + err.status + " na análise da imagem, " + CONFIG.address + ".";
      else msg = "Não consegui me conectar para analisar a imagem, " + CONFIG.address + ".";
      visionStatus(msg);
      visionSay(msg);
    });
  }

  // Comandos de visão por voz/texto. Retorna true se tratou.
  function handleVisionCommand(text){
    const norm = normalize(text).trim();
    // Guardar a descrição da última imagem, só a pedido dele
    if(/^(lembra|guarda|salva) disso$/.test(norm) || norm === "lembra disso ai"){
      if(lastVisionImage && lastVisionImage.desc){
        saveOrUpdateNote("meta", "Visto pela câmera: " + lastVisionImage.desc.slice(0, 40), lastVisionImage.desc);
        visionSay("Guardado no Second Brain, " + CONFIG.address + ". Guardei só a descrição, não a imagem.");
      } else {
        visionSay(capAddress() + ", ainda não analisei nenhuma imagem nesta sessão para guardar. Toque em Olhar primeiro.");
      }
      return true;
    }
    // Enviar imagem/print
    if(/(enviar|manda|mandar|anexar).*(imagem|foto|print)/.test(norm) || norm === "analisa esse print" || norm === "analisa essa imagem"){
      showVisionPanel("VISÃO — IMAGEM");
      visionStatus("Escolha a imagem ou o print. Também pode colar a imagem aqui na página.");
      const input = document.getElementById("vision-file-input");
      if(input) input.click();
      return true;
    }
    // Abrir câmera / o que está vendo
    if(norm.indexOf("o que voce esta vendo") !== -1 || norm.indexOf("o que voce ve") !== -1
      || norm === "olha" || norm === "olhar" || norm.indexOf("olha pra mim") !== -1
      || norm.indexOf("abre a camera") !== -1 || norm.indexOf("abrir a camera") !== -1){
      openVisionCamera("Descreva o que você está vendo, de forma útil e breve.");
      return true;
    }
    // Perguntas sobre a última imagem da sessão
    const aboutImage = norm.indexOf("o que e isso") !== -1 || norm.indexOf("le esse texto") !== -1
      || norm.indexOf("ler esse texto") !== -1 || norm.indexOf("leia esse texto") !== -1
      || norm.indexOf("quanto custa") !== -1 || norm.indexOf("na foto") !== -1
      || norm.indexOf("na imagem") !== -1 || norm.indexOf("nessa foto") !== -1
      || norm.indexOf("nesse print") !== -1 || norm.indexOf("o que tem ai") !== -1;
    if(aboutImage){
      if(lastVisionImage){
        analyzeVision(text);
      } else if(norm.indexOf("o que e isso") !== -1 || norm.indexOf("le esse texto") !== -1 || norm.indexOf("quanto custa") !== -1){
        openVisionCamera(text);
      } else {
        visionSay(capAddress() + ", ainda não tenho imagem nesta sessão. Toque em Olhar ou envie uma imagem primeiro.");
      }
      return true;
    }
    return false;
  }

  function initVision(){
    const look = document.getElementById("vision-look-btn");
    if(look) look.addEventListener("click", function(){ openVisionCamera("Descreva o que você está vendo, de forma útil e breve."); });
    const up = document.getElementById("vision-upload-btn");
    const input = document.getElementById("vision-file-input");
    if(up && input) up.addEventListener("click", function(){ input.click(); });
    if(input) input.addEventListener("change", function(){
      if(input.files && input.files[0]) loadVisionFile(input.files[0]);
      input.value = "";
    });
    const cap = document.getElementById("vision-capture-btn");
    if(cap) cap.addEventListener("click", captureVisionFrame);
    const can = document.getElementById("vision-cancel-btn");
    if(can) can.addEventListener("click", function(){ stopVisionCamera(); visionStatus("Câmera fechada."); });
    const close = document.getElementById("vision-close-btn");
    if(close) close.addEventListener("click", closeVisionPanel);
    document.addEventListener("paste", function(e){
      const items = e.clipboardData && e.clipboardData.items;
      if(!items) return;
      for(let i = 0; i < items.length; i++){
        if(items[i].type && items[i].type.indexOf("image/") === 0){
          const file = items[i].getAsFile();
          if(file){ loadVisionFile(file); e.preventDefault(); }
          break;
        }
      }
    });
    document.addEventListener("visibilitychange", function(){
      if(document.hidden) stopVisionCamera();
    });
  }

  function processCommand(text){
    recordHistory("user", text);
    recordUsage(text); // auto-melhoria aprende com o uso
    document.getElementById("said-line").textContent = '"' + text + '"';
    document.getElementById("resp-line").textContent = "";

    // Modo briefing da manhã: "bom dia", "resumo do dia", "briefing" etc.
    // (detectado aqui; consumido em buildSystemPrompt, só nesta chamada)
    const normCmd = normalize(text);
    briefingMode = normCmd.indexOf("bom dia") !== -1
      || normCmd.indexOf("boa tarde") !== -1
      || normCmd.indexOf("boa noite") !== -1
      || normCmd.indexOf("resumo do dia") !== -1
      || normCmd.indexOf("resumo da manha") !== -1
      || normCmd.indexOf("briefing") !== -1
      || normCmd.indexOf("como esta meu dia") !== -1;
    if(briefingMode){
      briefingMode = false;
      try{ localStorage.setItem(AUTO_BRIEFING_DAY_KEY, todayKey()); }catch(e){}
      startBriefing(text); // formato do vídeo: partes faladas + cartões sincronizados
      return;
    }

    // Auto-melhoria: "se melhora", "o que você melhorou/aprendeu" (local).
    if(handleSelfImproveCommand(text)){ triageMode = false; return; }
    // "O que você está pensando" é local (último pensamento registrado).
    if(handleBrainCommand(text)){ triageMode = false; return; }

    // Comandos do quadro de agentes são resolvidos localmente,
    // mesmo sem chave do Gemini.
    if(handleAgentCommand(text)){ triageMode = false; return; }

    // Trânsito e notícias também são locais (mapa ao vivo / manchetes da
    // fonte), mesmo sem chave do Gemini — nunca inventam condição/manchete.
    if(/^(conectar|reconectar|entrar)( no| com o| com)? google$/.test(normCmd.trim())
      || normCmd.indexOf("conecta meu gmail") !== -1 || normCmd.indexOf("conectar meu gmail") !== -1){
      triageMode = false;
      setBusy(true); setState("speaking");
      speak(capAddress() + ", abrindo o login do Google: um toque conecta nuvem, Gmail e Agenda.");
      startCloudLogin();
      return;
    }
    if(handleCamerasCommand(text)){ triageMode = false; return; }
    if(handleTrafficCommand(text)){ triageMode = false; return; }
    if(handleNewsCommand(text)){ triageMode = false; return; }

    if(handleVisionCommand(text)){ triageMode = false; return; } // visão: câmera e imagem (antes do aprendizado: "lembra disso")
    // Modo vivo: escuta, lembretes e aprendizado explícito são locais.
    if(handleLiveCommand(text)){ triageMode = false; return; }
    if(handleReminderCommand(text)){ triageMode = false; return; }
    if(handleLearnCommand(text)){ triageMode = false; return; }

    // v3.2: rotinas, modo carro, timer/cronômetro e lista — tudo local.
    if(handleRoutineCommand(text)){ triageMode = false; return; }
    if(handleCarCommand(text)){ triageMode = false; return; }
    if(handleTimerCommand(text)){ triageMode = false; return; }
    if(handleListCommand(text)){ triageMode = false; return; }
    if(handleV4Command(text)){ triageMode = false; return; } // v4.0: revisão, foco, memória, rascunho, saúde

    const key = localStorage.getItem("gemini_key");
    if(!key){
      triageMode = false;
      setBusy(true);
      setState("thinking");
      speak("Ainda não tenho sua chave de API, " + CONFIG.address + ". Cole-a no campo no topo da tela, por favor.");
      return;
    }

    sessionMessages.push({ role: "user", content: text });
    setBusy(true);
    setState("thinking");
    // Se a pergunta é o briefing (ou sobre e-mail/agenda/arquivos/tarefas/
    // contatos/mercado/tecnologia), busca os dados antes de responder —
    // sem travar se alguma fonte falhar.
    const normCmd2 = normalize(text);
    // Pergunta sobre e-mails/contas/vencimentos: busca os dados e pede a
    // triagem na resposta (mesmo builder do briefing).
    triageMode = (
      normCmd2.indexOf("email") !== -1 || normCmd2.indexOf("e-mail") !== -1
      || normCmd2.indexOf("boleto") !== -1 || normCmd2.indexOf("fatura") !== -1
      || normCmd2.indexOf("vencimento") !== -1 || normCmd2.indexOf("cobranca") !== -1
      || normCmd2.indexOf("contas a pagar") !== -1 || normCmd2.indexOf("minhas contas") !== -1);
    const needsGoogle = triageMode
      || normCmd2.indexOf("agenda") !== -1 || normCmd2.indexOf("compromisso") !== -1
      || normCmd2.indexOf("reuniao") !== -1
      || normCmd2.indexOf("arquivo") !== -1 || normCmd2.indexOf("drive") !== -1
      || normCmd2.indexOf("tarefa") !== -1
      || normCmd2.indexOf("contato") !== -1;
    const needsMarket = normCmd2.indexOf("bolsa") !== -1 || normCmd2.indexOf("mercado") !== -1
      || normCmd2.indexOf("cotacao") !== -1 || normCmd2.indexOf("ibovespa") !== -1
      || normCmd2.indexOf("dolar") !== -1 || normCmd2.indexOf("petr4") !== -1
      || normCmd2.indexOf("vale3") !== -1;
    const needsHN = normCmd2.indexOf("hacker news") !== -1;
    let contactQuery = null;
    const cm = normCmd2.match(/contato\s+(?:de|do|da|dos|das)?\s*([a-z ]+)/);
    if(cm && cm[1].trim().length > 1) contactQuery = cm[1].trim();
    const jobs = [];
    if(needsGoogle && googleConnected()) jobs.push(fetchGoogleBriefing());
    if(contactQuery && googleConnected()) jobs.push(fetchContacts(contactQuery));
    if(needsMarket) jobs.push(fetchMarket());
    if(needsHN) jobs.push(fetchHackerNews());
    if(jobs.length){
      Promise.all(jobs).then(function(){ callGemini(key); });
    } else {
      callGemini(key);
    }
  }

  function callGemini(key){
    const systemPrompt = buildSystemPrompt();

    // Mantém o histórico enxuto: no máximo as últimas 10 trocas (20 mensagens),
    // para não estourar o contexto nem o limite gratuito a cada chamada.
    if(sessionMessages.length > 20){
      sessionMessages = sessionMessages.slice(-20);
    }

    // A API do Gemini exige papéis alternados (user/model) e que a conversa
    // comece com "user": mescla mensagens seguidas do mesmo papel para
    // não tomar erro 400 quando uma chamada anterior falhou.
    const contents = [];
    sessionMessages.forEach(function(m){
      const role = m.role === "assistant" ? "model" : "user";
      const last = contents[contents.length - 1];
      if(last && last.role === role){
        last.parts[0].text += "\n" + m.content;
      } else {
        contents.push({ role: role, parts: [{ text: m.content }] });
      }
    });

    // Se a API demorar mais de 30 segundos, cancela em vez de travar
    // a tela em "PROCESSANDO..." para sempre.
    const controller = new AbortController();
    const timeoutId = setTimeout(function(){ controller.abort(); }, 30000);

    fetch("https://generativelanguage.googleapis.com/v1beta/models/" + CONFIG.model + ":generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: contents,
        generationConfig: { temperature: 0.3, maxOutputTokens: 800 }
      }),
      signal: controller.signal
    })
    .then(function(r){
      if(!r.ok){
        // Lê o corpo do erro para dizer exatamente o que aconteceu,
        // em vez de um "erro genérico".
        return r.json().catch(function(){ return null; }).then(function(data){
          const err = new Error("http_error");
          err.status = r.status;
          err.detail = (data && data.error && data.error.message) || "";
          throw err;
        });
      }
      return r.json();
    })
    .then(function(data){
      clearTimeout(timeoutId);
      // A resposta traz a fala em candidates[0].content.parts[].text.
      let text = "";
      if(data && Array.isArray(data.candidates) && data.candidates.length){
        const cand = data.candidates[0];
        const parts = cand && cand.content && cand.content.parts;
        if(Array.isArray(parts)){
          const block = parts.find(function(p){ return p && p.text; });
          text = block ? block.text : "";
        }
      }
      if(!text){ text = "Não obtive uma resposta agora, " + CONFIG.address + ". Pode repetir, por favor?"; }

      const match = text.match(/\[\[SAVE:([a-z_]+)\|([^|]+)\|([\s\S]+?)\]\]/);
      if(match){
        saveOrUpdateNote(match[1].trim(), match[2].trim(), match[3].trim());
        text = text.replace(match[0], "").trim();
      }

      sessionMessages.push({ role: "assistant", content: text });
      speak(text);
    })
    .catch(function(err){
      clearTimeout(timeoutId);
      let msg;
      if(err && err.name === "AbortError"){
        msg = "A resposta demorou demais, " + CONFIG.address + ". Verifique sua conexão e tente de novo.";
      } else if(err && (err.status === 400 || err.status === 403)){
        msg = "Sua chave de API do Google foi recusada, " + CONFIG.address + ". Confira a chave no campo no topo da tela.";
      } else if(err && err.status === 404){
        msg = "O modelo " + CONFIG.model + " não foi encontrado. Ele pode ter sido aposentado — atualize o modelo nas configurações.";
      } else if(err && err.status === 503){
        msg = "O modelo está sobrecarregado no momento, " + CONFIG.address + ". Tente de novo em instantes.";
      } else if(err && err.status === 429){
        msg = "Atingimos o limite gratuito da API agora, " + CONFIG.address + ". Aguarde um pouco e tente de novo.";
      } else if(err && err.status){
        msg = "Houve um erro na resposta da API, código " + err.status + (err.detail ? ": " + err.detail : "") + ". Verifique sua chave, " + CONFIG.address + ".";
      } else {
        msg = "Não consegui me conectar à rede agora, " + CONFIG.address + ".";
      }
      speak(msg);
    });
  }

  /* ===================== SECOND BRAIN — DADOS ===================== */
  function saveOrUpdateNote(area, title, body){
    if(!AREA[area]) area = "meta";
    let note = notesState.find(function(n){ return n.title.toLowerCase() === title.toLowerCase(); });
    let isNew = false;
    if(note){
      note.area = area; note.body = body;
    } else {
      isNew = true;
      note = { id: "n" + Date.now(), area: area, title: title, body: body };
      notesState.push(note);
    }
    persistNotes();
    renderGraph();
    setTimeout(function(){ blinkNode(note.id); }, 60);
    return note;
  }

  function blinkNode(id){
    const g = document.querySelector('.jv-node[data-id="' + id + '"]');
    if(!g) return;
    g.classList.add("blink");
    setTimeout(function(){ g.classList.remove("blink"); }, 2400);
  }

  /* ===================== SECOND BRAIN — GRAFO SVG ===================== */
  let pulseAnimId = null;
  let pulseState = [];
  let edgesData = [];
  let graphAngle = 0;        // ângulo orbital atual (preservado entre renders)
  let graphTouchPauseUntil = 0;
  const GRAPH_ORBIT_SECONDS = 50; // uma volta completa em ~50s
  function graphReducedMotion(){
    try{ return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; }
  }

  function renderGraph(){
    const container = document.getElementById("graph-container");
    const notes = notesState;
    const W = 1000, H = 540;
    const coreX = W/2, coreY = H/2 - 10;

    const validRel = REL.filter(function(pair){
      return notes.some(function(n){return n.id===pair[0];}) && notes.some(function(n){return n.id===pair[1];});
    });

    const degree = {};
    validRel.forEach(function(p){
      degree[p[0]] = (degree[p[0]]||0) + 1;
      degree[p[1]] = (degree[p[1]]||0) + 1;
    });

    const rx = Math.min(420, 140 + notes.length*22);
    const ry = Math.min(210, 90 + notes.length*10);
    const n = notes.length || 1;

    const nodes = notes.map(function(note, i){
      const baseAngle = (i / n) * Math.PI * 2 - Math.PI/2;
      const angle = baseAngle + graphAngle;
      const x = coreX + Math.cos(angle) * rx;
      const y = coreY + Math.sin(angle) * ry;
      const r = 20 + Math.min(26, (degree[note.id]||0) * 6);
      const color = (AREA[note.area] && AREA[note.area].color) || AREA.meta.color;
      return { id: note.id, title: note.title, area: note.area, color: color, x: x, y: y, r: r,
               baseAngle: baseAngle, phase: i * 1.37 };
    });
    const nodeById = {};
    nodes.forEach(function(nd){ nodeById[nd.id] = nd; });

    edgesData = validRel.map(function(pair){
      const a = nodeById[pair[0]], b = nodeById[pair[1]];
      if(!a || !b) return null;
      const cx = a.x + (coreX - a.x) * 0.35 + (b.x - a.x) * 0 ;
      const midx = (a.x+b.x)/2, midy = (a.y+b.y)/2;
      const ctrlX = midx + (coreX - midx) * 0.35;
      const ctrlY = midy + (coreY - midy) * 0.35;
      return { aId:pair[0], bId:pair[1], x1:a.x, y1:a.y, cx:ctrlX, cy:ctrlY, x2:b.x, y2:b.y };
    }).filter(Boolean);

    let svg = "";
    svg += '<defs>';
    svg += '<radialGradient id="coreGrad" cx="35%" cy="30%" r="75%">';
    svg += '<stop offset="0%" stop-color="#c9b8ff"/><stop offset="45%" stop-color="' + AREA_ACCENT2() + '"/><stop offset="100%" stop-color="#2a1a5e"/>';
    svg += '</radialGradient>';
    svg += '<linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">';
    svg += '<stop offset="0%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#2fb8ff"/>';
    svg += '</linearGradient>';
    svg += '<filter id="glow" x="-60%" y="-60%" width="220%" height="220%">';
    svg += '<feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>';
    svg += '</filter>';
    svg += '</defs>';

    // raios finos núcleo -> nó
    nodes.forEach(function(nd){
      svg += '<line class="jv-ray" x1="'+coreX+'" y1="'+coreY+'" x2="'+nd.x+'" y2="'+nd.y+'" stroke="'+nd.color+'" stroke-width="1" opacity="0.22"/>';
    });

    // arestas densas (curvas)
    edgesData.forEach(function(e){
      svg += '<path class="jv-edge" d="M '+e.x1+' '+e.y1+' Q '+e.cx+' '+e.cy+' '+e.x2+' '+e.y2+'" '
           + 'stroke="url(#edgeGrad)" stroke-width="1.6" fill="none" stroke-dasharray="6 7" opacity="0.55">'
           + (graphReducedMotion() ? '' : '<animate attributeName="stroke-dashoffset" from="0" to="-26" dur="1.3s" repeatCount="indefinite"/>')
           + '</path>';
    });

    // pulsos de sinapse (posicionados via JS)
    const pulseCount = edgesData.length ? 16 : 0;
    for(let i=0;i<pulseCount;i++){
      svg += '<circle class="jv-pulse" r="3" fill="#ffffff" opacity="0"/>';
    }
    const rayPulseCount = Math.min(16, nodes.length * 2);
    for(let i=0;i<rayPulseCount;i++){
      svg += '<circle class="jv-ray-pulse" r="2.4" fill="#cfe9ff" opacity="0"/>';
    }

    // núcleo central
    svg += '<g class="jv-core" transform="translate('+coreX+','+coreY+')">';
    svg += '<circle class="jv-core-halo" r="74" fill="' + AREA_ACCENT2() + '" opacity="0.10"/>';
    svg += '<circle class="jv-core-pulse" r="52" fill="url(#coreGrad)" filter="url(#glow)"/>';
    svg += '<text text-anchor="middle" dominant-baseline="central" font-size="34">🧠</text>';
    svg += '</g>';

    // nós
    nodes.forEach(function(nd){
      const shortTitle = nd.title.length > 14 ? nd.title.slice(0,13) + "…" : nd.title;
      svg += '<g class="jv-node" data-id="'+nd.id+'" transform="translate('+nd.x+','+nd.y+')">';
      svg += '<circle class="jv-ring" r="'+(nd.r+8)+'" fill="none" stroke="'+nd.color+'" stroke-width="1.5" style="animation-delay:-'+(nd.phase % 3.2).toFixed(2)+'s"/>';
      svg += '<circle class="jv-core-node" r="'+nd.r+'" fill="'+nd.color+'" opacity="0.88" filter="url(#glow)"/>';
      svg += '<text y="'+(nd.r+16)+'" text-anchor="middle" fill="#dce9fb" font-size="12" font-family="var(--sans)">'+esc(shortTitle)+'</text>';
      svg += '</g>';
    });

    container.innerHTML = '<svg viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg">' + svg + '</svg>';

    container.querySelectorAll(".jv-node").forEach(function(g){
      g.addEventListener("click", function(){
        if(!isAdmin) return; // fora do modo admin, as notas só podem ser vistas
        const id = g.getAttribute("data-id");
        openModal(id);
      });
    });

    setupGraphAnimation(container, nodes, coreX, coreY, rx, ry);
    updateLegend(nodes);
    updateCounts();
  }

  function AREA_ACCENT2(){ return "#8b5cf6"; }

  // Animação viva do grafo: órbita lenta das notas ao redor do núcleo,
  // pulso/respiração dos nós e do núcleo, flutuação orgânica e partículas
  // fluindo pelas linhas em direção ao centro. Um único rAF; pausa com a
  // aba oculta, tela de desbloqueio/ativação por cima, app não iniciado,
  // toque no grafo e prefers-reduced-motion (aí fica estático).
  function setupGraphAnimation(container, nodes, coreX, coreY, rx, ry){
    if(pulseAnimId){ cancelAnimationFrame(pulseAnimId); pulseAnimId = null; }
    if(graphReducedMotion() || !nodes.length) return;

    const nodeEls = {};
    container.querySelectorAll(".jv-node").forEach(function(g){
      nodeEls[g.getAttribute("data-id")] = { g: g, core: g.querySelector(".jv-core-node") };
    });
    const rayEls = Array.from(container.querySelectorAll(".jv-ray"));
    const edgeEls = Array.from(container.querySelectorAll(".jv-edge"));
    const pulseEls = Array.from(container.querySelectorAll(".jv-pulse"));
    const rayPulseEls = Array.from(container.querySelectorAll(".jv-ray-pulse"));
    const coreG = container.querySelector(".jv-core");
    const halo = container.querySelector(".jv-core-halo");
    const lockScreen = document.getElementById("lock-screen");
    const activationScreen = document.getElementById("activation-screen");

    pulseState = pulseEls.map(function(){
      return { edgeIdx: Math.floor(Math.random()*Math.max(1, edgesData.length)), t: Math.random(), speed: 0.22 + Math.random()*0.2 };
    });
    const rayPulseState = rayPulseEls.map(function(_, i){
      return { nodeIdx: i % nodes.length, t: Math.random(), speed: 0.16 + Math.random()*0.14 };
    });

    container.onpointerdown = function(){
      graphTouchPauseUntil = performance.now() + 2500; // pausa p/ tocar na nota com precisão
    };

    function graphPaused(now){
      if(document.hidden) return true;
      if(typeof appInitialized !== "undefined" && !appInitialized) return true;
      if(lockScreen && lockScreen.classList.contains("show")) return true;
      if(activationScreen && activationScreen.style.display === "flex") return true;
      if(now < graphTouchPauseUntil) return true;
      return false;
    }

    let last = performance.now();
    let elapsed = 0;
    function frame(now){
      pulseAnimId = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last)/1000);
      last = now;
      if(graphPaused(now)) return;
      elapsed += dt;
      graphAngle += (Math.PI * 2 / GRAPH_ORBIT_SECONDS) * dt;

      const pos = {};
      nodes.forEach(function(nd, i){
        const ang = nd.baseAngle + graphAngle;
        const wobble = Math.sin(elapsed * 0.7 + nd.phase) * 6;      // flutuação radial
        const bob = Math.sin(elapsed * 0.9 + nd.phase * 1.7) * 3;   // balanço vertical
        const x = coreX + Math.cos(ang) * (rx + wobble);
        const y = coreY + Math.sin(ang) * (ry + wobble * 0.6) + bob;
        pos[nd.id] = { x: x, y: y };
        const scale = 1 + 0.07 * Math.sin(elapsed * (1.6 + (i % 3) * 0.35) + nd.phase);
        const el = nodeEls[nd.id];
        if(el){
          el.g.setAttribute("transform", "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ") scale(" + scale.toFixed(3) + ")");
          if(el.core) el.core.setAttribute("opacity", (0.82 + 0.13 * Math.sin(elapsed * 1.8 + nd.phase)).toFixed(2));
        }
        const ray = rayEls[i];
        if(ray){ ray.setAttribute("x2", x.toFixed(1)); ray.setAttribute("y2", y.toFixed(1)); }
      });

      edgesData.forEach(function(e, i){
        const a = pos[e.aId], b = pos[e.bId], el = edgeEls[i];
        if(!a || !b || !el) return;
        const midx = (a.x + b.x)/2, midy = (a.y + b.y)/2;
        e.x1 = a.x; e.y1 = a.y; e.x2 = b.x; e.y2 = b.y;
        e.cx = midx + (coreX - midx) * 0.35;
        e.cy = midy + (coreY - midy) * 0.35;
        el.setAttribute("d", "M " + e.x1.toFixed(1) + " " + e.y1.toFixed(1) +
          " Q " + e.cx.toFixed(1) + " " + e.cy.toFixed(1) + " " + e.x2.toFixed(1) + " " + e.y2.toFixed(1));
      });

      // núcleo vivo: respiração + halo oscilando
      if(coreG){
        const cs = 1 + 0.05 * Math.sin(elapsed * 1.1);
        coreG.setAttribute("transform", "translate(" + coreX + "," + coreY + ") scale(" + cs.toFixed(3) + ")");
      }
      if(halo){
        halo.setAttribute("r", (74 + 10 * Math.sin(elapsed * 0.9)).toFixed(1));
        halo.setAttribute("opacity", (0.09 + 0.045 * Math.sin(elapsed * 0.9)).toFixed(3));
      }

      // partículas nas arestas
      pulseState.forEach(function(p, i){
        const e = edgesData[p.edgeIdx];
        const el = pulseEls[i];
        if(!e || !el) return;
        p.t += p.speed * dt;
        if(p.t > 1){ p.t = 0; p.edgeIdx = Math.floor(Math.random()*edgesData.length); }
        const t = p.t;
        el.setAttribute("cx", ((1-t)*(1-t)*e.x1 + 2*(1-t)*t*e.cx + t*t*e.x2).toFixed(1));
        el.setAttribute("cy", ((1-t)*(1-t)*e.y1 + 2*(1-t)*t*e.cy + t*t*e.y2).toFixed(1));
        el.setAttribute("opacity", Math.sin(t * Math.PI).toFixed(2));
      });

      // partículas nos raios, fluindo da nota para o centro
      rayPulseState.forEach(function(p, i){
        const nd = nodes[p.nodeIdx];
        const el = rayPulseEls[i];
        if(!nd || !el || !pos[nd.id]) return;
        p.t += p.speed * dt;
        if(p.t > 1){ p.t = 0; p.nodeIdx = Math.floor(Math.random()*nodes.length); }
        const from = pos[nd.id];
        const t = p.t;
        el.setAttribute("cx", (from.x + (coreX - from.x) * t).toFixed(1));
        el.setAttribute("cy", (from.y + (coreY - from.y) * t).toFixed(1));
        el.setAttribute("opacity", (Math.sin(t * Math.PI) * 0.9).toFixed(2));
      });
    }
    pulseAnimId = requestAnimationFrame(frame);
  }

  function updateLegend(nodes){
    const legend = document.getElementById("legend");
    const seen = {};
    let html = "";
    nodes.forEach(function(nd){
      if(seen[nd.area]) return;
      seen[nd.area] = true;
      const label = (AREA[nd.area] && AREA[nd.area].label) || nd.area;
      html += '<span class="legend-item"><span class="legend-dot" style="background:'+nd.color+'"></span>'+esc(label)+'</span>';
    });
    html += '<span class="legend-flag">✓ contexto injetado em todos os comandos do '+esc(CONFIG.name)+'</span>';
    legend.innerHTML = html;
  }

  function updateCounts(){
    const areas = {};
    notesState.forEach(function(n){ areas[n.area] = true; });
    document.getElementById("brain-count").textContent =
      notesState.length + " notas · " + Object.keys(areas).length + " áreas";
  }

  /* ===================== MODAL DE EDIÇÃO ===================== */
  let modalNoteId = null;
  function openModal(id){
    if(!isAdmin) return; // edição de notas só no modo admin
    modalNoteId = id;
    const titleEl = document.getElementById("modal-title");
    const delBtn = document.getElementById("note-delete-btn");
    if(id){
      const note = notesState.find(function(n){ return n.id === id; });
      if(!note) return;
      titleEl.textContent = "Editar nota";
      document.getElementById("note-title-input").value = note.title;
      document.getElementById("note-area-input").value = AREA[note.area] ? note.area : "meta";
      document.getElementById("note-body-input").value = note.body;
      delBtn.style.display = "inline-block";
    } else {
      titleEl.textContent = "Nova nota";
      document.getElementById("note-title-input").value = "";
      document.getElementById("note-area-input").value = "metas";
      document.getElementById("note-body-input").value = "";
      delBtn.style.display = "none";
    }
    document.getElementById("note-modal").style.display = "flex";
  }
  function closeModal(){
    document.getElementById("note-modal").style.display = "none";
    modalNoteId = null;
  }
  function saveModalNote(){
    if(!isAdmin) return;
    const title = document.getElementById("note-title-input").value.trim();
    const area = document.getElementById("note-area-input").value;
    const body = document.getElementById("note-body-input").value.trim();
    if(!title || !body){ return; }
    if(modalNoteId){
      const note = notesState.find(function(n){ return n.id === modalNoteId; });
      if(note){ note.title = title; note.area = area; note.body = body; }
    } else {
      notesState.push({ id: "n" + Date.now(), title: title, area: area, body: body });
    }
    persistNotes();
    closeModal();
    renderGraph();
  }
  function deleteModalNote(){
    if(!isAdmin) return;
    if(!modalNoteId) return;
    notesState = notesState.filter(function(n){ return n.id !== modalNoteId; });
    persistNotes();
    closeModal();
    renderGraph();
  }


  /* v4.5 HUD: relógio do topo + telemetria com estados reais (sem inventar) */
  function hudTick(){
    if(document.hidden) return;
    const now = new Date();
    const pad = function(n){ return (n < 10 ? "0" : "") + n; };
    const clock = document.getElementById("hud-clock");
    if(clock) clock.textContent = pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds());
    const orb = document.getElementById("orb");
    const st = document.getElementById("status-line");
    const tel = document.getElementById("tel-state");
    if(tel && st) tel.textContent = st.textContent || "EM ESPERA";
    const eq = document.getElementById("hud-eq");
    if(eq && orb) eq.classList.toggle("active", /listening|speaking|voice-active/.test(orb.className));
    const copy = function(fromId, toId){
      const f = document.getElementById(fromId), t = document.getElementById(toId);
      if(f && t) t.textContent = (f.textContent || "—").replace(/^☁️\s*/, "");
    };
    copy("key-status", "tel-key");
    copy("cloud-status", "tel-cloud");
    copy("google-status", "tel-google");
    const voice = document.getElementById("tel-voice");
    if(voice){
      const ind = document.getElementById("live-listen-indicator");
      voice.textContent = ind && ind.classList.contains("on") ? "ATIVO" : "EM ESPERA";
    }
  }
  setInterval(hudTick, 1000);
  hudTick();

})();
