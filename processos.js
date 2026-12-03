// ============================================================================
// Hub Feijó Souza — aba Processos e casos. Toda a equipe vê e edita.
// ============================================================================
// Carregado depois do app.js. Usa as globais dele (sb, currentProfile,
// currentUser, escapeHtml, formatDateBR, toISODate, goToPanel) e expõe só
// window.renderProcesses. As travas de verdade são as políticas de RLS e o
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

  async function loadList() {
    const [list, parties, people, folders, actions, subjects] = await Promise.all([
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
    ]);
    st.list = list;
    st.parties = parties;
    st.people = people;
    st.folders = folders.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.actions = actions.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.subjects = subjects.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    st.loaded = true;
  }

  async function loadDetail(id) {
    const [p, parties, history] = await Promise.all([
      db.from("processes").select("*").eq("id", id).single(),
      db.from("process_parties").select("*").eq("process_id", id).order("id"),
      db.from("process_history").select("*").eq("process_id", id).order("occurred_on", { ascending: false }).order("id", { ascending: false }),
    ]);
    if (p.error) throw p.error;
    if (parties.error) throw parties.error;
    if (history.error) throw history.error;
    st.detail = { process: p.data, parties: parties.data || [], history: history.data || [] };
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

  function listHtml() {
    const rows = filtered();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (st.page >= pages) st.page = pages - 1;
    const slice = rows.slice(st.page * PAGE_SIZE, (st.page + 1) * PAGE_SIZE);
    const respOpts =
      `<option value="">Todos os responsáveis</option><option value="__mine" ${st.fResp === "__mine" ? "selected" : ""}>Meus processos</option>` +
      st.people.map((p) => `<option value="${esc(p.id)}" ${st.fResp === p.id ? "selected" : ""}>${esc(p.full_name || "—")}</option>`).join("") +
      `<option value="__none" ${st.fResp === "__none" ? "selected" : ""}>Sem responsável</option>`;
    const statusOpts = [["ativo", "Ativos"], ["todos", "Todos"], ["suspenso", "Suspensos"], ["arquivado", "Arquivados"], ["encerrado", "Encerrados"]]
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
            <td class="px-3 py-2 align-top text-sm whitespace-nowrap" title="${esc(personName(r.responsible_id))}">${esc(initials(personName(r.responsible_id)) || "—")}</td>
            <td class="px-3 py-2 align-top text-sm whitespace-nowrap">${r.last_movement_on ? esc(formatDateBR(r.last_movement_on)) : "—"}</td>
          </tr>`).join("")
      : `<tr><td colspan="5" class="px-3 py-6 text-sm text-brand-slate text-center">${st.list.length ? "Nenhum processo com esses filtros." : "Ainda não há processos cadastrados."}</td></tr>`;
    return `
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <input id="proc-q" type="search" value="${esc(st.q)}" placeholder="Buscar por nome, número, cliente ou parte" class="${INPUT} sm:max-w-sm" />
        <select id="proc-fkind" class="${INPUT} sm:w-auto">${kindOpts}</select>
        <select id="proc-ffolder" class="${INPUT} sm:w-auto sm:max-w-[14rem]">${folderOpts}</select>
        <select id="proc-fstatus" class="${INPUT} sm:w-auto">${statusOpts}</select>
        <select id="proc-fresp" class="${INPUT} sm:w-auto">${respOpts}</select>
        <button type="button" data-proc="new" class="btn-primary sm:ml-auto">Novo processo ou caso</button>
      </div>
      <div class="card !p-0 overflow-x-auto">
        <table class="w-full min-w-[720px]">
          <thead><tr class="text-left text-xs font-medium text-brand-slate">
            <th class="px-3 py-2">Processo</th><th class="px-3 py-2">Cliente e pasta</th><th class="px-3 py-2">Ação, assunto e foro</th><th class="px-3 py-2">Resp.</th><th class="px-3 py-2">Últ. mov.</th>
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
        <td class="px-3 py-2 align-top text-sm whitespace-nowrap" title="${esc(personName(r.responsible_id))}">${esc(initials(personName(r.responsible_id)) || "—")}</td>
        <td class="px-3 py-2 align-top text-sm whitespace-nowrap">${r.last_movement_on ? esc(formatDateBR(r.last_movement_on)) : "—"}</td>
      </tr>`).join("");
    return `
      <div class="flex flex-wrap items-start gap-3 mb-4">
        <div class="min-w-0">
          <p class="text-xs text-brand-slate">Pasta</p>
          <h2 class="font-heading text-lg font-semibold text-brand-navy">${esc(f.name)}</h2>
          <p class="text-sm text-brand-slate">${esc(clients.join(", ") || "Sem cliente")} · ${nProc} ${nProc === 1 ? "processo" : "processos"}${nCaso ? ` e ${nCaso} ${nCaso === 1 ? "caso" : "casos"}` : ""}</p>
        </div>
        <div class="flex gap-2 sm:ml-auto">
          <button type="button" data-proc="new-in-folder" class="btn-primary">Novo nesta pasta</button>
          <button type="button" data-proc="go-back" class="text-sm text-brand-slate underline">${esc(backLabel())}</button>
        </div>
      </div>
      <div class="card !p-0 overflow-x-auto">
        <table class="w-full min-w-[640px]">
          <thead><tr class="text-left text-xs font-medium text-brand-slate">
            <th class="px-3 py-2">Processo ou caso</th><th class="px-3 py-2">Ação, assunto e foro</th><th class="px-3 py-2">Resp.</th><th class="px-3 py-2">Últ. mov.</th>
          </tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // Pasta do processo
  // --------------------------------------------------------------------------

  function dl(label, value) {
    return `<div><dt class="text-xs text-brand-slate">${esc(label)}</dt><dd class="text-sm text-brand-navy">${value || "—"}</dd></div>`;
  }

  function detailHtml() {
    const d = st.detail;
    if (!d) return `<p class="text-sm text-brand-slate">Carregando…</p>`;
    const p = d.process;
    const tabBtn = (k, l) => `<button type="button" data-proc-tab="${k}" class="px-3 py-1.5 text-sm rounded-full ${st.tab === k ? "bg-brand-navy text-white" : "text-brand-slate hover:bg-slate-100"}">${l}</button>`;
    const header = `
      <div class="flex flex-wrap items-start gap-3 mb-4">
        <div class="min-w-0">
          <h2 class="font-heading text-lg font-semibold text-brand-navy">${esc(p.title)}</h2>
          <p class="text-sm text-brand-slate">${esc(KINDS[p.kind] || "Processo")}${p.kind === "caso" ? (p.cnj_number ? ` · ${esc(p.cnj_number)}` : "") : ` · ${esc(p.cnj_number || "Sem número")}`} · ${esc(STATUS[p.status] || p.status)}${p.instance ? ` · ${esc(p.instance)}` : ""}</p>
        </div>
        <div class="flex gap-2 sm:ml-auto">
          <button type="button" data-proc="edit" class="btn-primary">Editar</button>
          <button type="button" data-proc="go-back" class="text-sm text-brand-slate underline">${esc(backLabel())}</button>
        </div>
      </div>
      <div class="flex gap-2 mb-4">${tabBtn("resumo", "Resumo")}${tabBtn("historico", `Histórico (${d.history.length})`)}</div>`;
    let body;
    if (st.tab === "historico") {
      body = historyHtml(d);
    } else {
      const parties = d.parties.length
        ? `<ul class="text-sm space-y-1">${d.parties.map((x) => `<li><span class="text-brand-navy">${esc(x.name)}</span> <span class="text-xs text-brand-slate">${esc(x.role || "")}${x.is_client ? " · cliente" : ""}</span></li>`).join("")}</ul>`
        : `<p class="text-sm text-brand-slate">Nenhuma parte cadastrada.</p>`;
      body = `
        <div class="grid lg:grid-cols-2 gap-4">
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-3">${p.kind === "caso" ? "Dados do caso" : "Dados do processo"}</h3>
            <dl class="grid sm:grid-cols-2 gap-3">
              ${dl("Cliente", esc(p.client_name))}
              ${dl("Pasta", p.folder_id ? `<button type="button" data-proc-folder="${esc(p.folder_id)}" class="underline">${esc(folderName(p))}</button>` : esc(folderName(p)))}
              ${dl("Ação", esc(p.action_type))}
              ${dl("Assunto", esc(p.subject))}
              ${dl("Foro / juízo", esc(p.court))}
              ${dl("Responsável", esc(personName(p.responsible_id)))}
              ${dl("Valor da causa", p.cause_value != null ? esc(money(p.cause_value)) : "")}
              ${dl("Distribuído em", p.distributed_on ? esc(formatDateBR(p.distributed_on)) : "")}
              ${dl("Última movimentação", p.last_movement_on ? esc(formatDateBR(p.last_movement_on)) : "")}
            </dl>
            ${p.notes ? `<div class="mt-4"><p class="text-xs text-brand-slate">Observações</p><p class="text-sm text-brand-navy whitespace-pre-wrap">${esc(p.notes)}</p></div>` : ""}
          </div>
          <div class="card">
            <h3 class="font-heading text-base font-semibold text-brand-navy mb-3">Partes</h3>
            ${parties}
          </div>
        </div>`;
    }
    return header + body;
  }

  function historyHtml(d) {
    const form = `
      <div class="card mb-4">
        <div class="grid sm:grid-cols-[160px_160px_1fr] gap-3">
          <label class="text-xs text-brand-slate">Data<input id="proc-h-date" type="date" value="${esc(toISODate(new Date()))}" class="${INPUT} mt-1" /></label>
          <label class="text-xs text-brand-slate">Tipo<select id="proc-h-kind" class="${INPUT} mt-1"><option value="andamento">Andamento</option><option value="nota">Anotação da equipe</option></select></label>
          <label class="text-xs text-brand-slate">Texto<textarea id="proc-h-body" rows="2" maxlength="10000" class="${INPUT} mt-1"></textarea></label>
        </div>
        <div class="mt-3"><button type="button" data-proc="add-history" class="btn-primary">Adicionar ao histórico</button></div>
      </div>`;
    const items = d.history.length
      ? d.history.map((h) => {
          const mine = h.created_by === currentUser?.id || isAdmin();
          return `<li class="border-t border-slate-100 py-3 first:border-t-0">
            <p class="text-xs text-brand-slate">${esc(formatDateBR(h.occurred_on))} · ${h.kind === "nota" ? "Anotação" : "Andamento"}${h.created_by ? ` · ${esc(personName(h.created_by))}` : ""}
              ${mine ? `<button type="button" data-proc-del-h="${h.id}" class="ml-2 underline">Apagar</button>` : ""}</p>
            <p class="text-sm text-brand-navy whitespace-pre-wrap">${esc(h.body)}</p></li>`;
        }).join("")
      : `<li class="text-sm text-brand-slate">Nenhum lançamento no histórico.</li>`;
    return form + `<div class="card"><ul>${items}</ul></div>`;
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
    return "Voltar à lista";
  }

  function goBack() {
    const prev = st.back.pop();
    if (!prev) {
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
    });
    root.addEventListener("change", (e) => {
      if (e.target.id === "proc-fstatus") { st.fStatus = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-fkind") { st.fKind = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-ffolder") { st.fFolder = e.target.value; st.page = 0; render(); }
      if (e.target.id === "proc-fresp") { st.fResp = e.target.value; st.page = 0; render(); }
    });
    root.addEventListener("click", (e) => {
      const t = e.target;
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

  async function renderProcesses() {
    const root = $("proc-root");
    if (!root) return;
    if (!st.wired) {
      root.innerHTML = `<div id="proc-flash" class="hidden"></div><div id="proc-body"></div><div id="proc-modal"></div>`;
      wire(root);
      st.wired = true;
    }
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
})();
