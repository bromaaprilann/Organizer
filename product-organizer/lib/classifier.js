const { normalize, combinedSimilarity } = require('./similarity');

// Weight given to each product field when matching keywords.
// Product name has the strongest influence; supplier category / product type are also strong.
const FIELD_WEIGHTS = {
  productName: 3.0,
  supplierCategory: 2.5,
  productType: 2.5,
  tags: 1.5,
  description: 1.0,
  shortDescription: 0.8,
  brand: 0.5,
  material: 0.5,
  size: 0.3,
  color: 0.3,
  variant: 0.5,
};

function combinedProductText(product) {
  return Object.keys(FIELD_WEIGHTS)
    .map(f => product[f])
    .filter(Boolean)
    .join(' . ');
}

// Finds whether `term` appears in `text`. Multi-word terms use substring match;
// single-word terms use word-boundary match to avoid partial-word false positives
// (e.g. "light" shouldn't match inside "lightweight" as a positive Lighting signal).
function termFound(normText, normTerm) {
  if (!normTerm) return false;
  // Word-boundary match that also tolerates simple plurals (dog/dogs, brush/brushes)
  const re = new RegExp(`\\b${escapeRegex(normTerm)}(e?s)?\\b`);
  return re.test(normText);
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Score one category node against a product, using only that node's own keyword lists.
function selfScoreNode(product, node) {
  const kw = node.keywords || {};
  let score = 0;
  const matchedPositive = [];
  const matchedSynonym = [];
  const matchedNegative = [];
  const fieldsMatched = new Set();

  for (const field of Object.keys(FIELD_WEIGHTS)) {
    const raw = product[field];
    if (!raw) continue;
    const normText = normalize(raw);
    const weight = FIELD_WEIGHTS[field];

    for (const term of kw.positive || []) {
      const normTerm = normalize(term);
      if (termFound(normText, normTerm)) {
        const bonus = normTerm.includes(' ') ? 1.3 : 1; // reward exact phrase matches
        score += weight * 2 * bonus;
        matchedPositive.push(term);
        fieldsMatched.add(field);
      }
    }
    for (const term of kw.synonyms || []) {
      const normTerm = normalize(term);
      if (termFound(normText, normTerm)) {
        score += weight * 1;
        matchedSynonym.push(term);
        fieldsMatched.add(field);
      }
    }
    for (const term of kw.negative || []) {
      const normTerm = normalize(term);
      if (termFound(normText, normTerm)) {
        score -= weight * 2.5;
        matchedNegative.push(term);
        fieldsMatched.add(field);
      }
    }
  }

  return { score, matchedPositive, matchedSynonym, matchedNegative, fieldsMatched };
}

// Flatten a category tree (array of top-level nodes) into a list with parent-chain references.
function flattenTree(categories) {
  const flat = [];
  function walk(node, chain) {
    if (node.disabled) return;
    const entry = { node, chain: [...chain, node] };
    flat.push(entry);
    for (const child of node.children || []) walk(child, entry.chain);
  }
  for (const top of categories) walk(top, []);
  return flat;
}

// Apply user-defined learning rules (keyword type) as extra virtual positive keywords.
function applyLearnedKeywordRules(categories, rules) {
  const byCategoryId = {};
  for (const r of rules || []) {
    if (r.type === 'keyword' && r.enabled !== false && r.categoryId) {
      byCategoryId[r.categoryId] = byCategoryId[r.categoryId] || [];
      byCategoryId[r.categoryId].push(r.keyword);
    }
  }
  if (Object.keys(byCategoryId).length === 0) return;
  function walk(node) {
    if (byCategoryId[node.id]) {
      node.keywords.positive = [...(node.keywords.positive || []), ...byCategoryId[node.id]];
    }
    for (const c of node.children || []) walk(c);
  }
  for (const top of categories) walk(top);
}

// Check learned corrections for a fuzzy match; returns the best matching correction or null.
function findLearnedCorrection(product, corrections) {
  if (!corrections || corrections.length === 0) return null;
  const name = product.productName || '';
  const supplierCat = product.supplierCategory || '';
  let best = null;
  for (const c of corrections) {
    const nameSim = c.productName ? combinedSimilarity(name, c.productName) : 0;
    const catSim = c.supplierCategory && supplierCat ? combinedSimilarity(supplierCat, c.supplierCategory) : 0;
    const sim = Math.max(nameSim, catSim * 0.85);
    if (sim >= 0.82 && (!best || sim > best.sim)) {
      best = { ...c, sim };
    }
  }
  return best;
}

/**
 * Classify a single product against the selected category trees.
 * @param {object} product - normalized product fields
 * @param {array} selectedCategories - array of top-level category nodes (already filtered to user selection, not disabled)
 * @param {object} options - { rules: [], corrections: [], thresholds: {approve, review}, includeMainCategoryInPath }
 */
function classifyProduct(product, selectedCategories, options = {}) {
  const thresholds = options.thresholds || { approve: 85, review: 60 };
  const rules = options.rules || [];
  const corrections = options.corrections || [];

  // Clone tree shallowly so learned keyword rules don't mutate the caller's category data across calls
  const categories = JSON.parse(JSON.stringify(selectedCategories));
  applyLearnedKeywordRules(categories, rules);

  if (!categories.length) {
    return {
      status: 'Out of Scope',
      categoryPath: [],
      categoryPathString: '',
      confidence: 0,
      reason: 'No categories were selected for this upload.',
      matchedKeywords: [],
      usedPreviousCorrection: false,
    };
  }

  const flat = flattenTree(categories);

  // Precompute self scores
  const selfScores = new Map();
  for (const entry of flat) {
    selfScores.set(entry.node.id, selfScoreNode(product, entry.node));
  }

  // Compute total (context-aware) score per node
  let candidates = flat.map(entry => {
    const chain = entry.chain; // [main, ..., node]
    const self = selfScores.get(entry.node.id);
    let total = self.score;
    // add diminishing context from ancestors' own positive evidence
    const ancestorWeights = [0.4, 0.15, 0.05];
    for (let i = chain.length - 2, w = 0; i >= 0 && w < ancestorWeights.length; i--, w++) {
      const ancestorSelf = selfScores.get(chain[i].id);
      if (ancestorSelf && ancestorSelf.score > 0) total += ancestorSelf.score * ancestorWeights[w];
    }
    return { entry, self, total, depth: chain.length };
  });

  // Apply learned correction boost
  const learned = findLearnedCorrection(product, corrections);
  if (learned && learned.categoryNodeId) {
    candidates = candidates.map(c => {
      if (c.entry.node.id === learned.categoryNodeId) {
        return { ...c, total: c.total + 50, learnedBoost: true };
      }
      return c;
    });
  }

  // Sort by score; when scores are effectively tied, prefer the more specific (deeper) node
  candidates.sort((a, b) => {
    if (Math.abs(a.total - b.total) > 0.01) return b.total - a.total;
    return b.depth - a.depth;
  });
  const best = candidates[0];

  // Conflict check runs first and independent of match strength: if the product clearly signals
  // it belongs to a different scope (e.g. cat food when only "Dog Products" is selected), that's
  // Out of Scope even when no positive keyword score was found anywhere.
  {
    const combinedTextEarly = normalize(combinedProductText(product));
    for (const top of categories) {
      const hits = (top.keywords.conflicting || []).filter(term => termFound(combinedTextEarly, normalize(term)));
      if (hits.length > 0) {
        return {
          status: 'Out of Scope',
          categoryPath: [],
          categoryPathString: '',
          confidence: 0,
          reason: `The product appears to be intended for a different purpose than ${top.name} (matched: ${hits.join(', ')}), but only ${categories.map(c => c.name).join(', ')} ${categories.length > 1 ? 'were' : 'was'} selected.`,
          matchedKeywords: [],
          usedPreviousCorrection: false,
          conflictDetected: true,
        };
      }
    }
  }
  // For the ambiguity check, ignore the best node's own ancestors/descendants -
  // a parent or child scoring close to its own relative isn't a real competing category.
  const bestIds = new Set(best.entry.chain.map(n => n.id));
  const second = candidates.find(c => {
    if (c === best) return false;
    const cIds = new Set(c.entry.chain.map(n => n.id));
    // related if one chain is a subset of the other (ancestor/descendant relationship)
    const isRelated = [...bestIds].every(id => cIds.has(id)) || [...cIds].every(id => bestIds.has(id));
    return !isRelated;
  });

  if (!best || best.total <= 0) {
    return {
      status: 'Unassigned',
      categoryPath: [],
      categoryPathString: '',
      confidence: 0,
      reason: 'No reliable keyword, supplier-category, or attribute match was found in any selected category.',
      matchedKeywords: [],
      usedPreviousCorrection: false,
    };
  }

  const mainCategory = best.entry.chain[0];

  const matchedPositive = [...best.self.matchedPositive];
  const matchedSynonym = [...best.self.matchedSynonym];
  const matchedNegative = [...best.self.matchedNegative];
  const fieldsMatched = new Set(best.self.fieldsMatched);
  // include ancestor matches for a fuller explanation
  for (let i = best.entry.chain.length - 2; i >= 0; i--) {
    const anc = selfScores.get(best.entry.chain[i].id);
    if (anc && anc.score > 0) {
      matchedPositive.push(...anc.matchedPositive);
      matchedSynonym.push(...anc.matchedSynonym);
      anc.fieldsMatched.forEach(f => fieldsMatched.add(f));
    }
  }

  // Build confidence score
  let confidence = 28;
  const nameFieldMatched = fieldsMatched.has('productName');
  const supplierMatched = fieldsMatched.has('supplierCategory') || fieldsMatched.has('productType');

  if (nameFieldMatched) confidence += 22;
  if (supplierMatched) confidence += 18;
  confidence += Math.min(20, (matchedPositive.length + matchedSynonym.length) * 4);
  confidence += Math.min(8, Math.max(0, fieldsMatched.size - 1) * 4);
  if (learned && best.learnedBoost) confidence += 12;
  if (matchedNegative.length > 0) confidence -= Math.min(25, matchedNegative.length * 10);

  let ambiguityNote = '';
  if (second && second.total > 0 && best.total > 0) {
    const gap = (best.total - second.total) / best.total;
    if (gap < 0.2) {
      confidence -= 15;
      ambiguityNote = ` A similar score was also found for ${second.entry.chain[second.entry.chain.length - 1].name}, so this recommendation carries some uncertainty.`;
    }
  }

  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  const fullChainNames = best.entry.chain.map(n => n.name);
  const pathNames = options.includeMainCategoryInPath === false ? fullChainNames.slice(1) : fullChainNames;
  const finalPathNames = pathNames.length ? pathNames : fullChainNames;

  let status;
  if (confidence >= thresholds.approve) status = 'Approved';
  else status = 'Needs Review';

  const uniqueMatched = Array.from(new Set([...matchedPositive, ...matchedSynonym]));

  let reasonParts = [];
  if (uniqueMatched.length) {
    reasonParts.push(`Matched the terms ${uniqueMatched.slice(0, 8).map(t => `"${t}"`).join(', ')}.`);
  }
  if (supplierMatched) {
    reasonParts.push(`The supplier category or product type also supported this category.`);
  }
  if (matchedNegative.length) {
    reasonParts.push(`Confidence was reduced because conflicting terms were also present (${matchedNegative.slice(0, 5).join(', ')}).`);
  }
  if (learned && best.learnedBoost) {
    reasonParts.push(`A previous manual correction for a similar product was applied.`);
  }
  reasonParts.push(ambiguityNote.trim());

  return {
    status,
    categoryPath: finalPathNames,
    categoryPathString: finalPathNames.join(' > '),
    fullCategoryPath: fullChainNames,
    mainCategory: mainCategory.name,
    leafCategoryId: best.entry.node.id,
    confidence,
    reason: reasonParts.filter(Boolean).join(' '),
    matchedKeywords: uniqueMatched,
    fieldsMatched: Array.from(fieldsMatched),
    usedPreviousCorrection: !!(learned && best.learnedBoost),
  };
}

module.exports = { classifyProduct, selfScoreNode, flattenTree, FIELD_WEIGHTS, combinedProductText };
