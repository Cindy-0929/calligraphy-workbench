const MAX_RENDER_ROWS = 200;
const ARCHIVE_KEY = "calligraphy-workbench-archives-v2";
const numberFormatter = new Intl.NumberFormat(navigator.language || "zh-CN");
const byteFormatter = new Intl.NumberFormat(navigator.language || "zh-CN", {
  maximumFractionDigits: 1,
});

const state = {
  files: [],
  rows: [],
  activeTab: getInitialTab(),
};

const STYLE_TERMS = [
  "轻快", "有力", "风流", "放任", "劲", "骨", "筋", "势", "气", "气象", "神彩", "神采",
  "丰神", "自然", "精微", "妙", "奇", "古", "秀", "逸", "媚", "肥", "瘦", "遒", "峻",
  "险", "方圆", "棱角", "脂肉", "点画", "用笔", "执笔", "回腰", "凭虚", "欲仙", "生气",
  "形", "韵", "态", "法", "意", "格", "妍", "拙", "老", "熟", "清", "峭", "雄", "纵",
  "飘", "沉着", "痛快", "劲健", "端严", "萧散", "纵横", "疏密", "骨力", "姿态",
];

const SCRIPT_TERMS = [
  "古文", "大篆", "籀文", "小篆", "篆籀", "八分", "隶书", "章草", "今草", "藁草",
  "草书", "草", "行书", "行", "真书", "真", "楷书", "飞白", "六体", "真行", "行草",
];

const NON_STYLE_TERMS = [
  "唐代", "书法家", "评论家", "一卷", "三卷", "上卷", "中卷", "下卷", "载", "目录",
  "陈振孙", "直斋书录解题", "张彦远", "法书要录", "今江苏", "官至", "历", "文献",
  "著述", "流传", "源流", "纪述", "除各体重复", "生成日期", "说明",
];

const NOISE_TERMS = ["历代书法论文选", "OCR", "�", "\u0000"];

const AUTHOR_HINTS = [
  "崔瑗", "韦诞", "索靖", "王廙", "张芝", "张伯英", "皇象", "谢安", "王洽", "张昶",
  "嵇康", "王敦", "王羲之", "锺繇", "钟繇", "卫瓘", "王珉", "王献之", "锺会", "钟会",
  "卫夫人", "王导", "萧思话", "彦回", "练倩", "孝元", "君理", "张怀瓘",
];

const els = {
  dropZone: document.querySelector("#dropZone"),
  fileInput: document.querySelector("#fileInput"),
  clearBtn: document.querySelector("#clearBtn"),
  rerunBtn: document.querySelector("#rerunBtn"),
  exportCsvBtn: document.querySelector("#exportCsvBtn"),
  exportJsonBtn: document.querySelector("#exportJsonBtn"),
  exportExcelBtn: document.querySelector("#exportExcelBtn"),
  saveArchiveBtn: document.querySelector("#saveArchiveBtn"),
  loadLatestBtn: document.querySelector("#loadLatestBtn"),
  projectName: document.querySelector("#projectName"),
  sourceTitle: document.querySelector("#sourceTitle"),
  contextAuthor: document.querySelector("#contextAuthor"),
  contextScript: document.querySelector("#contextScript"),
  strictness: document.querySelector("#strictness"),
  customStyleTerms: document.querySelector("#customStyleTerms"),
  content: document.querySelector("#workbenchContent"),
  filesList: document.querySelector("#filesList"),
  fileCount: document.querySelector("#fileCount"),
  rowCount: document.querySelector("#rowCount"),
  mainCount: document.querySelector("#mainCount"),
  reviewCount: document.querySelector("#reviewCount"),
  statusLive: document.querySelector("#statusLive"),
  visibleStatus: document.querySelector("#visibleStatus"),
  archiveList: document.querySelector("#archiveList"),
};

const rerunSoon = debounce(() => {
  if (state.files.length) classifyAll();
}, 120);

