/* ============================== API CLIENT ============================== */
const API = {
  async _fetch(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-json (csv) */ }
    if (!res.ok) {
      const err = new Error((data && (data.error || data.warning)) || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  get(path, query) {
    const qs = query ? '?' + new URLSearchParams(query).toString() : '';
    return this._fetch(path + qs);
  },
  post(path, body) { return this._fetch(path, { method: 'POST', body: JSON.stringify(body || {}) }); },
  put(path, body) { return this._fetch(path, { method: 'PUT', body: JSON.stringify(body || {}) }); },
  patch(path, body) { return this._fetch(path, { method: 'PATCH', body: JSON.stringify(body || {}) }); },
  del(path) { return this._fetch(path, { method: 'DELETE' }); },
};

/* ============================== STATE ============================== */
const state = {
  page: 'dashboard',
  projectId: localStorage.getItem('pco_project_id') || null,
  project: null,
  categories: [],
  rules: [],
  corrections: [],
  settings: { theme: 'light', thresholds: { approve: 85, review: 60 }, includeMainCategoryInPath: true },
  dashboard: null,
  productsView: { products: [], total: 0, page: 1, pageSize: 50 },
  filters: { search: '', status: '', view: '', sort: 'confidence_desc', minConfidence: '', maxConfidence: '' },
  selected: new Set(),
  uploadQueue: [], // { fileName, headers, rows, mapping, otherColumns, duplicateHandling }
  uploadIndex: 0,
  categorySearch: '',
};

/* ============================== TOAST ============================== */
function toast(msg, type = 'info') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : type === 'warn' ? ' warn' : '');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

/* ============================== MODAL ============================== */
function openModal(innerHtml, onMount) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal">${innerHtml}</div></div>`;
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  if (onMount) onMount(root);
}
function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
}

/* ============================== CSV PARSER (client-side) ============================== */
function parseCSVClient(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = []; let field = ''; let inQuotes = false; let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += ch; i++; continue;
    } else {
      if (ch === '"') { inQuotes = true; i++; continue; }
      if (ch === ',') { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += ch; i++; continue;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every(c => c === '')) rows.pop();
  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0].map(h => h.trim());
  const dataRows = rows.slice(1).map(r => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = r[idx] !== undefined ? r[idx] : ''; });
    return obj;
  });
  return { headers, rows: dataRows };
}

/* ============================== CATEGORY TREE HELPERS ============================== */
function flattenCategories(categories) {
  const out = [];
  function walk(node, chain) {
    const entry = { node, chain: [...chain, node] };
    out.push(entry);
    for (const c of node.children || []) walk(c, entry.chain);
  }
  for (const top of categories) walk(top, []);
  return out;
}
function findCategoryById(id) {
  return flattenCategories(state.categories).find(e => e.node.id === id);
}

/* ============================== INIT / LOAD ============================== */
async function loadGlobalData() {
  const [catRes, rulesRes, settingsRes] = await Promise.all([
    API.get('/api/categories'),
    API.get('/api/rules'),
    API.get('/api/settings'),
  ]);
  state.categories = catRes.categories;
  state.rules = rulesRes.rules;
  state.corrections = rulesRes.corrections;
  state.settings = settingsRes;
  applyTheme(state.settings.theme || 'light');
}

async function loadProject(id) {
  if (!id) { state.project = null; state.projectId = null; return; }
  try {
    const res = await API.get(`/api/projects/${id}`);
    state.project = res.project;
    state.projectId = id;
    localStorage.setItem('pco_project_id', id);
  } catch (e) {
    state.project = null;
    state.projectId = null;
    localStorage.removeItem('pco_project_id');
  }
}

async function refreshDashboard() {
  if (!state.projectId) { state.dashboard = null; return; }
  const res = await API.get(`/api/projects/${state.projectId}/dashboard`);
  state.dashboard = res.dashboard;
}

async function refreshProducts() {
  if (!state.projectId) { state.productsView = { products: [], total: 0, page: 1, pageSize: 50 }; return; }
  const q = { ...state.filters, page: state.productsView.page || 1, pageSize: state.productsView.pageSize || 50 };
  Object.keys(q).forEach(k => { if (q[k] === '' || q[k] === undefined) delete q[k]; });
  const res = await API.get(`/api/projects/${state.projectId}/products`, q);
  state.productsView = { ...res, page: q.page || 1, pageSize: q.pageSize || 50 };
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('theme-toggle').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
}

/* ============================== ROUTER ============================== */
function setActivePage(page) {
  state.page = page;
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.page === page));
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  document.getElementById(`page-${page}`).style.display = 'flex';
  document.getElementById('sidebar').classList.remove('open');
  renderPage(page);
}

async function renderPage(page) {
  const container = document.getElementById(`page-${page}`);
  container.innerHTML = `<div class="empty-state"><div class="icon">&#8635;</div>Loading...</div>`;
  try {
    if (page === 'dashboard') return renderDashboard(container);
    if (page === 'upload') return renderUpload(container);
    if (page === 'review') return renderReview(container);
    if (page === 'categories') return renderCategories(container);
    if (page === 'rules') return renderRules(container);
    if (page === 'projects') return renderProjects(container);
    if (page === 'export') return renderExport(container);
    if (page === 'settings') return renderSettings(container);
  } catch (e) {
    console.error(e);
    container.innerHTML = `<div class="empty-state"><div class="icon">&#9888;</div>Something went wrong: ${escapeHtml(e.message)}</div>`;
  }
}

