const { combinedSimilarity } = require('./similarity');
const { parseCSV } = require('./csv');

let counter = Date.now();
function genId() {
  counter += 1;
  return `cat_${counter.toString(36)}`;
}

function emptyKeywords() {
  return { positive: [], synonyms: [], negative: [], conflicting: [] };
}

function flattenAll(categories) {
  const out = [];
  function walk(node, chain) {
    out.push({ node, chain: [...chain, node] });
    for (const c of node.children || []) walk(c, [...chain, node]);
  }
  for (const top of categories) walk(top, []);
  return out;
}

function findNodeById(categories, id) {
  const flat = flattenAll(categories);
  const hit = flat.find(f => f.node.id === id);
  return hit || null;
}

function findParentArray(categories, id) {
  // returns the array (children list, or top-level list) that directly contains the node with `id`, plus index
  if (categories.some(c => c.id === id)) {
    return { arr: categories, index: categories.findIndex(c => c.id === id) };
  }
  for (const top of categories) {
    const stack = [top];
    while (stack.length) {
      const node = stack.pop();
      const idx = (node.children || []).findIndex(c => c.id === id);
      if (idx !== -1) return { arr: node.children, index: idx };
      for (const c of node.children || []) stack.push(c);
    }
  }
  return null;
}

// Checks a candidate new category name against ALL existing category names (any level) for similarity.
// Returns list of { id, name, path, similarity } sorted descending, similarity >= 0.8 considered a likely duplicate.
function findSimilarCategoryNames(categories, candidateName, excludeId) {
  const flat = flattenAll(categories);
  const results = [];
  for (const entry of flat) {
    if (excludeId && entry.node.id === excludeId) continue;
    const sim = combinedSimilarity(candidateName, entry.node.name);
    if (sim >= 0.72) {
      results.push({
        id: entry.node.id,
        name: entry.node.name,
        path: entry.chain.map(n => n.name).join(' > '),
        similarity: Math.round(sim * 100) / 100,
      });
    }
  }
  return results.sort((a, b) => b.similarity - a.similarity);
}

function createCategory({ name, description, positive, synonyms, negative, conflicting, parentId }, categories) {
  const node = {
    id: genId(),
    name,
    description: description || '',
    isDefault: false,
    disabled: false,
    keywords: {
      positive: positive || [],
      synonyms: synonyms || [],
      negative: negative || [],
      conflicting: conflicting || [],
    },
    children: [],
  };
  if (parentId) {
    const parentHit = findNodeById(categories, parentId);
    if (!parentHit) throw new Error('Parent category not found');
    parentHit.node.children = parentHit.node.children || [];
    parentHit.node.children.push(node);
  } else {
    categories.push(node);
  }
  return node;
}

function updateCategory(categories, id, updates) {
  const hit = findNodeById(categories, id);
  if (!hit) throw new Error('Category not found');
  const node = hit.node;
  if (updates.name !== undefined) node.name = updates.name;
  if (updates.description !== undefined) node.description = updates.description;
  if (updates.keywords) {
    node.keywords = {
      positive: updates.keywords.positive ?? node.keywords.positive,
      synonyms: updates.keywords.synonyms ?? node.keywords.synonyms,
      negative: updates.keywords.negative ?? node.keywords.negative,
      conflicting: updates.keywords.conflicting ?? node.keywords.conflicting,
    };
  }
  return node;
}

function setDisabled(categories, id, disabled) {
  const hit = findNodeById(categories, id);
  if (!hit) throw new Error('Category not found');
  hit.node.disabled = disabled;
  return hit.node;
}

function deleteCategory(categories, id) {
  const hit = findNodeById(categories, id);
  if (!hit) throw new Error('Category not found');
  if (hit.node.isDefault) throw new Error('Default categories cannot be deleted. You can disable them instead.');
  const parentInfo = findParentArray(categories, id);
  if (!parentInfo) throw new Error('Could not locate category to delete');
  parentInfo.arr.splice(parentInfo.index, 1);
}

function mergeCategories(categories, sourceId, targetId) {
  const source = findNodeById(categories, sourceId);
  const target = findNodeById(categories, targetId);
  if (!source || !target) throw new Error('Both categories must exist to merge');
  if (source.node.id === target.node.id) throw new Error('Cannot merge a category into itself');
  // Move source's children under target, merge keyword lists, then delete source (if not default)
  target.node.children = [...(target.node.children || []), ...(source.node.children || [])];
  for (const k of ['positive', 'synonyms', 'negative', 'conflicting']) {
    target.node.keywords[k] = Array.from(new Set([...(target.node.keywords[k] || []), ...(source.node.keywords[k] || [])]));
  }
  if (!source.node.isDefault) {
    const parentInfo = findParentArray(categories, sourceId);
    if (parentInfo) parentInfo.arr.splice(parentInfo.index, 1);
  } else {
    source.node.disabled = true; // can't delete defaults, so disable instead
  }
  return target.node;
}