els.fileInput.addEventListener("change", event => loadFiles([...event.target.files]));
els.dropZone.addEventListener("dragover", event => {
  event.preventDefault();
  els.dropZone.classList.add("dragging");
});
els.dropZone.addEventListener("dragleave", () => els.dropZone.classList.remove("dragging"));
els.dropZone.addEventListener("drop", event => {
  event.preventDefault();
  els.dropZone.classList.remove("dragging");
  loadFiles([...event.dataTransfer.files]);
});

els.clearBtn.addEventListener("click", () => {
  state.files = [];
  state.rows = [];
  els.fileInput.value = "";
  announce("已清空文件与归类结果。");
  render();
});

els.rerunBtn.addEventListener("click", () => classifyAll({ reason: "manual" }));
els.exportCsvBtn.addEventListener("click", () => download("csv"));
els.exportJsonBtn.addEventListener("click", () => download("jsonl"));
els.exportExcelBtn.addEventListener("click", () => download("excel"));
els.saveArchiveBtn.addEventListener("click", () => saveArchive());
els.loadLatestBtn.addEventListener("click", () => loadLatestArchive());
els.archiveList.addEventListener("click", event => {
  const button = event.target.closest("[data-archive-id]");
  if (button) loadArchive(button.dataset.archiveId);
});

els.content.addEventListener("change", event => {
  const control = event.target.closest("[data-review-field]");
  if (!control) return;
  updateManualReview(control);
});
els.content.addEventListener("click", event => {
  const button = event.target.closest("[data-focus-review]");
  if (!button) return;
  const input = els.content.querySelector(`[data-row-key="${cssEscape(button.dataset.rowKey)}"][data-review-field="${button.dataset.focusReview}"]`);
  if (input) {
    input.focus();
    input.select?.();
  }
});

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => setActiveTab(tab.dataset.tab));
  tab.addEventListener("keydown", event => handleTabKeydown(event));
});

for (const control of [els.contextAuthor, els.contextScript, els.strictness, els.customStyleTerms, els.sourceTitle]) {
  control.addEventListener("input", rerunSoon);
}

window.addEventListener("popstate", () => {
  state.activeTab = getInitialTab();
  updateTabState();
  renderTable();
});

async function loadFiles(files) {
  const accepted = files.filter(file => /\.(txt|md|csv|jsonl)$/i.test(file.name) || file.type.startsWith("text/"));
  if (!accepted.length) {
    announce("没有找到支持的文本文件。");
    return;
  }

  for (const file of accepted) {
    const decoded = await decodeFile(file);
    const existingIndex = state.files.findIndex(item => item.name === file.name && item.size === file.size);
    const record = {
      name: file.name,
      size: file.size,
      text: decoded.text,
      encoding: decoded.encoding,
      chunks: segmentText(decoded.text),
      modified: file.lastModified,
    };
    if (existingIndex >= 0) state.files[existingIndex] = record;
    else state.files.push(record);
  }

  classifyAll();
  announce(`已读取 ${numberFormatter.format(accepted.length)} 个文件。`);
}

async function decodeFile(file) {
  const buffer = await file.arrayBuffer();
  const strictUtf8 = decodeWithEncoding(buffer, "utf-8", true);
  if (strictUtf8.ok && !looksMojibake(strictUtf8.text)) {
    return {
      encoding: "UTF-8",
      text: strictUtf8.text.replace(/^\uFEFF/, ""),
    };
  }

  const encodings = ["utf-8", "gb18030", "big5"];
  const candidates = encodings.map(encoding => {
    const decoded = decodeWithEncoding(buffer, encoding, false);
    if (decoded.ok) {
      const text = decoded.text;
      return { encoding, text, score: scoreDecodedText(text) };
    }
    return { encoding, text: "", score: -Infinity };
  });
  candidates.sort((a, b) => b.score - a.score);
  return {
    encoding: candidates[0].encoding.toUpperCase(),
    text: candidates[0].text.replace(/^\uFEFF/, ""),
  };
}

