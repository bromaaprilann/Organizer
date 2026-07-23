const crypto = require('crypto');
const store = require('../lib/store');
const { defaultCategories } = require('../lib/defaultCategories');
const catUtils = require('../lib/categoryUtils');
const { classifyProduct } = require('../lib/classifier');
const { parseCSV, writeCSV } = require('../lib/csv');
const { detectColumns } = require('../lib/columnDetector');
const { normalize } = require('../lib/similarity');

const GLOBAL_FILE = 'global.json';
const PROJECTS_INDEX_FILE = 'projects-index.json';

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function defaultGlobal() {
  return {
    categories: JSON.parse(JSON.stringify(defaultCategories)),
    rules: [],
    corrections: [],
    settings: {
      theme: 'light',
      thresholds: { approve: 85, review: 60 },
      includeMainCategoryInPath: true,
    },
  };
}

function readGlobal() {
  return store.readJSON(GLOBAL_FILE, defaultGlobal());
}
function writeGlobal(data) {
  store.writeJSON(GLOBAL_FILE, data);
}

function readProjectsIndex() {
  return store.readJSON(PROJECTS_INDEX_FILE, []);
}
function writeProjectsIndex(idx) {
  store.writeJSON(PROJECTS_INDEX_FILE, idx);
}

function defaultProject(name) {
  const now = new Date().toISOString();
  return {
    id: newId('proj'),
    name: name || 'Untitled Project',
    createdAt: now,
    updatedAt: now,
    selectedCategoryIds: [],
    settings: { thresholds: null, includeMainCategoryInPath: null }, // null = inherit global
    files: [],
    products: [],
  };
}

function projectSummary(p) {
  return {
    id: p.id,
    name: p.name,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    productCount: p.products.length,
    fileCount: p.files.length,
  };
}

function getEffectiveSettings(project, global) {
  return {
    thresholds: project.settings.thresholds || global.settings.thresholds,
    includeMainCategoryInPath:
      project.settings.includeMainCategoryInPath === null || project.settings.includeMainCategoryInPath === undefined
        ? global.settings.includeMainCategoryInPath
        : project.settings.includeMainCategoryInPath,
  };
}

function getSelectedCategoryTrees(project, global) {
  const all = global.categories.filter(c => !c.disabled);
  if (!project.selectedCategoryIds || project.selectedCategoryIds.length === 0) return [];
  return all.filter(c => project.selectedCategoryIds.includes(c.id));
}

// ---------- Field mapping ----------
const MAPPED_FIELD_KEYS = [
  'sku', 'productName', 'description', 'shortDescription', 'supplierCategory', 'productType',
  'brand', 'tags', 'material', 'size', 'color', 'variant', 'imageUrl', 'productUrl', 'price',
];

function buildProductFromRow(row, mapping, otherColumns) {
  const mapped = {};
  for (const key of MAPPED_FIELD_KEYS) {
    const header = mapping[key];
    mapped[key] = header ? (row[header] || '').trim() : '';
  }
  const other = {};
  for (const col of otherColumns || []) other[col] = row[col];
  return { mapped, other, original: row };
}