function updateProjectLabel() {
  document.getElementById('active-project-label').textContent = state.project ? state.project.name : 'No project open';
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ============================== DASHBOARD PAGE ============================== */
async function renderDashboard(container) {
  if (!state.projectId) {
    container.innerHTML = emptyProjectState();
    return;
  }
  await loadProject(state.projectId);
  await refreshDashboard();
  updateProjectLabel();
  const d = state.dashboard || {};
  const total = d.totalProducts || 0;

  container.innerHTML = `
    <div class="page-header">
      <div><h1>Dashboard</h1><p>Overview of ${escapeHtml(state.project.name)}</p></div>
      <div class="flex gap-8">
        <button class="btn" data-nav="upload">Upload Products</button>
        <button class="btn btn-primary" data-nav="review">Review Products</button>
      </div>
    </div>

    <div class="stat-grid">
      ${statCard('Total Products Uploaded', total)}
      ${statCard('Approved', d.approved || 0, 'approved')}
      ${statCard('Needs Review', d.needsReview || 0, 'warn')}
      ${statCard('Out of Scope', d.outOfScope || 0)}
      ${statCard('Unassigned', d.unassigned || 0, 'danger')}
      ${statCard('Duplicate Products', d.duplicateProducts || 0, 'warn')}
      ${statCard('Missing SKUs', d.missingSkus || 0, 'danger')}
      ${statCard('Missing Product Names', d.missingNames || 0, 'danger')}
      ${statCard('Average Confidence', (d.averageConfidence || 0) + '%', 'approved')}
    </div>

    <div class="card">
      <h3>Uploaded Files</h3>
      ${(d.files && d.files.length) ? `
        <div class="table-wrap mt-16"><table class="data-table"><thead><tr><th>File Name</th><th>Rows</th><th>Uploaded</th></tr></thead>
        <tbody>${d.files.map(f => `<tr><td>${escapeHtml(f.fileName)}</td><td>${f.rowCount}</td><td>${new Date(f.uploadedAt).toLocaleString()}</td></tr>`).join('')}</tbody></table></div>
      ` : `<p class="text-soft mt-8">No files uploaded yet. Head to Upload Products to get started.</p>`}
    </div>
  `;
  container.querySelectorAll('[data-nav]').forEach(btn => btn.addEventListener('click', () => setActivePage(btn.dataset.nav)));
}

function statCard(label, value, kind) {
  const cls = kind === 'approved' ? 'stat-approved' : kind === 'warn' ? 'stat-warn' : kind === 'danger' ? 'stat-danger' : '';
  return `<div class="stat-card ${cls}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div></div>`;
}

function emptyProjectState() {
  return `
    <div class="page-header"><div><h1>Dashboard</h1><p>Get started by creating or opening a project.</p></div></div>
    <div class="card empty-state">
      <div class="icon">&#128193;</div>
      <h3>No project open yet</h3>
      <p class="text-soft mt-8">Create a project to start uploading and organizing your product spreadsheets.</p>
      <button class="btn btn-primary mt-16" id="empty-create-project">Create New Project</button>
    </div>
  `;
}

/* ============================== UPLOAD PAGE ============================== */
async function renderUpload(container) {
  if (!state.projectId) { container.innerHTML = emptyProjectState(); bindEmptyState(container); return; }
  await loadProject(state.projectId);
  updateProjectLabel();

  if (state.uploadQueue.length > 0 && state.uploadIndex < state.uploadQueue.length) {
    return renderColumnMapping(container);
  }

  const selectedIds = new Set(state.project.selectedCategoryIds || []);
  const topCategories = state.categories.filter(c => !c.disabled);

  container.innerHTML = `
    <div class="page-header">
      <div><h1>Upload Products</h1><p>Select the categories to organize into, then upload your spreadsheet.</p></div>
    </div>

    <div class="card">
      <div class="flex justify-between items-center">
        <h3>1. Select Categories</h3>
        <div class="flex gap-8">
          <button class="btn btn-sm" id="btn-manage-categories">Manage Categories</button>
          <button class="btn btn-sm btn-primary" id="btn-create-category">+ Create New Category</button>
        </div>
      </div>
      <div class="field mt-16" style="max-width:320px;">
        <input type="search" id="cat-search" placeholder="Search categories..." value="${escapeHtml(state.categorySearch)}" />
      </div>
      <div class="chip-grid mt-16" id="chip-grid">
        ${topCategories
          .filter(c => !state.categorySearch || c.name.toLowerCase().includes(state.categorySearch.toLowerCase()))
          .map(c => `<div class="chip ${selectedIds.has(c.id) ? 'selected' : ''}" data-id="${c.id}">${escapeHtml(c.name)}</div>`).join('')}
      </div>
      <p class="hint mt-8">Only products matching a selected category will be organized. Everything else is placed under "Out of Scope".</p>
      <button class="btn btn-primary mt-16" id="btn-save-categories">Save Category Selection</button>
    </div>

    <div class="card">
      <h3>2. Upload Spreadsheet</h3>
      <div class="dropzone mt-16" id="dropzone">
        <div class="dropzone-icon">&#8593;</div>
        <div><strong>Drag & drop CSV files here</strong></div>
        <div class="text-soft text-sm mt-8">or click to browse — you can select one or multiple files</div>
        <input type="file" id="file-input" accept=".csv" multiple style="display:none;" />
      </div>
      <div id="upload-progress" class="mt-16"></div>
    </div>
  `;

  container.querySelector('#cat-search').addEventListener('input', (e) => {
    state.categorySearch = e.target.value;
    renderUpload(container);
  });
  container.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => chip.classList.toggle('selected'));
  });
  container.querySelector('#btn-save-categories').addEventListener('click', async () => {
    const ids = Array.from(container.querySelectorAll('.chip.selected')).map(c => c.dataset.id);
    await API.put(`/api/projects/${state.projectId}/settings`, { selectedCategoryIds: ids });
    toast('Category selection saved.');
    await loadProject(state.projectId);
  });
  container.querySelector('#btn-create-category').addEventListener('click', () => openCreateCategoryModal(() => renderUpload(container)));
  container.querySelector('#btn-manage-categories').addEventListener('click', () => setActivePage('categories'));

  const dropzone = container.querySelector('#dropzone');
  const fileInput = container.querySelector('#file-input');
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault(); dropzone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files, container);
  });
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files, container));
}

function bindEmptyState(container) {
  const btn = container.querySelector('#empty-create-project');
  if (btn) btn.addEventListener('click', () => openCreateProjectModal());
}

async function handleFiles(fileList, container) {
  const files = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.csv'));
  if (files.length === 0) { toast('Please select CSV files.', 'warn'); return; }

  const progressEl = container.querySelector('#upload-progress');
  progressEl.innerHTML = progressBarHtml('Reading files...', 10);

  const queue = [];
  for (const file of files) {
    const text = await file.text();
    const { headers, rows } = parseCSVClient(text);
    if (headers.length === 0) { toast(`${file.name} appears to be empty.`, 'warn'); continue; }
    const detect = await API.post(`/api/projects/${state.projectId}/detect-columns`, { headers });
    queue.push({
      fileName: file.name, headers, rows,
      mapping: detect.mapping, otherColumns: detect.otherColumns,
      duplicateHandling: 'flag',
    });
  }
  if (queue.length === 0) { progressEl.innerHTML = ''; return; }
  state.uploadQueue = queue;
  state.uploadIndex = 0;
  renderUpload(document.getElementById('page-upload'));
}

function progressBarHtml(label, pct) {
  return `<div class="progress-wrap"><div class="progress-bar" style="width:${pct}%"></div></div><div class="progress-label">${escapeHtml(label)}</div>`;
}