function decodeWithEncoding(buffer, encoding, fatal) {
  try {
    return {
      ok: true,
      text: new TextDecoder(encoding, { fatal }).decode(buffer),
    };
  } catch {
    return { ok: false, text: "" };
  }
}

function scoreDecodedText(text) {
  const chinese = countMatches(text, /[\u4e00-\u9fff]/g);
  const mojibake = mojibakeScore(text);
  const punctuation = countMatches(text, /[，。；：「」《》]/g);
  return chinese * 2 + punctuation - mojibake * 80;
}

function looksMojibake(text) {
  return mojibakeScore(text) >= 4;
}

function mojibakeScore(text) {
  const markerCount = countMatches(text, /[�锟]/g);
  const commonFragments = countMatches(text, /(?:鍙|虫|暟|鍚|涗|害|绉|扮|瑪|鏈|紝|锛|銆|€|嬫|敓|槸|涓|涔|潰|噪)/g);
  return markerCount * 3 + commonFragments;
}

function classifyAll(options = {}) {
  const manualByKey = new Map(state.rows.map(row => [rowKey(row), pickManual(row)]));
  const rows = [];
  const customTerms = els.customStyleTerms.value.split(/\n+/).map(item => item.trim()).filter(Boolean);
  const styleTerms = [...STYLE_TERMS, ...customTerms];

  for (const file of state.files) {
    const page = inferPage(file.name);
    const chunks = file.chunks || segmentText(file.text);
    file.chunks = chunks;
    for (let index = 0; index < chunks.length; index += 1) {
      const nextRow = classifyChunk({
        id: `${page || stripExtension(file.name)}-${String(index + 1).padStart(3, "0")}`,
        file: file.name,
        page,
        quote: chunks[index],
      }, styleTerms);
      Object.assign(nextRow, manualByKey.get(rowKey(nextRow)) || {});
      rows.push(nextRow);
    }
  }

  state.rows = rows;
  render();
  const mode = modeLabel(els.strictness.value);
  const suffix = options.reason === "manual" ? "已手动重新归类" : "已完成归类";
  announce(`${suffix}：${mode}模式，${numberFormatter.format(rows.length)} 条句段。`);
}

function segmentText(text) {
  const cleaned = text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) return [];

  const chunks = [];
  const paragraphs = cleaned.split(/\n+/).map(item => item.trim()).filter(Boolean);
  for (const paragraph of paragraphs) {
    const parts = paragraph
      .split(/(?<=[。！？?；;])\s*/)
      .map(item => item.trim())
      .filter(Boolean);
    chunks.push(...(parts.length ? parts : [paragraph]));
  }
  return chunks;
}

