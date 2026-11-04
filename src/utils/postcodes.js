// "m1, bl  ls,M" -> "M1,BL,LS,M"
function normalizePostcodeAreas(input) {
  if (!input) return '';
  return [...new Set(
    String(input)
      .toUpperCase()
      .split(/[\s,;]+/)
      .map((p) => p.trim())
      .filter(Boolean)
  )].join(',');
}

module.exports = { normalizePostcodeAreas };