function renderColumnMapping(container) {
  const file = state.uploadQueue[state.uploadIndex];
  const fieldDefs = [
    ['sku', 'SKU'], ['productName', 'Product Name'], ['description', 'Description'],
    ['shortDescription', 'Short Description'], ['supplierCategory', 'Supplier Category'], ['productType', 'Product Type'],
    ['brand', 'Brand'], ['tags', 'Tags / Keywords'], ['material', 'Material'], ['size', 'Size'],
    ['color', 'Color'], ['variant', 'Variant'], ['imageUrl', 'Image URL'], ['productUrl', 'Product URL'], ['price', 'Price'],
  ];

  container.innerHTML = `
    <div class="page-header">
      <div><h1>Map Columns</h1><p>File ${state.uploadIndex + 1} of ${state.uploadQueue.length}: <strong>${escapeHtml(file.fileName)}</strong> (${file.rows.length} rows)</p></div>
    </div>
    <div class="card">
      <h3>Confirm which column contains each field</h3>
      <p class="hint mt-8">We never use the description column as the product name. Leave a field blank if this file doesn't have it.</p>
      <div class="field-row mt-16" id="mapping-fields">
        ${fieldDefs.map(([key, label]) => `
          <div class="field">
            <label>${label}</label>
            <select data-field="${key}">
              <option value="">-- Not in this file --</option>
              ${file.headers.map(h => `<option value="${escapeHtml(h)}" ${file.mapping[key] === h ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}
            </select>
          </div>
        `).join('')}
      </div>
      <div class="divider"></div>
      <div class="field" style="max-width:340px;">
        <label>If duplicate SKUs or products are found</label>
        <select id="dup-handling">
          <option value="flag" ${file.duplicateHandling === 'flag' ? 'selected' : ''}>Flag them for review (keep all rows)</option>
          <option value="remove" ${file.duplicateHandling === 'remove' ? 'selected' : ''}>Remove duplicate rows automatically</option>
          <option value="ignore" ${file.duplicateHandling === 'ignore' ? 'selected' : ''}>Ignore — keep as-is, don't flag</option>
        </select>
      </div>
      <div class="mt-16"><strong>Unmapped columns preserved as-is:</strong> <span class="text-soft">${file.otherColumns.join(', ') || 'None'}</span></div>
      <div class="flex gap-8 mt-16">
        <button class="btn" id="btn-cancel-mapping">Cancel Upload</button>
        <button class="btn btn-primary" id="btn-confirm-mapping">Import This File</button>
      </div>
      <div id="mapping-progress" class="mt-16"></div>
    </div>
  `;

  container.querySelector('#btn-cancel-mapping').addEventListener('click', () => {
    state.uploadQueue = []; state.uploadIndex = 0;
    renderUpload(container);
  });

  container.querySelector('#btn-confirm-mapping').addEventListener('click', async () => {
    const mapping = {};
    container.querySelectorAll('#mapping-fields select').forEach(sel => { mapping[sel.dataset.field] = sel.value || null; });
    if (mapping.productName && mapping.description && mapping.productName === mapping.description) {
      toast('Product Name and Description cannot be the same column.', 'error');
      return;
    }
    const duplicateHandling = container.querySelector('#dup-handling').value;
    const progressEl = container.querySelector('#mapping-progress');
    const steps = ['Uploading files...', 'Reading spreadsheet columns...', 'Analyzing products...', 'Assigning categories...', 'Checking duplicates...', 'Preparing results...'];
    for (let i = 0; i < steps.length; i++) {
      progressEl.innerHTML = progressBarHtml(steps[i], Math.round(((i + 1) / (steps.length + 1)) * 100));
      await new Promise(r => setTimeout(r, 120));
    }
    try {
      const res = await API.post(`/api/projects/${state.projectId}/import`, {
        fileName: file.fileName, headers: file.headers, rows: file.rows, mapping, otherColumns: file.otherColumns, duplicateHandling,
      });
      progressEl.innerHTML = progressBarHtml('Processing complete.', 100);
      toast(`Imported ${res.imported} products from ${file.fileName}.`);
      state.uploadIndex++;
      if (state.uploadIndex >= state.uploadQueue.length) {
        state.uploadQueue = []; state.uploadIndex = 0;
        setActivePage('review');
      } else {
        renderUpload(container);
      }
    } catch (e) {
      toast('Import failed: ' + e.message, 'error');
    }
  });
}

/* ============================== REVIEW PAGE ============================== */
async function renderReview(container) {
  if (!state.projectId) { container.innerHTML = emptyProjectState(); bindEmptyState(container); return; }
  await refreshProducts();
  updateProjectLabel();
  const view = state.productsView;
  const flat = flattenCategories(state.categories);

  container.innerHTML = `
    <div class="page-header">
      <div><h1>Review Products</h1><p>${view.total} product${view.total === 1 ? '' : 's'} found</p></div>
    </div>

    <div class="card card-tight">
      <div class="toolbar">
        <div class="field"><input type="search" id="f-search" placeholder="Search SKU, name, keyword..." value="${escapeHtml(state.filters.search)}" /></div>
        <div class="field"><select id="f-status"><option value="">All Statuses</option>${['Approved', 'Needs Review', 'Out of Scope', 'Unassigned'].map(s => `<option ${state.filters.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="field"><select id="f-sort">
          <option value="confidence_desc" ${state.filters.sort === 'confidence_desc' ? 'selected' : ''}>Confidence: High to Low</option>
          <option value="confidence_asc" ${state.filters.sort === 'confidence_asc' ? 'selected' : ''}>Confidence: Low to High</option>
          <option value="name_asc" ${state.filters.sort === 'name_asc' ? 'selected' : ''}>Name: A to Z</option>
        </select></div>
        <div class="toolbar-right">
          <button class="btn btn-sm ${state.filters.view === 'missing_sku' ? 'btn-primary' : ''}" data-view="missing_sku">Missing SKUs</button>
          <button class="btn btn-sm ${state.filters.view === 'duplicates' ? 'btn-primary' : ''}" data-view="duplicates">Duplicates</button>
          <button class="btn btn-sm ${state.filters.view === '' ? 'btn-primary' : ''}" data-view="">All</button>
        </div>
      </div>
    </div>

    <div class="card card-tight" id="bulk-bar" style="display:none;">
      <div class="toolbar">
        <span id="bulk-count" class="text-sm text-soft"></span>
        <div class="toolbar-right">
          <button class="btn btn-sm" data-bulk="approve">Approve Selected</button>
          <button class="btn btn-sm" data-bulk="needs_review">Needs Review</button>
          <button class="btn btn-sm" data-bulk="out_of_scope">Out of Scope</button>
          <button class="btn btn-sm" data-bulk="unassigned">Unassigned</button>
          <button class="btn btn-sm" data-bulk="reclassify">Reclassify</button>
          <button class="btn btn-sm btn-danger" data-bulk="delete">Delete</button>
          <button class="btn btn-sm" id="btn-export-selected">Export Selected</button>
        </div>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead><tr>
          <th style="width:30px;"><input type="checkbox" id="select-all" /></th>
          <th>#</th><th>SKU</th><th>Product Name</th><th>Supplier Category</th>
          <th>Recommended Category</th><th>Confidence</th><th>Status</th><th>Reason</th><th>Actions</th>
        </tr></thead>
        <tbody id="review-tbody">
          ${view.products.map((p, i) => reviewRow(p, i, view)).join('') || `<tr><td colspan="9" class="empty-state">No products match these filters.</td></tr>`}
        </tbody>
      </table>
    </div>
    <div class="flex justify-between items-center">
      <span class="text-soft text-sm">Page ${view.page} — showing ${view.products.length} of ${view.total}</span>
      <div class="flex gap-8">
        <button class="btn btn-sm" id="btn-prev-page" ${view.page <= 1 ? 'disabled' : ''}>Previous</button>
        <button class="btn btn-sm" id="btn-next-page" ${(view.page * view.pageSize) >= view.total ? 'disabled' : ''}>Next</button>
      </div>
    </div>
  `;

  container.querySelector('#f-search').addEventListener('input', debounce((e) => { state.filters.search = e.target.value; state.productsView.page = 1; renderReview(container); }, 300));
  container.querySelector('#f-status').addEventListener('change', (e) => { state.filters.status = e.target.value; state.productsView.page = 1; renderReview(container); });
  container.querySelector('#f-sort').addEventListener('change', (e) => { state.filters.sort = e.target.value; renderReview(container); });
  container.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => { state.filters.view = btn.dataset.view; state.productsView.page = 1; renderReview(container); }));
  container.querySelector('#btn-prev-page').addEventListener('click', () => { state.productsView.page = Math.max(1, view.page - 1); renderReview(container); });
  container.querySelector('#btn-next-page').addEventListener('click', () => { state.productsView.page = view.page + 1; renderReview(container); });

  container.querySelector('#select-all').addEventListener('change', (e) => {
    view.products.forEach(p => { e.target.checked ? state.selected.add(p.id) : state.selected.delete(p.id); });
    renderReview(container);
  });
  container.querySelectorAll('.row-check').forEach(cb => {
    cb.addEventListener('change', (e) => {
      e.target.checked ? state.selected.add(cb.dataset.id) : state.selected.delete(cb.dataset.id);
      updateBulkBar(container);
    });
  });
  container.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', () => handleRowAction(btn.dataset.action, btn.dataset.id, container));
  });
  container.querySelectorAll('[data-bulk]').forEach(btn => {
    btn.addEventListener('click', () => handleBulkAction(btn.dataset.bulk, container));
  });
  const exportSelBtn = container.querySelector('#btn-export-selected');
  if (exportSelBtn) exportSelBtn.addEventListener('click', () => {
    const ids = Array.from(state.selected).join(',');
    window.open(`/api/projects/${state.projectId}/products/export?scope=selected&ids=${encodeURIComponent(ids)}`, '_blank');
  });

  updateBulkBar(container);
}