function classifyChunk(row, styleTerms) {
  const quote = row.quote;
  const styleHits = hits(quote, styleTerms);
  const scriptHits = hits(quote, SCRIPT_TERMS);
  const authorHits = hits(quote, AUTHOR_HINTS);
  const noiseHits = hits(quote, NOISE_TERMS);
  const nonStyleHits = hits(quote, NON_STYLE_TERMS);
  const contextAuthor = els.contextAuthor.value.trim();
  const contextScript = els.contextScript.value.trim();
  const hasAuthor = Boolean(contextAuthor || authorHits.length);
  const hasScript = Boolean(contextScript || scriptHits.length);
  const strictness = els.strictness.value;

  let category = "review";
  let status = "副表待复核";
  let reason = "需要补足书家、书体或上下文。";

  if (noiseHits.length > 0 || quote.length <= 2) {
    category = "ocr";
    status = "OCR/版面噪声";
    reason = `疑似版面噪声或 OCR 异常：${noiseHits.join("、") || "短句段"}`;
  } else if (nonStyleHits.length >= 2 && styleHits.length === 0) {
    category = "no-style";
    status = "非风格/导读";
    reason = `偏文献介绍或目录说明：${nonStyleHits.slice(0, 4).join("、")}`;
  } else if (styleHits.length > 0 && hasAuthor && (hasScript || strictness !== "strict")) {
    category = "main";
    status = "主表候选";
    reason = `命中风格词：${styleHits.slice(0, 5).join("、")}`;
  } else if (styleHits.length > 0 && strictness === "exploratory") {
    category = "main";
    status = "主表候选";
    reason = `探索模式先收疑似风格句：${styleHits.slice(0, 5).join("、")}`;
  } else if (styleHits.length > 0) {
    category = "review";
    status = "副表待复核";
    reason = `有风格语言，但上下文不足：${styleHits.slice(0, 5).join("、")}`;
  } else {
    category = "no-style";
    status = "非风格/导读";
    reason = "未见明确风格、笔势、结构或审美判断。";
  }

  if (strictness === "strict" && category === "main" && (!hasAuthor || !hasScript)) {
    category = "review";
    status = "副表待复核";
    reason = "严格模式要求书家与书体均可确认。";
  }

  return {
    ...row,
    project: els.projectName.value.trim() || "未命名项目",
    source_title: els.sourceTitle.value.trim() || "未命名文献",
    author: contextAuthor || authorHits.join("、"),
    script: contextScript || scriptHits.join("、"),
    category,
    status,
    style_terms: styleHits.join("、"),
    reason,
  };
}

function hits(text, terms) {
  const found = [];
  const seen = new Set();
  for (const term of terms) {
    if (term && !seen.has(term) && text.includes(term)) {
      seen.add(term);
      found.push(term);
    }
  }
  return found;
}

function rowKey(row) {
  return `${row.file}||${row.page}||${row.quote}`;
}

function pickManual(row) {
  return {
    manual_category: row.manual_category || "",
    manual_author: row.manual_author || "",
    manual_script: row.manual_script || "",
    review_note: row.review_note || "",
  };
}

function updateManualReview(control) {
  const row = state.rows.find(item => rowKey(item) === control.dataset.rowKey);
  if (!row) return;
  row[control.dataset.reviewField] = control.value;
  announce("已记录人工复核修改。导出和存档会使用这些修改。");
  renderStatsOnly();
}

function effectiveCategory(row) {
  return row.manual_category || row.category;
}

function effectiveAuthor(row) {
  return row.manual_author || row.author || "";
}

function effectiveScript(row) {
  return row.manual_script || row.script || "";
}

function categoryLabel(category) {
  return {
    main: "主表候选",
    review: "副表待复核",
    "no-style": "非风格/导读",
    ocr: "OCR/版面噪声",
  }[category] || "待复核";
}