// ---------- Classification pass for a batch of rows ----------
function classifyAndBuildProducts(project, global, rowsPayload, fileName) {
  const { headers, rows, mapping, otherColumns, duplicateHandling } = rowsPayload;
  const selectedTrees = getSelectedCategoryTrees(project, global);
  const settings = getEffectiveSettings(project, global);

  const existingSkus = new Set(project.products.filter(p => p.sku).map(p => normalize(p.sku)));
  const existingNameKeys = new Set(project.products.map(p => normalize(p.productName + '|' + p.brand)));

  const seenSkuInBatch = new Map(); // sku -> count
  const seenNameInBatch = new Map();

  const results = [];
  let skippedEmpty = 0;
  let removedDuplicates = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const allEmpty = headers.every(h => !row[h] || !String(row[h]).trim());
    if (allEmpty) { skippedEmpty++; continue; }

    const { mapped, other } = buildProductFromRow(row, mapping, otherColumns);
    const skuNorm = mapped.sku ? normalize(mapped.sku) : '';
    const nameKey = normalize(mapped.productName + '|' + mapped.brand);

    const isMissingSku = !mapped.sku;
    const isMissingName = !mapped.productName;

    const priorSkuCount = skuNorm ? (seenSkuInBatch.get(skuNorm) || 0) : 0;
    const priorNameCount = seenNameInBatch.get(nameKey) || 0;
    const isDuplicateSku = !!skuNorm && (priorSkuCount > 0 || existingSkus.has(skuNorm));
    const isDuplicateProduct = !isMissingName && (priorNameCount > 0 || existingNameKeys.has(nameKey));

    if (skuNorm) seenSkuInBatch.set(skuNorm, priorSkuCount + 1);
    if (nameKey) seenNameInBatch.set(nameKey, priorNameCount + 1);

    if (duplicateHandling === 'remove' && (isDuplicateSku || isDuplicateProduct)) {
      removedDuplicates++;
      continue;
    }

    let classification;
    if (selectedTrees.length === 0) {
      classification = {
        status: 'Out of Scope', categoryPath: [], categoryPathString: '', confidence: 0,
        reason: 'No categories were selected for this upload.', matchedKeywords: [], usedPreviousCorrection: false,
      };
    } else {
      classification = classifyProduct(mapped, selectedTrees, {
        rules: global.rules, corrections: global.corrections, thresholds: settings.thresholds,
        includeMainCategoryInPath: settings.includeMainCategoryInPath,
      });
    }

    const product = {
      id: newId('prod'),
      sku: mapped.sku,
      productName: mapped.productName,
      description: mapped.description,
      shortDescription: mapped.shortDescription,
      supplierCategory: mapped.supplierCategory,
      productType: mapped.productType,
      brand: mapped.brand,
      tags: mapped.tags,
      material: mapped.material,
      size: mapped.size,
      color: mapped.color,
      variant: mapped.variant,
      imageUrl: mapped.imageUrl,
      productUrl: mapped.productUrl,
      price: mapped.price,
      otherFields: other,
      sourceFile: fileName,
      dateProcessed: new Date().toISOString(),
      isMissingSku,
      isMissingName,
      isDuplicateSku,
      isDuplicateProduct,
      manuallyReviewed: false,
      status: classification.status,
      recommendedCategoryPath: classification.categoryPath || [],
      recommendedCategoryPathString: classification.categoryPathString || '',
      leafCategoryId: classification.leafCategoryId || null,
      confidence: classification.confidence || 0,
      reason: classification.reason || '',
      matchedKeywords: classification.matchedKeywords || [],
      usedPreviousCorrection: !!classification.usedPreviousCorrection,
      conflictDetected: !!classification.conflictDetected,
    };
    results.push(product);
  }

  return { results, skippedEmpty, removedDuplicates };
}