function reviewRow(p, i, view) {
  const badgeClass = { 'Approved': 'badge-approved', 'Needs Review': 'badge-review', 'Out of Scope': 'badge-scope', 'Unassigned': 'badge-unassigned' }[p.status] || 'badge-scope';
  const confColor = p.confidence >= 85 ? 'var(--accent)' : p.confidence >= 60 ? 'var(--warn)' : 'var(--danger)';
  const flags = [];
  if (p.isMissingSku) flags.push('Missing SKU');
  if (p.isMissingName) flags.push('Missing Name');
  if (p.isDuplicateSku) flags.push('Duplicate SKU');
  if (p.isDuplicateProduct) flags.push('Duplicate Product');
  return `<tr>
    <td><input type="checkbox" class="row-check" data-id="${p.id}" ${state.selected.has(p.id) ? 'checked' : ''} /></td>
    <td>${(view.page - 1) * view.pageSize + i + 1}</td>
    <td class="prod-sku">${escapeHtml(p.sku) || '<span class="text-soft">—</span>'}</td>
    <td class="prod-name">${escapeHtml(p.productName) || '<span class="text-soft">—</span>'}${flags.length ? `<div class="text-sm" style="color:var(--danger)">${flags.join(', ')}</div>` : ''}</td>
    <td class="text-soft">${escapeHtml(p.supplierCategory)}</td>
    <td class="cat-path">${escapeHtml(p.recommendedCategoryPathString) || '—'}</td>
    <td><div class="conf-cell"><div class="conf-track"><div class="conf-fill" style="width:${p.confidence}%;background:${confColor}"></div></div><span class="conf-num">${p.confidence}%</span></div></td>
    <td><span class="badge ${badgeClass}"><span class="badge-dot"></span>${p.status}</span></td>
    <td class="reason-text">${escapeHtml(p.reason)}</td>
    <td class="row-actions">
      <button class="btn btn-sm btn-ghost" data-action="view" data-id="${p.id}" title="View details">View</button>
      <button class="btn btn-sm btn-ghost" data-action="edit" data-id="${p.id}" title="Edit category">Edit</button>
    </td>
  </tr>`;
}

function updateBulkBar(container) {
  const bar = container.querySelector('#bulk-bar');
  const count = container.querySelector('#bulk-count');
  if (state.selected.size > 0) {
    bar.style.display = 'block';
    count.textContent = `${state.selected.size} selected`;
  } else {
    bar.style.display = 'none';
  }
}

async function handleBulkAction(action, container) {
  if (state.selected.size === 0) return;
  const ids = Array.from(state.selected);
  if (action === 'reclassify') {
    await API.post(`/api/projects/${state.projectId}/products/reclassify`, { productIds: ids });
    toast('Reclassified selected products.');
  } else if (action === 'delete') {
    if (!confirm(`Delete ${ids.length} product(s) from this project? This cannot be undone.`)) return;
    await API.post(`/api/projects/${state.projectId}/products/bulk`, { productIds: ids, action: 'delete' });
    toast('Deleted selected products.');
  } else {
    await API.post(`/api/projects/${state.projectId}/products/bulk`, { productIds: ids, action });
    toast('Updated selected products.');
  }
  state.selected.clear();
  renderReview(container);
}

async function handleRowAction(action, id, container) {
  const p = state.productsView.products.find(x => x.id === id);
  if (!p) return;
  if (action === 'view') return openProductDetailModal(p, container);
  if (action === 'edit') return openCategoryPickerModal(p, container);
}

function openProductDetailModal(p, container) {
  openModal(`
    <h2>${escapeHtml(p.productName) || 'Untitled Product'}</h2>
    <p class="text-soft text-sm">${escapeHtml(p.sku)}</p>
    <div class="divider"></div>
    <div class="field-row">
      <div class="field"><label>Recommended Category</label><div>${escapeHtml(p.recommendedCategoryPathString) || '—'}</div></div>
      <div class="field"><label>Confidence</label><div>${p.confidence}%</div></div>
      <div class="field"><label>Status</label><div>${p.status}</div></div>
    </div>
    <div class="field mt-16"><label>Classification Reason</label><div class="text-sm">${escapeHtml(p.reason) || '—'}</div></div>
    <div class="field mt-16"><label>Matched Keywords</label><div class="text-sm">${(p.matchedKeywords || []).join(', ') || '—'}</div></div>
    <div class="field-row mt-16">
      <div class="field"><label>Description</label><div class="text-sm">${escapeHtml(p.description) || '—'}</div></div>
      <div class="field"><label>Supplier Category</label><div class="text-sm">${escapeHtml(p.supplierCategory) || '—'}</div></div>
    </div>
    <div class="field mt-16"><label>Image</label>
      ${p.imageUrl ? `<img src="${escapeHtml(p.imageUrl)}" style="max-width:100%;border-radius:8px;" onerror="this.outerHTML='<div class=\\'text-soft text-sm\\'>Image unavailable</div>'" />` : `<div class="text-soft text-sm">No image URL provided</div>`}
    </div>
    ${p.productUrl ? `<div class="mt-16"><a href="${escapeHtml(p.productUrl)}" target="_blank" rel="noopener">Open Product URL &#8594;</a></div>` : ''}
    <div class="modal-actions">
      <button class="btn" id="modal-close">Close</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-close').addEventListener('click', closeModal);
  });
}