function categoryOption(value, label, selectedCategory) {
  const selected = value === selectedCategory;
  return `<option value="${escapeAttr(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
}

function renderStatsOnly() {
  const mainRows = state.rows.filter(row => effectiveCategory(row) === "main").length;
  const reviewRows = state.rows.filter(row => effectiveCategory(row) === "review").length;
  els.mainCount.textContent = numberFormatter.format(mainRows);
  els.reviewCount.textContent = numberFormatter.format(reviewRows);
}

function render() {
  const mainRows = state.rows.filter(row => effectiveCategory(row) === "main").length;
  const reviewRows = state.rows.filter(row => effectiveCategory(row) === "review").length;
  els.fileCount.textContent = numberFormatter.format(state.files.length);
  els.rowCount.textContent = numberFormatter.format(state.rows.length);
  els.mainCount.textContent = numberFormatter.format(mainRows);
  els.reviewCount.textContent = numberFormatter.format(reviewRows);
  els.rerunBtn.disabled = state.files.length === 0;
  els.exportCsvBtn.disabled = state.rows.length === 0;
  els.exportJsonBtn.disabled = state.rows.length === 0;
  els.exportExcelBtn.disabled = state.rows.length === 0;
  els.saveArchiveBtn.disabled = state.rows.length === 0;
  els.loadLatestBtn.disabled = readArchives().length === 0;
  updateTabState();
  renderFiles();
  renderArchives();
  renderTable();
}

function renderFiles() {
  els.filesList.replaceChildren();
  for (const file of state.files) {
    const item = document.createElement("div");
    item.className = "file-row";

    const name = document.createElement("b");
    name.textContent = file.name;

    const meta = document.createElement("span");
    meta.textContent = `${formatBytes(file.size)} · ${file.encoding} · ${numberFormatter.format((file.chunks || []).length)} 句段`;

    item.append(name, meta);
    els.filesList.append(item);
  }
}

function readArchives() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ARCHIVE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeArchives(archives) {
  localStorage.setItem(ARCHIVE_KEY, JSON.stringify(archives.slice(0, 12)));
}

function saveArchive() {
  const archives = readArchives();
  const archive = {
    id: `${Date.now()}`,
    createdAt: new Date().toISOString(),
    projectName: els.projectName.value,
    sourceTitle: els.sourceTitle.value,
    contextAuthor: els.contextAuthor.value,
    contextScript: els.contextScript.value,
    strictness: els.strictness.value,
    customStyleTerms: els.customStyleTerms.value,
    files: state.files,
    rows: state.rows,
    activeTab: state.activeTab,
  };
  archives.unshift(archive);
  try {
    writeArchives(archives);
    announce(`已保存存档：${archive.projectName || "未命名项目"}。`);
    render();
  } catch {
    announce("保存失败：浏览器本地存储空间不足。可先导出 CSV/JSONL。");
  }
}

function loadLatestArchive() {
  const latest = readArchives()[0];
  if (!latest) {
    announce("暂无可加载的存档。");
    return;
  }
  loadArchive(latest.id);
}

function loadArchive(id) {
  const archive = readArchives().find(item => item.id === id);
  if (!archive) return;
  els.projectName.value = archive.projectName || "";
  els.sourceTitle.value = archive.sourceTitle || "";
  els.contextAuthor.value = archive.contextAuthor || "";
  els.contextScript.value = archive.contextScript || "";
  els.strictness.value = archive.strictness || "strict";
  els.customStyleTerms.value = archive.customStyleTerms || "";
  state.files = archive.files || [];
  state.rows = archive.rows || [];
  state.activeTab = archive.activeTab || "all";
  announce(`已加载存档：${archive.projectName || "未命名项目"}。`);
  render();
}

function renderArchives() {
  const archives = readArchives();
  els.archiveList.replaceChildren();
  if (!archives.length) {
    const empty = document.createElement("span");
    empty.className = "hint";
    empty.textContent = "暂无存档。";
    els.archiveList.append(empty);
    return;
  }
  for (const archive of archives.slice(0, 4)) {
    const item = document.createElement("div");
    item.className = "archive-item";
    const title = document.createElement("b");
    title.textContent = archive.projectName || "未命名项目";
    const meta = document.createElement("span");
    const date = new Intl.DateTimeFormat(navigator.language || "zh-CN", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(archive.createdAt));
    meta.textContent = `${date} · ${numberFormatter.format((archive.rows || []).length)} 条`;
    const button = document.createElement("button");
    button.className = "btn";
    button.type = "button";
    button.dataset.archiveId = archive.id;
    button.textContent = "加载";
    item.append(title, meta, button);
    els.archiveList.append(item);
  }
}

function renderTable() {
  const rows = filteredRows();

  if (!rows.length) {
    els.content.innerHTML = `<div class="empty">${state.rows.length ? "当前分类没有记录。" : "投入文件后开始归类。"}</div>`;
    return;
  }

  const visibleRows = rows.slice(0, MAX_RENDER_ROWS);
  const summary = rows.length > MAX_RENDER_ROWS
    ? `当前显示前 ${numberFormatter.format(MAX_RENDER_ROWS)} 条，共 ${numberFormatter.format(rows.length)} 条；导出会包含全部记录。`
    : `当前显示 ${numberFormatter.format(rows.length)} 条记录。`;

  const body = visibleRows.map(row => {
    const key = rowKey(row);
    const selectedManualCategory = row.manual_category || "";
    return `
    <tr>
      <td>${escapeHtml(row.id)}</td>
      <td>${escapeHtml(row.source_title)}</td>
      <td>${escapeHtml(row.page || "-")}</td>
      <td><span class="badge ${row.category}">${escapeHtml(row.status)}</span></td>
      <td>
        <select class="review-control" data-review-field="manual_category" data-row-key="${escapeAttr(key)}" aria-label="人工归类">
          ${categoryOption("", "沿用自动", selectedManualCategory)}
          ${categoryOption("main", "主表候选", selectedManualCategory)}
          ${categoryOption("review", "副表待复核", selectedManualCategory)}
          ${categoryOption("no-style", "非风格/导读", selectedManualCategory)}
          ${categoryOption("ocr", "OCR/版面噪声", selectedManualCategory)}
        </select>
      </td>
      <td>
        <div class="recognized-cell">
          <div class="recognized-edit">
            <input class="review-control" data-review-field="manual_author" data-row-key="${escapeAttr(key)}" aria-label="书家，可修改" value="${escapeAttr(row.manual_author ?? row.author ?? "")}" placeholder="待定…">
            <button class="arrow-edit" type="button" data-focus-review="manual_author" data-row-key="${escapeAttr(key)}" aria-label="修改书家">›</button>
          </div>
          <span>系统：${escapeHtml(row.author || "未识别")}</span>
        </div>
      </td>
      <td>
        <div class="recognized-cell">
          <div class="recognized-edit">
            <input class="review-control" data-review-field="manual_script" data-row-key="${escapeAttr(key)}" aria-label="书体，可修改" value="${escapeAttr(row.manual_script ?? row.script ?? "")}" placeholder="待定…">
            <button class="arrow-edit" type="button" data-focus-review="manual_script" data-row-key="${escapeAttr(key)}" aria-label="修改书体">›</button>
          </div>
          <span>系统：${escapeHtml(row.script || "未识别")}</span>
        </div>
      </td>
      <td class="quote">${escapeHtml(row.quote)}</td>
      <td>${escapeHtml(row.style_terms || "-")}</td>
      <td class="reason">${escapeHtml(row.reason)}</td>
      <td class="note-cell"><textarea class="review-note" data-review-field="review_note" data-row-key="${escapeAttr(key)}" aria-label="复核备注" placeholder="记录裁决依据、缺页、OCR疑点…">${escapeHtml(row.review_note || "")}</textarea></td>
      <td>${escapeHtml(row.file)}</td>
    </tr>
  `;
  }).join("");

  els.content.innerHTML = `
    <div class="toolbar">
      <span>${escapeHtml(summary)}</span>
      <span>当前分类：${escapeHtml(tabLabel(state.activeTab))}</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">文献</th>
            <th scope="col">页码</th>
            <th scope="col">自动归类</th>
            <th scope="col">人工归类</th>
            <th scope="col">书家（系统识别，可改）</th>
            <th scope="col">书体（系统识别，可改）</th>
            <th scope="col">原文句段</th>
            <th scope="col">风格词</th>
            <th scope="col">理由</th>
            <th scope="col">复核备注</th>
            <th scope="col">文件</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  `;
}

function filteredRows() {
  return state.activeTab === "all"
    ? state.rows
    : state.rows.filter(row => effectiveCategory(row) === state.activeTab);
}

const CATEGORY_EXPORTS = [
  { code: "main", label: "主表", file: "主表" },
  { code: "review", label: "副表", file: "副表" },
  { code: "no-style", label: "非风格导读", file: "非风格导读" },
  { code: "ocr", label: "OCR版面噪声", file: "OCR版面噪声" },
];

function exportRows() {
  return state.rows.map(row => ({
    record_id: row.id,
    project: row.project,
    source_title: row.source_title,
    source_page: row.page,
    file: row.file,
    category: categoryLabel(effectiveCategory(row)),
    category_code: effectiveCategory(row),
    author: effectiveAuthor(row),
    script: effectiveScript(row),
    quote: row.quote,
    style_terms: row.style_terms,
    reason: row.reason,
    review_note: row.review_note || "",
  }));
}

function groupedRows(rows) {
  return rows.reduce((groups, row) => {
    const key = row.category_code || "review";
    groups[key] ||= [];
    groups[key].push(row);
    return groups;
  }, {});
}

function buildExcelXml(rows) {
  const headers = Object.keys(rows[0]);
  const groups = groupedRows(rows);
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${CATEGORY_EXPORTS.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>
${CATEGORY_EXPORTS.map((group, index) => `<sheet name="${xmlEscape(group.label)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}
</sheets>
</workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${CATEGORY_EXPORTS.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}
<Relationship Id="rId${CATEGORY_EXPORTS.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    "xl/styles.xml": buildXlsxStyles(),
  };

  CATEGORY_EXPORTS.forEach((group, index) => {
    const tableRows = groups[group.code] || [];
    files[`xl/worksheets/sheet${index + 1}.xml`] = buildWorksheetXml(headers, tableRows);
  });

  return createZip(files);
}

