/**
 * Unit handling and compatible conversion for Boli Ledger.
 * Supports:
 * - Weight: kg, g
 * - Volume: litre, ml
 * - Count/Packaging: piece, packet, box, bottle, bag
 *
 * Rule: NEVER convert incompatible units (e.g. piece to weight or volume).
 * Never guess a missing unit.
 */

const UNIT_SYNONYMS = {
  // Weight
  kg: 'kg',
  kgs: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',

  // Volume
  l: 'litre',
  lt: 'litre',
  ltr: 'litre',
  litre: 'litre',
  litres: 'litre',
  liter: 'litre',
  liters: 'litre',
  ml: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',

  // Count & Packaging
  piece: 'piece',
  pieces: 'piece',
  pc: 'piece',
  pcs: 'piece',
  packet: 'packet',
  packets: 'packet',
  pack: 'packet',
  packs: 'packet',
  box: 'box',
  boxes: 'box',
  bottle: 'bottle',
  bottles: 'bottle',
  bag: 'bag',
  bags: 'bag',
};

const UNIT_FULL_NAMES = {
  kg: 'kilograms',
  g: 'grams',
  litre: 'litres',
  ml: 'millilitres',
  piece: 'pieces',
  packet: 'packets',
  box: 'boxes',
  bottle: 'bottles',
  bag: 'bags',
};

function normalizeUnit(rawUnit) {
  if (!rawUnit) return null;
  const clean = String(rawUnit).trim().toLowerCase();
  return UNIT_SYNONYMS[clean] || clean;
}

function getUnitSpokenName(unit, quantity = 1) {
  const norm = normalizeUnit(unit);
  if (!norm) return '';
  if (quantity === 1) {
    if (norm === 'kg') return 'kilogram';
    if (norm === 'g') return 'gram';
    if (norm === 'litre') return 'litre';
    if (norm === 'ml') return 'millilitre';
    return norm;
  }
  return UNIT_FULL_NAMES[norm] || norm;
}

/**
 * Checks if two units are compatible for conversion.
 * Returns true if both are weight (kg, g) or both are volume (litre, ml) or identical.
 */
function areUnitsCompatible(unitA, unitB) {
  const a = normalizeUnit(unitA);
  const b = normalizeUnit(unitB);
  if (!a || !b) return false;
  if (a === b) return true;

  const isWeight = (u) => u === 'kg' || u === 'g';
  const isVolume = (u) => u === 'litre' || u === 'ml';
  const isCount = (u) => ['piece', 'packet', 'box', 'bottle', 'bag', 'pcs'].includes(u);

  if (isWeight(a) && isWeight(b)) return true;
  if (isVolume(a) && isVolume(b)) return true;
  // If either unit is generic count/pieces (or matches), allow 1:1 count addition/deduction
  if ((a === 'piece' || a === 'pcs') && isCount(b)) return true;
  if (isCount(a) && (b === 'piece' || b === 'pcs')) return true;
  return false;
}

/**
 * Converts quantity from sourceUnit to targetUnit if compatible.
 * Returns converted quantity or null if incompatible.
 */
function convertUnitQuantity(quantity, sourceUnit, targetUnit) {
  const num = Number(quantity);
  if (!Number.isFinite(num)) return null;
  const src = normalizeUnit(sourceUnit);
  const tgt = normalizeUnit(targetUnit);

  if (src === tgt) return num;

  // Weight conversions
  if (src === 'kg' && tgt === 'g') return num * 1000;
  if (src === 'g' && tgt === 'kg') return num / 1000;

  // Volume conversions
  if (src === 'litre' && tgt === 'ml') return num * 1000;
  if (src === 'ml' && tgt === 'litre') return num / 1000;

  // Generic count to specific count (1 piece of bottle = 1 bottle)
  if ((src === 'piece' || src === 'pcs') || (tgt === 'piece' || tgt === 'pcs')) {
    return num;
  }

  return null;
}

/**
 * Extracts quantity, unit, and clean item from phrases like:
 * "10 kg of sugar", "20 water bottles", "5 packets of tea", "2 kg sugar", "500 g dal"
 */
function extractQuantityAndUnit(text) {
  if (!text) return { quantity: null, unit: null, cleanItem: '' };

  const clean = String(text).trim();

  // Pattern for: number + optional space + unit + optional "of" + item
  // e.g., "10 kg of sugar", "10kg sugar", "20 bottles of water", "5 packets"
  const unitKeys = Object.keys(UNIT_SYNONYMS).sort((a, b) => b.length - a.length).join('|');
  const unitRegex = new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(${unitKeys})\\b(?:\\s+of\\b)?`, 'i');

  const match = clean.match(unitRegex);
  if (match) {
    const qty = Number(match[1]);
    const rawUnit = match[2];
    const normalized = normalizeUnit(rawUnit);
    // remove the quantity + unit segment to find the item
    let rest = clean.replace(match[0], ' ').trim();
    // remove leading/trailing noise words (including pronouns like "I", "we", "maine", "humne")
    rest = rest.replace(/\b(i|we|maine|humne|bought|purchase|purchased|restock|stock|sale|sold|add|to|for|of|ki|ka|ke|kharida|kharidi|becha|bechi)\b/gi, ' ').replace(/\s+/g, ' ').trim();

    return {
      quantity: qty,
      unit: normalized,
      cleanItem: rest,
    };
  }

  return { quantity: null, unit: null, cleanItem: clean };
}

module.exports = {
  UNIT_SYNONYMS,
  UNIT_FULL_NAMES,
  normalizeUnit,
  getUnitSpokenName,
  areUnitsCompatible,
  convertUnitQuantity,
  extractQuantityAndUnit,
};