// ---------- Route handling ----------
async function handleApi(req, res, method, pathname, query, body) {
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const sendCsv = (filename, text) => {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(text);
  };

  try {
    const parts = pathname.split('/').filter(Boolean); // e.g. ['api','projects','id']

    // ---- Settings ----
    if (parts[1] === 'settings') {
      const global = readGlobal();
      if (method === 'GET') return send(200, global.settings);
      if (method === 'PUT') {
        global.settings = { ...global.settings, ...body };
        writeGlobal(global);
        return send(200, global.settings);
      }
    }

    // ---- Categories ----
    if (parts[1] === 'categories') {
      const global = readGlobal();

      if (parts.length === 2) {
        if (method === 'GET') return send(200, { categories: global.categories });
        if (method === 'POST') {
          const { name, description, positive, synonyms, negative, conflicting, parentId, force } = body;
          if (!name || !name.trim()) return send(400, { error: 'Category name is required.' });
          if (!force) {
            const similar = catUtils.findSimilarCategoryNames(global.categories, name);
            if (similar.length > 0) {
              return send(409, { warning: 'similar_category_exists', similar });
            }
          }
          const node = catUtils.createCategory(
            { name: name.trim(), description, positive, synonyms, negative, conflicting, parentId },
            global.categories
          );
          writeGlobal(global);
          return send(201, { category: node });
        }
      }

      if (parts[2] === 'check-duplicate' && method === 'GET') {
        const name = query.name || '';
        const similar = catUtils.findSimilarCategoryNames(global.categories, name, query.excludeId);
        return send(200, { similar });
      }

      if (parts[2] === 'export' && method === 'GET') {
        const rows = catUtils.exportCategoriesToCSVRows(global.categories);
        const headers = ['Main Category', 'Subcategory', 'Specific Category', 'Description', 'Positive Keywords', 'Synonyms', 'Negative Keywords', 'Conflicting Keywords'];
        return sendCsv('categories.csv', writeCSV(headers, rows));
      }

      if (parts[2] === 'import' && method === 'POST') {
        const { csvText } = body;
        const result = catUtils.importCategoriesFromCSV(csvText, global.categories);
        writeGlobal(global);
        return send(200, result);
      }

      if (parts[2] === 'merge' && method === 'POST') {
        const { sourceId, targetId } = body;
        const merged = catUtils.mergeCategories(global.categories, sourceId, targetId);
        writeGlobal(global);
        return send(200, { category: merged });
      }

      if (parts.length === 3 && parts[2]) {
        const id = parts[2];
        if (method === 'PUT') {
          const node = catUtils.updateCategory(global.categories, id, body);
          writeGlobal(global);
          return send(200, { category: node });
        }
        if (method === 'DELETE') {
          catUtils.deleteCategory(global.categories, id);
          writeGlobal(global);
          return send(200, { deleted: true });
        }
      }

      if (parts[3] === 'disable' && method === 'POST') {
        const id = parts[2];
        const node = catUtils.setDisabled(global.categories, id, body.disabled !== false);
        writeGlobal(global);
        return send(200, { category: node });
      }
    }

    // ---- Rules (Learning Center) ----
    if (parts[1] === 'rules') {
      const global = readGlobal();

      if (parts.length === 2) {
        if (method === 'GET') return send(200, { rules: global.rules, corrections: global.corrections });
        if (method === 'POST') {
          const rule = { id: newId('rule'), enabled: true, createdAt: new Date().toISOString(), ...body };
          global.rules.push(rule);
          writeGlobal(global);
          return send(201, { rule });
        }
      }
      if (parts[2] === 'export' && method === 'GET') {
        return send(200, { rules: global.rules, corrections: global.corrections });
      }
      if (parts[2] === 'import' && method === 'POST') {
        const { rules, corrections } = body;
        if (Array.isArray(rules)) global.rules.push(...rules.map(r => ({ ...r, id: r.id || newId('rule') })));
        if (Array.isArray(corrections)) global.corrections.push(...corrections);
        writeGlobal(global);
        return send(200, { imported: true, ruleCount: global.rules.length, correctionCount: global.corrections.length });
      }
      if (parts[2] === 'reset' && method === 'POST') {
        global.rules = [];
        global.corrections = [];
        writeGlobal(global);
        return send(200, { reset: true });
      }
      if (parts.length === 3 && parts[2]) {
        const id = parts[2];
        if (method === 'PUT') {
          const idx = global.rules.findIndex(r => r.id === id);
          if (idx === -1) return send(404, { error: 'Rule not found' });
          global.rules[idx] = { ...global.rules[idx], ...body };
          writeGlobal(global);
          return send(200, { rule: global.rules[idx] });
        }
        if (method === 'DELETE') {
          global.rules = global.rules.filter(r => r.id !== id);
          writeGlobal(global);
          return send(200, { deleted: true });
        }
      }
      if (parts[3] === 'toggle' && method === 'POST') {
        const id = parts[2];
        const idx = global.rules.findIndex(r => r.id === id);
        if (idx === -1) return send(404, { error: 'Rule not found' });
        global.rules[idx].enabled = body.enabled;
        writeGlobal(global);
        return send(200, { rule: global.rules[idx] });
      }
    }

    // ---- Privacy / data deletion ----
    if (parts[1] === 'privacy' && parts[2] === 'delete' && method === 'POST') {
      const targets = body.targets || [];
      const global = readGlobal();
      if (targets.includes('learnedData')) {
        global.rules = [];
        global.corrections = [];
      }
      writeGlobal(global);
      if (targets.includes('projects')) {
        const idx = readProjectsIndex();
        for (const p of idx) store.deleteProjectFile(p.id);
        writeProjectsIndex([]);
      }
      return send(200, { deleted: targets });
    }

    // ---- Projects ----
    if (parts[1] === 'projects') {
      if (parts.length === 2) {
        if (method === 'GET') return send(200, { projects: readProjectsIndex() });
        if (method === 'POST') {
          const project = defaultProject(body.name);
          store.writeProject(project.id, project);
          const idx = readProjectsIndex();
          idx.push(projectSummary(project));
          writeProjectsIndex(idx);
          return send(201, { project });
        }
      }

      const projectId = parts[2];
      if (projectId && parts.length === 3) {
        if (method === 'GET') {
          const project = store.readProject(projectId);
          if (!project) return send(404, { error: 'Project not found' });
          return send(200, { project });
        }
        if (method === 'PUT') {
          const project = store.readProject(projectId);
          if (!project) return send(404, { error: 'Project not found' });
          if (body.name !== undefined) project.name = body.name;
          project.updatedAt = new Date().toISOString();
          store.writeProject(projectId, project);
          const idx = readProjectsIndex().map(p => (p.id === projectId ? projectSummary(project) : p));
          writeProjectsIndex(idx);
          return send(200, { project });
        }
        if (method === 'DELETE') {
          store.deleteProjectFile(projectId);
          writeProjectsIndex(readProjectsIndex().filter(p => p.id !== projectId));
          return send(200, { deleted: true });
        }
      }

      if (projectId && parts[3] === 'duplicate' && method === 'POST') {
        const project = store.readProject(projectId);
        if (!project) return send(404, { error: 'Project not found' });
        const copy = JSON.parse(JSON.stringify(project));
        copy.id = newId('proj');
        copy.name = `${project.name} (Copy)`;
        copy.createdAt = new Date().toISOString();
        copy.updatedAt = copy.createdAt;
        copy.products = copy.products.map(p => ({ ...p, id: newId('prod') }));
        store.writeProject(copy.id, copy);
        const idx = readProjectsIndex();
        idx.push(projectSummary(copy));
        writeProjectsIndex(idx);
        return send(201, { project: copy });
      }

      if (projectId && parts[3] === 'settings' && method === 'PUT') {
        const project = store.readProject(projectId);
        if (!project) return send(404, { error: 'Project not found' });
        if (body.selectedCategoryIds !== undefined) project.selectedCategoryIds = body.selectedCategoryIds;
        if (body.thresholds !== undefined) project.settings.thresholds = body.thresholds;
        if (body.includeMainCategoryInPath !== undefined) project.settings.includeMainCategoryInPath = body.includeMainCategoryInPath;
        project.updatedAt = new Date().toISOString();
        store.writeProject(projectId, project);
        return send(200, { project });
      }

      if (projectId && parts[3] === 'dashboard' && method === 'GET') {
        const project = store.readProject(projectId);
        if (!project) return send(404, { error: 'Project not found' });
        return send(200, { dashboard: buildDashboard(project) });
      }

      if (projectId && parts[3] === 'import' && method === 'POST') {
        const project = store.readProject(projectId);
        if (!project) return send(404, { error: 'Project not found' });
        const global = readGlobal();
        const { fileName } = body;
        const { results, skippedEmpty, removedDuplicates } = classifyAndBuildProducts(project, global, body, fileName);
        project.products.push(...results);
        project.files.push({ fileName, uploadedAt: new Date().toISOString(), rowCount: results.length });
        project.updatedAt = new Date().toISOString();
        store.writeProject(projectId, project);
        const idx = readProjectsIndex().map(p => (p.id === projectId ? projectSummary(project) : p));
        writeProjectsIndex(idx);
        return send(200, {
          imported: results.length,
          skippedEmpty,
          removedDuplicates,
          dashboard: buildDashboard(project),
        });
      }

      if (projectId && parts[3] === 'detect-columns' && method === 'POST') {
        const { headers } = body;
        const detection = detectColumns(headers || []);
        return send(200, detection);
      }

      if (projectId && parts[3] === 'products') {
        const project = store.readProject(projectId);
        if (!project) return send(404, { error: 'Project not found' });

        if (parts.length === 4 && method === 'GET') {
          return send(200, filterSortProducts(project, query));
        }

        if (parts[4] === 'bulk' && method === 'POST') {
          const { productIds, action, payload } = body;
          const global = readGlobal();
          const idSet = new Set(productIds || []);
          for (const p of project.products) {
            if (!idSet.has(p.id)) continue;
            applyBulkAction(p, action, payload, project, global);
          }
          if (action === 'delete') {
            project.products = project.products.filter(p => !p._delete);
          }
          project.updatedAt = new Date().toISOString();
          store.writeProject(projectId, project);
          writeGlobal(global);
          return send(200, { dashboard: buildDashboard(project) });
        }

        if (parts[4] === 'reclassify' && method === 'POST') {
          const global = readGlobal();
          const selectedTrees = getSelectedCategoryTrees(project, global);
          const settings = getEffectiveSettings(project, global);
          const ids = body.productIds && body.productIds.length ? new Set(body.productIds) : null;
          for (const p of project.products) {
            if (ids && !ids.has(p.id)) continue;
            const mapped = extractMappedFromProduct(p);
            const classification = selectedTrees.length
              ? classifyProduct(mapped, selectedTrees, { rules: global.rules, corrections: global.corrections, thresholds: settings.thresholds, includeMainCategoryInPath: settings.includeMainCategoryInPath })
              : { status: 'Out of Scope', categoryPath: [], categoryPathString: '', confidence: 0, reason: 'No categories selected.', matchedKeywords: [] };
            Object.assign(p, {
              status: classification.status,
              recommendedCategoryPath: classification.categoryPath || [],
              recommendedCategoryPathString: classification.categoryPathString || '',
              leafCategoryId: classification.leafCategoryId || null,
              confidence: classification.confidence || 0,
              reason: classification.reason || '',
              matchedKeywords: classification.matchedKeywords || [],
              usedPreviousCorrection: !!classification.usedPreviousCorrection,
              conflictDetected: !!classification.conflictDetected,
            });
          }
          project.updatedAt = new Date().toISOString();
          store.writeProject(projectId, project);
          return send(200, { dashboard: buildDashboard(project) });
        }

        if (parts[4] === 'export' && method === 'GET') {
          return handleExport(project, query, sendCsv, send);
        }

        if (parts[4] && parts.length === 5) {
          const productId = parts[4];
          const idx = project.products.findIndex(p => p.id === productId);
          if (idx === -1) return send(404, { error: 'Product not found' });
          if (method === 'PATCH') {
            const global = readGlobal();
            const p = project.products[idx];
            const before = { categoryPath: p.recommendedCategoryPath, leafCategoryId: p.leafCategoryId };
            Object.assign(p, body);
            p.manuallyReviewed = true;
            // If the user corrected the category, learn from it
            if (body.recommendedCategoryPath && body.leafCategoryId && body.leafCategoryId !== before.leafCategoryId) {
              global.corrections.push({
                id: newId('corr'),
                productName: p.productName,
                supplierCategory: p.supplierCategory,
                categoryNodeId: body.leafCategoryId,
                categoryPath: body.recommendedCategoryPath,
                createdAt: new Date().toISOString(),
              });
              writeGlobal(global);
            }
            project.updatedAt = new Date().toISOString();
            store.writeProject(projectId, project);
            return send(200, { product: p });
          }
          if (method === 'DELETE') {
            project.products.splice(idx, 1);
            project.updatedAt = new Date().toISOString();
            store.writeProject(projectId, project);
            return send(200, { deleted: true });
          }
        }
      }
    }

    return send(404, { error: 'Not found', path: pathname });
  } catch (err) {
    console.error(err);
    return send(500, { error: err.message || 'Internal error' });
  }
}