function excelColumnWidth(header) {
  const widths = {
    record_id: 92,
    project: 110,
    source_title: 90,
    source_page: 72,
    file: 150,
    category: 96,
    category_code: 86,
    author: 110,
    script: 110,
    quote: 360,
    style_terms: 140,
    reason: 280,
    review_note: 260,
  };
  return widths[header] || 100;
}

function excelColumnChars(header) {
  return Math.max(8, Math.round(excelColumnWidth(header) / 7));
}

function longTextColumn(header) {
  return ["quote", "reason", "review_note", "file"].includes(header);
}

function buildWorksheetXml(headers, rows) {
  const cols = headers.map((header, index) => `<col min="${index + 1}" max="${index + 1}" width="${excelColumnChars(header)}" customWidth="1"/>`).join("");
  const headerRow = headers.map((header, index) => `<c r="${cellRef(index, 1)}" t="inlineStr" s="1"><is><t>${xmlEscape(header)}</t></is></c>`).join("");
  const bodyRows = rows.map((row, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const cells = headers.map((header, colIndex) => {
      const style = longTextColumn(header) ? 3 : 2;
      return `<c r="${cellRef(colIndex, rowNumber)}" t="inlineStr" s="${style}"><is><t>${xmlEscape(row[header] ?? "")}</t></is></c>`;
    }).join("");
    return `<row r="${rowNumber}" ht="${suggestRowHeight(row)}" customHeight="1">${cells}</row>`;
  }).join("");
  const lastRow = Math.max(rows.length + 1, 1);
  const lastCol = columnName(headers.length - 1);
  return `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData><row r="1" ht="24" customHeight="1">${headerRow}</row>${bodyRows}</sheetData>
<autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}

function buildXlsxStyles() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="10"/><name val="Microsoft YaHei"/></font><font><b/><sz val="10"/><color rgb="FF1D1B18"/><name val="Microsoft YaHei"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F0EC"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFE7E1D8"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function download(type) {
  if (!state.rows.length) return;

  const rows = exportRows();

  const stamp = new Date().toISOString().slice(0, 10);
  if (type === "jsonl") {
    const jsonl = rows.map(row => JSON.stringify(row)).join("\n") + "\n";
    saveBlob(jsonl, `书论归类-${stamp}.jsonl`, "application/jsonl;charset=utf-8");
    announce("已导出 JSONL。");
    return;
  }

  if (type === "excel") {
    const workbook = buildExcelXml(rows);
    saveBlob(workbook, `书论归类-四类分表-${stamp}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    announce("已导出 Excel：按主表、副表、非风格、OCR 四个工作表分组。");
    return;
  }

  const header = Object.keys(rows[0]);
  const groups = groupedRows(rows);
  for (const group of CATEGORY_EXPORTS) {
    const csvRows = groups[group.code] || [];
    const csv = [
      header.join(","),
      ...csvRows.map(row => header.map(key => csvCell(row[key])).join(",")),
    ].join("\n");
    saveBlob(`\uFEFF${csv}`, `书论归类-${group.file}-${stamp}.csv`, "text/csv;charset=utf-8");
  }
  announce("已按四类分别导出 CSV。");
}