// Import a category structure from CSV. Expected columns (case-insensitive, flexible):
// Main Category, Subcategory, Specific Category, Description, Positive Keywords, Synonyms, Negative Keywords, Conflicting Keywords
// Keyword cells may contain multiple terms separated by ; or |
function importCategoriesFromCSV(csvText, categories) {
  const { headers, rows } = parseCSV(csvText);
  const col = name => headers.find(h => h.trim().toLowerCase() === name);
  const mainCol = col('main category') || headers[0];
  const subCol = col('subcategory');
  const specificCol = col('specific category');
  const descCol = col('description');
  const posCol = col('positive keywords') || col('keywords');
  const synCol = col('synonyms');
  const negCol = col('negative keywords');
  const confCol = col('conflicting keywords');

  const splitTerms = v => (v || '').split(/[;|]/).map(s => s.trim()).filter(Boolean);

  let created = 0, updated = 0;
  for (const row of rows) {
    const mainName = (row[mainCol] || '').trim();
    if (!mainName) continue;
    let mainNode = categories.find(c => c.name.toLowerCase() === mainName.toLowerCase());
    if (!mainNode) {
      mainNode = createCategory({ name: mainName, description: row[descCol] }, categories);
      created++;
    }

    const subName = subCol ? (row[subCol] || '').trim() : '';
    let parentNode = mainNode;
    if (subName) {
      let subNode = (mainNode.children || []).find(c => c.name.toLowerCase() === subName.toLowerCase());
      if (!subNode) {
        subNode = createCategory({ name: subName, parentId: mainNode.id }, categories);
        created++;
      }
      parentNode = subNode;
    }

    const specificName = specificCol ? (row[specificCol] || '').trim() : '';
    let targetNode = parentNode;
    if (specificName) {
      let specNode = (parentNode.children || []).find(c => c.name.toLowerCase() === specificName.toLowerCase());
      if (!specNode) {
        specNode = createCategory({ name: specificName, parentId: parentNode.id }, categories);
        created++;
      }
      targetNode = specNode;
    }

    if (descCol && row[descCol]) targetNode.description = row[descCol];
    if (posCol && row[posCol]) targetNode.keywords.positive = Array.from(new Set([...targetNode.keywords.positive, ...splitTerms(row[posCol])]));
    if (synCol && row[synCol]) targetNode.keywords.synonyms = Array.from(new Set([...targetNode.keywords.synonyms, ...splitTerms(row[synCol])]));
    if (negCol && row[negCol]) targetNode.keywords.negative = Array.from(new Set([...targetNode.keywords.negative, ...splitTerms(row[negCol])]));
    if (confCol && row[confCol]) targetNode.keywords.conflicting = Array.from(new Set([...targetNode.keywords.conflicting, ...splitTerms(row[confCol])]));
    updated++;
  }
  return { created, updated };
}

function exportCategoriesToCSVRows(categories) {
  const rows = [];
  function walk(node, mainName, subName) {
    if (!mainName) {
      // this is a main category
      rows.push({
        'Main Category': node.name,
        'Subcategory': '',
        'Specific Category': '',
        'Description': node.description || '',
        'Positive Keywords': (node.keywords.positive || []).join('; '),
        'Synonyms': (node.keywords.synonyms || []).join('; '),
        'Negative Keywords': (node.keywords.negative || []).join('; '),
        'Conflicting Keywords': (node.keywords.conflicting || []).join('; '),
      });
      for (const c of node.children || []) walk(c, node.name, '');
    } else if (!subName) {
      rows.push({
        'Main Category': mainName,
        'Subcategory': node.name,
        'Specific Category': '',
        'Description': node.description || '',
        'Positive Keywords': (node.keywords.positive || []).join('; '),
        'Synonyms': (node.keywords.synonyms || []).join('; '),
        'Negative Keywords': (node.keywords.negative || []).join('; '),
        'Conflicting Keywords': (node.keywords.conflicting || []).join('; '),
      });
      for (const c of node.children || []) walk(c, mainName, node.name);
    } else {
      rows.push({
        'Main Category': mainName,
        'Subcategory': subName,
        'Specific Category': node.name,
        'Description': node.description || '',
        'Positive Keywords': (node.keywords.positive || []).join('; '),
        'Synonyms': (node.keywords.synonyms || []).join('; '),
        'Negative Keywords': (node.keywords.negative || []).join('; '),
        'Conflicting Keywords': (node.keywords.conflicting || []).join('; '),
      });
    }
  }
  for (const top of categories) walk(top, '', '');
  return rows;
}

module.exports = {
  genId,
  emptyKeywords,
  flattenAll,
  findNodeById,
  findParentArray,
  findSimilarCategoryNames,
  createCategory,
  updateCategory,
  setDisabled,
  deleteCategory,
  mergeCategories,
  importCategoriesFromCSV,
  exportCategoriesToCSVRows,
};
