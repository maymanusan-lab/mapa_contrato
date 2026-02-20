document.addEventListener('DOMContentLoaded', async () => {
    'use strict';

// =========================
// API Backend (SQLite) - Fonte de verdade
// =========================
const API_BASE = (window.API_BASE_URL || "http://localhost:3001").replace(/\/$/, "");



// =========================
// Auth simples (API KEY) — libera escrita/edição
// - Backend exige o token em rotas de escrita (POST/PUT/DELETE/upload).
// - Header aceito: x-api-key: <TOKEN> (ou Authorization: Bearer <TOKEN>)
// =========================
const Auth = (() => {
  const LS_KEY = "mapa_contratos_api_key";
  let _key = "";

  function getKey(){ return _key || ""; }
  function setKey(k){
    _key = String(k || "").trim();
    try{
      if(_key) localStorage.setItem(LS_KEY, _key);
      else localStorage.removeItem(LS_KEY);
    }catch(e){}
    renderAuthUI();
  }
  function load(){
    try{ _key = String(localStorage.getItem(LS_KEY) || "").trim(); }catch(e){ _key = ""; }
  }
  function unlocked(){ return Boolean(getKey()); }

  function ensureUI(){
    // injeta controles na barra de ações (sem exigir alteração no index.html)
    const host = document.querySelector(".actionsRow.actions.primary-actions");
    if(!host) return;

    if(document.getElementById("authKeyInput")) return;

    const wrap = document.createElement("div");
    wrap.className = "dd-wrap";
    wrap.style.display = "inline-flex";
    wrap.style.gap = "8px";
    wrap.style.alignItems = "center";

    const input = document.createElement("input");
    input.id = "authKeyInput";
    input.type = "password";
    input.placeholder = "Senha/Token";
    input.autocomplete = "current-password";
    input.className = "btn-ghost";
    input.style.padding = "10px 12px";
    input.style.minWidth = "150px";

    const btn = document.createElement("button");
    btn.id = "authUnlockBtn";
    btn.type = "button";
    btn.className = "btn-ghost";
    btn.textContent = "Desbloquear";
    btn.title = "Informe a senha/token para liberar edição e gravação no servidor";

    btn.addEventListener("click", () => {
      const v = String(input.value || "").trim();
      if(!v){
        setKey("");
        toast("Edição bloqueada.");
        return;
      }
      setKey(v);
      toast("Edição liberada.");
    });

    input.addEventListener("keydown", (ev) => {
      if(ev.key === "Enter") btn.click();
    });

    wrap.appendChild(input);
    wrap.appendChild(btn);

    // Coloca depois do botão Pendentes NF (primeiro item)
    const firstBtn = host.querySelector("#btnFilterNF");
    if(firstBtn && firstBtn.parentNode){
      firstBtn.insertAdjacentElement("afterend", wrap);
    }else{
      host.appendChild(wrap);
    }
  }

  function renderAuthUI(){
    const input = document.getElementById("authKeyInput");
    const btn = document.getElementById("authUnlockBtn");
    if(!input || !btn) return;
    const ok = unlocked();
    btn.textContent = ok ? "Bloquear" : "Desbloquear";
    btn.title = ok ? "Clique para bloquear a edição (remove o token salvo)." : "Clique para liberar a edição.";
    if(ok) input.value = getKey();
  }

  function requireUnlocked(){
    if(unlocked()) return true;
    toast("Edição bloqueada: informe a senha/token.");
    return false;
  }

  return { load, getKey, setKey, unlocked, ensureUI, renderAuthUI, requireUnlocked };
})();
Auth.load();
Auth.ensureUI();
Auth.renderAuthUI();
// =========================
// UI: Indicador de Sincronização
// =========================
const SyncUI = (() => {
  const ID = "sync-indicator";
  const STYLE_ID = "sync-indicator-style";

  function ensure(){
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = `
        #${ID}{
          position: fixed;
          right: 12px;
          bottom: 12px;
          z-index: 9999;
          padding: 8px 10px;
          border-radius: 999px;
          background: rgba(255,255,255,.08);
          border: 1px solid rgba(255,255,255,.18);
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          color: #eafff4;
          font: 600 12px/1.1 system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
          box-shadow: 0 10px 35px rgba(0,0,0,.28);
          user-select: none;
          display: flex;
          gap: 8px;
          align-items: center;
          opacity: .95;
        }
        #${ID}[data-state="sync"]{ outline: 1px solid rgba(74,222,128,.25); }
        #${ID}[data-state="busy"]{ outline: 1px solid rgba(251,191,36,.25); }
        #${ID} .dot{
          width: 8px; height: 8px; border-radius: 50%;
          background: rgba(234,255,244,.55);
        }
        #${ID}[data-state="sync"] .dot{ background: rgba(74,222,128,.9); }
        #${ID}[data-state="busy"] .dot{ background: rgba(251,191,36,.9); }
      `;
      document.head.appendChild(style);
    }

    let el = document.getElementById(ID);
    if (!el) {
      el = document.createElement("div");
      el.id = ID;
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.innerHTML = `<span class="dot" aria-hidden="true"></span><span class="txt">Sincronizado</span>`;
      document.body.appendChild(el);
    }
    return el;
  }

  function set(state, text){
    const el = ensure();
    el.dataset.state = state;
    const t = el.querySelector(".txt");
    if (t) t.textContent = text;
  }

  function fmtTime(d){
    try{
      return new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }catch{ return ""; }
  }

  return {
    sync(at){
      const suffix = at ? ` • ${fmtTime(at)}` : "";
      set("sync", `Sincronizado${suffix}`);
    },
    busy(msg="Atualizando..."){
      set("busy", msg);
    },
    error(){
      set("busy", "Sem conexão");
    }
  };
})();


async function apiRequest(path, opts = {}){
  const url = `${API_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
  const { method="GET", json, headers={}, ...rest } = opts;

  const finalHeaders = { ...headers };
  // Token para rotas de escrita
  const m = String(method || 'GET').toUpperCase();
  if (m !== 'GET' && Auth && Auth.getKey && Auth.getKey()) {
    finalHeaders['x-api-key'] = Auth.getKey();
    if (!finalHeaders['Authorization']) finalHeaders['Authorization'] = `Bearer ${Auth.getKey()}`;
  }
  if (json !== undefined) finalHeaders["Content-Type"] = "application/json";

  let res;
  try{
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body: (json === undefined) ? undefined : JSON.stringify(json),
      ...rest
    });
  }catch(err){
    const e = new Error("Falha de rede ao comunicar com a API");
    e.cause = err;
    throw e;
  }

  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const isJson = ct.includes("application/json");

  const payload = await (async ()=>{
    try{
      return isJson ? await res.json() : await res.text();
    }catch{
      return isJson ? null : "";
    }
  })();

  if(!res.ok){
    const msg = (payload && typeof payload === "object" && payload.error) ? payload.error
              : (typeof payload === "string" && payload.trim()) ? payload.trim()
              : `Erro HTTP ${res.status}`;
    const e = new Error(msg);
    e.status = res.status;
    e.payload = payload;
    throw e;
  }

  return payload;
}


async function apiGetContratos(){
  const data = await apiRequest("/api/contratos", { headers: { "Accept": "application/json" } });
  return Array.isArray(data) ? data : [];
}

async function apiImportContratos(arr){
  return await apiRequest("/api/contratos/import", { method: "POST", json: arr });
}

async function apiCreateContrato(obj){
  return await apiRequest("/api/contratos", { method: "POST", json: obj });
}

async function apiGetStatus(){
  // { version, last_modified }
  return await apiRequest("/api/status", { headers: { "Accept": "application/json" } });
}

// =========================
// Tempo real (Polling Inteligente)
// =========================
const POLL_INTERVAL_MS = 15000;
let lastServerVersion = null;
let lastServerModified = null;
let pollTimer = null;

async function syncStatusOnly(){
  SyncUI.busy("Atualizando...");
  try{
    const st = await apiGetStatus();
    if (st && typeof st.version === "number") lastServerVersion = st.version;
    if (st && st.last_modified) lastServerModified = st.last_modified;
    SyncUI.sync(lastServerModified);
    return st;
  }catch(e){
    console.error(e);
    SyncUI.error();
    return null;
  }
}

async function syncPullIfChanged(){
  // Checa status sem baixar contratos completos
  try{
    const st = await apiGetStatus();
    const v = (st && typeof st.version === "number") ? st.version : null;

    // primeira vez: só registra e marca sincronizado
    if (lastServerVersion == null && v != null){
      lastServerVersion = v;
      lastServerModified = st.last_modified || null;
      SyncUI.sync(lastServerModified);
      return;
    }

    if (v != null && lastServerVersion != null && v !== lastServerVersion){
      SyncUI.busy("Atualizando...");
      const fresh = await apiGetContratos();

      // atualiza fonte de verdade local
      currentData = Array.isArray(fresh) ? fresh : [];
      CONTRACTS = currentData;

      // re-render
      renderAll();

      lastServerVersion = v;
      lastServerModified = st.last_modified || null;
      SyncUI.sync(lastServerModified);
    }
  }catch(e){
    console.error(e);
    SyncUI.error();
  }
}

function startPolling(){
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(syncPullIfChanged, POLL_INTERVAL_MS);
}


// Backup embutido (se existir). Evita crash caso CONTRACTS_DATA não esteja definido.
const CONTRACTS_DATA_SAFE = (typeof CONTRACTS_DATA !== "undefined" && Array.isArray(CONTRACTS_DATA))
  ? CONTRACTS_DATA
  : (Array.isArray(window.CONTRACTS_DATA) ? window.CONTRACTS_DATA : []);


  function escapeHtml(str){
    return String(str ?? "").replace(/[&<>"']/g, (m)=>({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[m]));
  }
  const escapeHTML = escapeHtml;
  
  // DADOS EMBUTIDOS (BLINDADO)
  

  // 1. Mantenha a CONTRACTS_DATA como backup original (dados do PDF)
// 2. Crie a variável de trabalho que o sistema usará:

// Sincronização: API (fonte de verdade) + cache local (fallback)
const STORAGE = {
  UI:   "contracts_ui_state_v1"
};

const Cache = {
  read(key){
    try{
      const raw = localStorage.getItem(key);
      if(!raw) return null;
      return JSON.parse(raw);
    }catch(e){ return null; }
  },
  write(key, value){
    try{ localStorage.setItem(key, JSON.stringify(value)); }catch(e){}
  }
};

let currentData = [];

let fileHandle = null; // File System Access API (opcional)

const Sync = {
  async load(){
    // Fonte de verdade: API (sem fallback de dados em localStorage)
    const fromApi = await apiGetContratos();
    return Array.isArray(fromApi) ? fromApi : [];
  },

  async save(data, opts = {}){

    let salvouApi = false;
    try{
      const resp = await apiImportContratos(data);
      salvouApi = true;
      if (resp && typeof resp.version === "number") lastServerVersion = resp.version;
      if (resp && resp.last_modified) lastServerModified = resp.last_modified;
      SyncUI.sync(lastServerModified);
    }catch(err){
      console.error("Erro ao salvar na API:", err);
      if(opts && opts.strictApi) throw err;
    }

    // Backup físico opcional (se estiver vinculado via File System Access API)
    let salvouFisico = false;
    if (fileHandle) {
      try {
        const writable = await fileHandle.createWritable();
        const conteudo = `const CONTRACTS_DATA = ${JSON.stringify(data, null, 2)};`;
        await writable.write(conteudo);
        await writable.close();
        salvouFisico = true;
      } catch (err) {
        console.error("Erro ao gravar no arquivo:", err);
      }
    }

    if (!salvouApi && !salvouFisico) {
      try{ showBackupPrompt(); }catch(e){}
    }

    return { salvouApi, salvouFisico };
  }
};

SyncUI.busy("Atualizando...");
currentData = await Sync.load();
await syncStatusOnly();

// Normaliza e protege contra JSON incompleto
  const CONTRACTS_BASE = Array.isArray(currentData) ? currentData.filter(it => it && typeof it === 'object') : [];

  // Persistência de dados (cache local + backup/import)
  
  function _safeJsonParse(raw){
    try{ return JSON.parse(raw); }catch(e){ return null; }
  }

  function validateContractsArray(arr){
    if(!Array.isArray(arr)) return null;
    // Mantém compatibilidade e preserva campos extras (ex.: id, aditivos, timestamps).
    const out = [];
    for(const it of arr){
      if(!it || typeof it !== "object") continue;
      const base = { ...it };
      base.fiscal = it.fiscal ?? "";
      base.numero_contrato = it.numero_contrato ?? "";
      base.credor = it.credor ?? "";
      base.cnpj = it.cnpj ?? "";
      base.valor = (typeof it.valor === "number") ? it.valor : (Number(it.valor) || 0);
      base.vigencia_inicio = (it.vigencia_inicio === null || it.vigencia_inicio === undefined) ? null : String(it.vigencia_inicio);
      base.vigencia_fim = (it.vigencia_fim === null || it.vigencia_fim === undefined) ? null : String(it.vigencia_fim);
      base.objeto = it.objeto ?? "";
      base.nf_atestada = (it.nf_atestada === true);
      // aditivos opcional
      if(Array.isArray(it.aditivos)) base.aditivos = it.aditivos;
      out.push(base);
    }
    return out;
  }


  // Normaliza o dataset carregado (mantém compatibilidade e campos extras como aditivos)
  (function(){
    const valid = validateContractsArray(currentData);
    if(valid && valid.length){
      for(let i=0;i<valid.length;i++){
        const src = currentData[i];
        if(src && typeof src === "object"){
          if(Array.isArray(src.aditivos)) valid[i].aditivos = src.aditivos;
          if(src.nf_atestada === true) valid[i].nf_atestada = true;
        }
      }
      currentData = valid;    }else{
      currentData = [...CONTRACTS_DATA_SAFE];    }
  })();


  function loadContractsData(){
    const valid = validateContractsArray(currentData);
    return valid || CONTRACTS_BASE;
  }

  // DADOS EM USO (prioriza cache do navegador)
  let CONTRACTS = Array.isArray(currentData) ? currentData : loadContractsData();

  
async function persistirAlteracoes() {
  await Sync.save(currentData);
  renderAll();
}

async function persistAndSync(){
  // Mantido por compatibilidade interna: chama o motor unificado.
  await persistirAlteracoes();
}





  
  // CONFIGURAÇÕES / CONSTANTES (tudo centralizado para manutenção)

  // APP (BLINDADO)
  const LOCALE = "pt-BR";
  const ALERT_DAYS = 30;
const __DOM_CACHE = Object.create(null);
  const el = (id)=> (__DOM_CACHE[id] ||= document.getElementById(id));

  // Utils (performance & resiliência)
  const Utils = {
    _warnedDates: new Set(),
    _dateWarn(str){
      // aviso amigável no console (não altera UI)
      if(this._warnedDates.has(str)) return;
      this._warnedDates.add(str);
      try{ console.warn(`[Mapa de Contratos] Data inválida: "${str}". Use o formato DD/MM/AAAA.`); }catch(_e){}
    },
    debounce(fn, wait){
      let t = null;
      return function(...args){
        if(t) clearTimeout(t);
        t = setTimeout(()=>fn.apply(this,args), wait);
      };
    }
  };
// State helpers (centraliza render)
function updateNFButton(){
  try{

    const linkBtn = el("btnVincular");
    if(linkBtn){
      linkBtn.addEventListener("click", (e)=>{
        e.stopPropagation();
        vincularArquivo();
      });
    }

    const nfBtn = el("btnFilterNF");
    if(!nfBtn) return;
    nfBtn.setAttribute("aria-pressed", String(!!state.nfPendingOnly));
    nfBtn.textContent = state.nfPendingOnly ? "Pendentes NF ✓" : "Pendentes NF";
  }catch(e){}
}

function setState(patch){
  try{
    if(patch && typeof patch==="object") Object.assign(state, patch);
  }catch(e){}
  // Ao clicar/selecionar "Todos", limpa o filtro de NF pendente
  try{
    if(patch && Object.prototype.hasOwnProperty.call(patch, "status") && String(patch.status) === "Todos"){
      state.nfPendingOnly = false;
      updateNFButton();
    }
  }catch(e){}
  // Persistência automática da UI
  saveUIStateDebounced();
  renderAll();
}

function toggleObjectExpanded(key){
  if(!key) return;
  if(state.expandedObjects.has(key)) state.expandedObjects.delete(key);
  else state.expandedObjects.add(key);
  saveUIStateDebounced();
}

function findByKey(key){
  if(!key) return null;
  return CONTRACTS.find(it => keyOf(it) === key) || null;
}

// Event delegation (um listener só)
function onDelegatedClick(ev){
  const t = ev.target;

  // 1) Copy (cards)
  const copyBtn = t && t.closest && t.closest("button.copyAction");
  if(copyBtn){
    ev.preventDefault();
    ev.stopPropagation();
    const enc = copyBtn.dataset.copy || "";
    try{ copyText(decodeURIComponent(enc)); }catch(e){ copyText(enc); }
    return;
  }

  // 2) Renew (cards)
  const renewBtn = t && t.closest && t.closest("button.renewAction");
  if(renewBtn){
    ev.preventDefault();
    ev.stopPropagation();
    const k = renewBtn.dataset.key || "";
    const it = findByKey(k);
    if(it){ toggleRenewed(it); renderAll(); }
    return;
  }

  // 3) Object toggle (cards)
  const objBtn = t && t.closest && t.closest("button.objToggle");
  if(objBtn){
    ev.preventDefault();
    ev.stopPropagation();
    const k = objBtn.dataset.key || "";
    if(k){ toggleObjectExpanded(k); renderAll(); }
    return;
  }

  // 4) Table: copy/renew/obj via data-*
  const elCopy = t && t.closest && t.closest("[data-copy]");
  if(elCopy){
    ev.preventDefault();
    ev.stopPropagation();
    copyText(elCopy.getAttribute("data-copy") || "");
    return;
  }

  const elRenew = t && t.closest && t.closest("[data-renew]");
  if(elRenew){
    ev.preventDefault();
    ev.stopPropagation();
    const k = elRenew.getAttribute("data-renew") || "";
    const it = findByKey(k);
    if(it){ toggleRenewed(it); renderAll(); }
    return;
  }

  const elObj = t && t.closest && t.closest("[data-obj]");
  if(elObj){
    ev.preventDefault();
    ev.stopPropagation();
    const k = elObj.getAttribute("data-obj") || "";
    if(k){ toggleObjectExpanded(k); renderAll(); }
    return;
  }

  // 5) Mobile: tap on card toggles objeto (exceto botões/links/inputs)
  const card = t && t.closest && t.closest(".contract");
  if(card && !t.closest("a,button,input,select,textarea")){
    const isMobile = window.matchMedia("(max-width: 600px)").matches;
    if(isMobile){
      const k = card.dataset.key || "";
      if(k){ toggleObjectExpanded(k); renderAll(); }
    }
  }
}

  const state = {
    view: "cards", // "cards" | "table"
    groupBy: "Fiscal",
    status: "Todos",
    sortBy: "fim_asc",
    query: "",
    vmin: null,
    vmax: null,
    month: null, // 0-11 (filtro por mês do ano atual)
    renewed: new Set(), // contratos marcados como renovados (localStorage)
    expandedObjects: new Set(), // keys for mobile object toggle
    nfPendingOnly: false, // filtrar contratos com NF pendente
  };

  // ---------- Persistência do estado da UI (filtros/visualização + objetos expandidos) ----------
  function loadUIState(){
    try{
      const raw = localStorage.getItem(STORAGE.UI);
      if(!raw) return null;
      const parsed = _safeJsonParse(raw);
      if(!parsed || typeof parsed !== "object") return null;
      return parsed;
    }catch(e){ return null; }
  }

  function applyUIState(saved){
    try{
      if(!saved || typeof saved !== "object") return;
      if(typeof saved.view === "string") state.view = saved.view;
      if(typeof saved.groupBy === "string") state.groupBy = saved.groupBy;
      if(typeof saved.status === "string") state.status = saved.status;
      if(typeof saved.sortBy === "string") state.sortBy = saved.sortBy;
      if(typeof saved.query === "string") state.query = saved.query;
      if(saved.vmin !== undefined) state.vmin = saved.vmin;
      if(saved.vmax !== undefined) state.vmax = saved.vmax;
      if(saved.month !== undefined) state.month = saved.month;
      if(Array.isArray(saved.expandedObjects)){
        state.expandedObjects = new Set(saved.expandedObjects.map(String));
      }
    }catch(e){}
  }

  function serializeUIState(){
    return {
      view: state.view,
      groupBy: state.groupBy,
      status: state.status,
      sortBy: state.sortBy,
      query: state.query,
      vmin: state.vmin,
      vmax: state.vmax,
      month: state.month,
      nfPendingOnly: !!state.nfPendingOnly,
      expandedObjects: Array.from(state.expandedObjects || []).map(String),
    };
  }

  let __uiSaveTimer = null;
  function saveUIStateDebounced(){
    try{
      if(__uiSaveTimer) clearTimeout(__uiSaveTimer);
      __uiSaveTimer = setTimeout(saveUIStateNow, 220);
    }catch(e){}
  }

  function saveUIStateNow(){
    try{
      localStorage.setItem(STORAGE.UI, JSON.stringify(serializeUIState()));
    }catch(e){}
  }

  // Aplicar estado salvo (sem alterar a lógica; só define defaults iniciais)
  applyUIState(loadUIState());


  // ---------- Notificações (Web Notifications API + alerta sonoro)
  // Regras:
  // - Pede permissão ao carregar (init)
  // - Notifica (desktop) + som quando um contrato entra em "A Vencer"
  // - Evita spam lembrando contratos já notificados nesta sessão
  const __notif = {
    supported: ("Notification" in window),
    permissionAsked: false,
    firstScanDone: false,
    notifiedIds: new Set(),
    soundUrl: "data:audio/wav;base64,UklGRqQHAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YYAHAAAAAGUUbh8KHMcLHfb85EHgGer+/c4S/h70HJ8NC/gd5hHgrej++yURbh7AHWoPAvpZ5wHgWecC+moPwB1uHiUR/vut6BHgHeYL+J8N9Bz+Hs4S/v0Z6kHg/OQd9scLChxuH2UUAACb65Lg9uM59OMJBBu/H+cVAgIy7QLhDONh8vUH4xnvH1MXAgTb7pLhQOKW8P4Fpxj/H6cY/gWW8EDikuHb7gIEUxfvH+MZ9Qdh8gzjAuEy7QIC5xW/HwQb4wk59PbjkuCb6wAAZRRuHwocxwsd9vzkQeAZ6v79zhL+HvQcnw0L+B3mEeCt6P77JRFuHsAdag8C+lnnAeBZ5wL6ag/AHW4eJRH++63oEeAd5gv4nw30HP4ezhL+/RnqQeD85B32xwsKHG4fZRQAAJvrkuD24zn04wkEG78f5xUCAjLtAuEM42Hy9QfjGe8fUxcCBNvukuFA4pbw/gWnGP8fpxj+BZbwQOKS4dvuAgRTF+8f4xn1B2HyDOMC4TLtAgLnFb8fBBvjCTn09uOS4JvrAABlFG4fChzHCx32/ORB4Bnq/v3OEv4e9ByfDQv4HeYR4K3o/vslEW4ewB1qDwL6WecB4FnnAvpqD8Adbh4lEf77regR4B3mC/ifDfQc/h7OEv79GepB4PzkHfbHCwocbh9lFAAAm+uS4PbjOfTjCQQbvx/nFQICMu0C4QzjYfL1B+MZ7x9TFwIE2+6S4UDilvD+BacY/x+nGP4FlvBA4pLh2+4CBFMX7x/jGfUHYfIM4wLhMu0CAucVvx8EG+MJOfT245Lgm+sAAGUUbh8KHMcLHfb85EHgGer+/c4S/h70HJ8NC/gd5hHgrej++yURbh7AHWoPAvpZ5wHgWecC+moPwB1uHiUR/vut6BHgHeYL+J8N9Bz+Hs4S/v0Z6kHg/OQd9scLChxuH2UUAACb65Lg9uM59OMJBBu/H+cVAgIy7QLhDONh8vUH4xnvH1MXAgTb7pLhQOKW8P4Fpxj/H6cY/gWW8EDikuHb7gIEUxfvH+MZ9Qdh8gzjAuEy7QIC5xW/HwQb4wk59PbjkuCb6wAAZRRuHwocxwsd9vzkQeAZ6v79zhL+HvQcnw0L+B3mEeCt6P77JRFuHsAdag8C+lnnAeBZ5wL6ag/AHW4eJRH++63oEeAd5gv4nw30HP4ezhL+/RnqQeD85B32xwsKHG4fZRQAAJvrkuD24zn04wkEG78f5xUCAjLtAuEM42Hy9QfjGe8fUxcCBNvukuFA4pbw/gWnGP8fpxj+BZbwQOKS4dvuAgRTF+8f4xn1B2HyDOMC4TLtAgLnFb8fBBvjCTn09uOS4JvrAABlFG4fChzHCx32/ORB4Bnq/v3OEv4e9ByfDQv4HeYR4K3o/vslEW4ewB1qDwL6WecB4FnnAvpqD8Adbh4lEf77regR4B3mC/ifDfQc/h7OEv79GepB4PzkHfbHCwocbh9lFAAAm+uS4PbjOfTjCQQbvx/nFQICMu0C4QzjYfL1B+MZ7x9TFwIE2+6S4UDilvD+BacY/x+nGP4FlvBA4pLh2+4CBFMX7x/jGfUHYfIM4wLhMu0CAucVvx8EG+MJOfT245Lgm+sAAGUUbh8KHMcLHfb85EHgGer+/c4S/h70HJ8NC/gd5hHgrej++yURbh7AHWoPAvpZ5wHgWecC+moPwB1uHiUR/vut6BHgHeYL+J8N9Bz+Hs4S/v0Z6kHg/OQd9scLChxuH2UUAACb65Lg9uM59OMJBBu/H+cVAgIy7QLhDONh8vUH4xnvH1MXAgTb7pLhQOKW8P4Fpxj/H6cY/gWW8EDikuHb7gIEUxfvH+MZ9Qdh8gzjAuEy7QIC5xW/HwQb4wk59PbjkuCb6wAAZRRuHwocxwsd9vzkQeAZ6v79zhL+HvQcnw0L+B3mEeCt6P77JRFuHsAdag8C+lnnAeBZ5wL6ag/AHW4eJRH++63oEeAd5gv4nw30HP4ezhL+/RnqQeD85B32xwsKHG4fZRQAAJvrkuD24zn04wkEG78f5xUCAjLtAuEM42Hy9QfjGe8fUxcCBNvukuFA4pbw/gWnGP8fpxj+BZbwQOKS4dvuAgRTF+8f4xn1B2HyDOMC4TLtAgLnFb8fBBvjCTn09uOS4JvrAABlFG4fChzHCx32/ORB4Bnq/v3OEv4e9ByfDQv4HeYR4K3o/vslEW4ewB1qDwL6WecB4FnnAvpqD8Adbh4lEf77regR4B3mC/ifDfQc/h7OEv79GepB4PzkHfbHCwocbh9lFAAAm+uS4PbjOfTjCQQbvx/nFQICMu0C4QzjYfL1B+MZ7x9TFwIE2+6S4UDilvD+BacY/x+nGP4FlvBA4pLh2+4CBFMX7x/jGfUHYfIM4wLhMu0CAucVvx8EG+MJOfT245Lgm+sAAGUUbh8KHMcLHfb85EHgGer+/c4S/h70HJ8NC/gd5hHgrej++yURbh7AHWoPAvpZ5wHgWecC+moPwB1uHiUR/vut6BHgHeYL+J8N9Bz+Hs4S/v0Z6kHg/OQd9scLChxuH2UUAACb65Lg9uM59OMJBBu/H+cVAgI="
  };

  function getContractNotifyId(it){
    // ID estável para esta sessão (não altera estrutura de dados)
    return String(it?.numero_contrato ?? "") + "|" + String(it?.cnpj ?? "") + "|" + String(it?.credor ?? "");
  }

  async function ensureNotificationPermission(){
    if(!__notif.supported) return false;
    try{
      if(Notification.permission === "granted") return true;
      if(Notification.permission === "denied") return false;
      if(!__notif.permissionAsked){
        __notif.permissionAsked = true;
        const p = await Notification.requestPermission();
        return p === "granted";
      }
    }catch(e){
      console.warn("Notificações: falha ao solicitar permissão.", e);
    }
    return (Notification.permission === "granted");
  }

  function playNotifySound(){
    try{
      const a = new Audio(__notif.soundUrl);
      a.volume = 0.22; // discreto
      const prom = a.play();
      if(prom && typeof prom.catch === "function") prom.catch(()=>{});
    }catch(e){
      // se o navegador bloquear autoplay, apenas ignora (sem quebrar o app)
    }
  }

  function fireContractNotification(contract, st){
    const num = contract?.numero_contrato || "Sem nº";
    const credor = contract?.credor || "";
    const days = (st && typeof st.days === "number") ? st.days : null;

    const title = "Contrato a vencer";
    const body = `${num}${credor ? " • " + credor : ""}` + (days!=null ? `\nVence em ${days} dia${days===1?"":"s"}.` : "");

    // Visual (desktop)
    if(__notif.supported && Notification.permission === "granted"){
      try{
        new Notification(title, { body, silent: true });
      }catch(e){
        console.warn("Notificações: falha ao disparar.", e);
      }
    }

    // Som (curto e discreto)
    playNotifySound();
  }

  function scanAndNotifyExpiring(today){
    // Detecta contratos em "A Vencer" usando a lógica existente (statusOf)
    const warnList = [];
    for(const it of CONTRACTS){
      const st = statusOf(it, today);
      if(st && st.key === "A Vencer"){
        warnList.push({it, st});
      }
    }

    // Primeira carga: notifica os "A vencer" atuais (uma vez nesta sessão)
    if(!__notif.firstScanDone){
      for(const {it, st} of warnList){
        const id = getContractNotifyId(it);
        if(!__notif.notifiedIds.has(id)){
          __notif.notifiedIds.add(id);
          fireContractNotification(it, st);
        }
      }
      __notif.firstScanDone = true;
      return;
    }

    // Atualizações: notifica apenas os que entraram agora
    for(const {it, st} of warnList){
      const id = getContractNotifyId(it);
      if(!__notif.notifiedIds.has(id)){
        __notif.notifiedIds.add(id);
        fireContractNotification(it, st);
      }
    }
  }

  // ---------- Utilities
  const safeNum = (v, fallback=0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  const norm = (s) => {
    return String(s||"")
      .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
      .toLowerCase();
  }

  const parseBRDate = (s, opts) => {
    // dd/mm/yyyy — robusto (evita NaN e erros silenciosos)
    // Retorna Date ou (opts.fallback || null) quando inválida.
    opts = opts || {};
    const fallback = ("fallback" in opts) ? opts.fallback : null;
    if(s === null || s === undefined || s === "") return fallback;

    const str = String(s).trim();
    const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if(!m){
      typeof Utils!=="undefined" && Utils._dateWarn && Utils._dateWarn(str);
      return fallback;
    }
    const dd = parseInt(m[1],10);
    const mm = parseInt(m[2],10);
    const yy = parseInt(m[3],10);
    const d = new Date(yy, mm-1, dd);
    if(d.getFullYear()!==yy || (d.getMonth()+1)!==mm || d.getDate()!==dd){
      typeof Utils!=="undefined" && Utils._dateWarn && Utils._dateWarn(str);
      return fallback;
    }
    return d;
  }

  const startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0,0,0,0);
    return x;
  }

  const daysBetween = (a,b) => {
    const ms = 24*60*60*1000;
    return Math.floor((startOfDay(b).getTime()-startOfDay(a).getTime())/ms);
  }

  const fmtMoney = (v) => {
    const n = safeNum(v, 0);
    return n.toLocaleString(LOCALE, {style:"currency", currency:"BRL"});
  }
  
  // ---------- Aditivos (valor/prazo) ----------
  const todayBR = () => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2,"0");
    const mm = String(d.getMonth()+1).padStart(2,"0");
    const yy = String(d.getFullYear());
    return `${dd}/${mm}/${yy}`;
  };

  const parseMoneyFromText = (txt) => {
    const s = String(txt ?? "");
    const m = s.match(/(?:R\$\s*)?([0-9]{1,3}(?:\.[0-9]{3})*(?:,[0-9]{2})|[0-9]+(?:,[0-9]{2})?)/);
    if(!m) return 0;
    const raw = m[1];
    const norm = raw.replace(/\./g,"").replace(",",".");
    const n = parseFloat(norm);
    return Number.isFinite(n) ? n : 0;
  };

  const effectiveFim = (item) => {
    let fim = String(item?.vigencia_fim ?? "");
    const ads = item?.aditivos;
    if(Array.isArray(ads)){
      ads.forEach(ad=>{
        const tipo = String(ad?.tipo ?? "").toLowerCase();
        if(tipo.includes("prazo")){
          if(ad && ad.novo_fim) fim = String(ad.novo_fim);
          else if(ad && ad.data_fim) fim = String(ad.data_fim);
        }
      });
    }
    return fim;
  };

  const aditivosValorTotal = (item) => {
    const ads = item?.aditivos;
    if(!Array.isArray(ads)) return 0;
    return ads.reduce((acc, ad)=>{
      const tipo = String(ad?.tipo ?? "").toLowerCase();
      if(!tipo.includes("valor")) return acc;
      const v = (ad && typeof ad.valor === "number") ? ad.valor : parseMoneyFromText(ad?.descricao);
      return acc + (Number.isFinite(v) ? v : 0);
    }, 0);
  };

  const effectiveValor = (item) => {
    const base = safeNum(item?.valor, 0);
    const add = aditivosValorTotal(item);
    return base + add;
  };

  function addAditivoFromModal(){
    try{
      const idEl = el("edit-id");
      const cid = String(idEl ? idEl.value : "");
      if(!cid) return;

      const it = CONTRACTS.find(c => String((c && c.id != null) ? c.id : keyOf(c)) === cid);
      if(!it) return;

      const tipoEl = el("aditivo-tipo");
      const descEl = el("aditivo-desc");
      const fimEl = el("edit-fim");

      const tipo = String(tipoEl ? tipoEl.value : "").trim() || "Valor";
      const descricao = String(descEl ? descEl.value : "").trim();
      if(!descricao){
        toast("Informe a descrição do aditivo.");
        return;
      }

      const data = new Date().toLocaleDateString("pt-BR");
      const ad = { tipo, descricao, data };

      if(!Array.isArray(it.aditivos)) it.aditivos = [];
      it.aditivos.push(ad);

      // Se for aditivo de prazo, a data de fim efetiva já é recalculada pelo motor (e/ou pode ser ajustada no campo Fim).
      // Mantemos o valor do campo e o histórico do aditivo; se o usuário alterou o Fim no modal, saveModal cuidará disso.
      if(descEl) descEl.value = "";

      renderAditivosPreview(it);
      toast("Aditivo adicionado.");
      persistirAlteracoes();
    }catch(e){
      console.error(e);
      toast("Falha ao adicionar aditivo.");
    }
  }


function renderAditivosPreview(item){
    const box = el("aditivosPreview");
    if(!box) return;
    const ads = Array.isArray(item?.aditivos) ? item.aditivos : [];
    if(!ads.length){
      box.innerHTML = '<div style="opacity:0.6">Nenhum aditivo registrado.</div>';
      return;
    }
    const rows = ads.map(ad=>{
      const tipo = escapeHtml(String(ad?.tipo ?? ""));
      const desc = escapeHtml(String(ad?.descricao ?? ""));
      const dt = escapeHtml(String(ad?.data ?? ""));
      return `<div style="margin-bottom:6px; border-bottom:1px solid var(--line); padding-bottom:4px;">
        <strong>${tipo}:</strong> ${desc} (${dt})
      </div>`;
    }).join("");
    box.innerHTML = rows;
  }

  

// SEGURANÇA / SANITIZAÇÃO (Anti-XSS)
  const escapeRegExp = (str) => {
    return String(str??"").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const highlightText = (text, q) => {
    const t = String(text ?? "");
    const qq = String(q ?? "").trim();
    if(!qq) return escapeHTML(t);
    const re = new RegExp("(" + escapeRegExp(qq) + ")", "ig");
    if(!re.test(t)) return escapeHTML(t);
    return escapeHTML(t).replace(re, "<mark>$1</mark>");
  }

  const toast = (msg) => {
    const t = el("toast");
    if(!t) return;
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(toast._timer);
    toast._timer = setTimeout(()=>{ t.style.display = "none"; }, 2400);
  }
  // ---------- Sincronização Sugerida (baixar script.js atualizado) ----------
  async function vincularArquivo() {
    try {
      [fileHandle] = await window.showOpenFilePicker({
        types: [{ description: 'Javascript File', accept: { 'text/javascript': ['.js'] } }],
        multiple: false
      });
      alert('Arquivo vinculado com sucesso! Agora as alterações serão salvas direto na pasta.');
    } catch (err) { console.error('Vinculação cancelada'); }
  }

  // Vincular Pasta (menu) — mantido propositalmente simples, conforme solicitado
  function vincularPasta(){
    try{
      alert("Funcionalidade em desenvolvimento.");
    }catch(e){}
  }

  async function salvarNoArquivoFisico(dados) {
    if (!fileHandle) return false;
    try {
      const writable = await fileHandle.createWritable();
      const conteudo = `const CONTRACTS_DATA = ${JSON.stringify(dados, null, 2)};`;
      await writable.write(conteudo);
      await writable.close();
      return true;
    } catch (err) {
      console.error('Erro ao salvar no arquivo:', err);
      return false;
    }
  }

  function exportToScriptFile() {
    const dataString = JSON.stringify(currentData, null, 2);
    // Cria o conteúdo formatado como código Javascript
    const fileContent = `const CONTRACTS_DATA = ${dataString};`;

    const blob = new Blob([fileContent], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'script.js'; // Nome exato do arquivo para facilitar substituição
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // Remove o toast após baixar
    const toastEl = document.querySelector('.toast-backup');
    if (toastEl) toastEl.remove();
  }

  function showBackupPrompt() {
    // Remove toast anterior se existir
    const oldToast = document.querySelector('.toast-backup');
    if (oldToast) oldToast.remove();

    const toastEl = document.createElement('div');
    toastEl.className = 'toast-backup';
    toastEl.innerHTML = `
        <p>✅ <b>Alterações gravadas no navegador!</b><br>Deseja atualizar o arquivo físico na sua pasta agora?</p>
        <div style="display:flex; gap:10px;">
            <button class="btn-ghost" onclick="this.parentElement.parentElement.remove()" style="font-size:12px">Depois</button>
            <button class="btn-ghost" onclick="exportToScriptFile()" style="background:var(--ok); color:#000; font-weight:bold; font-size:12px">Sim, Baixar</button>
        </div>
    `;
    document.body.appendChild(toastEl);
    // Auto-remove após 10 segundos se não clicar
    setTimeout(() => { if (toastEl.parentElement) toastEl.remove(); }, 10000);
  }

  // expõe para handlers inline do toast
  window.exportToScriptFile = exportToScriptFile;
  window.showBackupPrompt = showBackupPrompt;

  function keyOf(it){
    return `${it.fiscal||""}|${it.numero_contrato||""}|${it.cnpj||""}`;
  }

  // ---------- Renovação (marcar como "Vigente (renovado)") com persistência
  const RENEWED_STORAGE_KEY = "mapa_contratos_renewed_v1";

  function loadRenewed(){
    try{
      const raw = localStorage.getItem(RENEWED_STORAGE_KEY);
      if(!raw) return new Set();
      const arr = JSON.parse(raw);
      if(!Array.isArray(arr)) return new Set();
      return new Set(arr.map(String));
      clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      console.warn("Falha ao ler renovados:", e);
      return new Set();
    }
  }

  function saveRenewed(set){
    try{
      localStorage.setItem(RENEWED_STORAGE_KEY, JSON.stringify(Array.from(set)));
      clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      console.warn("Falha ao salvar renovados:", e);
    }
  }

  function isRenewed(it){
    const k = keyOf(it);
    return !!(k && state.renewed && state.renewed.has(k));
  }

  function toggleRenewed(it){
    const k = keyOf(it);
    if(!k) return;
    if(state.renewed.has(k)){
      state.renewed.delete(k);
      toast("Marcado como NÃO renovado.");
    }else{
      state.renewed.add(k);
      toast("Marcado como renovado ✅");
    }
    saveRenewed(state.renewed);
    renderAll();
  }


  // ---------- Nota Fiscal (NF) — persistência por contrato
  function toggleNF(id){
    
  if(!Auth.requireUnlocked()) return;
try{
      const cid = String(id ?? "");
      const index = CONTRACTS.findIndex(c => String((c && c.id != null) ? c.id : keyOf(c)) === cid);
      if(index < 0) return;

      // Alterna o estado
      currentData[index].nf_atestada = !currentData[index].nf_atestada;

      // Mantém o checkbox em sincronia (se existir)
      const cb = el(`nf-${cid}`);
      if(cb) cb.checked = !!currentData[index].nf_atestada;

      toast(currentData[index].nf_atestada ? "NF marcada como atestada ✅" : "NF marcada como pendente.");

      persistirAlteracoes(); // <--- OBRIGATÓRIO CHAMAR ESTA FUNÇÃO AQUI
    }catch(e){
      console.error(e);
      toast("Falha ao atualizar NF.");
    }
  }

  function editContract(id){
  // Remover destaque de qualquer outro card antes
  document.querySelectorAll('.card').forEach(c => c.classList.remove('is-editing'));
  // Adicionar destaque ao card correspondente ao ID sendo editado
  const cardAtivo = document.querySelector(`.card[data-id="${id}"]`);
  if(cardAtivo) cardAtivo.classList.add('is-editing');


    // Mantido para preservar o onclick existente: agora abre o modal moderno (sem prompt)
    openModal(id);
  }
function openModal(id, focusAditivo){
    try{
      const cid = String(id ?? "");
      const it = CONTRACTS.find(c => String((c && c.id != null) ? c.id : keyOf(c)) === cid);
      if(!it) return;

      const overlay = el("editModal");
      if(!overlay) return;

      const idEl = el("edit-id");
      const objEl = el("edit-objeto");
      const valEl = el("edit-valor");
      const iniEl = el("edit-inicio");
      const fimEl = el("edit-fim");

      if(idEl) idEl.value = cid;
      if(objEl) objEl.value = String(it.objeto ?? "");
      if(valEl) valEl.value = (it.valor == null) ? "" : String(it.valor);
      if(iniEl) iniEl.value = String(it.vigencia_inicio ?? "");
      if(fimEl) fimEl.value = String(effectiveFim(it) ?? String(it.vigencia_fim ?? ""));

      overlay.style.display = "flex";
    }catch(e){
      console.error(e);
      toast("Falha ao abrir editor.");
    }
  }

  function closeModal(){
    try{
      const overlay = el("editModal");
      if(!overlay) return;
      overlay.style.display = "none";
      const idEl = el("edit-id");
      if(idEl) idEl.value = "";
    }catch(e){}
  }

  async function saveModal(){
    
  if(!Auth.requireUnlocked()) return;
try{
      const idEl = el("edit-id");
      const objEl = el("edit-objeto");
      const valEl = el("edit-valor");
      const iniEl = el("edit-inicio");
      const fimEl = el("edit-fim");

      const cid = String(idEl ? idEl.value : "");
      if(!cid) return;

      const it = CONTRACTS.find(c => String((c && c.id != null) ? c.id : keyOf(c)) === cid);
      if(!it) return;

      const nvObj = objEl ? String(objEl.value ?? "") : String(it.objeto ?? "");
      const nvValorRaw = valEl ? String(valEl.value ?? "") : "";
      const nvIni = iniEl ? String(iniEl.value ?? "").trim() : String(it.vigencia_inicio ?? "");
      const nvFim = fimEl ? String(fimEl.value ?? "").trim() : String(it.vigencia_fim ?? "");

      // Valor
      if(nvValorRaw !== ""){
        const v = parseFloat(String(nvValorRaw).replace(",", ".").trim());
        if(Number.isFinite(v)) it.valor = v;
        else alert("Valor inválido. Mantendo o valor anterior.");
      }

      // Objeto (texto): permanece como texto; render mantém sanitização Anti-XSS
      it.objeto = nvObj;

      // Datas (mantém padrão BR)
      const dIni = parseBRDate(String(nvIni).trim());
      const dFim = parseBRDate(String(nvFim).trim());
      if(dIni) it.vigencia_inicio = String(nvIni).trim();
      else alert("Data de início inválida. Mantendo a data anterior.");
      if(dFim) it.vigencia_fim = String(nvFim).trim();
      else alert("Data de fim inválida. Mantendo a data anterior.");

            try {
        await Sync.save(currentData, { strictApi: true });

        // Upload do PDF (se selecionado)
        const pdfInput = el("edit-pdf");
        const file = (pdfInput && pdfInput.files && pdfInput.files[0]) ? pdfInput.files[0] : null;
        if(file){
          const fd = new FormData();
          fd.append("pdf", file);
          const upRes = await fetch(`${API_BASE}/api/contratos/${cid}/upload`, { method: "POST", body: fd });
          if(!upRes.ok) throw new Error("Falha no upload do PDF");
          const updated = await upRes.json().catch(()=>null);
          if(updated && updated.pdf_path != null){
            it.pdf_path = updated.pdf_path;
          }else{
            // fallback: não quebra
            it.pdf_path = it.pdf_path || null;
          }
        }
        toast("Dados salvos com sucesso!");
        closeModal(); // Fecha apenas se salvou com sucesso
        renderAll();
      } catch (error) {
        console.error(error);
        alert("Erro ao salvar: O servidor pode estar offline. Suas alterações não foram gravadas.");
      }
}catch(e){
      console.error(e);
      toast("Falha ao salvar edição.");
    }
  }

  // expõe para handlers inline (caso existam)
  window.toggleNF = toggleNF;
window.openModal = openModal;
  window.addAditivoFromModal = addAditivoFromModal;
window.closeModal = closeModal;
window.saveModal = saveModal;
window.editContract = editContract;


  // ---------- Status / progress
  function statusOf(item, today){
    // Se foi marcado como renovado, sempre tratar como vigente (renovado)
    if(isRenewed(item)) return {key:"Vigentes", label:"Vigente (renovado)", cls:"ok"};
    const end = parseBRDate(effectiveFim(item));
    if(!end) return {key:"Sem data", label:"Sem data", cls:"ok", days:null};
    const d = daysBetween(today, end);
    if(d < 0) return {key:"Antigos", label:"Encerrado", cls:"bad", days:d};
    if(d <= ALERT_DAYS){
      if(isRenewed(item)) return {key:"Vigentes", label:"Vigente (renovado)", cls:"ok", days:d};
      return {key:"A Vencer", label:`Faltam ${d} dia${d===1?"":"s"}`, cls:"warn", days:d};
    }
    return {key:"Vigentes", label:"Vigente", cls:"ok", days:d};
  }

  function statusTooltip(st){
    // Critérios (exibidos em tooltip/title)
    if(!st || !st.key) return "";
    if(st.label === "Vigente (renovado)") return "Marcado como renovado (tratado como vigente).";
    if(st.key === "Antigos") return "Vigência encerrada (data final já passou).";
    if(st.key === "A Vencer") return `Vence em menos de ${ALERT_DAYS} dias.`;
    if(st.key === "Vigentes") return `Vence em mais de ${ALERT_DAYS} dias.`;
    if(st.key === "Sem data") return "Sem data final de vigência cadastrada.";
    return "";
  }

  function progressOf(item, today){
    const start = parseBRDate(item.vigencia_inicio);
    const end = parseBRDate(effectiveFim(item));
    if(!start || !end) return {pct:null, start, end, total:null, elapsed:null};
    const total = Math.max(1, daysBetween(start, end));
    const elapsed = daysBetween(start, today);
    const pct = Math.max(0, Math.min(1, elapsed / total));
    return {pct, start, end, total, elapsed};
  }

  // ---------- Sorting (datas nulas ao final)
  function sortItems(items){
    const mode = state.sortBy;

    const tStart = (it)=>{
      const d = parseBRDate(it.vigencia_inicio);
      return d ? d.getTime() : Infinity; // nulls last
    };
    const tEnd = (it)=>{
      const d = parseBRDate(it.vigencia_fim);
      return d ? d.getTime() : Infinity; // nulls last
    };
    const v = (it)=>safeNum(it.valor, 0);
    const n = (it)=>String(it.numero_contrato||"");

    const arr = [...items];
    arr.sort((a,b)=>{
      if(mode==="fim_asc") return tEnd(a)-tEnd(b);
      if(mode==="fim_desc") return tEnd(b)-tEnd(a);
      if(mode==="inicio_asc") return tStart(a)-tStart(b);
      if(mode==="valor_desc") return v(b)-v(a);
      if(mode==="valor_asc") return v(a)-v(b);
      if(mode==="numero_asc") return n(a).localeCompare(n(b), "pt-BR");
      return 0;
    });
    return arr;
  }

  // ---------- Filtering
  function matchesQuery(it, query){
    const q = String(query||"").trim().toLowerCase();
    if(!q) return true;
    const qN = norm(q);

    const hayRaw = [it.numero_contrato, it.credor, it.cnpj, it.objeto].filter(Boolean).join(" ").toLowerCase();
    const hayN = norm(hayRaw);
    return hayRaw.includes(q) || (qN && hayN.includes(qN));
  }

  function inValueRange(it, vmin, vmax){
    const val = safeNum(it.valor, 0);
    if(vmin != null && val < vmin) return false;
    if(vmax != null && val > vmax) return false;
    return true;
  }

  function filterAll(today){
    const statusSel = state.status;
    const q = state.query;
    const vmin = state.vmin;
    const vmax = state.vmax;

    return CONTRACTS.filter(it=>{
      const st = statusOf(it, today).key;
      const okStatus = (statusSel==="Todos") ? true : (st===statusSel);
      if(!okStatus) return false;
      if(!matchesQuery(it, q)) return false;
      if(!inValueRange(it, vmin, vmax)) return false;
      
      // Filtro NF pendente
      if(state.nfPendingOnly){
        if(it && it.nf_atestada) return false;
      }

      // Filtro por mês (ano atual): mantém contratos cuja vigência se sobrepõe ao mês selecionado
      if(state.month != null){
        const y = today.getFullYear();
        const ms = new Date(y, state.month, 1);
        const me = new Date(y, state.month + 1, 0); // último dia do mês
        const s = parseBRDate(it.vigencia_inicio);
        const e = parseBRDate(it.vigencia_fim);
        // Se não tiver datas, não entra no filtro do mês
        if(!s || !e) return false;
        // Sobreposição: e >= ms && s <= me
        if(e < ms || s > me) return false;
      }
      return true;
    });
  }

  function clearAllFilters(){
    // Reseta filtros (sem mexer em IDs, carregamento ou impressão)
    state.query = "";
    state.status = "Todos";
    state.vmin = null;
    state.vmax = null;
    state.month = null;

    state.nfPendingOnly = false;

    const qEl = el("q"); if(qEl) qEl.value = "";
    const stEl = el("statusFilter"); if(stEl) stEl.value = "Todos";

    updateNFButton();

    // Se houver UI de range ativa, volta ao padrão (sem forçar visualização)
    const vminEl = el("vmin"); const vmaxEl = el("vmax");
    if(vminEl) vminEl.value = "0";
    if(vmaxEl) vmaxEl.value = "100";

    // Remove seleção visual do mês no Gantt (se estiver aberto)
    document.querySelectorAll("#ganttMonths button.active").forEach(b=>b.classList.remove("active"));

    renderAll();
    toast("Filtros limpos.");
  }

  // ---------- Copy
  async function copyText(text){
    const s = String(text ?? "").trim();
    if(!s) return toast("Nada para copiar.");
    try{
      if(navigator.clipboard && navigator.clipboard.writeText){
        await navigator.clipboard.writeText(s);
        toast("Copiado ✅");
        return;
      }
      // fallback
      const ta = document.createElement("textarea");
      ta.value = s;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("Copiado ✅");
      clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      clearTimeout(__skTimer); hideSkeleton();
      console.error(e);
      toast("Não foi possível copiar (permissão do navegador).");
    }
  }

  // ---------- CSV export
  

  // ---------- Backup / Importação (JSON) ----------
  function buildBackupPayload(){
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      contracts: Array.isArray(CONTRACTS) ? CONTRACTS : [],
      renewed: Array.from(state.renewed || []).map(String),
      ui: serializeUIState(),
    };
  }

  function downloadJson(filename, obj){
    try{
      const blob = new Blob([JSON.stringify(obj, null, 2)], {type:"application/json;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url), 800);
    }catch(e){
      console.error(e);
      toast("Falha ao gerar backup.");
    }
  }

  function doBackup(){
    const payload = buildBackupPayload();
    downloadJson("contratos_data.json", payload);
    toast("Backup JSON exportado (contratos_data.json).");
  }

  function applyImportedPayload(payload){
    if(!payload || typeof payload !== "object") throw new Error("JSON inválido.");
    // Suporta dois formatos:
    // 1) payload = {contracts:[...], renewed:[...], ui:{...}}
    // 2) payload = [...] (somente array de contratos)
    let contractsArr = null;
    let renewedArr = null;
    let uiObj = null;

    if(Array.isArray(payload)){
      contractsArr = payload;
    }else{
      if(Array.isArray(payload.contracts)) contractsArr = payload.contracts;
      if(Array.isArray(payload.renewed)) renewedArr = payload.renewed;
      if(payload.ui && typeof payload.ui === "object") uiObj = payload.ui;
    }

    if(contractsArr){
      const valid = validateContractsArray(contractsArr);
      if(!valid) throw new Error("Estrutura de contratos inválida.");
      CONTRACTS = valid;    }

    if(renewedArr){
      try{
        const set = new Set(renewedArr.map(String));
        state.renewed = set;
        saveRenewed(state.renewed);
      }catch(e){}
    }

    if(uiObj){
      applyUIState(uiObj);
      saveUIStateNow();
    }

    renderAll();
    toast("Dados importados com sucesso.");
  }

  function importFromText(jsonText){
    const parsed = _safeJsonParse(jsonText);
    if(parsed === null) throw new Error("JSON inválido.");
    applyImportedPayload(parsed);
  }

  function importFromFile(file){
    return new Promise((resolve, reject)=>{
      try{
        const reader = new FileReader();
        reader.onerror = ()=>reject(new Error("Falha ao ler o arquivo."));
        reader.onload = ()=>{
          try{
            importFromText(String(reader.result || ""));
            resolve(true);
          }catch(e){ reject(e); }
        };
        reader.readAsText(file, "utf-8");
      }catch(e){ reject(e); }
    });
  }

  function bindImportHandlers(){
    // Drag & drop (tela inteira)
    window.addEventListener("dragover", (ev)=>{ ev.preventDefault(); });
    window.addEventListener("drop", async (ev)=>{
      try{
        ev.preventDefault();
        const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if(!f) return;
        if(!/\.json$/i.test(f.name) && f.type !== "application/json"){
          toast("Arraste um arquivo .json (backup).");
          return;
        }
        await importFromFile(f);
      }catch(e){
        console.error(e);
        toast("Falha ao importar: " + (e && e.message ? e.message : "erro"));
      }
    });

    // Input de arquivo
    const inp = el("fileInput") || el("fileImport");
    if(inp){
      inp.addEventListener("change", async ()=>{
        try{
          const f = inp.files && inp.files[0];
          inp.value = "";
          if(!f) return;
          await importFromFile(f);
        }catch(e){
          console.error(e);
          toast("Falha ao importar: " + (e && e.message ? e.message : "erro"));
        }
      });
    }

    const btn = el("btnImportJson") || el("btnImport");
    if(btn && inp){
      btn.addEventListener("click", ()=>{
        inp.click();
      });
    }

    const bkp = el("btnExportJson") || el("btnBackup");
    if(bkp){
      bkp.addEventListener("click", doBackup);
    }

    const nfBtn = el("btnFilterNF");
    if(nfBtn){
      const sync = ()=>{
        try{
          nfBtn.setAttribute("aria-pressed", String(!!state.nfPendingOnly));
          nfBtn.textContent = state.nfPendingOnly ? "Pendentes NF ✓" : "Pendentes NF";
        }catch(e){}
      };
      sync();
      nfBtn.addEventListener("click", ()=>{
        state.nfPendingOnly = !state.nfPendingOnly;
        sync();
        saveUIStateDebounced();
        renderAll();
        toast(state.nfPendingOnly ? "Filtro: exibindo apenas contratos com NF pendente." : "Filtro NF pendente desativado.");
      });
    }

  }
function exportCSV(rows, today){
    try{
      const headers = ["Fiscal","Número do Contrato","Credor","CNPJ","Valor","Início","Fim","Status","Objeto"];
      const escapeCSV = (x)=>{
        const s = String(x ?? "");
        // Quote if needed
        if(/[",\n;]/.test(s)) return '"' + s.replace(/"/g,'""') + '"';
        return s;
      };
      const lines = [];
      lines.push(headers.join(";"));
      rows.forEach(it=>{
        const st = statusOf(it, today).key;
        lines.push([
          it.fiscal||"",
          it.numero_contrato||"",
          it.credor||"",
          it.cnpj||"",
          safeNum(effectiveValor(it), 0).toFixed(2).replace(".", ","),
          it.vigencia_inicio||"",
          effectiveFim(it)||"",
          st,
          it.objeto||"",
        ].map(escapeCSV).join(";"));
      });
      const blob = new Blob(["\ufeff" + lines.join("\n")], {type:"text/csv;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0,10);
      a.href = url;
      a.download = `mapa_contratos_${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      clearTimeout(__skTimer); hideSkeleton();
      console.error(e);
      toast("Erro ao exportar CSV.");
    }
  }

  // ---------- UI Builders
  function makeCopyIcon(){
    return `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M9 9h10v10H9z" stroke="rgba(234,255,244,.9)" stroke-width="1.6"/>
        <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" stroke="rgba(234,255,244,.65)" stroke-width="1.6"/>
      </svg>
    `;
  }

    function buildHighlightFragment(text, q){
    const t = String(text ?? "");
    const qq = String(q ?? "").trim();
    const frag = document.createDocumentFragment();
    if(!qq){
      frag.appendChild(document.createTextNode(t));
      return frag;
    }
    const re = new RegExp(escapeRegExp(qq), "ig");
    let last = 0;
    let m;
    while((m = re.exec(t))){
      const idx = m.index;
      const match = m[0] ?? "";
      if(idx > last) frag.appendChild(document.createTextNode(t.slice(last, idx)));
      const mark = document.createElement("mark");
      mark.textContent = match;
      frag.appendChild(mark);
      last = idx + match.length;
      if(match.length === 0) re.lastIndex++; // safety
    }
    if(last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
    return frag;
  }

  function makeCard(it, today){
    const st = statusOf(it, today);
    const pr = progressOf(it, today);
    const query = state.query || "";

    const qRaw = (query||"").trim().toLowerCase();
    const objExpanded = !!(state.expandedObjects && state.expandedObjects.has(keyOf(it)));
    const showObj = (qRaw && qRaw.length>0) ? true : objExpanded;

    const pct = (pr.pct==null) ? null : Math.round(pr.pct*100);
    const pillCls = st.cls==="ok" ? "ok" : st.cls==="bad" ? "bad" : "warn";
    const isWarn = st.key==="A Vencer";

    const card = document.createElement("article");
    card.className = "contract";
    card.setAttribute("role","article");
    card.setAttribute("tabindex","0");

    // Expansão do card para exibir/ocultar histórico de aditivos
    card.addEventListener("click", (ev)=>{
      try{ card.classList.toggle("expanded"); }catch(e){}
    });

    // Pill (status)
    const pill = document.createElement("div");
    pill.className = `pill ${pillCls}`;
    pill.title = statusTooltip(st);
    if(isWarn){
      const pulse = document.createElement("span");
      pulse.className = "pulse";
      pulse.setAttribute("aria-hidden","true");
      pill.appendChild(pulse);
    }
    const pillText = document.createElement("span");
    pillText.textContent = String(st.label ?? "");
    pill.appendChild(pillText);
    card.appendChild(pill);

    // Title
    const ctitle = document.createElement("div");
    ctitle.className = "ctitle";
    const ctitleInner = document.createElement("div");

    const strong = document.createElement("strong");
    strong.appendChild(buildHighlightFragment(it.numero_contrato, query));
    ctitleInner.appendChild(strong);

    const metaCred = document.createElement("div");
    metaCred.className = "meta";
    if(it.credor){
      metaCred.appendChild(buildHighlightFragment(it.credor, query));
    }else{
      metaCred.textContent = "—";
    }
    ctitleInner.appendChild(metaCred);

    ctitle.appendChild(ctitleInner);
    card.appendChild(ctitle);

    // Meta block
    const meta = document.createElement("div");
    meta.className = "meta";

    const rowVig = document.createElement("div");
    rowVig.className = "row";
    const icV = document.createElement("span");
    icV.setAttribute("aria-hidden","true");
    icV.textContent = "📅";
    const txtV = document.createElement("span");
    const bV = document.createElement("b"); bV.textContent = "Vigência:";
    txtV.appendChild(bV);
    txtV.appendChild(document.createTextNode(` ${it.vigencia_inicio||"—"} → ${effectiveFim(it)||"—"}`));
    rowVig.append(icV, txtV);
    meta.appendChild(rowVig);

    const rowVal = document.createElement("div");
    rowVal.className = "row";
    const ic$ = document.createElement("span");
    ic$.setAttribute("aria-hidden","true");
    ic$.textContent = "💰";
    const txt$ = document.createElement("span");
    const b$ = document.createElement("b"); b$.textContent = "Valor:";
    txt$.appendChild(b$);
    txt$.appendChild(document.createTextNode(" " + fmtMoney(effectiveValor(it))));
    rowVal.append(ic$, txt$);
    meta.appendChild(rowVal);

    const rowCnpj = document.createElement("div");
    rowCnpj.className = "row";
    const icC = document.createElement("span");
    icC.setAttribute("aria-hidden","true");
    icC.textContent = "🏷️";
    const txtC = document.createElement("span");
    const bC = document.createElement("b"); bC.textContent = "CNPJ:";
    const mono = document.createElement("span"); mono.className = "mono"; mono.textContent = String(it.cnpj||"—");
    txtC.appendChild(bC);
    txtC.appendChild(document.createTextNode(" "));
    txtC.appendChild(mono);
    rowCnpj.append(icC, txtC);
    meta.appendChild(rowCnpj);

    // Quick actions line (obj toggle)
    const chipline = document.createElement("div");
    chipline.className = "chipline";
    chipline.setAttribute("aria-label","Ações rápidas");

    const chip = document.createElement("span");
    chip.className = "chip obj-mobile-toggle";

    const objBtn = document.createElement("button");
    objBtn.type = "button";
    objBtn.className = "objToggle";
    objBtn.setAttribute("aria-label","Mostrar ou ocultar objeto");
    const objEmoji = document.createTextNode("📝 ");
    const objSpan = document.createElement("span");
    objSpan.textContent = objExpanded ? "Ocultar objeto" : "Ver objeto";
    objBtn.append(objEmoji, objSpan);
    chip.appendChild(objBtn);
    chipline.appendChild(chip);
    meta.appendChild(chipline);

    // Object row
    const rowObj = document.createElement("div");
    rowObj.className = `row ${showObj ? "" : "hide-on-mobile"}`.trim();
    rowObj.dataset.objwrap = "1";
    const icO = document.createElement("span");
    icO.setAttribute("aria-hidden","true");
    icO.textContent = "📝";
    const txtO = document.createElement("span");
    const bO = document.createElement("b"); bO.textContent = "Objeto:";
    txtO.appendChild(bO);
    txtO.appendChild(document.createTextNode(" "));
    if(it.objeto){
      txtO.appendChild(buildHighlightFragment(it.objeto, query));
    }else{
      txtO.appendChild(document.createTextNode("—"));
    }
    rowObj.append(icO, txtO);
    meta.appendChild(rowObj);


    // Nota Fiscal (atestado) — DEVE ficar abaixo do objeto e acima dos botões
    const __cid = String((it && it.id != null) ? it.id : keyOf(it));
    // Bloco de Histórico de Aditivos
    const adWrap = document.createElement("div");
    adWrap.className = "aditivos-container";
    adWrap.setAttribute("style", "margin: 10px 0; padding: 8px; background: rgba(255,255,255,0.03); border-radius: 8px; font-size: 12px; border-left: 2px solid var(--warn);");
    const adHead = document.createElement("div");
    adHead.setAttribute("style", "font-weight: bold; margin-bottom: 4px; color: var(--warn); display: flex; align-items: center; gap: 5px;");
    const adHeadSpan = document.createElement("span");
    adHeadSpan.textContent = "📝 Aditivos:";
    adHead.appendChild(adHeadSpan);
    const adList = document.createElement("ul");
    adList.setAttribute("style", "list-style: none; padding: 0; margin: 0;");
    const __ads = Array.isArray(it.aditivos) ? it.aditivos : [];
    if(__ads.length){
      __ads.forEach(ad=>{
        const li = document.createElement("li");
        li.setAttribute("style", "margin-bottom: 4px; border-bottom: 1px solid var(--line); padding-bottom: 2px;");
        const strong = document.createElement("strong");
        strong.textContent = String(ad?.tipo ?? "") + ":";
        li.appendChild(strong);
        li.appendChild(document.createTextNode(" " + String(ad?.descricao ?? "") + " (" + String(ad?.data ?? "") + ")"));
        adList.appendChild(li);
      });
    }else{
      const li = document.createElement("li");
      li.setAttribute("style", "opacity: 0.5;");
      li.textContent = "Nenhum aditivo registrado.";
      adList.appendChild(li);
    }
    adWrap.appendChild(adHead);
    adWrap.appendChild(adList);
    const adContent = document.createElement("div");
    adContent.className = "aditivos-content";
    adContent.appendChild(adWrap);
    meta.appendChild(adContent);

    const nfWrap = document.createElement("div");
    nfWrap.setAttribute("style", "margin: 12px 0; display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text);");

    const nfId = `nf-${__cid}`;
    const nfChk = document.createElement("input");
    nfChk.type = "checkbox";
    nfChk.id = nfId;
    nfChk.checked = !!it.nf_atestada;
    nfChk.addEventListener("change", ()=>toggleNF(__cid));
    nfChk.addEventListener("click", (ev)=>{ ev.stopPropagation(); });

    const nfLbl = document.createElement("label");
    nfLbl.setAttribute("for", nfId);
    nfLbl.textContent = "Nota Fiscal Atestada";

    nfWrap.appendChild(nfChk);
    nfWrap.appendChild(nfLbl);

    if(!!it.nf_atestada){
      const okSpan = document.createElement("span");
      okSpan.setAttribute("style", "color:var(--ok); font-weight:bold;");
      okSpan.textContent = "[✓ ATESTADA]";
      nfWrap.appendChild(okSpan);
    }
    meta.appendChild(nfWrap);


    // Actions row
    const actions = document.createElement("div");
    actions.className = "actionsRow";
    actions.setAttribute("aria-label","Ações do contrato");

    const aditivoBtn = document.createElement("button");
    aditivoBtn.type = "button";
    aditivoBtn.className = "btn-ghost btn-aditivo";
    aditivoBtn.title = "Adicionar aditivo";
    aditivoBtn.textContent = "➕ Aditivo";
    aditivoBtn.addEventListener("click", (ev)=>{ ev.preventDefault(); ev.stopPropagation(); openModal(String((it && it.id != null) ? it.id : keyOf(it)), true); });


    // PDF (visualizar/baixar) — só aparece se existir pdf_path
    if(it.pdf_path){
      const pdfBtn = document.createElement("a");
      pdfBtn.className = "btn-ghost btn-pdf";
      pdfBtn.title = "Abrir PDF do contrato";
      pdfBtn.setAttribute("aria-label","Abrir PDF do contrato");
      pdfBtn.href = `${API_BASE}/uploads/${it.pdf_path}`;
      pdfBtn.target = "_blank";
      pdfBtn.rel = "noopener";

      // Ícone simples de documento (SVG)
      pdfBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="none" stroke="currentColor" stroke-width="2"/>
        <path d="M14 2v6h6" fill="none" stroke="currentColor" stroke-width="2"/>
      </svg><span style="margin-left:6px">PDF</span>`;
      chipline.appendChild(pdfBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn-ghost";
    editBtn.title = "Editar informações";
    editBtn.textContent = "✎ Editar";
    editBtn.addEventListener("click", (ev)=>{ ev.preventDefault(); ev.stopPropagation(); editContract(String((it && it.id != null) ? it.id : keyOf(it))); });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copyAction";
    copyBtn.setAttribute("aria-label","Copiar todo o texto do contrato");
    // Ícone via string controlada (não vem dos dados)
    const iconWrap = document.createElement("span");
    iconWrap.setAttribute("aria-hidden","true");
    iconWrap.innerHTML = makeCopyIcon();
    const copyTxt = document.createElement("span");
    copyTxt.textContent = "Copiar";
    copyBtn.append(iconWrap, copyTxt);

    const renewBtn = document.createElement("button");
    renewBtn.type = "button";
    renewBtn.className = "renewAction";
    renewBtn.setAttribute("aria-label","Marcar contrato como renovado");
    renewBtn.append(document.createTextNode("✅ "));
    const renewTxt = document.createElement("span");
    renewTxt.className = "renewTxt";
    renewTxt.textContent = "Renovado";
    renewBtn.appendChild(renewTxt);

    actions.append(aditivoBtn, editBtn, copyBtn, renewBtn);
    meta.appendChild(actions);

    // Timebar
    const timebar = document.createElement("div");
    timebar.className = `timebar ${pillCls}`;
    timebar.setAttribute("aria-label","Barra de progresso temporal");
    if(pct==null) timebar.style.opacity = ".55";
    const barI = document.createElement("i");
    barI.style.width = `${pct==null ? 0 : pct}%`;
    barI.setAttribute("aria-hidden","true");
    timebar.appendChild(barI);
    meta.appendChild(timebar);

    const tbMeta = document.createElement("div");
    tbMeta.className = "timebar-meta";
    const s1 = document.createElement("span");
    s1.textContent = pr.start ? ("Início: " + (it.vigencia_inicio||"—")) : "Início: —";
    const s2 = document.createElement("span");
    s2.textContent = pr.end ? ("Fim: " + (it.vigencia_fim||"—")) : "Fim: —";
    tbMeta.append(s1, s2);
    meta.appendChild(tbMeta);

    card.appendChild(meta);

    // Bind data for delegated actions (sem mudar UI)
    try{
      const k = keyOf(it);
      const copyPayload = buildCopyPayload(it, today);
      card.dataset.key = k;

      copyBtn.dataset.copy = encodeURIComponent(copyPayload);
      renewBtn.dataset.key = k;
      objBtn.dataset.key = k;
    }catch(e){ /* noop */ }

    return card;
  }

  function buildStatusFilter(){
    const sel = el("statusFilter");
    const opts = ["Todos","Vigentes","A Vencer","Antigos","Sem data"];
    sel.innerHTML = "";
    opts.forEach(s=>{
      const o = document.createElement("option");
      o.value=s;o.textContent=s;
      sel.appendChild(o);
    });
    sel.value = "Todos";
  }

  
  function setupStatusDropdown(){
    const wrap = el("ddStatus");
    const btn = el("ddStatusBtn");
    const sel = el("statusFilter");
    const menu = wrap ? wrap.querySelector(".dd-menu") : null;
    if(!wrap || !btn || !sel || !menu) return;

    // Popular menu com as mesmas opções do select (mantém lógica existente)
    menu.innerHTML = "";
    Array.from(sel.options || []).forEach(opt=>{
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dd-item";
      b.dataset.status = opt.value;
      b.textContent = opt.textContent;
      menu.appendChild(b);
    });

    const syncLabel = ()=>{
      const v = sel.value || "Todos";
      btn.textContent = v + " ▾";
    };

    syncLabel();
    sel.addEventListener("change", syncLabel);

    menu.addEventListener("click", (e)=>{
      const item = e.target.closest(".dd-item");
      if(!item) return;
      const v = item.dataset.status || "Todos";
      sel.value = v;
      sel.dispatchEvent(new Event("change", {bubbles:true}));
      syncLabel();
      if(window.__closeToolbarDropdowns) window.__closeToolbarDropdowns();
    });
  }

function setFooter(msg){ const f = el("footer"); if(f) f.textContent = msg; }

  
  // ---------- Skeleton Loader (placeholder que mimetiza cards/tabela; não altera a UI final)
  function showSkeleton(){
    try{
      if(state.view === "table"){
        const tableWrap = el("tableWrap");
        if(!tableWrap) return;

        const box = document.createElement("div");
        box.className = "skeleton table-skeleton";
        box.style.borderRadius = "14px";
        box.style.border = "1px solid rgba(234,255,244,12)";
        box.style.background = "rgba(0,0,0,10)";

        // Cabeçalho (11 colunas) aproximando a tabela real
        const thead = document.createElement("div");
        thead.className = "sk-thead";
        const widths = [42, 84, 90, 140, 92, 86, 78, 78, 70, 96, 220]; // px aproximados
        widths.forEach(w=>{
          const th = document.createElement("div");
          th.className = "sk-th";
          th.style.width = w+"px";
          thead.appendChild(th);
        });
        box.appendChild(thead);

        // Linhas
        for(let r=0;r<6;r++){
          const tr = document.createElement("div");
          tr.className = "sk-tr";
          widths.forEach((w,idx)=>{
            const td = document.createElement("div");
            td.className = "sk-td";
            td.style.width = w+"px";
            td.style.opacity = idx===10 ? ".85" : "1";
            tr.appendChild(td);
          });
          box.appendChild(tr);
        }

        tableWrap.replaceChildren(box);
      }else{
        const grid = el("grid");
        if(!grid) return;

        const frag = document.createDocumentFragment();

        for(let i=0;i<6;i++){
          const sk = document.createElement("div");
          sk.className = "contract skeleton";
          sk.style.cursor = "default";
          // Estrutura interna semelhante ao card real (evita layout shift)
          sk.innerHTML = `
            <div class="sk-row" style="justify-content:space-between;">
              <div class="sk-pill" aria-hidden="true"></div>
              <div class="sk-line sm" style="width:68px" aria-hidden="true"></div>
            </div>

            <div class="sk-col" style="margin-top:12px">
              <div class="sk-line lg" style="width:140px" aria-hidden="true"></div>
              <div class="sk-line sm" style="width:220px" aria-hidden="true"></div>
            </div>

            <div class="sk-col" style="margin-top:12px">
              <div class="sk-row">
                <div class="sk-icon" aria-hidden="true"></div>
                <div class="sk-line md" style="width:260px" aria-hidden="true"></div>
              </div>
              <div class="sk-row">
                <div class="sk-icon" aria-hidden="true"></div>
                <div class="sk-line md" style="width:180px" aria-hidden="true"></div>
              </div>
              <div class="sk-row">
                <div class="sk-icon" aria-hidden="true"></div>
                <div class="sk-line md" style="width:210px" aria-hidden="true"></div>
              </div>
            </div>

            <div class="sk-row" style="margin-top:12px; gap:12px">
              <div class="sk-btn" style="width:110px" aria-hidden="true"></div>
              <div class="sk-btn" style="width:110px" aria-hidden="true"></div>
            </div>

            <div class="sk-col" style="margin-top:12px">
              <div class="sk-timebar" aria-hidden="true"></div>
              <div class="sk-row" style="justify-content:space-between;">
                <div class="sk-line sm" style="width:120px" aria-hidden="true"></div>
                <div class="sk-line sm" style="width:120px" aria-hidden="true"></div>
              </div>
            </div>
          `;
          frag.appendChild(sk);
        }
        grid.replaceChildren(frag);
      }
    }catch(_e){}
  }

  function hideSkeleton(){
    // intencionalmente vazio: o render real sempre sobrescreve o container.
  }

  // ---------- Grouping & sections
  function groupItems(items, today, groupBy){
    const groups = new Map();

    function add(key, it){
      if(!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }

    items.forEach(it=>{
      if(groupBy==="Fiscal"){
        add(it.fiscal || "—", it);
      }else if(groupBy==="Status"){
        add(statusOf(it, today).key, it);
      }else if(groupBy==="Credor"){
        add(it.credor || "—", it);
      }else{ // Nenhum
        add("Todos", it);
      }
    });

    // Sort group keys
    const keys = Array.from(groups.keys());
    keys.sort((a,b)=>{
      // Status ordering
      if(groupBy==="Status"){
        const order = {"A Vencer":0,"Vigentes":1,"Sem data":2,"Antigos":3};
        return (order[a] ?? 99) - (order[b] ?? 99);
      }
      return String(a).localeCompare(String(b), "pt-BR");
    });

    return keys.map(k=>({key:k, items: groups.get(k)}));
  }

  function countsOf(items, today){
    let ok=0,warn=0,bad=0;
    items.forEach(it=>{
      const k = statusOf(it, today).key;
      if(k==="A Vencer") warn++;
      else if(k==="Antigos") bad++;
      else ok++; // Vigentes + Sem data
    });
    return {ok,warn,bad};
  }

  function renderNav(today){
    const nav = el("fiscaisBar");
    if(!nav) return;

    // Nav only makes sense when grouping by Fiscal
    nav.innerHTML = "";
    if(state.groupBy !== "Fiscal"){
      const msg = document.createElement("div");
      msg.style.color = "rgba(234,255,244,.75)";
      msg.style.fontSize = "12px";
      msg.style.padding = "6px 10px";
      msg.textContent = "Navegação por fiscais disponível quando o agrupamento está em “Fiscal”.";
      nav.appendChild(msg);
      return;
    }

    const fiscals = [...new Set(CONTRACTS.map(x=>x.fiscal).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));

    fiscals.forEach(f=>{
      const items = CONTRACTS.filter(x=>x.fiscal===f);
      const c = countsOf(items, today);

      const btn = document.createElement("button");
      btn.type="button";
      btn.className="fbtn";
      btn.setAttribute("aria-label", `Ir para fiscal ${f}`);
      btn.innerHTML = `
        <span class="name">${escapeHTML(f)}</span>
        <span class="mini" aria-hidden="true">
          <span class="tag"><span class="dot ok"></span>${c.ok}</span>
          <span class="tag"><span class="dot warn"></span>${c.warn}</span>
          <span class="tag"><span class="dot bad"></span>${c.bad}</span>
        </span>
      `;
      btn.addEventListener("click", ()=>{
        const id = "group-" + norm(f);
        const t = el(id);
        if(t){
          // abre a aba do fiscal (se estiver recolhida) e então rola até ela
          t.classList.remove("collapsed");
          const head = t.querySelector(".section-head");
          const hint = t.querySelector(".section-hint");
          if(head) head.setAttribute("aria-expanded","true");
          if(hint) hint.textContent = "Clique para recolher";
          // persiste estado (mesma chave usada no grupo)
          try{
            const storageKey = `group_collapsed_${state.groupBy}_${norm(f)}`;
            localStorage.setItem(storageKey, "0");
          }catch(e){}
          t.scrollIntoView({behavior:"smooth", block:"start"});
        }
      });
      nav.appendChild(btn);
    });
  }

  function renderCards(today, filtered){
    const grid = el("grid");
    if(!grid) return;
    grid.replaceChildren();

    // Busca direta: quando há termo, mostra apenas os cards (sem títulos/headers de grupos)
    const __q = (state.query || "").trim();
    if(__q){
      const frag = document.createDocumentFragment();
      sortItems(filtered).forEach(it=> frag.appendChild(makeCard(it, today)));
      grid.appendChild(frag);
      return;
    }

    const groups = groupItems(filtered, today, state.groupBy);
    groups.forEach(g=>{
      const sec = document.createElement("section");
      sec.className = "panel section";
      sec.id = "group-" + norm(g.key);

      const sorted = sortItems(g.items);
      const c = countsOf(sorted, today);

      sec.innerHTML = `
        <div class="section-head toggleable" role="button" tabindex="0" aria-label="Abrir/fechar grupo" aria-expanded="false">
          <div class="section-title">
            <h3>${escapeHTML(g.key)}</h3>
            <div class="section-hint">Clique para abrir</div>
          </div>
          <div class="section-head-right">
            <div class="counts" aria-label="Contagens por status">
              <span class="tag"><span class="dot ok"></span>${c.ok} vigente${c.ok===1?"":"s"}</span>
              <span class="tag"><span class="dot warn"></span>${c.warn} a vencer</span>
              <span class="tag"><span class="dot bad"></span>${c.bad} antigo${c.bad===1?"":"s"}</span>
            </div>
            <button type="button" class="section-toggle" aria-label="Recolher/expandir"><span class="chev">▾</span></button>
          </div>
        </div>
        <div class="section-wrap" aria-label="Conteúdo do grupo"></div>
      `;

      // Optional buckets inside when grouping isn't Status
      const useBuckets = (state.groupBy !== "Status" && state.groupBy !== "Nenhum");

      const wrap = sec.querySelector(".section-wrap");
      const head = sec.querySelector(".section-head");
      const hint = sec.querySelector(".section-hint");
      const togBtn = sec.querySelector(".section-toggle");

      // A11y: vincula o botão ao conteúdo da seção
      if(wrap){
        wrap.id = (sec.id || ("group-" + norm(g.key))) + "-wrap";
      }
      if(togBtn){
        togBtn.setAttribute("aria-controls", wrap ? wrap.id : "");
        togBtn.setAttribute("aria-expanded", "false");
        togBtn.setAttribute("aria-label", `Recolher/expandir grupo: ${String(g.key ?? "")}`);
      }
      const storageKey = `group_collapsed_${state.groupBy}_${norm(g.key)}`;

      function applyCollapsed(v){
        if(v){
          sec.classList.add("collapsed");
          head && head.setAttribute("aria-expanded","false");
          togBtn && togBtn.setAttribute("aria-expanded","false");
          if(hint) hint.textContent = "Clique para abrir";
        }else{
          sec.classList.remove("collapsed");
          head && head.setAttribute("aria-expanded","true");
          togBtn && togBtn.setAttribute("aria-expanded","true");
          if(hint) hint.textContent = "Clique para recolher";
        }
        try{ localStorage.setItem(storageKey, v ? "1" : "0"); }catch(e){}
      }

      const shouldCollapse = (state.groupBy === "Fiscal");
      if(!shouldCollapse){
        if(hint) hint.style.display = "none";
        applyCollapsed(false);
      }else{
        let start = true;
        try{ start = (localStorage.getItem(storageKey) ?? "1") === "1"; }catch(e){ start = true; }
        applyCollapsed(start);

        const toggle = ()=>applyCollapsed(!sec.classList.contains("collapsed"));
        if(head && !head._bound){
          head.addEventListener("click",(ev)=>{
            const t = ev.target;
            if(t && t.closest && t.closest(".section-toggle")){ ev.preventDefault(); toggle(); return; }
            if(t && t.closest && t.closest("button")) return;
            toggle();
          });
          head.addEventListener("keydown",(ev)=>{ if(ev.key==="Enter" || ev.key===" "){ ev.preventDefault(); toggle(); }});
          head._bound = true;
        }
        if(togBtn && !togBtn._bound){
          togBtn.addEventListener("click",(ev)=>{ ev.preventDefault(); ev.stopPropagation(); toggle(); });
          togBtn._bound = true;
        }
      }

      if(useBuckets){
        const bucketV = [];
        const bucketA = [];
        const bucketOld = [];
        const bucketNo = [];

        sorted.forEach(it=>{
          const k = statusOf(it, today).key;
          if(k==="Sem data") bucketNo.push(it);
          else if(k==="Vigentes") bucketV.push(it);
          else if(k==="A Vencer") bucketA.push(it);
          else bucketOld.push(it);
        });

        const mkBucket = (title, arr, info)=>{
          const b = document.createElement("div");
          b.className = "bucket";

          const bt = document.createElement("div");
          bt.className = "bucket-title";
          const st = document.createElement("strong");
          st.textContent = String(title ?? "");
          const inf = document.createElement("span");
          inf.textContent = String(info ?? "");
          bt.append(st, inf);

          const body = document.createElement("div");
          body.className = "bucket-body";

          b.append(bt, body);

          if(arr.length===0){
            const d = document.createElement("div");
            d.className="meta";
            d.textContent="Nenhum contrato.";
            body.appendChild(d);
          }else{
            sortItems(arr).forEach(it=>body.appendChild(makeCard(it, today)));
          }
          return b;
        };

        wrap.appendChild(mkBucket("Vigentes", bucketV.concat(bucketNo), String(bucketV.length + bucketNo.length)));
        wrap.appendChild(mkBucket(`A Vencer (≤ ${ALERT_DAYS} dias)`, bucketA, String(bucketA.length)));
        wrap.appendChild(mkBucket("Antigos", bucketOld, String(bucketOld.length)));
      }else{
        const body = document.createElement("div");
        body.className = "bucket-body";
        if(sorted.length===0){
          const d = document.createElement("div");
          d.className="meta";
          d.textContent="Nenhum contrato.";
          body.appendChild(d);
        }else{
          sorted.forEach(it=>body.appendChild(makeCard(it, today)));
        }
        wrap.appendChild(body);
      }

      grid.appendChild(sec);
    });
  }

  // ---------- Table render (compact)
  function renderTable(today, filtered){
    const tableWrap = el("tableWrap");
    if(!tableWrap) return;

    const effectiveGroupBy = (state.query || "").trim() ? "Nenhum" : state.groupBy;
    const groups = groupItems(sortItems(filtered), today, effectiveGroupBy);
    const isMobile = window.matchMedia("(max-width: 600px)").matches;

    const totals = countsOf(filtered, today);
    el("tbl_ok").textContent = String(totals.ok);
    el("tbl_warn").textContent = String(totals.warn);
    el("tbl_bad").textContent = String(totals.bad);

    const table = document.createElement("table");
    table.setAttribute("aria-label", "Tabela de contratos");

    table.innerHTML = `
      <thead>
        <tr>
          <th>Copiar</th>
          <th>Nº</th>
          <th>Fiscal</th>
          <th>Credor</th>
          <th>CNPJ</th>
          <th>Valor</th>
          <th>Início</th>
          <th>Fim</th>
          <th>Status</th>
          <th>Progresso</th>
          <th>Objeto</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector("tbody");

    const addRow = (html, cls="")=>{
      const tr = document.createElement("tr");
      if(cls) tr.className = cls;
      tr.innerHTML = html;
      tbody.appendChild(tr);
      return tr;
    };

    groups.forEach(g=>{
      if(effectiveGroupBy !== "Nenhum"){
        addRow(`<td colspan="11">${escapeHTML(g.key)} <span class="td-muted">(${g.items.length})</span></td>`, "group-row");
      }

      g.items.forEach(it=>{
        const st = statusOf(it, today);
        const pr = progressOf(it, today);
        const pct = (pr.pct==null) ? null : Math.round(pr.pct*100);
        const pillCls = st.cls==="ok" ? "ok" : st.cls==="bad" ? "bad" : "warn";

        const k = keyOf(it);
        const objExpanded = state.expandedObjects.has(k);
        const copyPayload = `${it.numero_contrato||""} | ${it.cnpj||""}`.trim();

        const objCell = isMobile
          ? `<button type="button" class="obj-btn" data-obj="${escapeHTML(k)}" aria-label="Mostrar objeto">Ver objeto</button>`
          : `<span class="td-muted">${it.objeto ? highlightText(it.objeto, state.query) : "—"}</span>`;

        const row = addRow(`
          <td>
            <button class="copy-btn" type="button" data-copy="${escapeHTML(copyPayload)}" aria-label="Copiar número do contrato e CNPJ">
              ${makeCopyIcon()}
            </button>
          </td>
          <td class="td-num">${highlightText(it.numero_contrato, state.query)}</td>
          <td>${escapeHTML(it.fiscal||"—")}</td>
          <td>${it.credor ? highlightText(it.credor, state.query) : "—"}</td>
          <td class="td-num">${escapeHTML(it.cnpj||"—")}</td>
          <td class="td-num">${fmtMoney(effectiveValor(it))}</td>
          <td class="td-num">${escapeHTML(it.vigencia_inicio||"—")}</td>
          <td class="td-num">${escapeHTML(it.vigencia_fim||"—")}</td>
          <td><span class="status-pill ${pillCls}" title="${escapeHTML(statusTooltip(st))}">${escapeHTML(st.label)}</span>
          ${((st.key==="A Vencer") || isRenewed(it)) ? `<button type="button" class="obj-btn" data-renew="${escapeHTML(k)}" aria-label="Marcar como renovado" style="margin-left:8px">${isRenewed(it) ? "Desfazer" : "Renovado"}</button>` : ``}
          </td>
          <td class="td-muted">${pct==null ? "—" : (pct + "%")}</td>
          <td>${objCell}</td>
        `);

        // mobile detail row
        if(isMobile){
          const det = addRow(`
            <td colspan="11">
              <div class="obj-box" style="display:${objExpanded ? "block" : "none"}" data-objbox="${escapeHTML(k)}">
                <b>Objeto:</b> ${it.objeto ? highlightText(it.objeto, state.query) : "—"}
              </div>
            </td>
          `, "details-row");
          det.setAttribute("data-detail", k);
        }
      });
    });

    tableWrap.replaceChildren();
    tableWrap.appendChild(table);

    // Events: delegados no listener global (evita múltiplos listeners por linha)

    if(isMobile){
      tableWrap.querySelectorAll("[data-obj]").forEach(btn=>{
        btn.addEventListener("click", (ev)=>{
          ev.preventDefault();
          const k = btn.getAttribute("data-obj");
          if(!k) return;
          state.expandedObjects.has(k) ? state.expandedObjects.delete(k) : state.expandedObjects.add(k);
          // Toggle display
          const box = tableWrap.querySelector(`[data-objbox="${CSS.escape(k)}"]`);
          if(box){
            box.style.display = state.expandedObjects.has(k) ? "block" : "none";
          }else{
            renderAll(); // fallback
          }
        });
      });
    }
  }

  // ---------- Gantt render (ano atual)
  function renderGantt(today, filtered){
    const y = today.getFullYear();
    el("ganttTitle").textContent = `Cronograma — ${y}`;

    const months = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
    const mWrap = el("ganttMonths");
    mWrap.replaceChildren();
    months.forEach((m, idx)=>{
      const b = document.createElement("button");
      b.type = "button";
      if(state.month===idx) b.classList.add("active");
      b.dataset.month = String(idx);
      b.setAttribute("aria-label", `Filtrar por ${m}`);
      b.textContent = m;
      mWrap.appendChild(b);
    });

    // Clique nos meses: filtra por mês (toggle)
    if(!mWrap._bound){
      mWrap.addEventListener("click", (ev)=>{
        const b = ev.target && ev.target.closest && ev.target.closest("button[data-month]");
        if(!b) return;
        const idx = Number(b.getAttribute("data-month"));
        if(!Number.isInteger(idx)) return;
        state.month = (state.month === idx) ? null : idx; // toggle
        renderAll();
      });
      mWrap._bound = true;
    }

    const bars = el("ganttBars");
    bars.replaceChildren();

    const yearStart = new Date(y,0,1);
    const yearEnd = new Date(y,11,31);
    const yearMs = Math.max(1, yearEnd.getTime() - yearStart.getTime());

    // show top N for readability (but keep filtered scope)
    const items = sortItems(filtered)
      .filter(it=>{
        const s = parseBRDate(it.vigencia_inicio);
        const e = parseBRDate(it.vigencia_fim);
        // If no dates, ignore in gantt
        if(!s || !e) return false;
        // overlap with year
        return !(e < yearStart || s > yearEnd);
      })
      .slice(0, 80); // safety

    if(items.length===0){
      const empty = document.createElement("div");
      empty.style.color = "rgba(234,255,244,.75)";
      empty.style.fontSize = "12px";
      empty.textContent = "Nenhum contrato com datas cruzando o ano atual dentro dos filtros.";
      bars.appendChild(empty);
      return;
    }

    items.forEach(it=>{
      const s0 = parseBRDate(it.vigencia_inicio);
      const e0 = parseBRDate(it.vigencia_fim);
      const s = s0 < yearStart ? yearStart : s0;
      const e = e0 > yearEnd ? yearEnd : e0;

            const left = 0; // padronizado: todas as barras iniciam no começo do trilho
      const right = Math.max(0, Math.min(1, (e.getTime() - yearStart.getTime()) / yearMs));
      const width = Math.max(0.006, right - left); // min width // min width

      const st = statusOf(it, today);
      const cls = st.cls==="ok" ? "ok" : st.cls==="bad" ? "bad" : "warn";

      const row = document.createElement("div");
      row.className = "gantt-row";
      row.innerHTML = `
        <div class="label">${escapeHTML(it.numero_contrato||"—")} • ${escapeHTML(it.fiscal||"—")}</div>
        <div class="gantt-track" aria-hidden="true"><div class="bar ${cls}" style="left:${(left*100).toFixed(2)}%;width:${(width*100).toFixed(2)}%" title="${escapeHTML(it.vigencia_inicio||"—")} → ${escapeHTML(it.vigencia_fim||"—")}"></div></div>
        <div class="range">${escapeHTML(it.vigencia_inicio||"—")} → ${escapeHTML(it.vigencia_fim||"—")}</div>
      `;
      bars.appendChild(row);
    });
  }

  // ---------- Range initialization
  function initRange(){
    const values = CONTRACTS.map(x=>safeNum(x.valor, 0)).filter(Number.isFinite);
    const minV = Math.min(...values);
    const maxV = Math.max(...values);

    const vmin = el("vmin");
    const vmax = el("vmax");
    const lbl = el("vLabel");

    // Use integer slider steps based on 100 buckets
    // We keep actual values in state via mapping percent -> value
    function pctToVal(p){
      const t = safeNum(p, 0) / 100;
      return minV + (maxV - minV) * t;
    }
    function valToPct(v){
      if(maxV === minV) return 0;
      return Math.round(((v - minV) / (maxV - minV)) * 100);
    }

    // Defaults: full range
    state.vmin = minV;
    state.vmax = maxV;

    vmin.min = "0"; vmin.max = "100"; vmin.value = "0";
    vmax.min = "0"; vmax.max = "100"; vmax.value = "100";

    function syncLabel(){
      lbl.textContent = `${fmtMoney(state.vmin)} → ${fmtMoney(state.vmax)}`;
    }
    syncLabel();

    function updateFromSliders(){
      let p1 = safeNum(vmin.value, 0);
      let p2 = safeNum(vmax.value, 100);
      if(p1 > p2){ // keep order
        const tmp = p1; p1 = p2; p2 = tmp;
        vmin.value = String(p1); vmax.value = String(p2);
      }
      state.vmin = pctToVal(p1);
      state.vmax = pctToVal(p2);
      syncLabel();
      renderAll();
    }

    vmin.addEventListener("input", updateFromSliders);
    vmax.addEventListener("input", updateFromSliders);

    // Expose for later
    initRange._meta = {minV, maxV, pctToVal, valToPct};
  }

  // ---------- Main render dispatcher
  function renderKPIs(today){
    let totalValue = 0;
    let vig=0,av=0,ant=0;
    CONTRACTS.forEach(it=>{
      totalValue += safeNum(it.valor, 0);
      const k = statusOf(it, today).key;
      if(k==="Vigentes" || k==="Sem data") vig++;
      else if(k==="A Vencer") av++;
      else if(k==="Antigos") ant++;
    });
    el("k_total").textContent = String(CONTRACTS.length);
    el("k_totalv").textContent = "Soma dos valores: " + fmtMoney(totalValue);
    el("k_ok").textContent = String(vig);
    el("k_warn").textContent = String(av);
    el("k_bad").textContent = String(ant);
  }
  // CORE DE RENDERIZAÇÃO
  function renderAll(){
    const contratos = CONTRACTS;
    if(!contratos || !Array.isArray(contratos)){
      console.warn("Dados de contratos inválidos.", contratos);
      const grid = el("grid");
      if(grid){
        grid.replaceChildren();
        const d = document.createElement("div");
        d.className = "empty-state";
        d.textContent = "Nenhum dado de contrato disponível.";
        grid.appendChild(d);
      }
      setFooter("Nenhum dado de contrato disponível.");
      toast("Nenhum dado de contrato disponível.");
      return;
    }
    const today = new Date();
    // Skeleton aparece apenas se o processamento demorar (evita "pulo" em cargas futuras)
    let __skTimer = setTimeout(()=>{ showSkeleton(); }, 120);

    try{
      renderKPIs(today);
      renderNav(today);

      const filtered = filterAll(today);
      const monthNames = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
      const monthLabel = (state.month==null) ? "" : ` • Mês: ${monthNames[state.month]}`;
      el("listTitle").textContent = `Contratos • ${filtered.length} resultado${filtered.length===1?"":"s"}${monthLabel}`;
      // Empty result feedback
      if(filtered.length === 0){
        const __q = (state.query || "").trim();
        const msg = __q ? "Nenhum contrato encontrado para os termos buscados." : "Nenhum contrato encontrado para os critérios selecionados.";

        // Mantém consistência do Gantt (sem mexer na lógica interna)
        const __gantt = document.querySelector("section.gantt");
        if(__q){
          if(__gantt) __gantt.style.display = "none";
        }else{
          if(__gantt) __gantt.style.display = "";
          renderGantt(today, filtered);
        }

        const grid = el("grid");
        const tableView = el("tableView");
        const tableWrap = el("tableWrap");

        if(state.view === "table"){
          if(grid) grid.style.display = "none";
          if(tableView) tableView.style.display = "";
          if(tableWrap){
            tableWrap.replaceChildren();
            const d = document.createElement("div");
            d.className = "empty-state";
            d.textContent = msg;
            tableWrap.appendChild(d);
          }
        }else{
          if(grid) grid.style.display = "";
          if(tableView) tableView.style.display = "none";
          if(grid){
            grid.replaceChildren();
            const d = document.createElement("div");
            d.className = "empty-state";
            d.textContent = msg;
            grid.appendChild(d);
          }
        }

        setFooter(`Dados carregados com sucesso • ${CONTRACTS.length} contratos • Atualizado em ${new Date().toLocaleString(LOCALE)} • Janela de alerta: ${ALERT_DAYS} dias • Offline (abrir index.html)`);

        clearTimeout(__skTimer); hideSkeleton();
        return;
      }

      setFooter(`Dados carregados com sucesso • ${CONTRACTS.length} contratos • Atualizado em ${new Date().toLocaleString(LOCALE)} • Janela de alerta: ${ALERT_DAYS} dias • Offline (abrir index.html)`);
      // Gantt: em busca direta, ocultar totalmente
      const __q = (state.query || "").trim();
      const __gantt = document.querySelector("section.gantt");
      if(__q){
        if(__gantt) __gantt.style.display = "none";
      }else{
        if(__gantt) __gantt.style.display = "";
        renderGantt(today, filtered);
      }

      // Em busca direta, esconder cabeçalhos/títulos de seções da tabela (lista única)
      const __tblHead = document.querySelector("#tableView .section-head");
      if(__q){
        if(__tblHead) __tblHead.style.display = "none";
      }else{
        if(__tblHead) __tblHead.style.display = "";
      }
      // Switch views
      const grid = el("grid");
      const tableView = el("tableView");
      if(state.view === "cards"){
        if(grid) grid.style.display = "";
        if(tableView) tableView.style.display = "none";
        renderCards(today, filtered);
      }else{
        if(grid) grid.style.display = "none";
        if(tableView) tableView.style.display = "";
        renderTable(today, filtered);
      }
      clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      clearTimeout(__skTimer); hideSkeleton();
      console.error(e);
      setFooter("Erro ao renderizar. Verifique se o arquivo foi extraído e aberto pelo index.html.");
      toast("Erro ao renderizar.");
    }
  

    // Notificações: verifica contratos 'A Vencer' (sem alterar a lógica existente)
    try{ scanAndNotifyExpiring(today); }catch(e){ /* noop */ }
}

  // ---------- Init
  // EVENTOS DE UI / INICIALIZAÇÃO
  function init(){
    // Notificações: pede permissão na carga (se suportado)
    ensureNotificationPermission();

    try{
      if(!Array.isArray(CONTRACTS) || CONTRACTS.length===0){
        throw new Error("CONTRACTS vazio");
      }

      state.renewed = loadRenewed();

      // Delegation: 1 único listener para ações em cards/tabela
      if(!document._contractsDelegated){
        document.addEventListener('click', onDelegatedClick);
        document._contractsDelegated = true;
      }

      buildStatusFilter();
      setupStatusDropdown();
      initRange();

      const __btnClear = el("btnClear");
      if(__btnClear) __btnClear.addEventListener("click", clearAllFilters);

      // Restore defaults
      el("sortBy").value = state.sortBy;
      el("groupBy").value = state.groupBy;


      // Restore query/view label (persistido)
      try{ el("q").value = state.query || ""; }catch(e){}
      try{ el("viewToggle").textContent = "Modo: " + (state.view === "cards" ? "Cards" : "Tabela"); }catch(e){}
      // Events
      let __qDebounce = null;
      el("q").addEventListener("input", ()=>{
        const v = el("q").value || "";
        if(__qDebounce) clearTimeout(__qDebounce);
        __qDebounce = setTimeout(()=>{
          setState({query: v});
        }, 300);
      });
el("statusFilter").addEventListener("change", ()=>{
        setState({status: el("statusFilter").value});
      });

      el("sortBy").addEventListener("change", ()=>{
        setState({sortBy: el("sortBy").value});
      });

      el("groupBy").addEventListener("change", ()=>{
        setState({groupBy: el("groupBy").value});
        // When changing group, keep expandedObjects (fine), update nav
      });

      // Botão "Limpar Filtros" (na toolbar) — limpa busca + filtros
      const btnClearToolbar = el("btnTodos");
      if(btnClearToolbar){
        btnClearToolbar.addEventListener("click", clearAllFilters);
      }

      // Dropdowns da toolbar (Vincular / Backup) — garante z-index e clique externo
      (function setupToolbarDropdowns(){
        const setups = [
          {wrapId:"ddVincular", btnId:"ddVincularBtn"},
          {wrapId:"ddBackup", btnId:"ddBackupBtn"},
          {wrapId:"ddGroup", btnId:"ddGroupBtn"},
          {wrapId:"ddSort", btnId:"ddSortBtn"},
          {wrapId:"ddStatus", btnId:"ddStatusBtn"}
        ];

        const getMenu = (wrap)=> wrap ? wrap.querySelector('.dd-menu') : null;

        const floatMenu = (btn, menu, wrapId)=>{
          if(!btn || !menu) return;
          // Guardar "casa" original
          if(!menu.dataset.homeWrapId){
            menu.dataset.homeWrapId = wrapId || "";
          }
          // Tornar flutuante no body para ignorar qualquer stacking-context
          if(menu.parentElement !== document.body){
            document.body.appendChild(menu);
          }
          menu.classList.add('floating');

          // Exibir para medir e posicionar
          menu.classList.remove('hidden');
          const rect = btn.getBoundingClientRect();

          // Definir um tamanho compacto, proporcional ao botão
          const maxW = Math.min(260, Math.max(160, window.innerWidth - 16));
          const desiredW = Math.min(Math.max(rect.width, 0), maxW);
          menu.style.width = desiredW + "px";
          menu.style.right = "auto";
          const menuW = desiredW;
          const gap = 8;

          // Alinhar à direita do botão (como era no absolute)
          let left = rect.right - menuW;
          // Clamp básico para não sair da tela
          left = Math.max(8, Math.min(left, window.innerWidth - menuW - 8));

          menu.style.top = (rect.bottom + gap) + "px";
          menu.style.left = left + "px";
        };

        const unfloatMenu = (menu)=>{
          if(!menu) return;
          const homeId = menu.dataset.homeWrapId;
          const home = homeId ? el(homeId) : null;
          if(home && menu.parentElement !== home){
            home.appendChild(menu);
          }
          menu.classList.remove('floating');
          menu.style.top = "";
          menu.style.left = "";
          menu.style.width = "";
          menu.style.right = "";
        };

        const closeAll = ()=>{
          setups.forEach(s=>{
            const w = el(s.wrapId);
            const b = el(s.btnId);
            const m = (w && getMenu(w)) || document.querySelector(`.dd-menu[data-home-wrap-id="${s.wrapId}"]`) || null;

            if(m){
              m.classList.add('hidden');
              unfloatMenu(m);
            }
            if(b) b.setAttribute('aria-expanded','false');
          });
        };
        // Expor para handlers externos (ex: seleção do menu status)
        window.__closeToolbarDropdowns = closeAll;

        setups.forEach(s=>{
          const w = el(s.wrapId);
          const b = el(s.btnId);
          if(!w || !b) return;
          const m = getMenu(w);
          if(!m) return;

          // Não fechar ao clicar dentro do menu (permite interações sem "piscar")
          m.addEventListener('click', (e)=> e.stopPropagation());

          b.addEventListener('click', (e)=>{
            e.preventDefault();
            e.stopPropagation();

            const willOpen = m.classList.contains('hidden');
            closeAll();
            if(willOpen){
              b.setAttribute('aria-expanded','true');
              floatMenu(b, m, s.wrapId);
            }
          });
        });

        window.addEventListener('resize', ()=>closeAll());
        // Se o usuário rolar a página com um menu aberto, fecha para evitar "descolar"/"passear" na tela.
        // Captura true para pegar scroll em qualquer container rolável.
        window.addEventListener('scroll', ()=>closeAll(), {capture:true, passive:true});
        document.addEventListener('click', ()=>closeAll());
        document.addEventListener('keydown', (e)=>{ if(e && e.key === 'Escape') closeAll(); });
      })();


      // Agrupar (botão + dropdown) — usa o <select id="groupBy"> como fonte de verdade (oculto)
      (function setupGroupDropdown(){
        const wrap = el("ddGroup");
        const btn  = el("ddGroupBtn");
        const sel  = el("groupBy");
        if(!wrap || !btn || !sel) return;

        const updateLabel = ()=>{
          const v = sel.value || "Fiscal";
          btn.textContent = "Agrupar: " + v + " ▾";
        };

        // Inicializa label
        updateLabel();

        // Atualiza label quando o select mudar (por persistência ou outras ações)
        sel.addEventListener("change", updateLabel);

        // Itens do menu
        wrap.querySelectorAll("[data-group]").forEach(item=>{
          item.addEventListener("click", (e)=>{
            e.preventDefault();
            const v = item.getAttribute("data-group");
            if(!v) return;
            sel.value = v;
            sel.dispatchEvent(new Event("change", {bubbles:true}));
          });
        });
      })();


      (function setupSortDropdown(){
        const wrap = el("ddSort");
        const btn  = el("ddSortBtn");
        const sel  = el("sortBy");
        if(!wrap || !btn || !sel) return;

        const updateLabel = ()=>{
          const opt = sel.options[sel.selectedIndex];
          const label = opt ? (opt.textContent || "Ordenar") : "Ordenar";
          btn.textContent = label + " ▾";
        };

        updateLabel();
        sel.addEventListener("change", updateLabel);

        wrap.querySelectorAll("[data-sort]").forEach(item=>{
          item.addEventListener("click", (e)=>{
            e.preventDefault();
            const v = item.getAttribute("data-sort");
            if(!v) return;
            sel.value = v;
            sel.dispatchEvent(new Event("change", {bubbles:true}));
          });
        });
      })();

      // Vincular Pasta (menu)
      const btnVincPasta = el("btnVincularPasta");
      if(btnVincPasta){
        btnVincPasta.addEventListener("click", (e)=>{
          e.preventDefault();
          vincularPasta();
        });
      }

      el("btnCSV").addEventListener("click", ()=>{
        exportCSV(filterAll(new Date()), new Date());
      });

      el("viewToggle").addEventListener("click", ()=>{
        setState({view: (state.view === "cards") ? "table" : "cards"});
        el("viewToggle").textContent = "Modo: " + (state.view === "cards" ? "Cards" : "Tabela");
      });

      // Help dialog
      const dlg = el("helpDlg");
      el("btnHelp").addEventListener("click", ()=>{
        if(dlg && dlg.showModal) dlg.showModal();
      });
      el("helpClose").addEventListener("click", ()=>{
        if(dlg && dlg.close) dlg.close();
      });
      // Keep stable render on resize (mobile object toggles)
      let resizeTimer = null;
      window.addEventListener("resize", ()=>{
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(()=>renderAll(), 120);
      });

      // Print: force table mode for cleaner output
      window.addEventListener("beforeprint", ()=>{
        try{
          state._prePrintView = state.view;
          state.view = "table";
          el("viewToggle").textContent = "Modo: Tabela";
          renderAll();
        }catch(e){}
      });
      window.addEventListener("afterprint", ()=>{
        try{
          if(state._prePrintView){
            state.view = state._prePrintView;
            el("viewToggle").textContent = "Modo: " + (state.view === "cards" ? "Cards" : "Tabela");
            renderAll();
          }
        }catch(e){}
      });
      // Gantt recolhível (por padrão: recolhido). Persistência via localStorage.
      const ganttBtn = el("ganttToggle");
      if(ganttBtn) ganttBtn.setAttribute("aria-label","Recolher/expandir Gantt");
      const ganttWrap = el("ganttWrap");
      const ganttSub = el("ganttSub");
      const ganttChev = el("ganttChev");
      const ganttKey = "gantt_collapsed_v2";

      function setGanttCollapsed(collapsed){
        const isCollapsed = !!collapsed;
        if(ganttWrap) ganttWrap.style.display = isCollapsed ? "none" : "";
        if(ganttSub) ganttSub.style.display = isCollapsed ? "none" : "";
        if(ganttBtn) ganttBtn.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
        if(ganttChev) ganttChev.style.transform = isCollapsed ? "rotate(-90deg)" : "rotate(0deg)";
        const gh = el("ganttHint");
        if(gh) gh.textContent = isCollapsed ? "Clique para abrir" : "Clique para recolher";
        try{ localStorage.setItem(ganttKey, isCollapsed ? "1" : "0"); }catch(e){}
      }

      let startCollapsed = true;
      try{ startCollapsed = (localStorage.getItem(ganttKey) ?? "1") === "1"; }catch(e){ startCollapsed = true; }
      setGanttCollapsed(startCollapsed);

      function toggleGantt(){
        const collapsed = (ganttWrap && ganttWrap.style.display === "none");
        setGanttCollapsed(!collapsed);
      }

      if(ganttBtn){
        ganttBtn.addEventListener("click", (ev)=>{ ev.preventDefault(); toggleGantt(); });
        ganttBtn.addEventListener("keydown", (ev)=>{
          if(ev.key==="Enter" || ev.key===" "){ ev.preventDefault(); toggleGantt(); }
        });
      }

      // Permite clicar no título/subtítulo para abrir/fechar (mais intuitivo)
      const ganttTitleEl = el("ganttTitle");
      const ganttSubEl = document.querySelector("section.gantt .sub");
      function _bindGanttHeader(node){
        if(!node || node._ganttBound) return;
        node.addEventListener("click",(ev)=>{
          const t = ev.target;
          if(t && t.closest && (t.closest(".gantt-months") || t.closest("#ganttToggle"))) return;
          ev.preventDefault();
          toggleGantt();
        });
        node._ganttBound = true;
      }
      _bindGanttHeader(ganttTitleEl);
      _bindGanttHeader(ganttSubEl);
      // ganttTitleClickBound

      // Initial render + refresh every minute
      bindImportHandlers();
    updateNFButton();
      renderAll();
  // setInterval(renderAll, 60*1000); // removido: re-render só quando version muda (api/status)
clearTimeout(__skTimer); hideSkeleton();
    }catch(e){
      clearTimeout(__skTimer); hideSkeleton();
      console.error(e);
      setFooter("Erro ao carregar os dados. Verifique se o arquivo foi extraído e aberto pelo index.html.");
      toast("Erro ao iniciar.");
    }
  }

  function updateDateTime(){
    const d = new Date();
    const pad = (n)=>String(n).padStart(2,"0");
    const s = `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const eldt = el("dt");
    if(eldt) eldt.textContent = s;
  }
  updateDateTime();
  setInterval(updateDateTime, 60*1000);

  init();
  startPolling();
  });