function setActiveTab(tabName, updateUrl = true) {
  state.activeTab = tabName;
  updateTabState();
  renderTable();
  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tabName);
    history.pushState({ tab: tabName }, "", url);
  }
}

function updateTabState() {
  document.querySelectorAll(".tab").forEach(tab => {
    const isActive = tab.dataset.tab === state.activeTab;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
    if (isActive) {
      els.content.setAttribute("aria-labelledby", tab.id);
    }
  });
}

function handleTabKeydown(event) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();

  const tabs = [...document.querySelectorAll(".tab")];
  const current = tabs.findIndex(tab => tab.dataset.tab === state.activeTab);
  let next = current;
  if (event.key === "ArrowLeft") next = current <= 0 ? tabs.length - 1 : current - 1;
  if (event.key === "ArrowRight") next = current >= tabs.length - 1 ? 0 : current + 1;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = tabs.length - 1;

  tabs[next].focus();
  setActiveTab(tabs[next].dataset.tab);
}

function getInitialTab() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get("tab");
  return ["all", "main", "review", "no-style", "ocr"].includes(tab) ? tab : "all";
}

function inferPage(name) {
  const match = name.match(/page[_-]?(\d+)/i) || name.match(/(\d+)/);
  return match ? `page_${match[1]}` : "";
}

