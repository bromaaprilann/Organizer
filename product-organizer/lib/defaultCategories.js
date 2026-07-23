// Default category tree.
// Each node: { id, name, description, keywords: { positive, synonyms, negative, conflicting }, children: [...] }
// "positive" = strong signal words/phrases for this exact node
// "synonyms" = related words, weighted slightly lower than positive
// "negative" = words that argue AGAINST this node even if positive words matched
// "conflicting" = words that indicate the product belongs to a different scope entirely (used for Out of Scope reasoning)

let _id = 0;
const nid = () => `cat_${++_id}`;

function node(name, opts = {}) {
  return {
    id: nid(),
    name,
    description: opts.description || '',
    isDefault: true,
    disabled: false,
    keywords: {
      positive: opts.positive || [],
      synonyms: opts.synonyms || [],
      negative: opts.negative || [],
      conflicting: opts.conflicting || [],
    },
    children: opts.children || [],
  };
}

const defaultCategories = [
  node('Bedding', {
    description: 'Sheets, comforters, pillows, and other bed textiles.',
    positive: ['bedding', 'comforter', 'duvet', 'sheet set', 'bedspread', 'mattress pad', 'bed skirt'],
    synonyms: ['bed linens', 'linens'],
    negative: ['dog bed', 'pet bed', 'camping pad', 'sleeping bag'],
    children: [
      node('Sheets', { positive: ['sheet set', 'flat sheet', 'fitted sheet', 'pillowcase'], synonyms: ['bedsheet'] , children: [
        node('Cotton Sheets', { positive: ['cotton sheet', 'percale', 'egyptian cotton sheet'] }),
        node('Microfiber Sheets', { positive: ['microfiber sheet', 'brushed microfiber'] }),
      ]}),
      node('Comforters & Duvets', { positive: ['comforter', 'duvet insert', 'duvet cover'], children: [
        node('Down Comforters', { positive: ['down comforter', 'goose down', 'duck down'] }),
        node('Quilted Comforters', { positive: ['quilted comforter', 'quilt set'] }),
      ]}),
      node('Pillows', { positive: ['bed pillow', 'throw pillow insert', 'body pillow'], negative: ['dog pillow', 'pet pillow'] }),
      node('Mattress Protectors', { positive: ['mattress protector', 'mattress pad', 'waterproof mattress cover'] }),
      node('Blankets & Throws', { positive: ['throw blanket', 'bed blanket', 'weighted blanket'], negative: ['picnic blanket', 'outdoor blanket', 'camp blanket'] }),
    ],
  }),

  node('Camping', {
    description: 'Tents, sleeping gear, and camp cooking equipment for outdoor trips.',
    positive: ['camping', 'campsite', 'tent', 'camp chair', 'backpacking'],
    synonyms: ['outdoor recreation', 'car camping', 'rv camping'],
    negative: ['home decor', 'indoor'],
    conflicting: ['hunting blind', 'fishing rod'],
    children: [
      node('Tents & Shelters', { positive: ['tent', 'canopy', 'tarp shelter', 'camping hammock'], children: [
        node('Backpacking Tents', { positive: ['backpacking tent', 'ultralight tent', '1-person tent', '2-person tent'] }),
        node('Family Tents', { positive: ['family tent', 'cabin tent', '6-person tent', '8-person tent'] }),
      ]}),
      node('Sleeping Gear', { positive: ['sleeping bag', 'sleeping pad', 'camp cot', 'camp pillow'], negative: ['bed pillow'] }),
      node('Camp Furniture', { positive: ['camp chair', 'camping table', 'folding camp stool'], negative: ['lightweight camping chair light'] }),
      node('Camp Cooking', { positive: ['camp stove', 'camping cookware', 'portable grill', 'camp cookset'], synonyms: ['backpacking stove'] }),
      node('Lanterns & Camp Lighting', { positive: ['camping lantern', 'camp light', 'headlamp'], synonyms: ['lantern'] }),
      node('Coolers & Hydration', { positive: ['cooler', 'hydration bladder', 'water bottle camping'] }),
    ],
  }),

  node('Garden', {
    description: 'Gardening tools, planters, seeds, and outdoor plant care.',
    positive: ['garden', 'gardening', 'planter', 'flower pot', 'soil', 'seeds', 'mulch', 'greenhouse'],
    synonyms: ['yard work', 'landscaping'],
    negative: ['garden decor statue', 'garden gnome'],
    children: [
      node('Planters & Pots', { positive: ['planter', 'flower pot', 'plant pot', 'raised garden bed'] }),
      node('Garden Tools', { positive: ['pruning shears', 'garden trowel', 'hand rake', 'garden hoe', 'watering can'] }),
      node('Seeds & Plants', { positive: ['seed packet', 'vegetable seeds', 'flower seeds', 'bulbs'] }),
      node('Irrigation', { positive: ['garden hose', 'sprinkler', 'drip irrigation', 'soaker hose'] }),
      node('Greenhouses & Grow Equipment', { positive: ['greenhouse', 'grow light', 'grow tent', 'seed starting tray'] }),
    ],
  }),

  node('Hunting', {
    description: 'Hunting gear, blinds, and accessories.',
    positive: ['hunting', 'deer stand', 'game camera', 'hunting blind', 'camo', 'duck call', 'broadhead'],
    synonyms: ['bow hunting', 'archery hunting'],
    negative: ['toy gun', 'nerf'],
    conflicting: ['fishing rod', 'garden hose'],
    children: [
      node('Tree Stands & Blinds', { positive: ['tree stand', 'hunting blind', 'ground blind'] }),
      node('Game Cameras', { positive: ['trail camera', 'game camera', 'scouting camera'] }),
      node('Hunting Apparel', { positive: ['camo jacket', 'hunting boots', 'blaze orange vest'], negative: ['fashion jacket'] }),
      node('Archery & Firearms Accessories', { positive: ['broadhead', 'bow sight', 'gun sling', 'scope mount', 'ammo pouch'] }),
      node('Calls & Scents', { positive: ['duck call', 'deer scent', 'game call'] }),
    ],
  }),

  node('Home Decor', {
    description: 'Indoor decorative accents for the home.',
    positive: ['home decor', 'wall art', 'decorative accent', 'centerpiece', 'indoor decor', 'vase', 'picture frame'],
    synonyms: ['interior decor', 'accent piece'],
    negative: ['outdoor decor', 'garden statue', 'patio decor'],
    children: [
      node('Wall Art & Mirrors', { positive: ['wall art', 'canvas print', 'wall mirror', 'framed art'] }),
      node('Decorative Accents', { positive: ['decorative vase', 'candle holder', 'figurine', 'bookend', 'decorative tray'] }),
      node('Rugs & Textiles', { positive: ['area rug', 'throw pillow cover', 'window curtain'], negative: ['bed sheet', 'outdoor rug'] }),
      node('Clocks', { positive: ['wall clock', 'mantel clock', 'desk clock'] }),
      node('Shelving & Storage Decor', { positive: ['floating shelf', 'decorative storage box', 'ladder shelf'] }),
    ],
  }),

  node('Outdoor Decor', {
    description: 'Decorative items for patios, porches, and yards.',
    positive: ['outdoor decor', 'patio decor', 'garden statue', 'wind chime', 'outdoor rug', 'yard decor', 'garden flag'],
    synonyms: ['patio accent', 'porch decor'],
    negative: ['indoor decor', 'wall art canvas'],
    children: [
      node('Garden Statues & Ornaments', { positive: ['garden statue', 'garden gnome', 'yard ornament'] }),
      node('Outdoor Lighting Decor', { positive: ['solar garden light', 'string lights outdoor', 'lantern decor patio'] }),
      node('Wind Chimes & Sculptures', { positive: ['wind chime', 'kinetic sculpture', 'spinner garden'] }),
      node('Patio Furniture Accents', { positive: ['outdoor cushion', 'patio umbrella', 'outdoor rug'] }),
      node('Flags & Banners', { positive: ['garden flag', 'porch banner', 'welcome flag'] }),
    ],
  }),

  node('Dog Products', {
    description: 'Products made for dogs.',
    positive: ['dog', 'puppy', 'canine', 'k9'],
    synonyms: ['pup'],
    negative: ['cat', 'feline', 'kitten'],
    conflicting: ['cat food', 'litter box', 'cat tree'],
    children: [
      node('Grooming', { positive: ['dog grooming', 'deshedding', 'dog shampoo'], children: [
        node('Brushes and Combs', { positive: ['dog brush', 'deshedding brush', 'dog comb', 'slicker brush'] }),
        node('Nail Care', { positive: ['dog nail clipper', 'dog nail grinder'] }),
      ]}),
      node('Dog Beds', { positive: ['dog bed', 'pet bed', 'crate mat'], negative: ['human bed', 'bed sheet'] }),
      node('Dog Toys', { positive: ['dog toy', 'chew toy', 'squeaky toy', 'fetch ball'] }),
      node('Dog Food & Treats', { positive: ['dog food', 'dog treat', 'dog kibble'], negative: ['cat food'] }),
      node('Leashes, Collars & Harnesses', { positive: ['dog leash', 'dog collar', 'dog harness'] }),
      node('Crates & Carriers', { positive: ['dog crate', 'dog carrier', 'pet gate'] }),
    ],
  }),

  node('Kitchen Supplies', {
    description: 'Non-electric kitchen tools, cookware, and storage.',
    positive: ['kitchen', 'cookware', 'utensil', 'cutting board', 'bakeware', 'food storage'],
    synonyms: ['culinary tool'],
    negative: ['electric', 'blender', 'toaster', 'microwave'],
    children: [
      node('Food Storage', { positive: ['food storage container', 'meal prep container'], children: [
        node('Airtight Containers', { positive: ['airtight container', 'airtight canister'] }),
        node('Reusable Bags', { positive: ['reusable food bag', 'silicone food bag'] }),
      ]}),
      node('Cookware', { positive: ['pot and pan', 'skillet', 'saucepan', 'dutch oven', 'stockpot'] }),
      node('Bakeware', { positive: ['baking sheet', 'cake pan', 'muffin tin', 'pie dish'] }),
      node('Utensils & Gadgets', { positive: ['spatula', 'whisk', 'tongs', 'ladle', 'peeler', 'kitchen gadget'] }),
      node('Cutlery & Cutting Boards', { positive: ['cutting board', 'chef knife', 'knife set'] }),
      node('Dinnerware & Glassware', { positive: ['dinner plate', 'drinking glass', 'mug set', 'bowl set'] }),
    ],
  }),

  node('Small Kitchen Appliances', {
    description: 'Electric/countertop kitchen appliances.',
    positive: ['blender', 'toaster', 'air fryer', 'coffee maker', 'microwave', 'stand mixer', 'electric kettle', 'food processor', 'countertop appliance'],
    synonyms: ['countertop appliance'],
    negative: ['manual', 'non-electric'],
    children: [
      node('Coffee & Tea', { positive: ['coffee maker', 'espresso machine', 'electric kettle', 'coffee grinder'] }),
      node('Blenders & Food Processors', { positive: ['blender', 'food processor', 'immersion blender'] }),
      node('Toasters & Ovens', { positive: ['toaster', 'toaster oven', 'air fryer'] }),
      node('Mixers', { positive: ['stand mixer', 'hand mixer'] }),
      node('Multicookers', { positive: ['pressure cooker', 'slow cooker', 'rice cooker', 'multicooker'] }),
    ],
  }),

  node('Lighting', {
    description: 'Light fixtures and bulbs for indoor or general use.',
    positive: ['light fixture', 'lamp', 'light bulb', 'ceiling light', 'chandelier', 'led light', 'floor lamp', 'table lamp'],
    synonyms: ['illumination'],
    negative: ['lightweight', 'light duty', 'lightly', 'flashlight camping', 'camping lantern'],
    children: [
      node('Lamps', { positive: ['table lamp', 'floor lamp', 'desk lamp'] }),
      node('Ceiling & Chandeliers', { positive: ['ceiling light', 'chandelier', 'flush mount light', 'pendant light'] }),
      node('Bulbs', { positive: ['led bulb', 'light bulb', 'smart bulb'] }),
      node('String & Accent Lighting', { positive: ['string lights indoor', 'accent light', 'night light'], negative: ['outdoor string lights', 'patio string lights'] }),
    ],
  }),

  node('Fishing', {
    description: 'Fishing rods, tackle, and accessories.',
    positive: ['fishing', 'fishing rod', 'reel', 'tackle box', 'fishing lure', 'bait', 'fly fishing'],
    synonyms: ['angling'],
    negative: ['hunting rifle'],
    conflicting: ['hunting blind', 'garden hose'],
    children: [
      node('Rods & Reels', { positive: ['fishing rod', 'spinning reel', 'baitcasting reel', 'fishing combo'] }),
      node('Lures & Bait', { positive: ['fishing lure', 'soft plastic bait', 'live bait', 'fishing jig'] }),
      node('Tackle Storage', { positive: ['tackle box', 'tackle bag'] }),
      node('Fishing Line & Terminal Tackle', { positive: ['fishing line', 'fishing hook', 'fishing swivel'] }),
      node('Fishing Apparel & Waders', { positive: ['fishing waders', 'fishing vest'] }),
    ],
  }),

  node('Fitness', {
    description: 'Exercise equipment and accessories.',
    positive: ['fitness', 'workout', 'exercise', 'dumbbell', 'yoga mat', 'resistance band', 'gym equipment', 'treadmill'],
    synonyms: ['exercise gear', 'training equipment'],
    negative: ['toy weight'],
    children: [
      node('Strength Training', { positive: ['dumbbell', 'kettlebell', 'barbell', 'weight plate', 'resistance band'] }),
      node('Cardio Equipment', { positive: ['treadmill', 'exercise bike', 'elliptical', 'rowing machine'] }),
      node('Yoga & Recovery', { positive: ['yoga mat', 'foam roller', 'massage gun', 'stretching strap'] }),
      node('Fitness Accessories', { positive: ['gym gloves', 'jump rope', 'ab wheel', 'weightlifting belt'] }),
    ],
  }),

  node('Survival Preparedness', {
    description: 'Emergency preparedness and survival gear.',
    positive: ['survival', 'emergency preparedness', 'bug out bag', 'emergency kit', 'water filter survival', 'fire starter', 'disaster kit'],
    synonyms: ['prepper', 'emergency supplies'],
    negative: ['camping tent'],
    children: [
      node('Emergency Kits', { positive: ['emergency kit', 'first aid survival kit', 'bug out bag'] }),
      node('Water & Filtration', { positive: ['water filter', 'water purification tablet', 'portable water filter'] }),
      node('Fire Starting Tools', { positive: ['fire starter', 'ferro rod', 'waterproof matches'] }),
      node('Emergency Food Storage', { positive: ['emergency food ration', 'freeze dried survival food', 'mre'] }),
      node('Multi-tools & Survival Tools', { positive: ['survival knife', 'multi-tool', 'paracord bracelet'] }),
    ],
  }),

  node('Adult Products', {
    description: 'Adult novelty products.',
    positive: ['adult novelty', 'intimate product', 'adult toy'],
    synonyms: [],
    negative: ['adult beverage', 'adult coloring book', 'adult bike'],
    children: [
      node('Novelty Items', { positive: ['adult novelty item', 'gag gift adult'] }),
    ],
  }),

  node('Beauty', {
    description: 'Cosmetics and personal beauty care.',
    positive: ['makeup', 'cosmetic', 'skincare', 'lipstick', 'foundation', 'mascara', 'beauty product', 'nail polish'],
    synonyms: ['cosmetics'],
    negative: ['health supplement'],
    children: [
      node('Skincare', { positive: ['moisturizer', 'facial cleanser', 'serum', 'sunscreen skincare'] }),
      node('Makeup', { positive: ['foundation makeup', 'lipstick', 'mascara', 'eyeshadow', 'concealer'] }),
      node('Hair Care', { positive: ['shampoo', 'conditioner', 'hair styling', 'hair mask'] }),
      node('Nail Care', { positive: ['nail polish', 'nail file', 'manicure kit'], negative: ['dog nail clipper'] }),
      node('Tools & Accessories', { positive: ['makeup brush', 'beauty blender', 'cosmetic bag'] }),
    ],
  }),

  node('Health & Wellness', {
    description: 'Supplements, personal health, and wellness products.',
    positive: ['supplement', 'vitamin', 'wellness', 'health product', 'essential oil', 'first aid'],
    synonyms: ['nutrition', 'self-care'],
    negative: ['cosmetic makeup'],
    children: [
      node('Vitamins & Supplements', { positive: ['vitamin', 'supplement capsule', 'protein powder', 'probiotic'] }),
      node('Personal Care', { positive: ['personal hygiene', 'oral care', 'toothbrush', 'deodorant'] }),
      node('Aromatherapy', { positive: ['essential oil', 'diffuser aromatherapy'] }),
      node('First Aid', { positive: ['first aid kit', 'bandage', 'antiseptic'] }),
      node('Sleep & Relaxation', { positive: ['sleep aid', 'relaxation product', 'sound machine'] }),
    ],
  }),

  node('Man Cave', {
    description: 'Novelty and decor items for a man cave or game room.',
    positive: ['man cave', 'game room decor', 'bar sign', 'pool table accessory', 'poker set', 'beer sign'],
    synonyms: ['garage decor', 'game room'],
    negative: [],
    children: [
      node('Signs & Wall Decor', { positive: ['metal bar sign', 'neon sign', 'novelty wall sign'] }),
      node('Bar & Game Accessories', { positive: ['poker chip set', 'dart board', 'bar stool', 'beer mug'] }),
      node('Furniture & Seating', { positive: ['recliner man cave', 'game room chair', 'bar cart'] }),
    ],
  }),
];

module.exports = { defaultCategories };
