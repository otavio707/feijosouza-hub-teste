// ============================================================================
// Hub Feijó Souza — aba Publicações (Diário de Justiça Eletrônico Nacional, DJEN).
// ============================================================================
// Carregado depois do processos.js. Usa as globais do app.js (sb, currentUser, currentProfile,
// escapeHtml, goToPanel, hubPush). Etapa 2: LEITURA — abas, filtros, texto completo, contador no menu
// e a aba "Publicações" dentro do processo. Tratar/descartar entram na Etapa 3.
// A trava de verdade é o RLS: toda a equipe lê as publicações; só o servidor grava (função publications-sync).

(function () {
  "use strict";

  const esc = (s) => escapeHtml(String(s ?? ""));
  const $ = (id) => document.getElementById(id);
  const PAGE = 50;
  const INPUT = "border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white w-full";
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const STATUS = { nao_tratada: "Não tratadas", tratada: "Tratadas", descartada: "Descartadas" };
  const STATUS_ONE = { nao_tratada: "Não tratada", tratada: "Tratada", descartada: "Descartada" };

  const st = {
    tab: "nao_tratada",
    f: { lawyer: "", court: "", type: "", from: "", to: "", link: "", q: "" },
    rows: [],
    total: 0,
    counts: { nao_tratada: 0, tratada: 0, descartada: 0 },
    open: new Set(),
    bodies: new Map(),
    lawyers: [],
    courts: [],
    types: [],
    lastOk: null,
    loading: false,
    error: "",
    seq: 0,
  };

  // ---- estilo próprio (o tailwind do site é pré-compilado, então não dá para contar com classes novas) ----
  function injectStyle() {
    if ($("pub-style")) return;
    const s = document.createElement("style");
    s.id = "pub-style";
    s.textContent = `
      .pub-bar { display:flex; flex-wrap:wrap; gap:.5rem; align-items:center; margin-bottom:.75rem; }
      .pub-filters { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:.5rem; margin-bottom:.75rem; }
      .pub-filters label { display:block; font-size:.7rem; color:#9498A5; margin-bottom:.15rem; }
      .pub-row { border:1px solid #E7EBF0; border-radius:.75rem; background:#fff; padding:.75rem .9rem; margin-bottom:.5rem; }
      .pub-row.is-open { border-color:#CBD3DC; }
      .pub-head { display:flex; flex-wrap:wrap; gap:.4rem .6rem; align-items:center; font-size:.78rem; color:#51606F; }
      .pub-court { font-weight:600; color:#222E40; }
      .pub-cnj { color:#222E40; text-decoration:underline; text-decoration-style:dotted; cursor:copy; background:none; border:0; padding:0; font:inherit; }
      .pub-title { margin:.3rem 0 .1rem; font-size:.9rem; font-weight:600; color:#222E40; }
      .pub-sub { font-size:.78rem; color:#51606F; }
      .pub-snip { margin-top:.35rem; font-size:.82rem; color:#51606F; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
      .pub-full { margin-top:.5rem; font-size:.83rem; color:#222E40; white-space:pre-wrap; word-break:break-word; background:#F8FAFC; border:1px solid #E7EBF0; border-radius:.5rem; padding:.6rem .75rem; max-height:28rem; overflow:auto; }
      .pub-chip { display:inline-block; font-size:.7rem; border-radius:999px; padding:.05rem .5rem; background:#F2F5F8; color:#51606F; }
      .pub-chip.is-warn { background:#FEF3C7; color:#92400E; }
      .pub-chip.is-ok { background:#DCFCE7; color:#166534; }
      .pub-chip.is-mute { background:#F1F5F9; color:#64748B; }
      .pub-actions { margin-top:.5rem; display:flex; flex-wrap:wrap; gap:.75rem; font-size:.78rem; }
      .pub-actions a, .pub-actions button { color:#222E40; text-decoration:underline; background:none; border:0; padding:0; font:inherit; cursor:pointer; }
      .pub-tab { padding:.375rem .75rem; font-size:.875rem; border-radius:999px; white-space:nowrap; color:#51606F; background:none; border:0; cursor:pointer; }
      .pub-tab:hover { background:#F1F5F9; }
      .pub-tab.is-on { background:#222E40; color:#fff; }
      .pub-tab small { margin-left:.3rem; font-size:.68rem; border-radius:999px; padding:0 .4rem; background:rgba(148,152,165,.25); }
      .pub-tab.is-on small { background:rgba(255,255,255,.2); }
      .pub-hub-item { display:none; }
      @media (max-width:767px) { .pub-hub-item { display:block; } }
      #pub-badge { margin-left:.35rem; }
    `;
    document.head.appendChild(s);
  }

  // ---- formatadores -----------------------------------------------------------
  const digits = (s) => String(s || "").replace(/\D/g, "");
  function fmtCnj(n) {
    const d = digits(n);
    if (d.length !== 20) return String(n || "");
    return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
  }
  const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
  function fmtDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const snippet = (s) => {
    const t = oneLine(s);
    return t.length > 320 ? t.slice(0, 320) + "…" : t;
  };
  function flash(text) {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = "position:fixed;left:50%;bottom:1.5rem;transform:translateX(-50%);background:#222E40;color:#fff;padding:.5rem 1rem;border-radius:.6rem;font-size:.85rem;z-index:9999";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  // ---- consulta ---------------------------------------------------------------
  const COLS =
    "id,djen_id,process_number,court,organ,available_on,comm_type,doc_type,class_name,body,link,process_id,status,note,discard_reason," +
    "processes(id,title,client_name,cnj_number),lawyers:publication_lawyers!inner(lawyer_id),all_lawyers:publication_lawyers(lawyer_id)";
  const COLS_NOLAW =
    "id,djen_id,process_number,court,organ,available_on,comm_type,doc_type,class_name,body,link,process_id,status,note,discard_reason," +
    "processes(id,title,client_name,cnj_number),all_lawyers:publication_lawyers(lawyer_id)";

  function applyFilters(q, status) {
    const f = st.f;
    if (status) q = q.eq("status", status);
    if (f.lawyer) q = q.eq("lawyers.lawyer_id", Number(f.lawyer));
    if (f.court) q = q.eq("court", f.court);
    if (f.type) q = q.eq("comm_type", f.type);
    if (f.from) q = q.gte("available_on", f.from);
    if (f.to) q = q.lte("available_on", f.to);
    if (f.link === "com") q = q.not("process_id", "is", null);
    if (f.link === "sem") q = q.is("process_id", null);
    const term = oneLine(f.q).replace(/[,()%*\\]/g, " ").trim();
    if (term) {
      const dg = digits(term);
      if (/^[\d.\-\/\s]+$/.test(term) && dg.length >= 6) q = q.ilike("process_number", `%${dg}%`);
      else q = q.or(`organ.ilike.%${term}%,class_name.ilike.%${term}%,comm_type.ilike.%${term}%,body.ilike.%${term}%`);
    }
    return q;
  }

  async function loadFilterOptions() {
    const [lw, ct, ok] = await Promise.all([
      sb.from("pub_lawyers").select("id,name,oab_number,oab_uf,active").order("name"),
      sb.from("publications").select("court,comm_type").limit(2000),
      sb.from("pub_runs").select("finished_at").eq("ok", true).order("finished_at", { ascending: false }).limit(1),
    ]);
    st.lawyers = lw.data || [];
    const courts = new Set(), types = new Set();
    (ct.data || []).forEach((r) => { if (r.court) courts.add(r.court); if (r.comm_type) types.add(r.comm_type); });
    st.courts = [...courts].sort();
    st.types = [...types].sort();
    st.lastOk = ok.data && ok.data[0] ? ok.data[0].finished_at : null;
  }

  async function fetchCounts() {
    const one = async (status) => {
      let q = sb.from("publications").select(st.f.lawyer ? "id,lawyers:publication_lawyers!inner(lawyer_id)" : "id", { count: "exact", head: true });
      q = applyFilters(q, status);
      const r = await q;
      return r.error ? 0 : r.count || 0;
    };
    const [a, b, c] = await Promise.all([one("nao_tratada"), one("tratada"), one("descartada")]);
    st.counts = { nao_tratada: a, tratada: b, descartada: c };
  }

  async function fetchRows(append) {
    const from = append ? st.rows.length : 0;
    let q = sb.from("publications").select(st.f.lawyer ? COLS : COLS_NOLAW, { count: "exact" });
    q = applyFilters(q, st.tab).order("available_on", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE - 1);
    const r = await q;
    if (r.error) throw r.error;
    st.rows = append ? st.rows.concat(r.data || []) : r.data || [];
    st.total = r.count || 0;
  }

  async function load(append) {
    const my = ++st.seq;
    st.loading = true;
    st.error = "";
    paint();
    try {
      await Promise.all([fetchRows(append), append ? Promise.resolve() : fetchCounts()]);
    } catch (e) {
      console.error("Publicações:", e);
      st.error = "Não consegui carregar as publicações. Tente de novo em instantes.";
    }
    if (my !== st.seq) return;
    st.loading = false;
    paint();
    refreshBadge();
  }

  // ---- contador no menu -------------------------------------------------------
  async function refreshBadge() {
    try {
      if (typeof currentUser === "undefined" || !currentUser) return;
      const r = await sb.from("publications").select("id", { count: "exact", head: true }).eq("status", "nao_tratada");
      if (r.error) return;
      const n = r.count || 0;
      document.querySelectorAll("#pub-badge, #pub-badge-hub").forEach((el) => {
        el.textContent = n > 999 ? "999+" : String(n);
        el.classList.toggle("hidden", n === 0);
      });
    } catch (e) { /* contador é só um aviso */ }
  }
  window.pubRefreshBadge = refreshBadge;
  (function bootBadge() {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (typeof currentUser !== "undefined" && currentUser) { clearInterval(t); refreshBadge(); }
      else if (tries > 90) clearInterval(t);
    }, 1000);
    setInterval(refreshBadge, 5 * 60 * 1000);
  })();

  // ---- tela -------------------------------------------------------------------
  function lawyerChips(r) {
    const ids = (r.all_lawyers || []).map((x) => x.lawyer_id);
    return ids
      .map((id) => st.lawyers.find((l) => l.id === id))
      .filter(Boolean)
      .map((l) => `<span class="pub-chip">${esc(l.name.split(" ")[0])}</span>`)
      .join(" ");
  }

  function rowHtml(r, inProc) {
    const open = st.open.has(r.id);
    const p = r.processes;
    const cnj = fmtCnj(r.process_number);
    const stChip = r.status === "nao_tratada" ? "" : `<span class="pub-chip ${r.status === "tratada" ? "is-ok" : "is-mute"}">${STATUS_ONE[r.status]}</span>`;
    const link = inProc ? "" : p
      ? `<p class="pub-title">${esc(p.title)}</p><p class="pub-sub">Cliente: ${esc(p.client_name || "—")}</p>`
      : `<p class="pub-sub" style="margin-top:.3rem"><span class="pub-chip is-warn">Processo não cadastrado no Nemo</span></p>`;
    const body = st.bodies.get(r.id) ?? r.body;
    return `
      <article class="pub-row${open ? " is-open" : ""}" data-pub-id="${r.id}">
        <div class="pub-head">
          <span class="pub-court">${esc(r.court || "—")}</span>
          <span>${fmtDate(r.available_on)}</span>
          <button type="button" class="pub-cnj" data-pub-copy="${esc(cnj)}" title="Clique para copiar o número">${esc(cnj)}</button>
          ${r.comm_type ? `<span class="pub-chip">${esc(r.comm_type)}</span>` : ""}
          ${stChip}
          <span style="margin-left:auto">${lawyerChips(r)}</span>
        </div>
        ${link}
        <p class="pub-sub">${esc([r.organ, r.class_name].filter(Boolean).join(" · "))}</p>
        ${open ? `<div class="pub-full">${esc(body || "(sem texto)")}</div>` : `<p class="pub-snip">${esc(snippet(r.body))}</p>`}
        ${r.status === "descartada" && r.discard_reason ? `<p class="pub-sub" style="margin-top:.35rem">Motivo: ${esc(r.discard_reason)}</p>` : ""}
        ${r.status === "tratada" && r.note ? `<p class="pub-sub" style="margin-top:.35rem">Observação: ${esc(r.note)}</p>` : ""}
        <div class="pub-actions">
          <button type="button" data-pub-toggle="${r.id}">${open ? "Recolher texto" : "Ver texto completo"}</button>
          ${p && !inProc ? `<button type="button" data-pub-open-proc="${p.id}">Abrir processo no Nemo</button>` : ""}
          ${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Abrir no DJEN</a>` : ""}
        </div>
      </article>`;
  }

  function filtersHtml() {
    const f = st.f;
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(l)}</option>`;
    return `
      <div class="pub-filters">
        <div><label>Advogado</label><select class="${INPUT}" data-pub-f="lawyer">${opt("", "Todos", f.lawyer)}${st.lawyers.map((l) => opt(l.id, l.name, f.lawyer)).join("")}</select></div>
        <div><label>Tribunal</label><select class="${INPUT}" data-pub-f="court">${opt("", "Todos", f.court)}${st.courts.map((c) => opt(c, c, f.court)).join("")}</select></div>
        <div><label>Tipo</label><select class="${INPUT}" data-pub-f="type">${opt("", "Todos", f.type)}${st.types.map((c) => opt(c, c, f.type)).join("")}</select></div>
        <div><label>Processo no Nemo</label><select class="${INPUT}" data-pub-f="link">${opt("", "Todos", f.link)}${opt("com", "Já cadastrado", f.link)}${opt("sem", "Ainda não cadastrado", f.link)}</select></div>
        <div><label>De</label><input type="date" class="${INPUT}" data-pub-f="from" value="${esc(f.from)}" /></div>
        <div><label>Até</label><input type="date" class="${INPUT}" data-pub-f="to" value="${esc(f.to)}" /></div>
      </div>
      <div class="pub-bar">
        <input type="search" id="pub-q" class="${INPUT}" style="max-width:26rem" placeholder="Buscar por número do processo, órgão ou texto" value="${esc(f.q)}" />
        <button type="button" class="btn-primary" data-pub-search>Buscar</button>
        <button type="button" class="text-sm underline text-brand-slate" data-pub-clear>Limpar filtros</button>
      </div>`;
  }

  function paint() {
    const root = $("pub-root");
    if (!root) return;
    const tab = (k) => `<button type="button" class="pub-tab${st.tab === k ? " is-on" : ""}" data-pub-tab="${k}">${STATUS[k]}<small>${st.counts[k]}</small></button>`;
    let list;
    if (st.error) list = `<p class="text-sm text-red-700">${esc(st.error)}</p>`;
    else if (st.loading && !st.rows.length) list = `<p class="text-sm text-brand-slate">Carregando…</p>`;
    else if (!st.rows.length) list = `<p class="text-sm text-brand-slate">Nenhuma publicação nesta lista.</p>`;
    else list = st.rows.map(rowHtml).join("");
    const more = st.rows.length < st.total ? `<div style="text-align:center;margin:.75rem 0"><button type="button" class="btn-primary" data-pub-more>${st.loading ? "Carregando…" : `Ver mais (${st.total - st.rows.length})`}</button></div>` : "";
    const keepQ = document.activeElement && document.activeElement.id === "pub-q";
    const caret = keepQ ? document.activeElement.selectionStart : 0;
    root.innerHTML = `
      <p class="text-xs text-brand-slate mb-3">Publicações do Diário de Justiça Eletrônico Nacional dos advogados do escritório. Última busca com sucesso: <strong>${fmtDateTime(st.lastOk)}</strong>. A busca roda sozinha duas vezes por dia.</p>
      ${filtersHtml()}
      <div class="flex gap-2 mb-3 overflow-x-auto">${tab("nao_tratada")}${tab("tratada")}${tab("descartada")}</div>
      ${list}${more}`;
    if (keepQ) { const q = $("pub-q"); q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) { /* ok */ } }
  }

  // ---- ações ------------------------------------------------------------------
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); flash("Número copiado."); }
    catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); flash("Número copiado."); } catch (e2) { flash("Não consegui copiar."); }
      ta.remove();
    }
  }

  async function openProcessInNemo(id) {
    if (typeof goToPanel !== "function" || !window.restoreProcesses) return;
    goToPanel("processos", { skipRender: true, noPush: true });
    await window.restoreProcesses({ view: "detail", openId: id, tab: "resumo", back: [] });
    if (typeof hubPush === "function") hubPush({ panel: "processos", ...(window.procSnapshot ? window.procSnapshot() : {}) });
  }

  async function toggleOpen(id) {
    if (st.open.has(id)) { st.open.delete(id); paint(); return; }
    st.open.add(id);
    paint();
    if (!st.bodies.has(id)) {
      const r = await sb.from("publications").select("body").eq("id", id).single();
      if (!r.error && r.data) { st.bodies.set(id, r.data.body); paint(); }
    }
  }

  function readQ() { const q = $("pub-q"); if (q) st.f.q = q.value; }

  function onClick(e) {
    const t = e.target;
    const c = t.closest("[data-pub-copy]"); if (c) return void copyText(c.dataset.pubCopy);
    const tg = t.closest("[data-pub-toggle]"); if (tg) return void toggleOpen(Number(tg.dataset.pubToggle));
    const op = t.closest("[data-pub-open-proc]"); if (op) return void openProcessInNemo(Number(op.dataset.pubOpenProc));
    const tab = t.closest("[data-pub-tab]"); if (tab) { st.tab = tab.dataset.pubTab; st.rows = []; return void load(false); }
    if (t.closest("[data-pub-more]")) return void load(true);
    if (t.closest("[data-pub-search]")) { readQ(); st.rows = []; return void load(false); }
    if (t.closest("[data-pub-clear]")) { st.f = { lawyer: "", court: "", type: "", from: "", to: "", link: "", q: "" }; st.rows = []; return void load(false); }
  }
  function onChange(e) {
    const f = e.target.closest("[data-pub-f]");
    if (!f) return;
    readQ();
    st.f[f.dataset.pubF] = f.value;
    st.rows = [];
    load(false);
  }
  function onKey(e) {
    if (e.key === "Enter" && e.target && e.target.id === "pub-q") { readQ(); st.rows = []; load(false); }
  }

  let bound = false;
  window.renderPublicacoes = async function () {
    injectStyle();
    const root = $("pub-root");
    if (!root) return;
    if (!bound) {
      bound = true;
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("keydown", onKey);
    }
    st.open = new Set();
    paint();
    await loadFilterOptions();
    await load(false);
  };

  // ---- aba "Publicações" dentro do processo -----------------------------------
  // processos.js chama pubProcessShell(p) ao montar a ficha e pubProcessLoad(p) em seguida.
  window.pubProcessShell = function (p) {
    injectStyle();
    return `<div id="pub-proc-box" data-pub-proc="${esc(p.id)}"><p class="text-sm text-brand-slate">Carregando…</p></div>`;
  };
  window.pubProcessLoad = async function (p) {
    const box = $("pub-proc-box");
    if (!box || String(box.dataset.pubProc) !== String(p.id)) return;
    try {
      if (!st.lawyers.length) { const lw = await sb.from("pub_lawyers").select("id,name,oab_number,oab_uf,active"); st.lawyers = lw.data || []; }
      const dg = digits(p.cnj_number);
      const flt = dg.length >= 15 ? `process_id.eq.${p.id},process_number.eq.${dg}` : `process_id.eq.${p.id}`;
      const r = await sb.from("publications").select(COLS_NOLAW).or(flt).order("available_on", { ascending: false }).order("id", { ascending: false }).limit(200);
      if (r.error) throw r.error;
      const rows = r.data || [];
      const cur = $("pub-proc-box");
      if (!cur || String(cur.dataset.pubProc) !== String(p.id)) return;
      if (!rows.length) {
        cur.innerHTML = `<p class="text-sm text-brand-slate">Nenhuma publicação deste processo foi encontrada até agora nos Diários de Justiça.</p>`;
        return;
      }
      // reaproveita a mesma lista e os mesmos cliques da tela principal
      rows.forEach((x) => { if (!x.processes) x.processes = null; });
      cur.innerHTML = `<div id="pub-proc-list">${rows.map((x) => rowHtml(x, true)).join("")}</div>`;
      const list = $("pub-proc-list");
      list.onclick = (e) => {
        const t = e.target;
        const c = t.closest("[data-pub-copy]"); if (c) return void copyText(c.dataset.pubCopy);
        const tg = t.closest("[data-pub-toggle]");
        if (tg) {
          const id = Number(tg.dataset.pubToggle);
          const row = rows.find((x) => x.id === id);
          const art = tg.closest("article");
          const wasOpen = st.open.has(id);
          if (wasOpen) st.open.delete(id); else st.open.add(id);
          const nodeRow = document.createElement("div");
          nodeRow.innerHTML = rowHtml(row, true);
          art.replaceWith(nodeRow.firstElementChild);
          if (!wasOpen && !st.bodies.has(id)) {
            sb.from("publications").select("body").eq("id", id).single().then((b) => {
              if (b.data) { st.bodies.set(id, b.data.body); const a2 = list.querySelector(`[data-pub-id="${id}"]`); if (a2 && st.open.has(id)) { const n2 = document.createElement("div"); n2.innerHTML = rowHtml(row, true); a2.replaceWith(n2.firstElementChild); } }
            });
          }
        }
      };
    } catch (e) {
      console.error("Publicações do processo:", e);
      const cur = $("pub-proc-box");
      if (cur) cur.innerHTML = `<p class="text-sm text-red-700">Não consegui carregar as publicações deste processo.</p>`;
    }
  };
  // Quantas publicações não tratadas o processo tem (para o selo da aba).
  window.pubProcessOpenCount = async function (p) {
    try {
      const dg = digits(p.cnj_number);
      const flt = dg.length >= 15 ? `process_id.eq.${p.id},process_number.eq.${dg}` : `process_id.eq.${p.id}`;
      const r = await sb.from("publications").select("id", { count: "exact", head: true }).eq("status", "nao_tratada").or(flt);
      return r.error ? 0 : r.count || 0;
    } catch (e) { return 0; }
  };
})();
