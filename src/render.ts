/**
 * Best-effort chemistry text renderer.
 *
 * The original Word bank lost its sub/superscript formatting when exported as
 * plain text. This formatter restores common patterns *conservatively*:
 *   - charges / signs after a letter or ")"  -> superscript   (Ca2+, e-, Cl-)
 *   - digits directly after a letter or ")"  -> subscript      (H2SO4, Al2O3)
 *
 * It intentionally does NOT touch digit-then-letter tokens (3s, 2px, 1A),
 * decimals, or numbers separated by spaces, which avoids corrupting orbital
 * names, group labels and measurement values.
 *
 * This is a display convenience only. It is not a chemical validator: any
 * rendered formula is still subject to human review.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render explicit indices with baseline digits so mobile fonts need no special glyphs. */
export function formatScripts(raw: string): string {
  const plain = (chars: string) => chars.normalize("NFKC").replace(/−/g, "-");
  return escapeHtml(raw)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, chars => `<sup>${plain(chars)}</sup>`)
    .replace(/[₀-₉₊₋]+/g, chars => `<sub>${plain(chars)}</sub>`)
    .replace(/(×\s*)10(?:\^([+−-]?\d+)|([+−-]\d+))/g,
      (_, prefix, caret, signed) => `${prefix}10<sup>${plain(caret ?? signed)}</sup>`)
    // Flattened positive powers in the Word export. Leave e.g. × 100 and × 107.87 alone.
    .replace(/(\d+\.\d+ × )10(19|2[2-5]|[3-6])(?!\d|\.\d)/g, (_, prefix, exp) => `${prefix}10<sup>${exp}</sup>`)
    .replace(/10<sup>([+-]?\d+)<\/sup>/g, '<span class="power">10<sup>$1</sup></span>');
}

export function formatChem(raw: string): string {
  let s = formatScripts(raw);

  // In these ions the final digit counts atoms. Only the sign is the charge.
  s = s.replace(/\b(NH4|NH3CH3|CH3NH3)\+/g, "$1<sup>+</sup>").replace(/\bHCO3[-−](?![A-Za-z])/g, "HCO3<sup>-</sup>");

  // Superscript charges: optional digits then a single +/- attached to a letter
  // or closing paren, and NOT followed by another letter (so "X-ray" survives).
  // Must come before subscript handling.
  s = s.replace(
    /([A-Za-z)\]])(\d*[+\-−])(?![A-Za-z])/g,
    (_m, base: string, charge: string) => `${base}<sup>${charge.replace("−", "-")}</sup>`
  );

  // Subscripts: digits directly after a letter or closing paren.
  s = s.replace(/([A-Za-z)\]])(\d+)/g, (_m, base: string, num: string) => `${base}<sub>${num}</sub>`);

  // Restore blank markers for readability.
  s = s.replace(/_+/g, '<span class="blank">______</span>');

  return s;
}