function openCategoryPickerModal(p, container) {
  const flat = flattenCategories(state.categories).filter(e => !e.node.disabled);
  const selectedIds = new Set(state.project.selectedCategoryIds || []);
  const relevant = flat.filter(e => selectedIds.has(e.chain[0].id));
  openModal(`
    <h2>Edit Category</h2>
    <p class="text-soft text-sm">${escapeHtml(p.productName)}</p>
    <div class="field mt-16">
      <label>Choose the correct category</label>
      <select id="cat-picker">
        <option value="">Out of Scope</option>
        ${relevant.map(e => `<option value="${e.node.id}" ${p.leafCategoryId === e.node.id ? 'selected' : ''}>${e.chain.map(n => n.name).join(' > ')}</option>`).join('')}
      </select>
    </div>
    <p class="hint mt-8">This correction will be saved so future similar products classify correctly.</p>
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-save">Save Correction</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#modal-save').addEventListener('click', async () => {
      const val = root.querySelector('#cat-picker').value;
      if (!val) {
        await API.patch(`/api/projects/${state.projectId}/products/${p.id}`, { status: 'Out of Scope', recommendedCategoryPath: [], recommendedCategoryPathString: '', leafCategoryId: null });
      } else {
        const entry = flat.find(e => e.node.id === val);
        const path = entry.chain.map(n => n.name);
        await API.patch(`/api/projects/${state.projectId}/products/${p.id}`, {
          status: 'Approved', recommendedCategoryPath: path, recommendedCategoryPathString: path.join(' > '), leafCategoryId: val,
        });
      }
      toast('Category updated.');
      closeModal();
      renderReview(container);
    });
  });
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* ============================== CATEGORIES PAGE ============================== */
async function renderCategories(container) {
  const search = state.categorySearch.toLowerCase();
  function matches(node) {
    if (!search) return true;
    if (node.name.toLowerCase().includes(search)) return true;
    return (node.children || []).some(matches);
  }
  const visible = state.categories.filter(matches);

  container.innerHTML = `
    <div class="page-header">
      <div><h1>Categories</h1><p>Manage your category structure, keywords, and rules.</p></div>
      <div class="flex gap-8">
        <button class="btn" id="btn-import-cat">Import Category List</button>
        <button class="btn" id="btn-export-cat">Export Categories</button>
        <button class="btn btn-primary" id="btn-new-cat">+ Create New Category</button>
      </div>
    </div>
    <div class="field" style="max-width:320px;"><input type="search" id="cat-page-search" placeholder="Search categories..." value="${escapeHtml(state.categorySearch)}" /></div>
    <div class="card">
      ${visible.map(node => renderCategoryNode(node, 0)).join('') || `<div class="empty-state">No categories match your search.</div>`}
    </div>
  `;

  container.querySelector('#cat-page-search').addEventListener('input', debounce((e) => { state.categorySearch = e.target.value; renderCategories(container); }, 250));
  container.querySelector('#btn-new-cat').addEventListener('click', () => openCreateCategoryModal(() => renderCategories(container)));
  container.querySelector('#btn-export-cat').addEventListener('click', () => window.open('/api/categories/export', '_blank'));
  container.querySelector('#btn-import-cat').addEventListener('click', () => openImportCategoryModal(() => renderCategories(container)));

  container.querySelectorAll('[data-cat-action]').forEach(btn => {
    btn.addEventListener('click', () => handleCategoryAction(btn.dataset.catAction, btn.dataset.id, container));
  });
}

function renderCategoryNode(node, depth) {
  const kwCount = (node.keywords.positive || []).length + (node.keywords.synonyms || []).length;
  return `
    <div class="tree-node" style="padding-left:${depth * 18}px;">
      <div class="category-row">
        <div>
          <strong style="${node.disabled ? 'opacity:0.5;text-decoration:line-through;' : ''}">${escapeHtml(node.name)}</strong>
          <span class="text-soft text-sm"> — ${kwCount} keyword${kwCount === 1 ? '' : 's'}${node.isDefault ? '' : ' · custom'}</span>
          ${node.description ? `<div class="text-soft text-sm">${escapeHtml(node.description)}</div>` : ''}
        </div>
        <div class="row-actions">
          <button class="btn btn-sm btn-ghost" data-cat-action="add-child" data-id="${node.id}">+ Subcategory</button>
          <button class="btn btn-sm btn-ghost" data-cat-action="edit" data-id="${node.id}">Edit</button>
          <button class="btn btn-sm btn-ghost" data-cat-action="${node.disabled ? 'enable' : 'disable'}" data-id="${node.id}">${node.disabled ? 'Enable' : 'Disable'}</button>
          ${!node.isDefault ? `<button class="btn btn-sm btn-ghost" data-cat-action="delete" data-id="${node.id}">Delete</button>` : ''}
        </div>
      </div>
      ${(node.children || []).map(c => renderCategoryNode(c, depth + 1)).join('')}
    </div>
  `;
}

async function handleCategoryAction(action, id, container) {
  if (action === 'edit') return openEditCategoryModal(id, () => renderCategories(container));
  if (action === 'add-child') return openCreateCategoryModal(() => renderCategories(container), id);
  if (action === 'disable') {
    await API.post(`/api/categories/${id}/disable`, { disabled: true });
    await loadGlobalData(); toast('Category disabled.'); renderCategories(container);
  }
  if (action === 'enable') {
    await API.post(`/api/categories/${id}/disable`, { disabled: false });
    await loadGlobalData(); toast('Category enabled.'); renderCategories(container);
  }
  if (action === 'delete') {
    if (!confirm('Delete this custom category permanently? Products already assigned to it will keep their existing label.')) return;
    try {
      await API.del(`/api/categories/${id}`);
      await loadGlobalData(); toast('Category deleted.'); renderCategories(container);
    } catch (e) { toast(e.message, 'error'); }
  }
}

function keywordTextareaValue(list) { return (list || []).join(', '); }
function parseKeywordInput(value) { return value.split(',').map(s => s.trim()).filter(Boolean); }

function openCreateCategoryModal(onDone, parentId) {
  const parentName = parentId ? findCategoryById(parentId)?.node.name : null;
  openModal(`
    <h2>Create New Category</h2>
    ${parentName ? `<p class="text-soft text-sm">Adding under: ${escapeHtml(parentName)}</p>` : ''}
    <div id="dup-warning"></div>
    <div class="field mt-16"><label>Category Name</label><input type="text" id="new-cat-name" /></div>
    <div class="field mt-16"><label>Description</label><textarea id="new-cat-desc"></textarea></div>
    <div class="field mt-16"><label>Positive Keywords (comma-separated)</label><textarea id="new-cat-pos" placeholder="e.g. dog brush, deshedding tool"></textarea></div>
    <div class="field mt-16"><label>Synonyms / Related Words</label><textarea id="new-cat-syn"></textarea></div>
    <div class="field mt-16"><label>Negative Keywords</label><textarea id="new-cat-neg" placeholder="Words that argue against this category"></textarea></div>
    <div class="field mt-16"><label>Conflicting Keywords</label><textarea id="new-cat-conf" placeholder="Words that indicate a different scope entirely (e.g. 'cat food' under Dog Products)"></textarea></div>
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-save">Save Category</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#modal-save').addEventListener('click', () => saveNewCategory(root, parentId, onDone, false));
  });
}

