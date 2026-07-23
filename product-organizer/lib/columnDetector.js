const { normalize } = require('./similarity');

// Known target fields and header aliases we recognize (checked in order, most specific first)
const FIELD_ALIASES = {
  sku: ['sku', 'item number', 'item no', 'product id', 'productid', 'part number', 'upc', 'gtin'],
  productName: ['product name', 'product title', 'title', 'item name', 'name'],
  description: ['description', 'long description', 'full description', 'details'],
  shortDescription: ['short description', 'summary', 'short desc'],
  supplierCategory: ['supplier category', 'vendor category', 'category', 'department'],
  productType: ['product type', 'item type', 'type'],
  brand: ['brand', 'manufacturer', 'vendor', 'supplier'],
  tags: ['tags', 'keywords', 'search terms'],
  material: ['material', 'fabric', 'composition'],
  size: ['size', 'dimensions'],
  color: ['color', 'colour'],
  variant: ['variant', 'variation', 'option'],
  imageUrl: ['image url', 'image link', 'photo url', 'main image', 'image'],
  productUrl: ['product url', 'url', 'link', 'product link'],
  price: ['price', 'cost', 'msrp', 'retail price'],
};

// Fields that must NEVER be confused with each other even if headers are ambiguous
const NAME_VS_DESCRIPTION_GUARD = true;

function detectColumns(headers) {
  const mapping = {};
  const usedHeaders = new Set();

  const normalizedHeaders = headers.map(h => ({ original: h, norm: normalize(h) }));

  for (const field of Object.keys(FIELD_ALIASES)) {
    let best = null;
    for (const alias of FIELD_ALIASES[field]) {
      const match = normalizedHeaders.find(h => !usedHeaders.has(h.original) && h.norm === alias);
      if (match) { best = match; break; }
    }
    if (!best) {
      // partial/contains match as fallback
      for (const alias of FIELD_ALIASES[field]) {
        const match = normalizedHeaders.find(h => !usedHeaders.has(h.original) && h.norm.includes(alias));
        if (match) { best = match; break; }
      }
    }
    if (best) {
      mapping[field] = best.original;
      usedHeaders.add(best.original);
    } else {
      mapping[field] = null;
    }
  }

  // Guard: description column should never be used as product name
  if (NAME_VS_DESCRIPTION_GUARD && mapping.productName && mapping.description &&
      mapping.productName === mapping.description) {
    mapping.productName = null;
  }

  // Any remaining, unmapped headers -> "other" bucket users can still reference
  const mappedHeaders = new Set(Object.values(mapping).filter(Boolean));
  const otherColumns = headers.filter(h => !mappedHeaders.has(h));

  return { mapping, otherColumns };
}

module.exports = { detectColumns, FIELD_ALIASES };