function stripExtension(name) {
  return name.replace(/\.[^.]+$/, "");
}

function tabLabel(tabName) {
  return {
    all: "全部",
    main: "主表候选",
    review: "副表待复核",
    "no-style": "非风格/导读",
    ocr: "OCR/版面噪声",
  }[tabName] || "全部";
}

function modeLabel(mode) {
  return {
    strict: "严格",
    balanced: "均衡",
    exploratory: "探索",
  }[mode] || "严格";
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function suggestRowHeight(row) {
  const longest = Math.max(String(row.quote || "").length, String(row.reason || "").length, String(row.review_note || "").length);
  if (longest > 180) return 88;
  if (longest > 90) return 62;
  if (longest > 45) return 42;
  return 24;
}

function cellRef(colIndex, rowNumber) {
  return `${columnName(colIndex)}${rowNumber}`;
}

function columnName(index) {
  let name = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function createZip(files) {
  const encoder = new TextEncoder();
  const fileEntries = Object.entries(files).map(([name, content]) => ({
    name,
    bytes: encoder.encode(content),
  }));
  const chunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const file of fileEntries) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    const local = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, file.bytes.length, true);
    view.setUint32(22, file.bytes.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    chunks.push(local, file.bytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, file.bytes.length, true);
    centralView.setUint32(24, file.bytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);
    offset += local.length + file.bytes.length;
  }

  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, fileEntries.length, true);
  endView.setUint16(10, fileEntries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...chunks, ...centralChunks, end], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function saveBlob(text, name, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${numberFormatter.format(bytes)} B`;
  if (bytes < 1024 * 1024) return `${byteFormatter.format(bytes / 1024)} KB`;
  return `${byteFormatter.format(bytes / 1024 / 1024)} MB`;
}

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

function debounce(fn, delay) {
  let id = 0;
  return (...args) => {
    window.clearTimeout(id);
    id = window.setTimeout(() => fn(...args), delay);
  };
}

function announce(message) {
  els.statusLive.textContent = message;
  els.visibleStatus.textContent = message;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

updateTabState();
render();