async function saveNewCategory(root, parentId, onDone, force) {
  const name = root.querySelector('#new-cat-name').value.trim();
  if (!name) { toast('Category name is required.', 'error'); return; }
  const payload = {
    name,
    description: root.querySelector('#new-cat-desc').value,
    positive: parseKeywordInput(root.querySelector('#new-cat-pos').value),
    synonyms: parseKeywordInput(root.querySelector('#new-cat-syn').value),
    negative: parseKeywordInput(root.querySelector('#new-cat-neg').value),
    conflicting: parseKeywordInput(root.querySelector('#new-cat-conf').value),
    parentId: parentId || null,
    force,
  };
  try {
    await API.post('/api/categories', payload);
    await loadGlobalData();
    toast('Category created.');
    closeModal();
    onDone();
  } catch (e) {
    if (e.status === 409 && e.data && e.data.similar) {
      const warnEl = root.querySelector('#dup-warning');
      warnEl.innerHTML = `
        <div class="card-tight" style="background:var(--warn-soft);border-radius:8px;margin-top:10px;">
          <strong>A similar category already exists:</strong>
          <ul>${e.data.similar.map(s => `<li>${escapeHtml(s.path)} (${Math.round(s.similarity * 100)}% similar)</li>`).join('')}</ul>
          <button class="btn btn-sm mt-8" id="force-save">Save Anyway</button>
        </div>`;
      warnEl.querySelector('#force-save').addEventListener('click', () => saveNewCategory(root, parentId, onDone, true));
    } else {
      toast(e.message, 'error');
    }
  }
}

function openEditCategoryModal(id, onDone) {
  const entry = findCategoryById(id);
  if (!entry) return;
  const node = entry.node;
  openModal(`
    <h2>Edit Category</h2>
    <div class="field mt-16"><label>Category Name</label><input type="text" id="edit-cat-name" value="${escapeHtml(node.name)}" ${node.isDefault ? '' : ''} /></div>
    <div class="field mt-16"><label>Description</label><textarea id="edit-cat-desc">${escapeHtml(node.description)}</textarea></div>
    <div class="field mt-16"><label>Positive Keywords</label><textarea id="edit-cat-pos">${keywordTextareaValue(node.keywords.positive)}</textarea></div>
    <div class="field mt-16"><label>Synonyms</label><textarea id="edit-cat-syn">${keywordTextareaValue(node.keywords.synonyms)}</textarea></div>
    <div class="field mt-16"><label>Negative Keywords</label><textarea id="edit-cat-neg">${keywordTextareaValue(node.keywords.negative)}</textarea></div>
    <div class="field mt-16"><label>Conflicting Keywords</label><textarea id="edit-cat-conf">${keywordTextareaValue(node.keywords.conflicting)}</textarea></div>
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-save">Save Changes</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#modal-save').addEventListener('click', async () => {
      await API.put(`/api/categories/${id}`, {
        name: root.querySelector('#edit-cat-name').value.trim(),
        description: root.querySelector('#edit-cat-desc').value,
        keywords: {
          positive: parseKeywordInput(root.querySelector('#edit-cat-pos').value),
          synonyms: parseKeywordInput(root.querySelector('#edit-cat-syn').value),
          negative: parseKeywordInput(root.querySelector('#edit-cat-neg').value),
          conflicting: parseKeywordInput(root.querySelector('#edit-cat-conf').value),
        },
      });
      await loadGlobalData();
      toast('Category updated.');
      closeModal();
      onDone();
    });
  });
}

function openImportCategoryModal(onDone) {
  openModal(`
    <h2>Import Category List</h2>
    <p class="text-soft text-sm">Paste CSV with columns: Main Category, Subcategory, Specific Category, Description, Positive Keywords, Synonyms, Negative Keywords, Conflicting Keywords (multiple keywords separated by ; or |)</p>
    <div class="field mt-16"><textarea id="import-csv-text" style="min-height:180px;font-family:monospace;font-size:12px;"></textarea></div>
    <div class="field mt-16"><label>Or choose a file</label><input type="file" id="import-csv-file" accept=".csv" /></div>
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-save">Import</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#import-csv-file').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (f) root.querySelector('#import-csv-text').value = await f.text();
    });
    root.querySelector('#modal-save').addEventListener('click', async () => {
      const csvText = root.querySelector('#import-csv-text').value;
      if (!csvText.trim()) { toast('Please paste or choose a CSV file.', 'error'); return; }
      const res = await API.post('/api/categories/import', { csvText });
      await loadGlobalData();
      toast(`Imported: ${res.created} new categories, ${res.updated} rows processed.`);
      closeModal();
      onDone();
    });
  });
}