function extractMappedFromProduct(p) {
  const keys = ['sku', 'productName', 'description', 'shortDescription', 'supplierCategory', 'productType', 'brand', 'tags', 'material', 'size', 'color', 'variant', 'imageUrl', 'productUrl', 'price'];
  const out = {};
  for (const k of keys) out[k] = p[k];
  return out;
}

function applyBulkAction(p, action, payload, project, global) {
  switch (action) {
    case 'approve': p.status = 'Approved'; p.manuallyReviewed = true; break;
    case 'needs_review': p.status = 'Needs Review'; p.manuallyReviewed = true; break;
    case 'out_of_scope': p.status = 'Out of Scope'; p.manuallyReviewed = true; break;
    case 'unassigned': p.status = 'Unassigned'; p.manuallyReviewed = true; break;
    case 'assign_category': {
      p.recommendedCategoryPath = payload.categoryPath;
      p.recommendedCategoryPathString = payload.categoryPath.join(' > ');
      p.leafCategoryId = payload.leafCategoryId;
      p.status = payload.status || 'Approved';
      p.manuallyReviewed = true;
      global.corrections.push({
        id: newId('corr'), productName: p.productName, supplierCategory: p.supplierCategory,
        categoryNodeId: payload.leafCategoryId, categoryPath: payload.categoryPath, createdAt: new Date().toISOString(),
      });
      break;
    }
    case 'delete': p._delete = true; break;
    default: break;
  }
}

