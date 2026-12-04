// 邱老師黑板：拍照 → 縮小 → 送到 Cloudflare Worker → 顯示三模型交叉比對結果
"use strict";

// API 位址（可用 ?api=http://127.0.0.1:8787 在本機測試）
const API = new URLSearchParams(location.search).get("api") || "https://blackboard-ocr.a0hserptw.workers.dev";
const MAX_EDGE = 2000;      // 縮到長邊 2000 px（實測過的大小），省流量也省費用
const JPEG_QUALITY = 0.85;

const $ = (id) => document.getElementById(id);
const state = { data: null, labels: {}, editing: null, lastImage: null };

// ---------- 拍照 / 選照片 ----------
for (const id of ["camInput", "albumInput"]) {
  $(id).addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";               // 同一張可再選一次
    if (file) await handleFile(file);
  });
}

async function handleFile(file) {
  show("empty", false); show("result", false); show("error", false);
  let dataUrl;
  try {
    dataUrl = await shrink(file);
  } catch (err) {
    return fail("這個檔案無法當成照片讀取，請改用 JPG 或 PNG。");
  }
  $("photo").src = dataUrl;
  show("photoWrap", true);
  state.lastImage = dataUrl;
  await recognize(dataUrl);
}

// 依 EXIF 方向轉正後縮小，輸出 JPEG data URL
async function shrink(file) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  const w = src.width, h = src.height;
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.close) src.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

// ---------- 呼叫 API ----------
async function recognize(dataUrl) {
  setBusy(true);
  const t0 = Date.now();
  const timer = setInterval(() => { $("elapsed").textContent = Math.floor((Date.now() - t0) / 1000); }, 250);
  try {
    const headers = { "Content-Type": "application/json" };
    const code = localStorage.getItem("bo-access-code");
    if (code) headers["X-Access-Code"] = code;
    const res = await fetch(API + "/api/recognize", { method: "POST", headers, body: JSON.stringify({ image: dataUrl }) });
    let data = null;
    try { data = await res.json(); } catch { /* 非 JSON */ }

    if (res.status === 401) return fail("需要通行碼才能使用。", true);
    if (!res.ok || !data) return fail((data && data.message) || `伺服器回應 ${res.status}，請稍後再試。`);
    if (!data.ok) return fail("三個模型都沒有讀出表格。請讓表格填滿畫面、避開反光後重拍。");

    state.data = data;
    state.labels = Object.fromEntries((data.models || []).map((m) => [m.key, m.label]));
    render(true);
  } catch (err) {
    fail("連不到辨識服務，請檢查網路後再拍一次。");
  } finally {
    clearInterval(timer);
    setBusy(false);
  }
}

function setBusy(on) {
  show("working", on);
  $("elapsed").textContent = "0";
  document.querySelector(".tray").classList.toggle("busy", on);
}

function fail(msg, needCode = false) {
  $("errorText").textContent = msg;
  show("codeRow", needCode);
  show("error", true);
}

$("codeSave").addEventListener("click", () => {
  const v = $("codeInput").value.trim();
  if (!v) return;
  localStorage.setItem("bo-access-code", v);
  show("error", false);
  if (state.lastImage) recognize(state.lastImage);
});

// ---------- 顯示結果 ----------
const STATUS_TEXT = {
  agree: "三個模型一致",
  majority: "兩個一致、一個不同",
  conflict: "答案都不同",
  single: "只有一個模型讀到",
  missing: "沒有模型讀到",
  edited: "老師已修改",
};

function render(scroll = false) {
  const d = state.data;
  const cells = d.cells;

  // 表格
  const grid = $("grid");
  grid.replaceChildren();
  const nCols = Math.max(...cells.map((r) => r.length), 0);
  const head = grid.createTHead().insertRow();
  head.appendChild(document.createElement("th"));
  for (let c = 0; c < nCols; c++) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = c + 1;
    head.appendChild(th);
  }
  const body = grid.createTBody();
  cells.forEach((row, r) => {
    const tr = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = r + 1;
    tr.appendChild(th);
    row.forEach((cell, c) => {
      const td = tr.insertCell();
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cell st-" + cell.status;
      btn.textContent = cell.value ?? "？";
      btn.setAttribute("aria-label", `第 ${r + 1} 列第 ${c + 1} 格，${cell.value ?? "未讀到"}，${STATUS_TEXT[cell.status]}`);
      btn.addEventListener("click", () => openCell(r, c));
      td.appendChild(btn);
    });
  });

  // 總結
  const s = countStatus();
  const check = s.majority + s.single;
  const bad = s.conflict + s.missing;
  let verdict;
  if (check === 0 && bad === 0) verdict = `${s.total} 格全部確認，可以直接使用。`;
  else {
    const parts = [];
    if (check) parts.push(`黃色 ${check} 格請看一眼`);
    if (bad) parts.push(`紅色 ${bad} 格請確認`);
    verdict = `共 ${s.total} 格，${parts.join("，")}。`;
  }
  $("verdict").textContent = verdict;

  const ul = $("warnings");
  ul.replaceChildren(...(d.warnings || []).map((w) => Object.assign(document.createElement("li"), { textContent: w })));

  renderStats();
  renderModels();

  if (d.today) {
    $("quota").textContent = `今天 ${d.today.count}／${d.today.limit} 張`;
    show("quota", true);
  }
  show("result", true);
  if (scroll) $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