/* ============================== RULES / LEARNING CENTER PAGE ============================== */
async function renderRules(container) {
  const flat = flattenCategories(state.categories);
  container.innerHTML = `
    <div class="page-header">
      <div><h1>Classification Rules</h1><p>Review learned corrections and manage keyword rules.</p></div>
      <div class="flex gap-8">
        <button class="btn" id="btn-export-rules">Export Rules</button>
        <button class="btn btn-danger" id="btn-reset-rules">Reset All Learned Data</button>
        <button class="btn btn-primary" id="btn-add-rule">+ Add Rule</button>
      </div>
    </div>

    <div class="card">
      <h3>Keyword Rules (${state.rules.length})</h3>
      <div class="table-wrap mt-16">
        <table class="data-table">
          <thead><tr><th>Keyword</th><th>Category</th><th>Enabled</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.rules.map(r => {
              const entry = flat.find(e => e.node.id === r.categoryId);
              return `<tr>
                <td>${escapeHtml(r.keyword)}</td>
                <td>${entry ? escapeHtml(entry.chain.map(n => n.name).join(' > ')) : '<span class="text-soft">Unknown</span>'}</td>
                <td><input type="checkbox" data-rule-toggle="${r.id}" ${r.enabled !== false ? 'checked' : ''}/></td>
                <td><button class="btn btn-sm btn-ghost" data-rule-delete="${r.id}">Delete</button></td>
              </tr>`;
            }).join('') || `<tr><td colspan="4" class="empty-state">No keyword rules yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>Learned Corrections (${state.corrections.length})</h3>
      <p class="hint">These are automatically saved whenever you correct a recommended category during review.</p>
      <div class="table-wrap mt-16">
        <table class="data-table">
          <thead><tr><th>Product Name</th><th>Supplier Category</th><th>Corrected To</th><th>Date</th></tr></thead>
          <tbody>
            ${state.corrections.slice().reverse().slice(0, 100).map(c => `
              <tr><td>${escapeHtml(c.productName)}</td><td>${escapeHtml(c.supplierCategory)}</td><td>${escapeHtml((c.categoryPath || []).join(' > '))}</td><td>${new Date(c.createdAt).toLocaleDateString()}</td></tr>
            `).join('') || `<tr><td colspan="4" class="empty-state">No corrections learned yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#btn-export-rules').addEventListener('click', () => window.open('/api/rules/export', '_blank'));
  container.querySelector('#btn-reset-rules').addEventListener('click', async () => {
    if (!confirm('This will permanently delete all learned rules and corrections. Continue?')) return;
    await API.post('/api/rules/reset');
    await loadGlobalData();
    toast('Learned data reset.');
    renderRules(container);
  });
  container.querySelector('#btn-add-rule').addEventListener('click', () => openAddRuleModal(() => renderRules(container)));
  container.querySelectorAll('[data-rule-toggle]').forEach(cb => {
    cb.addEventListener('change', async () => {
      await API.post(`/api/rules/${cb.dataset.ruleToggle}/toggle`, { enabled: cb.checked });
      await loadGlobalData();
    });
  });
  container.querySelectorAll('[data-rule-delete]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await API.del(`/api/rules/${btn.dataset.ruleDelete}`);
      await loadGlobalData();
      toast('Rule deleted.');
      renderRules(container);
    });
  });
}

function openAddRuleModal(onDone) {
  const flat = flattenCategories(state.categories).filter(e => !e.node.disabled);
  openModal(`
    <h2>Add Classification Rule</h2>
    <div class="field mt-16"><label>Keyword or Phrase</label><input type="text" id="rule-keyword" /></div>
    <div class="field mt-16"><label>Assign To Category</label>
      <select id="rule-category">${flat.map(e => `<option value="${e.node.id}">${escapeHtml(e.chain.map(n => n.name).join(' > '))}</option>`).join('')}</select>
    </div>
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-save">Save Rule</button>
    </div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#modal-save').addEventListener('click', async () => {
      const keyword = root.querySelector('#rule-keyword').value.trim();
      if (!keyword) { toast('Keyword is required.', 'error'); return; }
      await API.post('/api/rules', { type: 'keyword', keyword, categoryId: root.querySelector('#rule-category').value, enabled: true });
      await loadGlobalData();
      toast('Rule added.');
      closeModal();
      onDone();
    });
  });
}

/* ============================== PROJECTS PAGE ============================== */
async function renderProjects(container) {
  const res = await API.get('/api/projects');
  const projects = res.projects.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  container.innerHTML = `
    <div class="page-header">
      <div><h1>Saved Projects</h1><p>Your work is saved automatically — refreshing the page won't lose progress.</p></div>
      <button class="btn btn-primary" id="btn-new-project">+ New Project</button>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Name</th><th>Products</th><th>Files</th><th>Last Updated</th><th>Actions</th></tr></thead>
        <tbody>
          ${projects.map(p => `
            <tr>
              <td><strong>${escapeHtml(p.name)}</strong>${p.id === state.projectId ? ' <span class="badge badge-approved">Open</span>' : ''}</td>
              <td>${p.productCount}</td>
              <td>${p.fileCount}</td>
              <td>${new Date(p.updatedAt).toLocaleString()}</td>
              <td class="row-actions">
                <button class="btn btn-sm" data-proj-action="open" data-id="${p.id}">Open</button>
                <button class="btn btn-sm btn-ghost" data-proj-action="rename" data-id="${p.id}">Rename</button>
                <button class="btn btn-sm btn-ghost" data-proj-action="duplicate" data-id="${p.id}">Duplicate</button>
                <button class="btn btn-sm btn-ghost" data-proj-action="delete" data-id="${p.id}">Delete</button>
              </td>
            </tr>
          `).join('') || `<tr><td colspan="5" class="empty-state">No projects yet. Create one to get started.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#btn-new-project').addEventListener('click', () => openCreateProjectModal());
  container.querySelectorAll('[data-proj-action]').forEach(btn => {
    btn.addEventListener('click', () => handleProjectAction(btn.dataset.projAction, btn.dataset.id, container));
  });
}

function openCreateProjectModal() {
  openModal(`
    <h2>Create New Project</h2>
    <div class="field mt-16"><label>Project Name</label><input type="text" id="proj-name" placeholder="e.g. Spring Supplier Catalog" /></div>
    <div class="modal-actions"><button class="btn" id="modal-cancel">Cancel</button><button class="btn btn-primary" id="modal-save">Create</button></div>
  `, (root) => {
    root.querySelector('#modal-cancel').addEventListener('click', closeModal);
    root.querySelector('#modal-save').addEventListener('click', async () => {
      const name = root.querySelector('#proj-name').value.trim() || 'Untitled Project';
      const res = await API.post('/api/projects', { name });
      state.projectId = res.project.id;
      localStorage.setItem('pco_project_id', state.projectId);
      closeModal();
      toast('Project created.');
      setActivePage('upload');
    });
  });
}

async function handleProjectAction(action, id, container) {
  if (action === 'open') {
    state.projectId = id;
    localStorage.setItem('pco_project_id', id);
    await loadProject(id);
    toast('Project opened.');
    setActivePage('dashboard');
  }
  if (action === 'rename') {
    const name = prompt('New project name:');
    if (!name) return;
    await API.put(`/api/projects/${id}`, { name });
    toast('Project renamed.');
    renderProjects(container);
  }
  if (action === 'duplicate') {
    await API.post(`/api/projects/${id}/duplicate`);
    toast('Project duplicated.');
    renderProjects(container);
  }
  if (action === 'delete') {
    if (!confirm('Delete this project and all its data permanently?')) return;
    await API.del(`/api/projects/${id}`);
    if (state.projectId === id) { state.projectId = null; localStorage.removeItem('pco_project_id'); }
    toast('Project deleted.');
    renderProjects(container);
  }
}