function buildDashboard(project) {
  const products = project.products;
  const total = products.length;
  const count = status => products.filter(p => p.status === status).length;
  const avgConfidence = total ? Math.round(products.reduce((s, p) => s + (p.confidence || 0), 0) / total) : 0;
  return {
    totalProducts: total,
    approved: count('Approved'),
    needsReview: count('Needs Review'),
    outOfScope: count('Out of Scope'),
    unassigned: count('Unassigned'),
    duplicateProducts: products.filter(p => p.isDuplicateSku || p.isDuplicateProduct).length,
    missingSkus: products.filter(p => p.isMissingSku).length,
    missingNames: products.filter(p => p.isMissingName).length,
    averageConfidence: avgConfidence,
    files: project.files,
  };
}

function filterSortProducts(project, query) {
  let list = project.products.filter(p => !p._delete);

  if (query.search) {
    const s = normalize(query.search);
    list = list.filter(p =>
      normalize(p.sku).includes(s) ||
      normalize(p.productName).includes(s) ||
      normalize(p.tags).includes(s) ||
      normalize(p.recommendedCategoryPathString).includes(s)
    );
  }
  if (query.status) list = list.filter(p => p.status === query.status);
  if (query.category) list = list.filter(p => (p.recommendedCategoryPath || []).includes(query.category));
  if (query.minConfidence) list = list.filter(p => p.confidence >= Number(query.minConfidence));
  if (query.maxConfidence) list = list.filter(p => p.confidence <= Number(query.maxConfidence));
  if (query.view === 'missing_sku') list = list.filter(p => p.isMissingSku);
  if (query.view === 'duplicates') list = list.filter(p => p.isDuplicateSku || p.isDuplicateProduct);
  if (query.view === 'needs_review') list = list.filter(p => p.status === 'Needs Review');
  if (query.view === 'out_of_scope') list = list.filter(p => p.status === 'Out of Scope');

  if (query.sort === 'confidence_desc') list = [...list].sort((a, b) => b.confidence - a.confidence);
  if (query.sort === 'confidence_asc') list = [...list].sort((a, b) => a.confidence - b.confidence);
  if (query.sort === 'name_asc') list = [...list].sort((a, b) => (a.productName || '').localeCompare(b.productName || ''));

  const page = Number(query.page) || 1;
  const pageSize = Number(query.pageSize) || 100;
  const startIdx = (page - 1) * pageSize;
  const paged = list.slice(startIdx, startIdx + pageSize);

  return { total: list.length, page, pageSize, products: paged };
}