function countStatus() {
  const s = { total: 0, agree: 0, majority: 0, conflict: 0, single: 0, missing: 0, edited: 0 };
  for (const row of state.data.cells) for (const c of row) { s.total++; s[c.status]++; }
  return s;
}

function renderStats() {
  const nums = state.data.cells.flat().map((c) => c.value).filter((v) => typeof v === "number");
  const box = $("stats");
  if (!nums.length) { box.replaceChildren(); return; }
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  const items = [["格數", nums.length], ["平均", Math.round(avg * 10) / 10], ["最高", Math.max(...nums)], ["最低", Math.min(...nums)]];
  box.replaceChildren(...items.map(([k, v]) => {
    const span = document.createElement("span");
    span.append(k);
    const b = document.createElement("b");
    b.textContent = v;
    span.appendChild(b);
    return span;
  }));
}

function renderModels() {
  const d = state.data;
  const table = $("modelTable");
  table.replaceChildren();
  const h = table.createTHead().insertRow();
  for (const t of ["模型", "時間", "與結果相同"]) {
    const th = document.createElement("th"); th.textContent = t; h.appendChild(th);
  }
  const body = table.createTBody();
  const total = d.cells.flat().length;
  for (const m of d.models) {
    const tr = body.insertRow();
    tr.insertCell().textContent = m.label;
    tr.insertCell().textContent = m.ms != null ? (m.ms / 1000).toFixed(1) + " 秒" : "—";
    if (!m.ok) { tr.insertCell().textContent = "失敗：" + (m.error || "未知原因"); continue; }
    let same = 0;
    d.cells.forEach((row) => row.forEach((c) => { if (c.votes[m.key] === c.value) same++; }));
    tr.insertCell().textContent = `${same}／${total}`;
  }
  const usd = (d.neurons || 0) * 0.011 / 1000;
  $("costLine").textContent = `這次用了 ${d.neurons} neurons（約 US$${usd.toFixed(4)}），每天前 10,000 neurons 免費。總耗時 ${(d.ms / 1000).toFixed(1)} 秒。`;
}

// ---------- 單格明細 / 修改 ----------
function openCell(r, c) {
  const cell = state.data.cells[r][c];
  state.editing = { r, c };
  $("cellTitle").textContent = `第 ${r + 1} 列第 ${c + 1} 格：${STATUS_TEXT[cell.status]}`;
  const ul = $("cellVotes");
  ul.replaceChildren();
  for (const [key, label] of Object.entries(state.labels)) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = label;
    const val = document.createElement("b");
    if (key in cell.votes) val.textContent = cell.votes[key] ?? "讀不出";
    else val.textContent = "沒有參與";
    if (cell.excluded && cell.excluded.includes(key)) val.textContent += "（這列漏格，不採用）";
    li.append(name, val);
    ul.appendChild(li);
  }
  $("cellInput").value = cell.value ?? "";
  $("cellDialog").showModal();
  $("cellInput").select();
}

$("cellDialog").addEventListener("close", () => {
  if ($("cellDialog").returnValue !== "save" || !state.editing) return;
  const { r, c } = state.editing;
  const raw = $("cellInput").value.trim();
  const v = raw === "" ? null : Number(raw);
  if (raw !== "" && !Number.isFinite(v)) return;
  const cell = state.data.cells[r][c];
  cell.value = v;
  cell.status = "edited";
  state.data.rows[r][c] = v;
  render(false);
});

// ---------- 複製到 Excel ----------
$("copyBtn").addEventListener("click", async () => {
  const tsv = state.data.cells.map((row) => row.map((c) => c.value ?? "").join("\t")).join("\n");
  try {
    await navigator.clipboard.writeText(tsv);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: tsv });
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
  show("copied", true);
  setTimeout(() => show("copied", false), 2000);
});

function show(id, on) { $(id).hidden = !on; }