/* ============================== EXPORT PAGE ============================== */
async function renderExport(container) {
  if (!state.projectId) { container.innerHTML = emptyProjectState(); bindEmptyState(container); return; }
  await refreshDashboard();
  const d = state.dashboard || {};
  const columnOptions = [
    ['recommendedCategory', 'Recommended Category'], ['recommendedCategoryPath', 'Recommended Category Path'],
    ['confidence', 'Confidence Score'], ['status', 'Classification Status'], ['reason', 'Classification Reason'],
    ['matchedKeywords', 'Matched Keywords'], ['dateProcessed', 'Date Processed'], ['manuallyReviewed', 'Manually Reviewed'], ['sourceFile', 'Original File Name'],
  ];
  container.innerHTML = `
    <div class="page-header"><div><h1>Export</h1><p>Download your organized product spreadsheet.</p></div></div>
    <div class="card">
      <h3>Choose a scope</h3>
      <div class="chip-grid mt-16" id="scope-chips">
        ${[
          ['all', `All Results (${d.totalProducts || 0})`], ['approved', `Approved (${d.approved || 0})`],
          ['needs_review', `Needs Review (${d.needsReview || 0})`], ['out_of_scope', `Out of Scope (${d.outOfScope || 0})`],
          ['unassigned', `Unassigned (${d.unassigned || 0})`], ['duplicates', `Duplicates (${d.duplicateProducts || 0})`],
          ['missing_sku', `Missing SKUs (${d.missingSkus || 0})`],
        ].map(([val, label], i) => `<div class="chip ${i === 0 ? 'selected' : ''}" data-scope="${val}">${label}</div>`).join('')}
      </div>
      <div class="divider"></div>
      <div class="checkbox-row"><input type="checkbox" id="simple-export" /><label for="simple-export">Simple export (SKU, Product Name, Category Path only)</label></div>
      <div class="mt-16" id="column-picker">
        <strong class="text-sm">Include columns:</strong>
        <div class="chip-grid mt-8">
          ${columnOptions.map(([val, label]) => `<div class="chip selected" data-col="${val}">${label}</div>`).join('')}
        </div>
      </div>
      <button class="btn btn-primary mt-16" id="btn-download">Download CSV</button>
    </div>
  `;

  let selectedScope = 'all';
  container.querySelectorAll('[data-scope]').forEach(chip => {
    chip.addEventListener('click', () => {
      container.querySelectorAll('[data-scope]').forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
      selectedScope = chip.dataset.scope;
    });
  });
  container.querySelectorAll('[data-col]').forEach(chip => chip.addEventListener('click', () => chip.classList.toggle('selected')));
  container.querySelector('#simple-export').addEventListener('change', (e) => {
    container.querySelector('#column-picker').style.display = e.target.checked ? 'none' : 'block';
  });
  container.querySelector('#btn-download').addEventListener('click', () => {
    const simple = container.querySelector('#simple-export').checked;
    const cols = Array.from(container.querySelectorAll('[data-col].selected')).map(c => c.dataset.col).join(',');
    const params = new URLSearchParams({ scope: selectedScope, simple: simple ? 'true' : 'false' });
    if (!simple) params.set('columns', cols);
    window.open(`/api/projects/${state.projectId}/products/export?${params.toString()}`, '_blank');
  });
}

/* ============================== SETTINGS PAGE ============================== */
async function renderSettings(container) {
  const s = state.settings;
  container.innerHTML = `
    <div class="page-header"><div><h1>Settings</h1><p>Configure confidence thresholds, category path formatting, and appearance.</p></div></div>

    <div class="card">
      <h3>Confidence Thresholds</h3>
      <div class="field-row mt-16">
        <div class="field"><label>Approve at or above (%)</label><input type="number" id="th-approve" value="${s.thresholds.approve}" min="0" max="100" /></div>
        <div class="field"><label>Needs Review at or above (%)</label><input type="number" id="th-review" value="${s.thresholds.review}" min="0" max="100" /></div>
      </div>
      <p class="hint mt-8">Below the "Needs Review" threshold, products are marked Needs Review or Unassigned depending on whether any category signal was found at all.</p>
      <div class="checkbox-row mt-16"><input type="checkbox" id="include-main" ${s.includeMainCategoryInPath ? 'checked' : ''}/><label for="include-main">Include main category name in exported category path</label></div>
      <button class="btn btn-primary mt-16" id="btn-save-settings">Save Settings</button>
    </div>

    <div class="card">
      <h3>Appearance</h3>
      <div class="checkbox-row mt-16"><input type="checkbox" id="dark-mode-toggle" ${s.theme === 'dark' ? 'checked' : ''}/><label for="dark-mode-toggle">Use dark mode</label></div>
    </div>

    <div class="card">
      <h3>Data Privacy</h3>
      <p class="hint">Your product data is processed and stored only on this computer. Nothing is sent to an external service.</p>
      <div class="flex gap-8 mt-16" style="flex-wrap:wrap;">
        <button class="btn btn-danger" id="btn-delete-learned">Delete Learned Classification Data</button>
        <button class="btn btn-danger" id="btn-delete-projects">Delete All Projects</button>
      </div>
    </div>
  `;

  container.querySelector('#btn-save-settings').addEventListener('click', async () => {
    const thresholds = { approve: Number(container.querySelector('#th-approve').value), review: Number(container.querySelector('#th-review').value) };
    const includeMainCategoryInPath = container.querySelector('#include-main').checked;
    await API.put('/api/settings', { thresholds, includeMainCategoryInPath });
    await loadGlobalData();
    toast('Settings saved.');
  });
  container.querySelector('#dark-mode-toggle').addEventListener('change', async (e) => {
    const theme = e.target.checked ? 'dark' : 'light';
    await API.put('/api/settings', { theme });
    state.settings.theme = theme;
    applyTheme(theme);
  });
  container.querySelector('#btn-delete-learned').addEventListener('click', async () => {
    if (!confirm('Permanently delete all learned rules and corrections?')) return;
    await API.post('/api/privacy/delete', { targets: ['learnedData'] });
    await loadGlobalData();
    toast('Learned data deleted.');
  });
  container.querySelector('#btn-delete-projects').addEventListener('click', async () => {
    if (!confirm('Permanently delete ALL projects and uploaded product data? This cannot be undone.')) return;
    await API.post('/api/privacy/delete', { targets: ['projects'] });
    state.projectId = null; state.project = null;
    localStorage.removeItem('pco_project_id');
    toast('All projects deleted.');
    setActivePage('projects');
  });
}

/* ============================== BOOTSTRAP ============================== */
async function init() {
  await loadGlobalData();
  if (state.projectId) await loadProject(state.projectId);

  document.querySelectorAll('.nav-item').forEach(btn => btn.addEventListener('click', () => setActivePage(btn.dataset.page)));
  document.getElementById('theme-toggle').addEventListener('click', async () => {
    const theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    state.settings.theme = theme;
    applyTheme(theme);
    await API.put('/api/settings', { theme });
  });
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  updateProjectLabel();
  setActivePage('dashboard');

  // Delegate the "Create New Project" button in empty states created after initial render
  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'empty-create-project') openCreateProjectModal();
  });
}

init();