const EXPORT_COLUMN_LABELS = {
  recommendedCategory: 'Recommended Category',
  recommendedCategoryPath: 'Recommended Category Path',
  confidence: 'Confidence Score',
  status: 'Classification Status',
  reason: 'Classification Reason',
  matchedKeywords: 'Matched Keywords',
  dateProcessed: 'Date Processed',
  manuallyReviewed: 'Manually Reviewed',
  sourceFile: 'Original File Name',
};

function handleExport(project, query, sendCsv, send) {
  let list = project.products.filter(p => !p._delete);
  const scope = query.scope || 'all';
  if (scope === 'approved') list = list.filter(p => p.status === 'Approved');
  else if (scope === 'needs_review') list = list.filter(p => p.status === 'Needs Review');
  else if (scope === 'out_of_scope') list = list.filter(p => p.status === 'Out of Scope');
  else if (scope === 'unassigned') list = list.filter(p => p.status === 'Unassigned');
  else if (scope === 'duplicates') list = list.filter(p => p.isDuplicateSku || p.isDuplicateProduct);
  else if (scope === 'missing_sku') list = list.filter(p => p.isMissingSku);
  else if (scope === 'selected') {
    const ids = new Set((query.ids || '').split(',').filter(Boolean));
    list = list.filter(p => ids.has(p.id));
  }

  if (list.length === 0) return send(400, { error: 'No products match this export scope.' });

  const simple = query.simple === 'true';
  if (simple) {
    const headers = ['SKU', 'Product Name', 'Category Path'];
    const rows = list.map(p => ({ 'SKU': p.sku, 'Product Name': p.productName, 'Category Path': p.recommendedCategoryPathString }));
    return sendCsv(`products-${scope}-simple.csv`, writeCSV(headers, rows));
  }

  // Full export: original columns + otherFields + new classification columns
  const originalKeys = ['sku', 'productName', 'description', 'shortDescription', 'supplierCategory', 'productType', 'brand', 'tags', 'material', 'size', 'color', 'variant', 'imageUrl', 'productUrl', 'price'];
  const otherKeySet = new Set();
  list.forEach(p => Object.keys(p.otherFields || {}).forEach(k => otherKeySet.add(k)));

  const selectedCols = query.columns ? query.columns.split(',') : Object.keys(EXPORT_COLUMN_LABELS);

  const headers = [
    ...originalKeys,
    ...Array.from(otherKeySet),
    ...selectedCols.map(c => EXPORT_COLUMN_LABELS[c]).filter(Boolean),
  ];

  const rows = list.map(p => {
    const row = {};
    for (const k of originalKeys) row[k] = p[k];
    for (const k of otherKeySet) row[k] = (p.otherFields || {})[k];
    if (selectedCols.includes('recommendedCategory')) row[EXPORT_COLUMN_LABELS.recommendedCategory] = (p.recommendedCategoryPath || [])[p.recommendedCategoryPath.length - 1] || '';
    if (selectedCols.includes('recommendedCategoryPath')) row[EXPORT_COLUMN_LABELS.recommendedCategoryPath] = p.recommendedCategoryPathString;
    if (selectedCols.includes('confidence')) row[EXPORT_COLUMN_LABELS.confidence] = p.confidence;
    if (selectedCols.includes('status')) row[EXPORT_COLUMN_LABELS.status] = p.status;
    if (selectedCols.includes('reason')) row[EXPORT_COLUMN_LABELS.reason] = p.reason;
    if (selectedCols.includes('matchedKeywords')) row[EXPORT_COLUMN_LABELS.matchedKeywords] = (p.matchedKeywords || []).join('; ');
    if (selectedCols.includes('dateProcessed')) row[EXPORT_COLUMN_LABELS.dateProcessed] = p.dateProcessed;
    if (selectedCols.includes('manuallyReviewed')) row[EXPORT_COLUMN_LABELS.manuallyReviewed] = p.manuallyReviewed ? 'Yes' : 'No';
    if (selectedCols.includes('sourceFile')) row[EXPORT_COLUMN_LABELS.sourceFile] = p.sourceFile;
    return row;
  });

  return sendCsv(`products-${scope}.csv`, writeCSV(headers, rows));
}

module.exports = { handleApi, readGlobal, writeGlobal };
