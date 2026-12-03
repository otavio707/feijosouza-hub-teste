// ============================================================================
// Hub Feijó Souza — aba Processos e casos. Toda a equipe vê e edita.
// ============================================================================
// Carregado depois do app.js. Usa as globais dele (sb, currentProfile,
// currentUser, escapeHtml, formatDateBR, toISODate, goToPanel) e expõe só
// window.renderProcesses, window.renderMeuDia (tela inicial) e window.renderTimesheet. As travas de verdade são as políticas de RLS e o
// gatilho da seção 38 do _db/schema.sql: só administradores apagam processo ou
// trocam o responsável. Nenhum dado de processo fica neste arquivo.

(function () {
  "use strict";

  // Área de dados: "teste" enquanto estamos testando; null quando for para produção (schema public).
  const DB_SCHEMA = "teste";
  const db = DB_SCHEMA ? sb.schema(DB_SCHEMA) : sb;

  const STATUS = {
    ativo: "Ativo",
    suspenso: "Suspenso",
    arquivado: "Arquivado",
    encerrado: "Encerrado",
  };
  const KINDS = { processo: "Processo", caso: "Caso" };
  const PARTY_ROLES = [
    "Autor", "Réu", "Interessado", "Parte", "Advogado do autor", "Advogado do réu", "Advogado",
    "Impetrante", "Impetrado", "Exequente", "Executado", "Recorrente", "Recorrido", "Agravante", "Agravado",
    "Embargante", "Embargado", "Suscitante", "Suscitado", "Inventariante", "Inventariado",
    "Representante", "Representado", "Curador", "Fiscal", "Gestor", "Autoridade", "Envolvido",
  ];
  // Lados do processo, usados para montar o título "Autor X Réu".
  const POLO_ATIVO = ["Autor", "Impetrante", "Exequente"];
  const POLO_PASSIVO = ["Réu", "Impetrado", "Executado"];
  const INPUT = "border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white w-full";
  const PAGE_SIZE = 50;

  // --------------------------------------------------------------------------
  // Padronização de nomes: só a inicial maiúscula, preposições em minúsculas,
  // siglas sem vogal mantidas. Se já existir um nome igual (ignorando acento e
  // caixa), usa a grafia que já está cadastrada.
  // --------------------------------------------------------------------------
  const PARTICLES = new Set(["de", "da", "do", "das", "dos", "e", "em", "na", "no", "nas", "nos", "para", "por", "ao", "com", "di", "du", "del", "van", "von"]);
  const ACTION_PARTICLES = new Set(["a", "o", "as", "os", "ou", "à", "sobre"]);
  const KEEP_UPPER = new Set(["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MG", "PA", "PB", "PE", "PI", "RO", "RR", "SE", "TO", "ADM", "APF", "PIX", "SPE", "CEF", "DNIT", "FNDE", "FIPE", "CREA", "DER", "IGT", "DETRAN", "SA", "S/A", "ME", "EPP", "MEI", "CNPJ", "CPF", "INSS", "FGTS", "ISS", "ICMS", "IPTU", "IPVA", "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "ACC", "SPA", "CNJ", "OAB", "UFPR", "MPGO", "TJPR", "SP", "RJ", "RN", "MS", "PR", "SC", "RS", "AF", "AMM", "BAZK", "DLOG", "EA", "EB", "EFX", "IP", "ITX", "PIXS", "ZAMP", "ZBET"]);
  const SPECIAL_WORDS = { LTDA: "Ltda", EIRELI: "Eireli" };
  const ACCENT_FIX = { acao: "ação", civel: "cível", seguranca: "segurança", execucao: "execução", titulo: "título", publica: "pública", vicio: "vício" };
  const LETTER = /[A-Za-zÀ-ÿ]/;
  const VOWEL = /[AEIOUÁÀÂÃÉÈÊÍÓÔÕÚ]/;
  const cap1 = (p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();

  function fixPiece(p, mode, first, isAction) {
    if (!/[A-Za-zÀ-ÿº°]/.test(p) || /\d/.test(p)) return p;
    const lower = p.toLowerCase();
    if (lower === "nº" || lower === "n°") return "nº";
    const isUp = p === p.toUpperCase();
    const isLow = p === p.toLowerCase();
    const alpha = /^[A-Za-zÀ-ÿ]+$/.test(p);
    if (PARTICLES.has(lower) && !first) return lower;
    if (isAction && ACTION_PARTICLES.has(lower) && !first) return lower;
    if (isUp && KEEP_UPPER.has(p)) return p;
    if (isUp && SPECIAL_WORDS[p]) return SPECIAL_WORDS[p];
    if (isLow || (isUp && mode === "caps")) {
      if (isUp && p.length >= 2 && !VOWEL.test(p) && alpha) return p;
      if (isUp && p.length === 1) return p;
      return cap1(p);
    }
    if (isUp && mode === "mixed") {
      if (p.length === 1) return p;
      if (p.length >= 4 && VOWEL.test(p) && alpha) return cap1(p);
      return p;
    }
    return p;
  }

  function stdText(raw, isAction) {
    let s = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim().replace(/[\s\-–]+$/, "");
    if (!s) return s;
    const toks = s.split(" ");
    if (!isAction && toks.length === 1 && s === s.toUpperCase() && /^[A-Za-zÀ-ÿ]{1,6}$/.test(s)) return s;
    const letters = [...s].filter((c) => LETTER.test(c));
    const upShare = letters.length ? letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / letters.length : 0;
    const mode = !letters.length ? "mixed" : upShare >= 0.7 ? "caps" : upShare === 0 ? "low" : "mixed";
    let out = toks.map((t, i) => {
      let seenAlpha = false;
      return t
        .split(/([\-/.(),:;«»]+)/)
        .filter((x) => x !== "")
        .map((pc) => {
          if (/^[\-/.(),:;«»]+$/.test(pc)) return pc;
          const r = fixPiece(pc, mode, i === 0 && !seenAlpha, isAction);
          seenAlpha = true;
          return r;
        })
        .join("");
    }).join(" ");
    if (isAction) {
      out = out.replace(/C\/C/g, "c/c").replace(/[A-Za-zÀ-ÿ]+/g, (w) => {
        const fix = ACCENT_FIX[w.toLowerCase()];
        return fix ? (w[0] === w[0].toUpperCase() ? fix.charAt(0).toUpperCase() + fix.slice(1) : fix) : w;
      });
    }
    return out;
  }

  const nameKey = (s) => norm(s).replace(/[^a-z0-9]+/g, " ").trim();
  // Devolve a grafia já cadastrada (se houver) ou o nome padronizado.
  function canonName(raw, known, isAction) {
    const text = String(raw == null ? "" : raw).trim();
    if (!text) return "";
    const k = nameKey(text);
    const hit = known.find((n) => nameKey(n) === k);
    return hit || stdText(text, isAction);
  }

  const st = {
    wired: false,
    token: 0,
    list: [],
    parties: [],
    people: [],
    folders: [],
    actions: [],
    subjects: [],
    openActs: [],
    listView: "lista", // "lista" | "pastas"
    actFilter: "abertas",
    hKind: "",
    hQ: "",
    hShown: 50,
    amodal: null,
    loaded: false,
    q: "",
    fStatus: "ativo",
    fKind: "",
    fFolder: "",
    fResp: "",
    page: 0,
    view: "list", // "list" | "folder" | "detail"
    folderId: null,
    back: [], // pilha de telas anteriores: { view, folderId, page, scroll }
    openId: null,
    detail: null, // { process, parties, history }
    tab: "resumo",
    modal: null, // { id|null, draft, parties, error }
    flashTimer: null,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (v) => escapeHtml(v == null ? "" : String(v));
  const isAdmin = () => !!currentProfile?.is_admin;
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const personName = (id) => st.people.find((p) => p.id === id)?.full_name || "";
  const folderName = (r) => st.folders.find((f) => f.id === r.folder_id)?.name || r.folder || "";
  const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const money = (v) => (v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

  async function fetchAll(makeQuery) {
    const PAGE = 1000;
    const out = [];
    for (let from = 0; from < 20000; from += PAGE) {
      const { data, error } = await makeQuery().range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = data || [];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }

  function flash(text, kind) {
    const el = $("proc-flash");
    if (!el) return;
    el.textContent = text;
    el.className =
      "mb-3 rounded-lg px-3 py-2 text-sm sticky top-2 z-40 shadow border " +
      (kind === "error" ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-emerald-50 text-emerald-800 border-emerald-200");
    clearTimeout(st.flashTimer);
    st.flashTimer = setTimeout(() => el.classList.add("hidden"), 8000);
  }

  // --------------------------------------------------------------------------
  // Dados
  // --------------------------------------------------------------------------

  function fetchOpenActs() {
    return fetchAll(() => db.from("process_activities").select("id,process_id,kind,title,due_date,status,responsible_id").neq("status", "concluida").order("due_date").order("id"));
  }

  async function loadOpenActs() {
    st.openActs = await fetchOpenActs();
  }

  async function loadList() {
    const [list, parties, people, folders, actions, subjects, openActs] = await Promise.all([
      fetchAll(() =>
        db.from("processes")
          .select("id,cnj_number,title,client_name,folder,folder_id,kind,action_type,subject,court,instance,status,responsible_id,last_movement_on")
          .order("id")
      ),
      fetchAll(() => db.from("process_parties").select("id,process_id,name,is_client").order("id")),
      sb.from("profiles").select("id,full_name").order("full_name").then(({ data, error }) => {
        if (error) throw error;
        return data || [];
      }),
      fetchAll(() => db.from("folders").select("id,name").order("id")),
      fetchAll(() => db.from("action_types").select("id,name").order("id")),
      fetchAll(() => db.from("subject_types").select("id,name").order("id")),
      fetchOpenActs(),
    ]);
    st.list = list;
    st.parties = parties;
    st.people = people;
    st.folders = folders.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.actions = actions.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.openActs = openActs;
    st.subjects = subjects.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.loaded = true;
  }

  // O Supabase devolve no máximo 1000 linhas por consulta; processos com histórico longo vêm em blocos.
  async function fetchHistory(id) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const r = await db.from("process_history").select("*").eq("process_id", id)
        .order("occurred_on", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
      if (r.error) return { data: null, error: r.error };
      all.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    return { data: all, error: null };
  }

  async function loadDetail(id) {
    const [p, parties, history, acts, sheets] = await Promise.all([
      db.from("processes").select("*").eq("id", id).single(),
      db.from("process_parties").select("*").eq("process_id", id).order("id"),
      fetchHistory(id),
      db.from("process_activities").select("*").eq("process_id", id).order("due_date").order("id"),
      db.from("process_timesheets").select("*").eq("process_id", id).order("work_date", { ascending: false }).order("id", { ascending: false }),
    ]);
    if (p.error) throw p.error;
    if (parties.error) throw parties.error;
    if (history.error) throw history.error;
    if (acts.error) throw acts.error;
    if (sheets.error) throw sheets.error;
    st.detail = { process: p.data, parties: parties.data || [], history: history.data || [], activities: acts.data || [], timesheets: sheets.data || [] };
  }

  // --------------------------------------------------------------------------
  // Lista
  // --------------------------------------------------------------------------

  function filtered() {
    const q = norm(st.q).trim();
    const partyByProc = new Map();
    for (const p of st.parties) {
      if (!partyByProc.has(p.process_id)) partyByProc.set(p.process_id, []);
      partyByProc.get(p.process_id).push(p);
    }
    return st.list
      .filter((r) => {
        if (st.fStatus === "ativo" ? r.status !== "ativo" : st.fStatus && st.fStatus !== "todos" && r.status !== st.fStatus) return false;
        if (st.fKind && r.kind !== st.fKind) return false;
        if (st.fFolder === "__none") {
          if (r.folder_id) return false;
        } else if (st.fFolder && String(r.folder_id) !== st.fFolder) return false;
        if (st.fResp === "__mine") {
          if (r.responsible_id !== currentUser?.id) return false;
        } else if (st.fResp === "__none") {
          if (r.responsible_id) return false;
        } else if (st.fResp && r.responsible_id !== st.fResp) return false;
        if (!q) return true;
        const hay = norm([r.title, r.cnj_number, r.client_name, folderName(r), r.action_type, r.subject, r.court, ...(partyByProc.get(r.id) || []).map((x) => x.name)].join(" | "));
        return q.split(/\s+/).every((w) => hay.includes(w));
      })
      .sort((a, b) => String(b.last_movement_on || "").localeCompare(String(a.last_movement_on || "")) || b.id - a.id);
  }

  // --------------------------------------------------------------------------
  // Apoio: atividades, prazos e horas
  // --------------------------------------------------------------------------

  const ACT_KINDS = {
    prazo: { label: "Prazo", done: "Prazo concluído", badge: "bg-rose-50 text-rose-700 border-rose-200" },
    audiencia: { label: "Audiência", done: "Audiência concluída", badge: "bg-violet-50 text-violet-700 border-violet-200" },
    evento: { label: "Evento", done: "Evento concluído", badge: "bg-sky-50 text-sky-700 border-sky-200" },
    tarefa: { label: "Tarefa", done: "Tarefa concluída", badge: "bg-slate-50 text-slate-700 border-slate-200" },
  };
  const ACT_STATUS = { a_fazer: "A fazer", em_andamento: "Em andamento", concluida: "Concluída" };
  const HIST_KINDS = { andamento: "Andamento", nota: "Anotação", publicacao: "Publicação", atividade: "Atividade" };
  const TS_SUGGESTIONS = ["Petição", "Análise do processo", "Pesquisa", "Reunião com o cliente", "Audiência", "Diligência", "Contato com a parte contrária", "Estudo / parecer", "Outros"];

  const todayISO = () => toISODate(new Date());
  const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n).trimEnd() + "…" : t; };
  function daysUntil(iso) {
    return Math.round((new Date(iso + "T00:00:00") - new Date(todayISO() + "T00:00:00")) / 86400000);
  }
  function dueClass(iso) {
    const d = daysUntil(iso);
    return d < 0 ? "text-rose-700 font-medium" : d <= 7 ? "text-amber-700 font-medium" : "text-brand-slate";
  }
  const dueText = (a) => formatDateBR(a.due_date) + (a.due_time ? " " + String(a.due_time).slice(0, 5) : "");
  const actBadge = (k) => {
    const c = ACT_KINDS[k] || ACT_KINDS.tarefa;
    return `<span class="inline-block text-[11px] font-medium border rounded px-1.5 py-0.5 ${c.badge}">${c.label}</span>`;
  };
  function fmtMin(m) {
    m = Number(m) || 0;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return h ? (r ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`) : `${r}min`;
  }
  // Aceita "1:30", "01:30", "1h30", "2h" e "45min".
  function parseDuration(text) {
    const s = String(text || "").trim().toLowerCase().replace(/\s+/g, "");
    let m;
    if ((m = s.match(/^(\d{1,2}):([0-5]\d)$/))) return Number(m[1]) * 60 + Number(m[2]);
    if ((m = s.match(/^(\d{1,2})h([0-5]?\d)?(?:min)?$/))) return Number(m[1]) * 60 + Number(m[2] || 0);
    if ((m = s.match(/^(\d{1,4})(?:min|m)$/))) return Number(m[1]);
    return null;
  }
  function openActsByProc() {
    const map = new Map();
    for (const a of st.openActs) {
      if (!map.has(a.process_id)) map.set(a.process_id, []);
      map.get(a.process_id).push(a);
    }
    return map;
  }
  function nextActCell(list) {
    if (!list || !list.length) return `<span class="text-brand-slate">—</span>`;
    const a = list[0];
    return `${actBadge(a.kind)} <span class="text-xs ${dueClass(a.due_date)}">${esc(formatDateBR(a.due_date))}</span>${list.length > 1 ? `<p class="text-xs text-brand-slate">+${list.length - 1} em aberto</p>` : ""}`;
  }
  const canTouch = (createdBy) => isAdmin() || createdBy === currentUser?.id;

  // --------------------------------------------------------------------------
  // Lista
  // --------------------------------------------------------------------------

  function listHtml() {
    if (st.listView === "pastas") return foldersGridHtml();
    const rows = filtered();
    const acts = openActsByProc();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (st.page >= pages) st.page = pages - 1;
    const slice = rows.slice(st.page * PAGE_SIZE, (st.page + 1) * PAGE_SIZE);
    const respOpts =
      `<option value="">Todos os responsáveis</option><option value="__mine" ${st.fResp === "__mine" ? "selected" : ""}>Meus processos</option>` +
      st.people.map((p) => `<option value="${esc(p.id)}" ${st.fResp === p.id ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("") +
      `<option value="__none" ${st.fResp === "__none" ? "selected" : ""}>Sem responsável</option>`;
    const statusOpts = [["ativo", "Ativos"], ["todos", "Todas as situações"], ["suspenso", "Suspensos"], ["arquivado", "Arquivados"], ["encerrado", "Encerrados"]]
      .map(([k, l]) => `<option value="${k}" ${st.fStatus === k ? "selected" : ""}>${l}</option>`).join("");
    const kindOpts = [["", "Processos e casos"], ["processo", "Só processos"], ["caso", "Só casos"]]
      .map(([k, l]) => `<option value="${k}" ${st.fKind === k ? "selected" : ""}>${l}</option>`).join("");
    const folderOpts =
      `<option value="">Todas as pastas</option><option value="__none" ${st.fFolder === "__none" ? "selected" : ""}>Sem pasta</option>` +
      st.folders.map((f) => `<option value="${esc(f.id)}" ${st.fFolder === String(f.id) ? "selected" : ""}>${esc(f.name)}</option>`).join("");
    const body = slice.length
      ? slice.map((r) => `
          <tr class="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" data-proc-open="${r.id}">
            <td class="px-3 py-2 align-top">
              <p class="text-sm font-medium text-brand-navy">${esc(r.title)}</p>
              <p class="text-xs text-brand-slate">${r.kind === "caso" ? "Caso" + (r.cnj_number ? " · " + esc(r.cnj_number) : "") : esc(r.cnj_number || "Sem número")}${r.status !== "ativo" ? ` · ${esc(STATUS[r.status])}` : ""}</p>
            </td>
            <td class="px-3 py-2 align-top text-sm">${esc(r.client_name || "—")}${folderLink(r)}</td>
            <td class="px-3 py-2 align-top text-sm">${esc(r.action_type || "—")}${r.subject ? `<p class="text-xs text-brand-slate">${esc(r.subject)}</p>` : ""}${r.court ? `<p class="text-xs text-brand-slate">${esc(r.court)}</p>` : ""}</td>
            <td class="px-3 py-2 align-top text-sm">${nextActCell(acts.get(r.id))}</td>
            <td class="px-3 py-2 align-top text-sm whitespace-nowrap" title="${esc(personName(r.responsible_id))}">${esc(initials(personName(r.responsible_id)) || "—")}</td>
            <td class="px-3 py-2 align-top text-sm whitespace-nowrap">${r.last_movement_on ? esc(formatDateBR(r.last_movement_on)) : "—"}</td>
          </tr>`).join("")
      : `<tr><td colspan="6" class="px-3 py-6 text-sm text-brand-slate text-center">${st.list.length ? "Nenhum registro com esses filtros." : "Ainda não há processos cadastrados."}</td></tr>`;
    return `
      ${toolbarHtml()}
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <select id="proc-fkind" class="${INPUT} sm:w-auto">${kindOpts}</select>
        <select id="proc-ffolder" class="${INPUT} sm:w-auto sm:max-w-[14rem]">${folderOpts}</select>
        <select id="proc-fstatus" class="${INPUT} sm:w-auto">${statusOpts}</select>
        <select id="proc-fresp" class="${INPUT} sm:w-auto">${respOpts}</select>
      </div>
      <div class="card !p-0 overflow-x-auto">
        <table class="w-full min-w-[820px]">
          <thead><tr class="text-left text-xs font-medium text-brand-slate">
            <th class="px-3 py-2">Processo ou caso</th><th class="px-3 py-2">Cliente e pasta</th><th class="px-3 py-2">Ação, assunto e foro</th><th class="px-3 py-2">Próxima atividade</th><th class="px-3 py-2">Resp.</th><th class="px-3 py-2">Últ. mov.</th>
          </tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="flex items-center justify-between mt-3 text-sm text-brand-slate">
        <span>${rows.length} ${rows.length === 1 ? "registro" : "registros"}</span>
        ${pages > 1 ? `<span class="flex items-center gap-3">
          <button type="button" data-proc="prev" class="underline ${st.page === 0 ? "opacity-40 pointer-events-none" : ""}">Anterior</button>
          <span>Página ${st.page + 1} de ${pages}</span>
          <button type="button" data-proc="next" class="underline ${st.page >= pages - 1 ? "opacity-40 pointer-events-none" : ""}">Próxima</button></span>` : ""}
      </div>`;
  }

  // Resumo do topo, alternância Lista/Pastas, busca e botão de novo registro.
  function toolbarHtml() {
    const today = todayISO();
    const ativos = st.list.filter((r) => r.status === "ativo");
    const nProc = ativos.filter((r) => r.kind !== "caso").length;
    const nCaso = ativos.length - nProc;
    const late = st.openActs.filter((a) => a.due_date < today).length;
    const week = st.openActs.filter((a) => a.due_date >= today && daysUntil(a.due_date) <= 7).length;
    const tile = (n, label, cls = "text-brand-navy") => `<div class="card !py-3"><p class="text-2xl font-heading font-semibold ${cls}">${n}</p><p class="text-xs text-brand-slate">${label}</p></div>`;
    const seg = (k, l) => `<button type="button" data-proc-view="${k}" class="px-3 py-1.5 text-sm rounded-full ${st.listView === k ? "bg-brand-navy text-white" : "text-brand-slate hover:bg-slate-100"}">${l}</button>`;
    return `
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        ${tile(nProc, "processos ativos")}
        ${tile(nCaso, "casos ativos")}
        ${tile(week, "atividades nos próximos 7 dias")}
        ${tile(late, "atividades atrasadas", late ? "text-rose-700" : "text-brand-navy")}
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <div class="flex gap-1 mr-1">${seg("lista", "Lista")}${seg("pastas", `Pastas (${st.folders.length})`)}</div>
        <input id="proc-q" type="search" value="${esc(st.q)}" placeholder="${st.listView === "pastas" ? "Buscar pasta ou cliente" : "Buscar por nome, número, cliente ou parte"}" class="${INPUT} sm:max-w-sm" />
        <button type="button" data-proc="new" class="btn-primary sm:ml-auto">Novo processo ou caso</button>
      </div>`;
  }

  // Visão em cartões: uma pasta por cartão.
  function foldersGridHtml() {
    const q = norm(st.q).trim();
    const byFolder = new Map();
    for (const r of st.list) {
      if (!r.folder_id) continue;
      const k = String(r.folder_id);
      if (!byFolder.has(k)) byFolder.set(k, []);
      byFolder.get(k).push(r);
    }
    const acts = openActsByProc();
    const cards = st.folders
      .map((f) => {
        const rows = byFolder.get(String(f.id)) || [];
        const clients = [...new Set(rows.map((r) => r.client_name).filter(Boolean))];
        const nCaso = rows.filter((r) => r.kind === "caso").length;
        const open = rows.flatMap((r) => acts.get(r.id) || []).sort((a, b) => a.due_date.localeCompare(b.due_date));
        return { f, rows, clients, nCaso, nProc: rows.length - nCaso, open };
      })
      .filter((c) => !q || norm([c.f.name, ...c.clients].join(" ")).includes(q))
      .sort((a, b) => b.rows.length - a.rows.length || a.f.name.localeCompare(b.f.name, "pt-BR"));
    const loose = st.list.filter((r) => !r.folder_id).length;
    const html = cards.length
      ? cards.map((c) => `
        <button type="button" data-proc-folder="${esc(c.f.id)}" class="card text-left hover:shadow-md transition-shadow">
          <p class="font-heading text-base font-semibold text-brand-navy">${esc(c.f.name)}</p>
          <p class="text-xs text-brand-slate mt-0.5">${esc(clip(c.clients.join(", "), 90) || "Sem cliente")}</p>
          <p class="text-sm text-brand-navy mt-3">${c.nProc} ${c.nProc === 1 ? "processo" : "processos"}${c.nCaso ? ` · ${c.nCaso} ${c.nCaso === 1 ? "caso" : "casos"}` : ""}</p>
          <p class="text-xs mt-1 ${c.open.length ? dueClass(c.open[0].due_date) : "text-brand-slate"}">${c.open.length ? `${c.open.length} em aberto · próxima ${esc(formatDateBR(c.open[0].due_date))}` : "Nenhuma atividade em aberto"}</p>
        </button>`).join("")
      : `<p class="text-sm text-brand-slate">Nenhuma pasta encontrada.</p>`;
    return `
      ${toolbarHtml()}
      <p class="text-sm text-brand-slate mb-3">Pasta reúne os processos e casos de um mesmo cliente (a partir de 3 registros). ${loose} ${loose === 1 ? "registro está" : "registros estão"} sem pasta; use a Lista com o filtro "Sem pasta" para vê-los.</p>
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">${html}</div>`;
  }

  // Nome da pasta como link: abre a página da pasta (sem abrir o processo).
  function folderLink(r) {
    const n = folderName(r);
    if (!n) return "";
    return r.folder_id
      ? `<p class="text-xs"><button type="button" data-proc-folder="${esc(r.folder_id)}" class="underline text-brand-slate hover:text-brand-navy">Pasta: ${esc(n)}</button></p>`
      : `<p class="text-xs text-brand-slate">${esc(n)}</p>`;
  }

  // --------------------------------------------------------------------------
  // Página da pasta: tudo o que está dentro dela
  // --------------------------------------------------------------------------

  function folderHtml() {
    const f = st.folders.find((x) => String(x.id) === st.folderId);
    if (!f) return `<p class="text-sm text-brand-slate">Pasta não encontrada.</p>`;
    const acts = openActsByProc();
    const rows = st.list
      .filter((r) => String(r.folder_id) === String(f.id))
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "processo" ? -1 : 1) || String(b.last_movement_on || "").localeCompare(String(a.last_movement_on || "")) || b.id - a.id);
    const clients = [...new Set(rows.map((r) => r.client_name).filter(Boolean))];
    const nProc = rows.filter((r) => r.kind !== "caso").length;
    const nCaso = rows.length - nProc;
    const body = rows.map((r) => `
      <tr class="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" data-proc-open="${r.id}">
        <td class="px-3 py-2 align-top">
          <p class="text-sm font-medium text-brand-navy">${esc(r.title)}</p>
          <p class="text-xs text-brand-slate">${r.kind === "caso" ? "Caso" + (r.cnj_number ? " · " + esc(r.cnj_number) : "") : esc(r.cnj_number || "Sem número")}${r.status !== "ativo" ? ` · ${esc(STATUS[r.status])}` : ""}</p>
        </td>
        <td class="px-3 py-2 align-top text-sm">${esc(r.action_type || "—")}${r.subject ? `<p class="text-xs text-brand-slate">${esc(r.subject)}</p>` : ""}${r.court ? `<p class="text-xs text-brand-slate">${esc(r.court)}</p>` : ""}</td>
        <td class="px-3 py-2 align-top text-sm">${nextActCell(acts.get(r.id))}</td>
        <td class="px-3 py-2 align-top text-sm whitespace-nowrap" title="${esc(personName(r.responsible_id))}">${esc(initials(personName(r.responsible_id)) || "—")}</td>
        <td class="px-3 py-2 align-top text-sm whitespace-nowrap">${r.last_movement_on ? esc(formatDateBR(r.last_movement_on)) : "—"}</td>
      </tr>`).join("");
    return `
      <div class="flex flex-wrap items-start gap-3 mb-4">
        <div class="min-w-0">
          <p class="text-xs text-brand-slate">Pasta</p>
          <h2 class="font-heading text-lg font-semibold text-brand-navy">${esc(f.name)}</h2>
          <p class="text-sm text-brand-slate">${esc(clip(clients.join(", "), 200) || "Sem cliente")} · ${nProc} ${nProc === 1 ? "processo" : "processos"}${nCaso ? ` e ${nCaso} ${nCaso === 1 ? "caso" : "casos"}` : ""}</p>
        </div>
        <div class="flex gap-2 sm:ml-auto">
          <button type="button" data-proc="new-in-folder" class="btn-primary">Novo nesta pasta</button>
          <button type="button" data-proc="go-back" class="text-sm text-brand-slate underline">${esc(backLabel())}</button>
        </div>
      </div>
      <div class="card !p-0 overflow-x-auto">
        <table class="w-full min-w-[720px]">
          <thead><tr class="text-left text-xs font-medium text-brand-slate">
            <th class="px-3 py-2">Processo ou caso</th><th class="px-3 py-2">Ação, assunto e foro</th><th class="px-3 py-2">Próxima atividade</th><th class="px-3 py-2">Resp.</th><th class="px-3 py-2">Últ. mov.</th>
          </tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // Processo ou caso: Resumo / Atividades / Histórico / Timesheet
  // --------------------------------------------------------------------------

  function dl(label, value) {
    return `<div><dt class="text-xs text-brand-slate">${esc(label)}</dt><dd class="text-sm text-brand-navy">${value || "—"}</dd></div>`;
  }

  function detailHtml() {
    const d = st.detail;
    if (!d) return `<p class="text-sm text-brand-slate">Carregando…</p>`;
    const p = d.process;
    const open = d.activities.filter((a) => a.status !== "concluida");
    const totalMin = d.timesheets.reduce((s, x) => s + x.minutes, 0);
    const tabBtn = (k, l, badge) => `<button type="button" data-proc-tab="${k}" class="px-3 py-1.5 text-sm rounded-full whitespace-nowrap ${st.tab === k ? "bg-brand-navy text-white" : "text-brand-slate hover:bg-slate-100"}">${l}${badge ? ` <span class="ml-1 text-[11px] rounded-full px-1.5 ${st.tab === k ? "bg-white/20" : "bg-slate-100"}">${badge}</span>` : ""}</button>`;
    const addItem = (k, l) => `<button type="button" data-act-add="${k}" class="block w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50">${l}</button>`;
    const header = `
      <div class="flex flex-wrap items-start gap-3 mb-4">
        <div class="min-w-0">
          <h2 class="font-heading text-lg font-semibold text-brand-navy">${esc(p.title)}</h2>
          <p class="text-sm text-brand-slate">${esc(KINDS[p.kind] || "Processo")}${p.kind === "caso" ? (p.cnj_number ? ` · ${esc(p.cnj_number)}` : "") : ` · ${esc(p.cnj_number || "Sem número")}`} · ${esc(STATUS[p.status] || p.status)}${p.instance ? ` · ${esc(p.instance)}` : ""}</p>
          <p class="text-sm text-brand-slate">Cliente: ${esc(p.client_name || "—")}${p.folder_id ? ` · Pasta: <button type="button" data-proc-folder="${esc(p.folder_id)}" class="underline">${esc(folderName(p))}</button>` : ""} · Responsável: ${esc(personName(p.responsible_id) || "—")}</p>
        </div>
        <div class="flex items-center gap-2 sm:ml-auto">
          <details class="relative" data-proc-menu>
            <summary class="btn-primary cursor-pointer list-none select-none">+ Adicionar</summary>
            <div class="absolute right-0 mt-1 w-44 rounded-lg border border-slate-200 bg-white shadow-lg z-30 py-1">
              ${addItem("prazo", "Prazo")}${addItem("audiencia", "Audiência")}${addItem("tarefa", "Tarefa")}${addItem("evento", "Evento")}
              <div class="border-t border-slate-100 my-1"></div>
              <button type="button" data-proc="add-hist-menu" class="block w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50">Histórico manual</button>
              <button type="button" data-proc="add-ts-menu" class="block w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50">Horas (timesheet)</button>
            </div>
          </details>
          <button type="button" data-proc="edit" class="text-sm underline text-brand-navy">Editar</button>
          <button type="button" data-proc="go-back" class="text-sm text-brand-slate underline">${esc(backLabel())}</button>
        </div>
      </div>
      <div class="flex gap-2 mb-4 overflow-x-auto">${tabBtn("resumo", "Resumo")}${tabBtn("atividades", "Atividades", open.length || "")}${tabBtn("historico", "Histórico", d.history.length || "")}${tabBtn("timesheet", "Timesheet", totalMin ? fmtMin(totalMin) : "")}</div>`;
    let body;
    if (st.tab === "atividades") body = activitiesHtml(d);
    else if (st.tab === "historico") body = historyHtml(d);
    else if (st.tab === "timesheet") body = timesheetHtml(d);
    else body = summaryHtml(d);
    return header + body;
  }

  function summaryHtml(d) {
    const p = d.process;
    const open = d.activities.filter((a) => a.status !== "concluida");
    const parties = d.parties.length
      ? `<ul class="text-sm space-y-1">${d.parties.map((x) => `<li><span class="text-xs text-brand-slate inline-block w-32">${esc(x.role || "Parte")}</span> <span class="text-brand-navy">${esc(x.name)}</span>${x.is_client ? ` <span class="text-[11px] rounded bg-slate-100 px-1.5 py-0.5 text-brand-slate">cliente</span>` : ""}</li>`).join("")}</ul>`
      : `<p class="text-sm text-brand-slate">Nenhuma parte cadastrada.</p>`;
    const nextList = open.length
      ? `<ul class="divide-y divide-slate-100">${open.slice(0, 5).map((a) => `
          <li class="py-2 flex items-start gap-2">
            <input type="checkbox" data-act-toggle="${a.id}" class="mt-1" title="Marcar como concluída" />
            <button type="button" data-act-edit="${a.id}" class="text-left min-w-0">
              <p class="text-sm text-brand-navy">${actBadge(a.kind)} ${esc(a.title)}</p>
              <p class="text-xs ${dueClass(a.due_date)}">${esc(dueText(a))}${a.responsible_id ? ` · ${esc(personName(a.responsible_id))}` : ""}</p>
            </button>
          </li>`).join("")}</ul>${open.length > 5 ? `<button type="button" data-proc-tab="atividades" class="mt-2 text-xs underline text-brand-slate">Ver as ${open.length} atividades em aberto</button>` : ""}`
      : `<p class="text-sm text-brand-slate">Nenhuma atividade em aberto.</p>`;
    const lastHist = d.history.length
      ? `<ul class="divide-y divide-slate-100">${d.history.slice(0, 4).map((h) => `
          <li class="py-2">
            <p class="text-xs text-brand-slate">${esc(formatDateBR(h.occurred_on))} · ${esc(HIST_KINDS[h.kind] || "Andamento")}</p>
            <p class="text-sm text-brand-navy">${esc(clip(h.body, 260))}</p>
          </li>`).join("")}</ul><button type="button" data-proc-tab="historico" class="mt-2 text-xs underline text-brand-slate">Ver histórico completo (${d.history.length})</button>`
      : `<p class="text-sm text-brand-slate">Nenhum lançamento no histórico.</p>`;
    const total = d.timesheets.reduce((s, x) => s + x.minutes, 0);
    const monthKey = todayISO().slice(0, 7);
    const month = d.timesheets.filter((x) => String(x.work_date).startsWith(monthKey)).reduce((s, x) => s + x.minutes, 0);
    return `
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="lg:col-span-2 space-y-4">
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-3">${p.kind === "caso" ? "Dados do caso" : "Dados do processo"}</h3>
            <dl class="grid sm:grid-cols-2 gap-3">
              ${dl("Ação", esc(p.action_type))}
              ${dl("Assunto", esc(p.subject))}
              ${dl("Número", esc(p.cnj_number))}
              ${dl("Foro / juízo", esc(p.court))}
              ${dl("Valor da causa", p.cause_value != null ? esc(money(p.cause_value)) : "")}
              ${dl("Distribuído em", p.distributed_on ? esc(formatDateBR(p.distributed_on)) : "")}
              ${dl("Última movimentação", p.last_movement_on ? esc(formatDateBR(p.last_movement_on)) : "")}
              ${dl("Pasta", p.folder_id ? `<button type="button" data-proc-folder="${esc(p.folder_id)}" class="underline">${esc(folderName(p))}</button>` : esc(folderName(p)))}
            </dl>
            ${p.notes ? `<div class="mt-4"><p class="text-xs text-brand-slate">Observações</p><p class="text-sm text-brand-navy whitespace-pre-wrap">${esc(p.notes)}</p></div>` : ""}
            <div class="border-t border-slate-100 mt-4 pt-4">
              <p class="text-xs text-brand-slate mb-2">Partes</p>
              ${parties}
            </div>
          </div>
        </div>
        <div class="space-y-4">
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-2">Próximas atividades</h3>
            ${nextList}
          </div>
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-2">Últimos históricos</h3>
            ${lastHist}
          </div>
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-2">Timesheet</h3>
            <dl class="grid grid-cols-2 gap-3">${dl("Total lançado", esc(fmtMin(total)))}${dl("Neste mês", esc(fmtMin(month)))}</dl>
            <button type="button" data-proc="add-ts-menu" class="mt-3 text-xs underline text-brand-slate">Lançar horas</button>
          </div>
        </div>
      </div>`;
  }

  function activitiesHtml(d) {
    const open = d.activities.filter((a) => a.status !== "concluida").sort((a, b) => (a.due_date + (a.due_time || "")).localeCompare(b.due_date + (b.due_time || "")));
    const done = d.activities.filter((a) => a.status === "concluida").sort((a, b) => b.due_date.localeCompare(a.due_date));
    const list = st.actFilter === "concluidas" ? done : open;
    const seg = (k, l) => `<button type="button" data-act-filter="${k}" class="px-3 py-1.5 text-sm rounded-full ${st.actFilter === k ? "bg-brand-navy text-white" : "text-brand-slate hover:bg-slate-100"}">${l}</button>`;
    const rows = list.length
      ? list.map((a) => `
        <li class="flex items-start gap-3 px-3 py-2.5 border-t border-slate-100 first:border-t-0 hover:bg-slate-50">
          <input type="checkbox" data-act-toggle="${a.id}" class="mt-1" ${a.status === "concluida" ? "checked" : ""} title="${a.status === "concluida" ? "Reabrir" : "Marcar como concluída"}" />
          <button type="button" data-act-edit="${a.id}" class="flex-1 min-w-0 text-left">
            <p class="text-sm ${a.status === "concluida" ? "line-through text-brand-slate" : "text-brand-navy"}">${actBadge(a.kind)} ${esc(a.title)}</p>
            <p class="text-xs text-brand-slate">${a.location ? esc(a.location) + " · " : ""}${a.status === "em_andamento" ? "Em andamento" : ""}${a.notes ? ` ${esc(clip(a.notes, 120))}` : ""}</p>
          </button>
          <div class="text-right text-xs whitespace-nowrap">
            <p class="${a.status === "concluida" ? "text-brand-slate" : dueClass(a.due_date)}">${esc(dueText(a))}</p>
            <p class="text-brand-slate">${esc(personName(a.responsible_id) || "Sem responsável")}</p>
          </div>
        </li>`).join("")
      : `<li class="px-3 py-6 text-sm text-brand-slate text-center">${st.actFilter === "concluidas" ? "Nenhuma atividade concluída." : "Nenhuma atividade em aberto. Use + Adicionar para criar um prazo, audiência, tarefa ou evento."}</li>`;
    return `
      <div class="flex flex-wrap items-center gap-2 mb-3">
        ${seg("abertas", `Em aberto (${open.length})`)}${seg("concluidas", `Concluídas (${done.length})`)}
        <span class="ml-auto flex flex-wrap gap-2">
          <button type="button" data-act-add="prazo" class="btn-primary">Prazo</button>
          <button type="button" data-act-add="audiencia" class="text-sm underline text-brand-navy">Audiência</button>
          <button type="button" data-act-add="tarefa" class="text-sm underline text-brand-navy">Tarefa</button>
          <button type="button" data-act-add="evento" class="text-sm underline text-brand-navy">Evento</button>
        </span>
      </div>
      <div class="card !p-0"><ul>${rows}</ul></div>`;
  }

  function timesheetHtml(d) {
    const me = currentUser?.id;
    const total = d.timesheets.reduce((s, x) => s + x.minutes, 0);
    const byPerson = new Map();
    for (const x of d.timesheets) byPerson.set(x.user_id, (byPerson.get(x.user_id) || 0) + x.minutes);
    const sugg = [...new Set([...TS_SUGGESTIONS, ...d.timesheets.map((x) => x.kind).filter(Boolean)])];
    const respOpts = st.people.map((p) => `<option value="${esc(p.id)}" ${p.id === me ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("");
    const form = `
      <div class="card mb-4">
        <datalist id="dl-ts-kinds">${sugg.map((k) => `<option value="${esc(k)}"></option>`).join("")}</datalist>
        <div class="grid sm:grid-cols-[150px_120px_1fr_1fr] gap-3">
          <label class="text-xs text-brand-slate">Data<input id="ts-date" type="date" value="${esc(todayISO())}" class="${INPUT} mt-1" /></label>
          <label class="text-xs text-brand-slate">Duração<input id="ts-dur" type="text" placeholder="1:30" maxlength="8" class="${INPUT} mt-1" /></label>
          <label class="text-xs text-brand-slate">Tipo<input id="ts-kind" type="text" list="dl-ts-kinds" maxlength="80" class="${INPUT} mt-1" /></label>
          <label class="text-xs text-brand-slate">Responsável<select id="ts-user" class="${INPUT} mt-1">${respOpts}</select></label>
          <label class="text-xs text-brand-slate sm:col-span-4">Descrição do serviço<input id="ts-desc" type="text" maxlength="1000" class="${INPUT} mt-1" /></label>
        </div>
        <p class="text-xs text-brand-slate mt-2">Duração em horas e minutos: 1:30, 1h30, 2h ou 45min.</p>
        <p id="ts-error" class="mt-2 text-sm text-rose-700 hidden"></p>
        <div class="mt-3"><button type="button" data-proc="ts-add" class="btn-primary">Lançar horas</button></div>
      </div>`;
    const rows = d.timesheets.length
      ? d.timesheets.map((x) => `
        <tr class="border-t border-slate-100">
          <td class="px-3 py-2 text-sm whitespace-nowrap">${esc(formatDateBR(x.work_date))}</td>
          <td class="px-3 py-2 text-sm">${esc(personName(x.user_id) || "—")}</td>
          <td class="px-3 py-2 text-sm">${esc(x.kind || "—")}</td>
          <td class="px-3 py-2 text-sm">${esc(x.description)}</td>
          <td class="px-3 py-2 text-sm whitespace-nowrap font-medium">${esc(fmtMin(x.minutes))}</td>
          <td class="px-3 py-2 text-sm text-right">${canTouch(x.created_by) ? `<button type="button" data-ts-del="${x.id}" class="text-xs underline text-brand-slate">Apagar</button>` : ""}</td>
        </tr>`).join("")
      : `<tr><td colspan="6" class="px-3 py-6 text-sm text-brand-slate text-center">Nenhuma hora lançada neste ${d.process.kind === "caso" ? "caso" : "processo"}.</td></tr>`;
    const people = [...byPerson.entries()].map(([id, m]) => `${esc(personName(id) || "—")}: ${esc(fmtMin(m))}`).join(" · ");
    return `
      ${form}
      <div class="card !p-0 overflow-x-auto">
        <table class="w-full min-w-[640px]">
          <thead><tr class="text-left text-xs font-medium text-brand-slate"><th class="px-3 py-2">Data</th><th class="px-3 py-2">Responsável</th><th class="px-3 py-2">Tipo</th><th class="px-3 py-2">Descrição</th><th class="px-3 py-2">Duração</th><th class="px-3 py-2"></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="mt-3 text-sm text-brand-slate">Total: <span class="font-medium text-brand-navy">${esc(fmtMin(total))}</span>${people ? ` · ${people}` : ""}</p>`;
  }

  function historyHtml(d) {
    const form = `
      <div class="card mb-4">
        <div class="grid sm:grid-cols-[160px_160px_1fr] gap-3">
          <label class="text-xs text-brand-slate">Data<input id="proc-h-date" type="date" value="${esc(todayISO())}" class="${INPUT} mt-1" /></label>
          <label class="text-xs text-brand-slate">Tipo<select id="proc-h-kind" class="${INPUT} mt-1"><option value="andamento">Andamento</option><option value="nota">Anotação da equipe</option></select></label>
          <label class="text-xs text-brand-slate">Texto<textarea id="proc-h-body" rows="2" maxlength="10000" class="${INPUT} mt-1"></textarea></label>
        </div>
        <div class="mt-3"><button type="button" data-proc="add-history" class="btn-primary">Adicionar ao histórico</button></div>
      </div>`;
    const kinds = [["", "Todos"], ["andamento", "Andamentos"], ["atividade", "Atividades"], ["publicacao", "Publicações"], ["nota", "Anotações"]];
    const count = (k) => (k ? d.history.filter((h) => h.kind === k).length : d.history.length);
    const seg = (k, l) => `<button type="button" data-hist-kind="${k}" class="px-3 py-1.5 text-sm rounded-full ${st.hKind === k ? "bg-brand-navy text-white" : "text-brand-slate hover:bg-slate-100"}">${l} <span class="opacity-70">${count(k)}</span></button>`;
    const bar = `
      <div class="flex flex-wrap items-center gap-2 mb-3">
        ${kinds.filter(([k]) => !k || count(k)).map(([k, l]) => seg(k, l)).join("")}
        <input id="proc-hq" type="search" value="${esc(st.hQ)}" placeholder="Buscar no histórico" class="${INPUT} sm:max-w-xs sm:ml-auto" />
      </div>`;
    return form + bar + `<div id="proc-h-list">${historyListHtml(d)}</div>`;
  }

  function historyListHtml(d) {
    const q = st.hQ.trim().toLowerCase();
    const all = d.history.filter((h) => (!st.hKind || h.kind === st.hKind) && (!q || `${h.body || ""} ${h.degree || ""}`.toLowerCase().includes(q)));
    const shown = all.slice(0, st.hShown);
    const items = shown.length
      ? shown.map((h) => {
          const mine = h.created_by === currentUser?.id || isAdmin();
          return `<li class="border-t border-slate-100 py-3 first:border-t-0">
            <p class="text-xs text-brand-slate">${esc(formatDateBR(h.occurred_on))} · ${esc(HIST_KINDS[h.kind] || "Andamento")}${h.created_by ? ` · ${esc(personName(h.created_by))}` : ""}${h.degree ? ` · ${esc(h.degree)}` : ""}
              ${mine ? `<button type="button" data-proc-del-h="${h.id}" class="ml-2 underline">Apagar</button>` : ""}</p>
            <p class="text-sm text-brand-navy whitespace-pre-wrap">${esc(h.body)}</p></li>`;
        }).join("")
      : `<li class="text-sm text-brand-slate">${d.history.length ? "Nada encontrado com esse filtro." : "Nenhum lançamento no histórico. O histórico guarda andamentos e anotações; prazos, tarefas e audiências ficam em Atividades."}</li>`;
    const more = all.length > shown.length
      ? `<div class="pt-3 text-center"><button type="button" data-proc="hist-more" class="px-4 py-2 text-sm rounded-full border border-slate-200 text-brand-navy hover:bg-slate-100">Mostrar mais (${all.length - shown.length} restantes)</button></div>`
      : "";
    return `<div class="card"><ul>${items}</ul>${more}</div>`;
  }

  function renderHistList() {
    const el = $("proc-h-list");
    if (el && st.detail) el.innerHTML = historyListHtml(st.detail);
  }

  // --------------------------------------------------------------------------
  // Atividade: formulário (criar / editar)
  // --------------------------------------------------------------------------

  function openActForm(id, kind) {
    if (id == null) {
      st.amodal = { id: null, draft: { kind: kind || "tarefa", title: "", due_date: todayISO(), due_time: "", alert_days: 0, location: "", status: "a_fazer", responsible_id: currentUser?.id || null, participants: [], notes: "" }, error: null };
    } else {
      const a = st.detail.activities.find((x) => x.id === id);
      if (!a) return;
      st.amodal = { id, draft: { ...a, due_time: a.due_time ? String(a.due_time).slice(0, 5) : "", participants: a.participants || [] }, created_by: a.created_by, error: null };
    }
    renderActModal();
  }

  function actModalHtml() {
    const m = st.amodal;
    const d = m.draft;
    const k = ACT_KINDS[d.kind] || ACT_KINDS.tarefa;
    const fld = (label, inner, cls = "") => `<label class="text-xs text-brand-slate block ${cls}">${label}${inner}</label>`;
    const respOpts = `<option value=""></option>` + st.people.map((p) => `<option value="${esc(p.id)}" ${d.responsible_id === p.id ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("");
    const parts = st.people.map((p) => `<label class="flex items-center gap-2 text-sm text-brand-navy"><input type="checkbox" data-af-part="${esc(p.id)}" ${d.participants.includes(p.id) ? "checked" : ""} />${esc(p.full_name || "—")}</label>`).join("");
    const extra = d.kind === "prazo" ? "hidden" : "";
    return `
      <div class="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-4" data-proc="amodal-backdrop">
        <div class="card w-full max-w-xl mt-6" role="dialog" aria-modal="true">
          <h3 class="font-heading text-base font-semibold text-brand-navy mb-4">${m.id == null ? "Adicionar" : "Editar"} <span id="af-heading">${esc(k.label.toLowerCase())}</span></h3>
          <div class="grid sm:grid-cols-2 gap-3">
            ${fld("Tipo", `<select id="af-kind" class="${INPUT} mt-1">${Object.entries(ACT_KINDS).map(([key, v]) => `<option value="${key}" ${d.kind === key ? "selected" : ""}>${v.label}</option>`).join("")}</select>`)}
            ${fld(m.id == null ? "Situação" : "Situação", `<select id="af-status" class="${INPUT} mt-1">${Object.entries(ACT_STATUS).map(([key, l]) => `<option value="${key}" ${d.status === key ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${fld("Título", `<input id="af-title" type="text" maxlength="300" value="${esc(d.title)}" placeholder="Ex.: Decisão — prazo para recurso" class="${INPUT} mt-1" />`, "sm:col-span-2")}
            ${fld("Data", `<input id="af-date" type="date" value="${esc(d.due_date || "")}" class="${INPUT} mt-1" />`)}
            <div data-af-extra class="${extra}">${fld("Hora (opcional)", `<input id="af-time" type="time" value="${esc(d.due_time || "")}" class="${INPUT} mt-1" />`)}</div>
            ${fld("Alerta (dias antes)", `<input id="af-alert" type="number" min="0" max="365" value="${esc(d.alert_days || 0)}" class="${INPUT} mt-1" />`)}
            ${fld("Responsável", `<select id="af-resp" class="${INPUT} mt-1">${respOpts}</select>`)}
            <div data-af-extra class="sm:col-span-2 ${extra}">${fld("Local ou link (opcional)", `<input id="af-loc" type="text" maxlength="300" value="${esc(d.location || "")}" class="${INPUT} mt-1" />`)}</div>
            <details class="sm:col-span-2"><summary class="text-xs text-brand-slate cursor-pointer select-none">Envolver mais pessoas${d.participants.length ? ` (${d.participants.length})` : ""}</summary><div class="grid sm:grid-cols-2 gap-1 mt-2">${parts}</div></details>
            ${fld("Observações", `<textarea id="af-notes" rows="3" maxlength="5000" class="${INPUT} mt-1">${esc(d.notes || "")}</textarea>`, "sm:col-span-2")}
          </div>
          <p id="af-error" class="mt-3 text-sm text-rose-700 ${m.error ? "" : "hidden"}">${esc(m.error || "")}</p>
          <div class="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" data-proc="act-save" class="btn-primary">Salvar</button>
            <button type="button" data-proc="act-cancel" class="text-sm text-brand-slate underline">Cancelar</button>
            ${m.id != null && canTouch(m.created_by) ? `<button type="button" data-proc="act-delete" class="text-sm text-rose-700 underline sm:ml-auto">${m.confirmDelete ? "Confirmar: apagar esta atividade" : "Apagar"}</button>` : ""}
          </div>
        </div>
      </div>`;
  }

  function renderActModal() {
    const host = $("proc-amodal");
    if (!host) return;
    host.innerHTML = st.amodal ? actModalHtml() : "";
    if (st.amodal) $("af-title")?.focus();
  }

  function readActForm() {
    const v = (id) => ($(id)?.value ?? "").trim();
    const nul = (s) => (s === "" ? null : s);
    const kind = v("af-kind") || "tarefa";
    const title = v("af-title");
    if (!title) return { error: "Informe o título." };
    if (!v("af-date")) return { error: "Informe a data." };
    const resp = v("af-resp") || null;
    const participants = [...document.querySelectorAll("[data-af-part]")].filter((c) => c.checked).map((c) => c.dataset.afPart).filter((id) => id !== resp);
    const alert = Math.max(0, Math.min(365, parseInt(v("af-alert"), 10) || 0));
    return {
      row: {
        kind, title, due_date: v("af-date"),
        due_time: kind === "prazo" ? null : nul(v("af-time")),
        location: kind === "prazo" ? null : nul(v("af-loc")),
        alert_days: alert, status: v("af-status") || "a_fazer",
        responsible_id: resp, participants, notes: nul(v("af-notes")),
      },
    };
  }

  // --------------------------------------------------------------------------
  // Formulário (criar / editar)
  // --------------------------------------------------------------------------

  function openForm(id, folder) {
    if (id == null) {
      const f = folder || null;
      const client = f ? (st.list.find((r) => String(r.folder_id) === String(f.id) && r.client_name) || {}).client_name || "" : "";
      st.modal = { id: null, draft: { status: "ativo", kind: "processo", responsible_id: currentUser?.id || null, folder: f ? f.name : "", client_name: client }, parties: [{ name: "", role: "", is_client: false }], error: null };
    } else {
      const p = st.detail.process;
      st.modal = { id, draft: { ...p, folder: folderName(p) }, parties: st.detail.parties.map((x) => ({ name: x.name, role: x.role || "", is_client: !!x.is_client })), error: null };
    }
    renderModal();
  }

  function partyRow(x, i) {
    return `<div class="grid grid-cols-[1fr_150px_auto_auto] gap-2 items-center" data-party="${i}">
      <input data-pf="name" type="text" maxlength="300" value="${esc(x.name)}" placeholder="Nome" class="${INPUT}" />
      <select data-pf="role" class="${INPUT}"><option value=""></option>${(x.role && !PARTY_ROLES.includes(x.role) ? [...PARTY_ROLES, x.role] : PARTY_ROLES).map((r) => `<option ${x.role === r ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>
      <label class="text-xs text-brand-slate flex items-center gap-1"><input data-pf="is_client" type="checkbox" ${x.is_client ? "checked" : ""} />cliente</label>
      <button type="button" data-proc-rm-party="${i}" class="text-xs underline text-brand-slate">Remover</button></div>`;
  }

  function modalHtml() {
    const m = st.modal;
    const d = m.draft;
    const fld = (label, inner, cls = "") => `<label class="text-xs text-brand-slate block ${cls}">${label}${inner}</label>`;
    const t = (id, v, max, ph = "") => `<input id="${id}" type="text" maxlength="${max}" value="${esc(v)}" placeholder="${esc(ph)}" class="${INPUT} mt-1" />`;
    const respOpts = `<option value=""></option>` + st.people.map((p) => `<option value="${esc(p.id)}" ${d.responsible_id === p.id ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("");
    const respField = isAdmin() || m.id == null
      ? fld("Responsável", `<select id="pf-resp" class="${INPUT} mt-1" ${!isAdmin() && m.id == null ? "disabled" : ""}>${respOpts}</select>`)
      : fld("Responsável (só administradores trocam)", `<input type="text" value="${esc(personName(d.responsible_id))}" class="${INPUT} mt-1 bg-slate-50" disabled />`);
    return `
      <div class="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-4" data-proc="modal-backdrop">
        <div class="card w-full max-w-3xl mt-6" role="dialog" aria-modal="true">
          <h3 class="font-heading text-base font-semibold text-brand-navy mb-4">${m.id == null ? "Novo processo ou caso" : "Editar " + (d.kind === "caso" ? "caso" : "processo")}</h3>
          <datalist id="dl-clients">${[...new Set(st.list.map((r) => r.client_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
          <datalist id="dl-folders">${st.folders.map((f) => `<option value="${esc(f.name)}"></option>`).join("")}</datalist>
          <datalist id="dl-actions">${st.actions.map((a) => `<option value="${esc(a.name)}"></option>`).join("")}</datalist>
          <datalist id="dl-subjects">${st.subjects.map((a) => `<option value="${esc(a.name)}"></option>`).join("")}</datalist>
          <div class="grid sm:grid-cols-2 gap-3">
            ${fld("Tipo (processo = disputa entre partes; caso = pasta individual, em geral consultivo)", `<select id="pf-kind" class="${INPUT} mt-1">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${d.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select>`, "sm:col-span-2")}
            ${fld(`Título (padrão: Autor X Réu) <button type="button" data-proc="gen-title" class="ml-2 underline">Gerar a partir das partes</button>`, t("pf-title", d.title, 300), "sm:col-span-2")}
            ${fld("Número do processo (CNJ)", t("pf-cnj", d.cnj_number, 40, "0000000-00.0000.0.00.0000"))}
            ${fld("Situação", `<select id="pf-status" class="${INPUT} mt-1">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${d.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${fld("Cliente (escolha da lista ou digite um novo)", `<input id="pf-client" type="text" list="dl-clients" maxlength="200" value="${esc(d.client_name || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Pasta (reúne processos e casos do mesmo cliente)", `<input id="pf-folder" type="text" list="dl-folders" maxlength="200" value="${esc(d.folder || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Ação (escolha da lista ou digite uma nova)", `<input id="pf-action" type="text" list="dl-actions" maxlength="200" value="${esc(d.action_type || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Assunto (escolha da lista ou digite um novo)", `<input id="pf-subject" type="text" list="dl-subjects" maxlength="200" value="${esc(d.subject || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Foro / juízo", t("pf-court", d.court, 300))}
            ${fld("Instância (ex.: 1º grau)", t("pf-instance", d.instance, 40))}
            ${respField}
            ${fld("Valor da causa (R$)", t("pf-value", d.cause_value != null ? String(d.cause_value).replace(".", ",") : "", 20))}
            ${fld("Distribuído em", `<input id="pf-dist" type="date" value="${esc(d.distributed_on || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Última movimentação", `<input id="pf-lastmov" type="date" value="${esc(d.last_movement_on || "")}" class="${INPUT} mt-1" />`)}
            ${fld("Observações", `<textarea id="pf-notes" rows="3" maxlength="5000" class="${INPUT} mt-1">${esc(d.notes || "")}</textarea>`, "sm:col-span-2")}
          </div>
          <div class="mt-4">
            <p class="text-xs text-brand-slate mb-2">Partes</p>
            <div id="pf-parties" class="space-y-2">${m.parties.map(partyRow).join("")}</div>
            <button type="button" data-proc="add-party" class="mt-2 text-sm underline text-brand-slate">Adicionar parte</button>
          </div>
          <p id="proc-modal-error" class="mt-3 text-sm text-rose-700 ${m.error ? "" : "hidden"}">${esc(m.error || "")}</p>
          <div class="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" data-proc="save" class="btn-primary">Salvar</button>
            <button type="button" data-proc="cancel" class="text-sm text-brand-slate underline">Cancelar</button>
            ${m.id != null && isAdmin() ? `<button type="button" data-proc="delete" class="text-sm text-rose-700 underline sm:ml-auto">${m.confirmDelete ? "Confirmar: apagar este processo e todo o histórico" : "Apagar processo"}</button>` : ""}
          </div>
        </div>
      </div>`;
  }

  function renderModal() {
    const host = $("proc-modal");
    if (!host) return;
    host.innerHTML = st.modal ? modalHtml() : "";
    if (st.modal) $("pf-title")?.focus();
  }

  function readForm() {
    const v = (id) => ($(id)?.value ?? "").trim();
    const nul = (s) => (s === "" ? null : s);
    const valueRaw = v("pf-value");
    let cause = null;
    if (valueRaw) {
      const n = Number(valueRaw.replace(/R\$|\s/g, "").replace(/\./g, "").replace(",", "."));
      if (!Number.isFinite(n) || n < 0) return { error: "Valor da causa inválido." };
      cause = n;
    }
    const known = knownNames();
    const parties = [...document.querySelectorAll("#pf-parties [data-party]")]
      .map((row) => ({
        name: canonName(row.querySelector('[data-pf="name"]').value, known),
        role: row.querySelector('[data-pf="role"]').value || null,
        is_client: row.querySelector('[data-pf="is_client"]').checked,
      }))
      .filter((x) => x.name);
    let title = v("pf-title");
    if (!title) title = buildTitle(parties);
    if (!title) return { error: "Informe o título (ou preencha Autor e Réu nas partes para gerar automaticamente)." };
    title = stdTitle(title, known.concat(parties.map((x) => x.name)));
    const row = {
      title,
      kind: v("pf-kind") || "processo",
      cnj_number: nul(v("pf-cnj")),
      status: v("pf-status") || "ativo",
      client_name: nul(canonName(v("pf-client"), known)),
      court: nul(v("pf-court")),
      instance: nul(v("pf-instance")),
      cause_value: cause,
      distributed_on: nul(v("pf-dist")),
      last_movement_on: nul(v("pf-lastmov")),
      notes: nul(v("pf-notes")),
    };
    const resp = $("pf-resp");
    if (resp && !resp.disabled) row.responsible_id = resp.value || null;
    return { row, parties, folderText: v("pf-folder"), actionText: v("pf-action"), subjectText: v("pf-subject") };
  }

  // Nomes já cadastrados (clientes e partes), para reaproveitar a mesma grafia.
  function knownNames() {
    return [...new Set([...st.list.map((r) => r.client_name), ...st.parties.map((x) => x.name)].filter(Boolean))];
  }

  // Título no padrão "Autor X Réu", com a grafia dos nomes já cadastrados.
  function stdTitle(title, known) {
    const sides = String(title).trim().split(/\s+[xX]\s+/);
    return sides.map((s) => canonName(s, known)).join(" X ");
  }

  function buildTitle(parties) {
    const names = (roles) => parties.filter((x) => roles.includes(x.role)).map((x) => x.name);
    const a = names(POLO_ATIVO);
    const r = names(POLO_PASSIVO);
    if (!a.length || !r.length) return "";
    const side = (list) => (list.length > 2 ? `${list[0]} e outros` : list.join(" e "));
    return `${side(a)} X ${side(r)}`;
  }

  // Acha a pasta pelo nome (ignorando acento e caixa) ou cria uma nova.
  async function resolveFolder(text) {
    if (!text) return { folder_id: null, folder: null };
    const k = nameKey(text);
    let f = st.folders.find((x) => nameKey(x.name) === k);
    if (!f) {
      const { data, error } = await db.from("folders").insert({ name: stdText(text) }).select("id,name").single();
      if (error) throw error;
      f = data;
      st.folders.push(f);
    }
    return { folder_id: f.id, folder: f.name };
  }

  // Acha a ação na lista padrão ou acrescenta uma nova (já padronizada).
  async function resolveAction(text) {
    if (!text) return null;
    const k = nameKey(text);
    let a = st.actions.find((x) => nameKey(x.name) === k);
    if (!a) {
      const { data, error } = await db.from("action_types").insert({ name: stdText(text, true) }).select("id,name").single();
      if (error) throw error;
      a = data;
      st.actions.push(a);
    }
    return a.name;
  }

  // Acha o assunto na lista padrão ou acrescenta um novo (já padronizado).
  async function resolveSubject(text) {
    if (!text) return null;
    const k = nameKey(text);
    let a = st.subjects.find((x) => nameKey(x.name) === k);
    if (!a) {
      const { data, error } = await db.from("subject_types").insert({ name: stdText(text, true) }).select("id,name").single();
      if (error) throw error;
      a = data;
      st.subjects.push(a);
    }
    return a.name;
  }

  async function saveForm() {
    const m = st.modal;
    const r = readForm();
    if (r.error) return setModalError(r.error);
    const btn = document.querySelector('[data-proc="save"]');
    if (btn) btn.disabled = true;
    try {
      let id = m.id;
      Object.assign(r.row, await resolveFolder(r.folderText));
      r.row.action_type = await resolveAction(r.actionText);
      r.row.subject = await resolveSubject(r.subjectText);
      if (id == null) {
        const { data, error } = await db.from("processes").insert(r.row).select("id").single();
        if (error) throw error;
        id = data.id;
      } else {
        const { error } = await db.from("processes").update(r.row).eq("id", id);
        if (error) throw error;
        const del = await db.from("process_parties").delete().eq("process_id", id);
        if (del.error) throw del.error;
      }
      if (r.parties.length) {
        const { error } = await db.from("process_parties").insert(r.parties.map((x) => ({ ...x, process_id: id })));
        if (error) throw error;
      }
      st.modal = null;
      renderModal();
      await loadList();
      await openProcess(id, st.tab);
      flash("Processo salvo.");
    } catch (e) {
      if (btn) btn.disabled = false;
      setModalError(friendly(e));
    }
  }

  function friendly(e) {
    const msg = e?.message || String(e);
    if (/processes_cnj_uidx|duplicate key/i.test(msg)) return "Já existe um processo com esse número.";
    return "Não foi possível salvar: " + msg;
  }

  function setModalError(text) {
    if (st.modal) st.modal.error = text;
    const el = $("proc-modal-error");
    if (el) {
      el.textContent = text || "";
      el.classList.toggle("hidden", !text);
    }
  }

  async function deleteProcess() {
    const m = st.modal;
    if (!m.confirmDelete) {
      m.confirmDelete = true;
      const b = document.querySelector('[data-proc="delete"]');
      if (b) b.textContent = "Confirmar: apagar este processo e todo o histórico";
      return;
    }
    try {
      const { error } = await db.from("processes").delete().eq("id", m.id);
      if (error) throw error;
      st.modal = null;
      renderModal();
      await loadList();
      st.detail = null;
      if (!goBack()) { st.view = "list"; render(); }
      flash("Processo apagado.");
    } catch (e) {
      setModalError("Não foi possível apagar: " + (e.message || e));
    }
  }

  // --------------------------------------------------------------------------
  // Atividades e horas
  // --------------------------------------------------------------------------

  async function refreshDetail() {
    await Promise.all([loadDetail(st.openId), loadOpenActs()]);
    render();
  }

  function setActError(text) {
    if (st.amodal) st.amodal.error = text;
    const el = $("af-error");
    if (el) {
      el.textContent = text || "";
      el.classList.toggle("hidden", !text);
    }
  }

  // Concluir uma atividade deixa um registro no histórico, como no Astrea.
  async function logCompletion(a) {
    const label = (ACT_KINDS[a.kind] || ACT_KINDS.tarefa).done;
    const { error } = await db.from("process_history").insert({
      process_id: st.openId,
      occurred_on: todayISO(),
      kind: "atividade",
      body: `${label} (${personName(currentUser?.id) || "—"}) | ${a.title}`,
    });
    if (error) throw error;
  }

  async function saveActivity() {
    const m = st.amodal;
    const r = readActForm();
    if (r.error) return setActError(r.error);
    const btn = document.querySelector('[data-proc="act-save"]');
    if (btn) btn.disabled = true;
    try {
      const row = r.row;
      const prev = m.id == null ? null : st.detail.activities.find((x) => x.id === m.id);
      const wasDone = prev?.status === "concluida";
      if (row.status === "concluida") {
        row.completed_at = wasDone ? prev.completed_at : new Date().toISOString();
        row.completed_by = wasDone ? prev.completed_by : currentUser?.id || null;
      } else {
        row.completed_at = null;
        row.completed_by = null;
      }
      if (m.id == null) {
        const { error } = await db.from("process_activities").insert({ ...row, process_id: st.openId });
        if (error) throw error;
      } else {
        const { error } = await db.from("process_activities").update(row).eq("id", m.id);
        if (error) throw error;
      }
      if (row.status === "concluida" && !wasDone) await logCompletion(row);
      st.amodal = null;
      renderActModal();
      await refreshDetail();
      flash("Atividade salva.");
    } catch (e) {
      if (btn) btn.disabled = false;
      setActError("Não foi possível salvar: " + (e.message || e));
    }
  }

  async function toggleActivity(id) {
    const a = st.detail.activities.find((x) => x.id === id);
    if (!a) return;
    const done = a.status !== "concluida";
    const patch = done
      ? { status: "concluida", completed_at: new Date().toISOString(), completed_by: currentUser?.id || null }
      : { status: "a_fazer", completed_at: null, completed_by: null };
    try {
      const { error } = await db.from("process_activities").update(patch).eq("id", id);
      if (error) throw error;
      if (done) await logCompletion(a);
      await refreshDetail();
    } catch (e) {
      flash("Não foi possível atualizar a atividade: " + (e.message || e), "error");
      render();
    }
  }

  async function deleteActivity() {
    const m = st.amodal;
    if (!m.confirmDelete) {
      m.confirmDelete = true;
      const b = document.querySelector('[data-proc="act-delete"]');
      if (b) b.textContent = "Confirmar: apagar esta atividade";
      return;
    }
    try {
      const { error } = await db.from("process_activities").delete().eq("id", m.id);
      if (error) throw error;
      st.amodal = null;
      renderActModal();
      await refreshDetail();
      flash("Atividade apagada.");
    } catch (e) {
      setActError("Não foi possível apagar: " + (e.message || e));
    }
  }

  async function addTimesheet() {
    const v = (id) => ($(id)?.value ?? "").trim();
    const err = (t) => {
      const el = $("ts-error");
      if (el) {
        el.textContent = t;
        el.classList.toggle("hidden", !t);
      }
    };
    const minutes = parseDuration(v("ts-dur"));
    if (!minutes || minutes < 1 || minutes > 1440) return err("Informe a duração, por exemplo 1:30, 1h30 ou 45min (no máximo 24h).");
    if (!v("ts-date")) return err("Informe a data.");
    if (!v("ts-desc")) return err("Descreva o serviço feito.");
    err("");
    try {
      const { error } = await db.from("process_timesheets").insert({
        process_id: st.openId,
        work_date: v("ts-date"),
        minutes,
        kind: v("ts-kind") || null,
        description: v("ts-desc"),
        user_id: v("ts-user") || currentUser?.id || null,
      });
      if (error) throw error;
      await refreshDetail();
      flash("Horas lançadas.");
    } catch (e) {
      err("Não foi possível lançar: " + (e.message || e));
    }
  }

  async function deleteTimesheet(id) {
    if (!confirm("Apagar este lançamento de horas?")) return;
    const { error } = await db.from("process_timesheets").delete().eq("id", id);
    if (error) return flash("Não foi possível apagar: " + error.message, "error");
    await refreshDetail();
  }

  // --------------------------------------------------------------------------
  // Histórico
  // --------------------------------------------------------------------------

  async function addHistory() {
    const body = ($("proc-h-body")?.value || "").trim();
    const date = $("proc-h-date")?.value;
    if (!body || !date) return flash("Preencha a data e o texto.", "error");
    const { error } = await db.from("process_history").insert({
      process_id: st.openId,
      occurred_on: date,
      kind: $("proc-h-kind").value,
      body,
    });
    if (error) return flash("Não foi possível salvar: " + error.message, "error");
    await loadDetail(st.openId);
    render();
  }

  async function deleteHistory(id) {
    if (!confirm("Apagar este lançamento do histórico?")) return;
    const { error } = await db.from("process_history").delete().eq("id", id);
    if (error) return flash("Não foi possível apagar: " + error.message, "error");
    await loadDetail(st.openId);
    render();
  }

  // --------------------------------------------------------------------------
  // Navegação e montagem
  // --------------------------------------------------------------------------

  // Pilha de navegação: cada tela guarda de onde veio, para o Voltar levar de volta
  // ao lugar certo (processo → pasta → lista → início).
  function pushBack() {
    st.back.push({ view: st.view, folderId: st.folderId, page: st.page, scroll: window.scrollY });
  }

  function backLabel() {
    const prev = st.back[st.back.length - 1];
    if (prev && prev.view === "folder") {
      const f = st.folders.find((x) => String(x.id) === prev.folderId);
      return "Voltar à pasta" + (f ? " " + f.name : "");
    }
    if (!prev && st.fromHome) return st.fromHome === "timesheet" ? "Voltar ao Timesheet" : "Voltar ao Meu dia";
    return "Voltar à lista";
  }

  function goBack() {
    const prev = st.back.pop();
    if (!prev) {
      if (st.fromHome) {
        const to = st.fromHome;
        st.fromHome = null;
        st.view = "list";
        st.detail = null;
        goToPanel(to);
        return true;
      }
      if (st.view !== "list") { st.view = "list"; st.detail = null; render(); return true; }
      return false; // já na lista: deixa o botão do topo ir para o início
    }
    st.view = prev.view;
    st.folderId = prev.folderId;
    st.page = prev.page;
    st.detail = null;
    render();
    window.scrollTo({ top: prev.scroll || 0 });
    return true;
  }

  function openFolder(id) {
    if (st.view !== "folder" || st.folderId !== id) pushBack();
    st.view = "folder";
    st.folderId = id;
    st.detail = null;
    render();
    window.scrollTo({ top: 0 });
  }

  async function openProcess(id, tab) {
    if (st.view !== "detail") pushBack();
    st.view = "detail";
    st.openId = id;
    st.tab = tab || "resumo";
    st.hKind = ""; st.hQ = ""; st.hShown = 50;
    st.detail = null;
    render();
    try {
      await loadDetail(id);
    } catch (e) {
      goBack();
      return flash("Não foi possível abrir o processo: " + (e.message || e), "error");
    }
    render();
    window.scrollTo({ top: 0 });
  }

  function render() {
    const body = $("proc-body");
    if (!body) return;
    if (st.view === "detail") {
      body.innerHTML = detailHtml();
    } else if (st.view === "folder") {
      body.innerHTML = folderHtml();
    } else {
      // Mantém o foco na busca enquanto digita.
      const hadFocus = document.activeElement?.id === "proc-q";
      const pos = hadFocus ? document.activeElement.selectionStart : 0;
      body.innerHTML = st.loaded ? listHtml() : `<p class="text-sm text-brand-slate">Carregando…</p>`;
      if (hadFocus) {
        const q = $("proc-q");
        q.focus();
        q.setSelectionRange(pos, pos);
      }
    }
  }

  function wire(root) {
    // O "Voltar" do topo da aba: se há para onde voltar dentro de Processos, volta um passo;
    // na lista sem histórico, segue para o início como antes.
    const panel = $("panel-processos");
    if (panel) {
      panel.addEventListener("click", (e) => {
        const b = e.target.closest(".back-link");
        if (!b || !panel.contains(b)) return;
        if (st.modal) { st.modal = null; renderModal(); }
        if (st.amodal) { st.amodal = null; renderActModal(); }
        if (st.view !== "list" || st.back.length) {
          e.preventDefault();
          e.stopPropagation();
          goBack();
        }
      }, true);
    }
    root.addEventListener("input", (e) => {
      if (e.target.id === "proc-q") {
        st.q = e.target.value;
        st.page = 0;
        render();
      }
      if (e.target.id === "proc-hq") {
        st.hQ = e.target.value;
        st.hShown = 50;
        renderHistList();
      }
    });
    root.addEventListener("change", (e) => {
      if (e.target.id === "af-kind") {
        const k = ACT_KINDS[e.target.value] || ACT_KINDS.tarefa;
        const h = $("af-heading");
        if (h) h.textContent = k.label.toLowerCase();
        document.querySelectorAll("[data-af-extra]").forEach((x) => x.classList.toggle("hidden", e.target.value === "prazo"));
      }
      if (e.target.id === "proc-fstatus") { st.fStatus = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-fkind") { st.fKind = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-ffolder") { st.fFolder = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-fresp") { st.fResp = e.target.value; st.page = 0; render(); }
    });
    root.addEventListener("click", (e) => {
      const t = e.target;
      const vw = t.closest("[data-proc-view]");
      if (vw) { st.listView = vw.dataset.procView; st.page = 0; return void render(); }
      const af = t.closest("[data-act-filter]");
      if (af) { st.actFilter = af.dataset.actFilter; return void render(); }
      const hk = t.closest("[data-hist-kind]");
      if (hk) {
        st.hKind = hk.dataset.histKind; st.hShown = 50;
        const hq = st.hQ;
        render();
        const qi = $("proc-hq"); if (qi) qi.value = hq;
        return;
      }
      const tg = t.closest("[data-act-toggle]");
      if (tg) return void toggleActivity(Number(tg.dataset.actToggle));
      const ae = t.closest("[data-act-edit]");
      if (ae) return openActForm(Number(ae.dataset.actEdit));
      const aa = t.closest("[data-act-add]");
      if (aa) { aa.closest("details")?.removeAttribute("open"); return openActForm(null, aa.dataset.actAdd); }
      const tsd = t.closest("[data-ts-del]");
      if (tsd) return void deleteTimesheet(Number(tsd.dataset.tsDel));
      const fol = t.closest("[data-proc-folder]");
      if (fol) return void openFolder(fol.dataset.procFolder);
      const row = t.closest("[data-proc-open]");
      if (row) return void openProcess(Number(row.dataset.procOpen));
      const tab = t.closest("[data-proc-tab]");
      if (tab) { st.tab = tab.dataset.procTab; return void render(); }
      const delH = t.closest("[data-proc-del-h]");
      if (delH) return void deleteHistory(Number(delH.dataset.procDelH));
      const rm = t.closest("[data-proc-rm-party]");
      if (rm) {
        syncParties();
        st.modal.parties.splice(Number(rm.dataset.procRmParty), 1);
        return void renderModal();
      }
      const act = t.closest("[data-proc]");
      if (!act) return;
      switch (act.dataset.proc) {
        case "new": return openForm(null);
        case "edit": return openForm(st.openId);
        case "cancel": st.modal = null; return renderModal();
        case "modal-backdrop": if (t === act) { st.modal = null; renderModal(); } return;
        case "save": return void saveForm();
        case "delete": return void deleteProcess();
        case "add-party": syncParties(); st.modal.parties.push({ name: "", role: "", is_client: false }); return renderModal();
        case "gen-title": {
          syncParties();
          const t = buildTitle(st.modal.parties.filter((x) => x.name.trim()).map((x) => ({ ...x, name: canonName(x.name, knownNames()) })));
          if (!t) return setModalError("Para gerar o título, informe nas partes ao menos um Autor e um Réu.");
          setModalError("");
          st.modal.draft.title = t;
          return renderModal();
        }
        case "add-history": return void addHistory();
        case "hist-more": st.hShown += 100; return renderHistList();
        case "act-save": return void saveActivity();
        case "act-cancel": st.amodal = null; return renderActModal();
        case "amodal-backdrop": if (t === act) { st.amodal = null; renderActModal(); } return;
        case "act-delete": return void deleteActivity();
        case "ts-add": return void addTimesheet();
        case "add-hist-menu": st.tab = "historico"; render(); return void $("proc-h-body")?.focus();
        case "add-ts-menu": st.tab = "timesheet"; render(); return void $("ts-dur")?.focus();
        case "go-back": case "back-list": return void goBack();
        case "new-in-folder": return openForm(null, st.folders.find((x) => String(x.id) === st.folderId));
        case "prev": st.page = Math.max(0, st.page - 1); return render();
        case "next": st.page += 1; return render();
      }
    });
  }

  // Guarda o que já foi digitado nas partes antes de redesenhar o formulário.
  function syncParties() {
    if (!st.modal) return;
    const r = [...document.querySelectorAll("#pf-parties [data-party]")].map((row) => ({
      name: row.querySelector('[data-pf="name"]').value,
      role: row.querySelector('[data-pf="role"]').value,
      is_client: row.querySelector('[data-pf="is_client"]').checked,
    }));
    st.modal.parties = r;
    const d = st.modal.draft;
    const g = (id) => $(id)?.value;
    d.title = g("pf-title"); d.kind = g("pf-kind"); d.cnj_number = g("pf-cnj"); d.status = g("pf-status"); d.client_name = g("pf-client");
    d.folder = g("pf-folder"); d.action_type = g("pf-action"); d.subject = g("pf-subject"); d.court = g("pf-court"); d.instance = g("pf-instance");
    d.distributed_on = g("pf-dist"); d.last_movement_on = g("pf-lastmov"); d.notes = g("pf-notes");
    const resp = $("pf-resp");
    if (resp && !resp.disabled) d.responsible_id = resp.value || null;
    const val = g("pf-value");
    d.cause_value = val ? val : null;
  }

  function ensureWired() {
    const root = $("proc-root");
    if (!root || st.wired) return;
    root.innerHTML = `<div id="proc-flash" class="hidden"></div><div id="proc-body"></div><div id="proc-modal"></div><div id="proc-amodal"></div>`;
    wire(root);
    st.wired = true;
  }

  async function renderProcesses() {
    const root = $("proc-root");
    if (!root) return;
    ensureWired();
    st.fromHome = null;
    const token = ++st.token;
    st.view = "list";
    st.detail = null;
    st.back = [];
    st.folderId = null;
    render();
    try {
      await loadList();
    } catch (e) {
      if (token === st.token) {
        $("proc-body").innerHTML = "";
        flash("Não foi possível carregar os processos: " + (e.message || e), "error");
      }
      return;
    }
    if (token === st.token) render();
  }

  window.renderProcesses = renderProcesses;

  // --------------------------------------------------------------------------
  // Meu dia (tela inicial) e Timesheet geral
  // --------------------------------------------------------------------------

  const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const md = { filter: null, acts: [], procs: new Map(), minutes: 0, loaded: false, token: 0, picker: null };

  function dueLabel(iso) {
    const d = daysUntil(iso);
    if (d < 0) return d === -1 ? "ontem" : `há ${-d} dias`;
    if (d === 0) return "hoje";
    if (d === 1) return "amanhã";
    return WEEKDAYS[new Date(iso + "T00:00:00").getDay()];
  }
  const dueTone = (iso) => { const d = daysUntil(iso); return d < 0 ? "text-rose-700 font-semibold" : d === 0 ? "text-amber-700 font-semibold" : "text-brand-slate"; };
  const shortDate = (iso) => formatDateBR(iso).slice(0, 5);
  const timeOf = (a) => (a.due_time ? String(a.due_time).slice(0, 5) : "");

  function mondayISO(offset) {
    const d = getMondayOfWeek(new Date());
    d.setDate(d.getDate() + (offset || 0));
    return toISODate(d);
  }

  async function procTitles(ids) {
    const out = new Map();
    const uniq = [...new Set(ids)];
    for (let i = 0; i < uniq.length; i += 150) {
      const { data, error } = await db.from("processes").select("id,title,cnj_number").in("id", uniq.slice(i, i + 150));
      if (error) throw error;
      (data || []).forEach((p) => out.set(p.id, p));
    }
    return out;
  }

  async function loadMeuDia() {
    const uid = currentUser?.id;
    const [acts, ts] = await Promise.all([
      fetchAll(() =>
        db.from("process_activities")
          .select("id,process_id,kind,title,due_date,due_time,status,responsible_id,participants")
          .neq("status", "concluida")
          .or(`responsible_id.eq.${uid},participants.cs.{${uid}}`)
          .order("due_date").order("id")
      ),
      db.from("process_timesheets").select("minutes").eq("user_id", uid).gte("work_date", mondayISO(0)).lte("work_date", mondayISO(6)),
    ]);
    if (ts.error) throw ts.error;
    md.acts = acts;
    md.procs = await procTitles(acts.map((a) => a.process_id));
    md.minutes = (ts.data || []).reduce((n, r) => n + (r.minutes || 0), 0);
    md.loaded = true;
  }

  function mdBuckets() {
    const late = md.acts.filter((a) => daysUntil(a.due_date) < 0);
    const today = md.acts.filter((a) => daysUntil(a.due_date) === 0);
    const week = md.acts.filter((a) => { const d = daysUntil(a.due_date); return d >= 1 && d <= 7; });
    const prazos = md.acts.filter((a) => a.kind === "prazo");
    return { late, today, week, prazos };
  }

  function mdRow(a) {
    const p = md.procs.get(a.process_id);
    const sub = p ? `${p.title || "Sem título"}${p.cnj_number ? " · " + p.cnj_number : ""}` : "";
    return `<li class="md-row">
      <button type="button" data-md-done="${a.id}" class="md-ck" aria-label="Marcar como concluída" title="Marcar como concluída"></button>
      <div class="min-w-0 cursor-pointer" data-md-open="${a.id}">
        <p class="text-sm font-medium text-brand-navy">${actBadge(a.kind)} ${esc(a.title)}</p>
        <p class="text-xs text-brand-slate truncate">${esc(sub)}</p>
      </div>
      <div class="text-right text-xs whitespace-nowrap" data-md-open="${a.id}">
        <p class="${dueTone(a.due_date)}">${esc(dueLabel(a.due_date))}</p>
        <p class="text-brand-mist">${esc(shortDate(a.due_date))}${timeOf(a) ? " · " + esc(timeOf(a)) : ""}</p>
      </div>
    </li>`;
  }

  function meuDiaHtml() {
    const b = mdBuckets();
    const first = (currentProfile?.full_name || "").trim().split(/\s+/)[0] || "";
    const h = new Date().getHours();
    const hello = (h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite") + (first ? ", " + first : "");
    let when = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    when = when.charAt(0).toUpperCase() + when.slice(1);
    const bits = [];
    bits.push(b.today.length ? `${b.today.length} ${b.today.length === 1 ? "atividade" : "atividades"} para hoje` : "nada para hoje");
    if (b.late.length) bits.push(`${b.late.length} ${b.late.length === 1 ? "atrasada" : "atrasadas"}`);
    const filter = md.filter || (b.late.length ? "late" : b.today.length ? "today" : "week");
    const chips = [["late", "Atrasadas", b.late], ["today", "Hoje", b.today], ["week", "Próximos 7 dias", b.week], ["prazos", "Só prazos", b.prazos]];
    const list = (chips.find(([k]) => k === filter) || chips[0])[2];
    const chipHtml = chips.map(([k, l, arr]) => `<button type="button" data-md-filter="${k}" class="md-chip ${filter === k ? "is-on" : ""}">${l} ${arr.length}</button>`).join("");
    const quick = [["prazo", "+ Prazo"], ["audiencia", "+ Audiência"], ["tarefa", "+ Tarefa"], ["ts", "+ Lançar horas"]]
      .map(([k, l], i) => `<button type="button" data-md-add="${k}" class="${i === 0 ? "btn-primary" : "px-4 py-2 text-sm rounded-full border border-slate-200 text-brand-navy hover:bg-slate-100 bg-white"}">${l}</button>`).join("");
    const hearings = md.acts.filter((a) => a.kind === "audiencia" && daysUntil(a.due_date) >= 0 && daysUntil(a.due_date) <= 7);
    const hearingHtml = hearings.length
      ? hearings.map((a) => {
          const dt = new Date(a.due_date + "T00:00:00");
          const p = md.procs.get(a.process_id);
          return `<li class="flex gap-3 py-2.5 border-t border-slate-100 first:border-t-0 cursor-pointer" data-md-open="${a.id}">
            <div class="md-date"><small>${WEEKDAYS[dt.getDay()]}</small>${dt.getDate()}</div>
            <div class="min-w-0"><p class="text-sm font-medium text-brand-navy">${esc(a.title)}</p>
            <p class="text-xs text-brand-slate truncate">${esc(p?.title || "")}${timeOf(a) ? " · " + esc(timeOf(a)) : ""}</p></div></li>`;
        }).join("")
      : `<li class="text-sm text-brand-slate">Nenhuma audiência nos próximos 7 dias.</li>`;
    const empty = md.acts.length
      ? "Nada neste filtro."
      : "Você não tem atividades em aberto. Use os botões acima para criar um prazo, uma audiência ou uma tarefa em um processo ou caso.";
    return `
      <div class="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div><h2 class="font-heading text-2xl font-semibold text-brand-navy">${esc(hello)}</h2>
          <p class="text-brand-slate">${esc(when)} · ${esc(bits.join(" e "))}</p></div>
        <div class="flex flex-wrap gap-2">${quick}</div>
      </div>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div class="stat-card ${b.late.length ? "md-late" : ""}"><p class="stat-label">Atrasadas</p><p class="stat-value">${b.late.length}</p><p class="stat-sub">${b.late.length ? "resolver primeiro" : "tudo em dia"}</p></div>
        <div class="stat-card"><p class="stat-label">Hoje</p><p class="stat-value">${b.today.length}</p><p class="stat-sub">${b.today.filter((a) => a.kind === "prazo").length} prazo(s)</p></div>
        <div class="stat-card"><p class="stat-label">Próximos 7 dias</p><p class="stat-value">${b.week.length}</p><p class="stat-sub">${b.week.filter((a) => a.kind === "audiencia").length} audiência(s)</p></div>
        <div class="stat-card"><p class="stat-label">Horas na semana</p><p class="stat-value">${esc(fmtMin(md.minutes))}</p><p class="stat-sub">lançadas no timesheet</p></div>
      </div>
      <div class="grid lg:grid-cols-3 gap-4 items-start">
        <div class="card lg:col-span-2">
          <h3 class="font-heading text-base font-semibold text-brand-navy mb-2">Minhas atividades</h3>
          <div class="flex flex-wrap gap-1 mb-2">${chipHtml}</div>
          <ul>${list.length ? list.map(mdRow).join("") : `<li class="py-6 text-sm text-brand-slate text-center">${empty}</li>`}</ul>
        </div>
        <div class="card">
          <h3 class="font-heading text-base font-semibold text-brand-navy mb-2">Audiências da semana</h3>
          <ul>${hearingHtml}</ul>
        </div>
      </div>`;
  }

  function mdPaint() {
    const root = $("meudia-root");
    if (root) root.innerHTML = md.loaded ? meuDiaHtml() : `<p class="text-sm text-brand-slate">Carregando…</p>`;
  }

  async function renderMeuDia() {
    const root = $("meudia-root");
    if (!root) return;
    if (!md.wired) { wireMeuDia(root); md.wired = true; }
    const token = ++md.token;
    mdPaint();
    try {
      await loadMeuDia();
    } catch (e) {
      if (token === md.token) root.innerHTML = `<p class="text-sm text-rose-700">Não foi possível carregar suas atividades: ${esc(e.message || e)}</p>`;
      return;
    }
    if (token === md.token) mdPaint();
  }

  async function completeFromHome(id) {
    const a = md.acts.find((x) => x.id === id);
    if (!a) return;
    try {
      const { error } = await db.from("process_activities").update({ status: "concluida", completed_at: new Date().toISOString(), completed_by: currentUser?.id || null }).eq("id", id);
      if (error) throw error;
      const label = (ACT_KINDS[a.kind] || ACT_KINDS.tarefa).done;
      const h = await db.from("process_history").insert({ process_id: a.process_id, occurred_on: todayISO(), kind: "atividade", body: `${label} (${currentProfile?.full_name || "—"}) | ${a.title}` });
      if (h.error) throw h.error;
      md.acts = md.acts.filter((x) => x.id !== id);
      mdPaint();
    } catch (e) {
      alert("Não foi possível concluir a atividade: " + (e.message || e));
    }
  }

  // Abre um processo vindo do "Meu dia" ou do Timesheet; o "Voltar" retorna para onde a pessoa estava.
  async function openFromHome(pid, kind, actId, backTo) {
    goToPanel("processos", { skipRender: true });
    ensureWired();
    st.token++;
    st.back = [];
    st.folderId = null;
    st.fromHome = backTo || "home";
    if (!st.loaded) {
      st.view = "list";
      st.detail = null;
      render();
      try { await loadList(); } catch (e) { flash("Não foi possível carregar os processos: " + (e.message || e), "error"); return; }
    }
    st.view = "detail"; // assim o "Voltar" não passa pela lista
    await openProcess(pid, kind === "ts" ? "timesheet" : "atividades");
    if (!st.detail) return;
    if (kind === "ts") $("ts-dur")?.focus();
    else if (actId) openActForm(actId);
    else if (kind) openActForm(null, kind);
  }

  // Escolher em qual processo ou caso criar a atividade (ou lançar horas).
  function pickerListHtml() {
    const q = norm(md.picker.q).trim();
    const words = q.split(/\s+/).filter(Boolean);
    const hay = (r) => norm(`${r.title} ${r.cnj_number || ""} ${r.client_name || ""}`);
    const rows = st.list.filter((r) => r.status !== "arquivado" && words.every((w) => hay(r).includes(w))).slice(0, 8);
    if (!st.list.length) return `<li class="text-sm text-brand-slate py-2">Carregando…</li>`;
    if (!rows.length) return `<li class="text-sm text-brand-slate py-2">Nenhum processo ou caso encontrado.</li>`;
    return rows.map((r) => `<li><button type="button" data-md-pick="${r.id}" class="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100">
      <span class="block text-sm font-medium text-brand-navy">${esc(r.title || "Sem título")}</span>
      <span class="block text-xs text-brand-slate">${esc(r.cnj_number || KINDS[r.kind] || "")}${r.client_name ? " · " + esc(r.client_name) : ""}</span></button></li>`).join("");
  }

  async function openPicker(kind) {
    md.picker = { kind, q: "" };
    const host = $("home-picker");
    if (!host) return;
    const title = kind === "ts" ? "Lançar horas em qual processo ou caso?" : "Em qual processo ou caso?";
    host.innerHTML = `
      <div class="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4" data-md-pick-backdrop="1">
        <div class="card w-full max-w-lg mt-16" role="dialog" aria-modal="true">
          <h3 class="font-heading text-base font-semibold text-brand-navy mb-3">${esc(title)}</h3>
          <input id="md-pick-q" type="search" placeholder="Buscar por nome, número ou cliente" class="${INPUT}" autocomplete="off" />
          <ul id="md-pick-list" class="mt-2 max-h-72 overflow-y-auto">${st.loaded ? pickerListHtml() : `<li class="text-sm text-brand-slate py-2">Carregando…</li>`}</ul>
          <div class="mt-3"><button type="button" data-md-pick-close="1" class="text-sm text-brand-slate underline">Cancelar</button></div>
        </div>
      </div>`;
    $("md-pick-q")?.focus();
    if (!st.loaded) {
      try { await loadList(); } catch (e) { $("md-pick-list").innerHTML = `<li class="text-sm text-rose-700 py-2">Não foi possível carregar: ${esc(e.message || e)}</li>`; return; }
      if (md.picker && $("md-pick-list")) $("md-pick-list").innerHTML = pickerListHtml();
    }
  }

  function closePicker() {
    md.picker = null;
    const host = $("home-picker");
    if (host) host.innerHTML = "";
  }

  function wirePicker() {
    const host = $("home-picker");
    if (!host || host.dataset.wired) return;
    host.dataset.wired = "1";
    host.addEventListener("input", (e) => {
      if (e.target.id === "md-pick-q" && md.picker) {
        md.picker.q = e.target.value;
        const l = $("md-pick-list");
        if (l) l.innerHTML = pickerListHtml();
      }
    });
    host.addEventListener("click", (e) => {
      const t = e.target;
      const pick = t.closest("[data-md-pick]");
      if (pick && md.picker) {
        const kind = md.picker.kind;
        const from = md.picker.from;
        closePicker();
        return void openFromHome(Number(pick.dataset.mdPick), kind, null, from);
      }
      if (t.closest("[data-md-pick-close]") || t.dataset.mdPickBackdrop) closePicker();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && md.picker) closePicker(); });
  }

  function wireMeuDia(root) {
    wirePicker();
    root.addEventListener("click", (e) => {
      const t = e.target;
      const f = t.closest("[data-md-filter]");
      if (f) { md.filter = f.dataset.mdFilter; return mdPaint(); }
      const done = t.closest("[data-md-done]");
      if (done) return void completeFromHome(Number(done.dataset.mdDone));
      const add = t.closest("[data-md-add]");
      if (add) return void openPicker(add.dataset.mdAdd);
      const op = t.closest("[data-md-open]");
      if (op) {
        const a = md.acts.find((x) => x.id === Number(op.dataset.mdOpen));
        if (a) openFromHome(a.process_id, null, a.id);
      }
    });
  }

  // --- Timesheet geral: horas lançadas por mês, com acesso rápido ao processo ---
  const tsv = { y: new Date().getFullYear(), m: new Date().getMonth(), who: "me", rows: [], procs: new Map(), people: [], wired: false, loaded: false };
  const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  async function loadTimesheetMonth() {
    const from = toISODate(new Date(tsv.y, tsv.m, 1));
    const to = toISODate(new Date(tsv.y, tsv.m + 1, 0));
    const [rows, people] = await Promise.all([
      fetchAll(() => {
        let q = db.from("process_timesheets").select("id,process_id,work_date,minutes,kind,description,user_id").gte("work_date", from).lte("work_date", to).order("work_date", { ascending: false }).order("id", { ascending: false });
        if (tsv.who === "me") q = q.eq("user_id", currentUser?.id);
        else if (tsv.who !== "all") q = q.eq("user_id", tsv.who);
        return q;
      }),
      tsv.people.length ? Promise.resolve(tsv.people) : sb.from("profiles").select("id,full_name").order("full_name").then(({ data }) => data || []),
    ]);
    tsv.rows = rows;
    tsv.people = people;
    tsv.procs = await procTitles(rows.map((r) => r.process_id));
    tsv.loaded = true;
  }

  function timesheetPageHtml() {
    const nameOf = (id) => tsv.people.find((p) => p.id === id)?.full_name || "—";
    const total = tsv.rows.reduce((n, r) => n + r.minutes, 0);
    const days = new Set(tsv.rows.map((r) => r.work_date)).size;
    const whoSel = isAdmin()
      ? `<select id="tsv-who" class="${INPUT} sm:max-w-[14rem]"><option value="me" ${tsv.who === "me" ? "selected" : ""}>Meus lançamentos</option><option value="all" ${tsv.who === "all" ? "selected" : ""}>Toda a equipe</option>${tsv.people.map((p) => `<option value="${esc(p.id)}" ${tsv.who === p.id ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("")}</select>`
      : "";
    const showUser = tsv.who !== "me";
    const body = tsv.rows.length
      ? tsv.rows.map((r) => {
          const p = tsv.procs.get(r.process_id);
          return `<tr class="border-t border-slate-100 cursor-pointer hover:bg-slate-50" data-tsv-open="${r.process_id}">
            <td class="py-2 pr-3 whitespace-nowrap text-brand-slate">${esc(formatDateBR(r.work_date))}</td>
            <td class="py-2 pr-3"><span class="font-medium text-brand-navy">${esc(p?.title || "—")}</span>${r.kind ? `<span class="block text-xs text-brand-slate">${esc(r.kind)}</span>` : ""}</td>
            <td class="py-2 pr-3 text-brand-slate">${esc(clip(r.description, 140))}</td>
            ${showUser ? `<td class="py-2 pr-3 whitespace-nowrap text-brand-slate">${esc(nameOf(r.user_id))}</td>` : ""}
            <td class="py-2 text-right whitespace-nowrap font-medium text-brand-navy">${esc(fmtMin(r.minutes))}</td></tr>`;
        }).join("")
      : `<tr><td colspan="5" class="py-6 text-center text-brand-slate">Nenhum lançamento neste mês.</td></tr>`;
    return `
      <div class="flex flex-wrap items-center gap-2 mb-4">
        <button type="button" data-tsv-month="-1" class="px-3 py-1.5 text-sm rounded-full border border-slate-200 bg-white hover:bg-slate-100" aria-label="Mês anterior">‹</button>
        <span class="font-heading font-semibold text-brand-navy min-w-[9rem] text-center">${MONTH_NAMES[tsv.m]} ${tsv.y}</span>
        <button type="button" data-tsv-month="1" class="px-3 py-1.5 text-sm rounded-full border border-slate-200 bg-white hover:bg-slate-100" aria-label="Próximo mês">›</button>
        ${whoSel}
        <button type="button" data-tsv-add="1" class="btn-primary sm:ml-auto">+ Lançar horas</button>
      </div>
      <div class="grid grid-cols-2 gap-3 mb-4 max-w-md">
        <div class="stat-card"><p class="stat-label">Total do mês</p><p class="stat-value">${esc(fmtMin(total))}</p><p class="stat-sub">${tsv.rows.length} lançamento(s)</p></div>
        <div class="stat-card"><p class="stat-label">Dias com horas</p><p class="stat-value">${days}</p><p class="stat-sub">${days ? esc(fmtMin(Math.round(total / days))) + " por dia" : "—"}</p></div>
      </div>
      <div class="card overflow-x-auto">
        <table class="w-full text-sm text-left"><thead><tr class="text-xs uppercase text-brand-mist"><th class="pb-2 pr-3">Data</th><th class="pb-2 pr-3">Processo ou caso</th><th class="pb-2 pr-3">Serviço</th>${showUser ? `<th class="pb-2 pr-3">Quem</th>` : ""}<th class="pb-2 text-right">Tempo</th></tr></thead>
        <tbody>${body}</tbody></table>
      </div>`;
  }

  async function renderTimesheet() {
    const root = $("ts-root");
    if (!root) return;
    if (!tsv.wired) {
      wirePicker();
      root.addEventListener("click", (e) => {
        const t = e.target;
        const mo = t.closest("[data-tsv-month]");
        if (mo) {
          const d = new Date(tsv.y, tsv.m + Number(mo.dataset.tsvMonth), 1);
          tsv.y = d.getFullYear(); tsv.m = d.getMonth();
          return void refreshTimesheet();
        }
        if (t.closest("[data-tsv-add]")) { openPicker("ts"); if (md.picker) md.picker.from = "timesheet"; return; }
        const op = t.closest("[data-tsv-open]");
        if (op) openFromHome(Number(op.dataset.tsvOpen), "ts", null, "timesheet");
      });
      root.addEventListener("change", (e) => {
        if (e.target.id === "tsv-who") { tsv.who = e.target.value; refreshTimesheet(); }
      });
      tsv.wired = true;
    }
    root.innerHTML = `<p class="text-sm text-brand-slate">Carregando…</p>`;
    await refreshTimesheet();
  }

  async function refreshTimesheet() {
    const root = $("ts-root");
    try {
      await loadTimesheetMonth();
      root.innerHTML = timesheetPageHtml();
    } catch (e) {
      root.innerHTML = `<p class="text-sm text-rose-700">Não foi possível carregar o timesheet: ${esc(e.message || e)}</p>`;
    }
  }

  window.renderMeuDia = renderMeuDia;
  window.renderTimesheet = renderTimesheet;
})();
