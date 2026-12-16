/* Text helpers: Arabic/English normalisation, fuzzy matching, language detection. */

const AR_DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

/* "أبي أغيّر البطاريه" -> "ابي اغير البطاريه". Used for matching only, never shown. */
export function normalizeAr(s = "") {
  return String(s)
    .replace(AR_DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* Key for comparing place names: drops "حي", "district", the article "ال"/"al". */
export function placeKey(s = "") {
  return normalizeAr(s)
    .replace(/^(حي|district|dist)\s+/, "")
    .replace(/\s+(district|dist|neighborhood|neighbourhood)$/, "")
    .split(" ")
    .filter((w) => !["al", "el"].includes(w))
    .map((w) => w.replace(/^ال(?=..)/, "").replace(/^(al|el)-?(?=...)/, ""))
    .join("");
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/* How many typos we forgive for a word of this length. */
export const typoBudget = (len) => (len <= 3 ? 0 : len <= 6 ? 1 : 2);

/* "ar" if the message has Arabic letters, "en" if it is Latin only, else null. */
export function detectLang(s = "") {
  if (/[؀-ۿ]/.test(s)) return "ar";
  if (/[A-Za-z]/.test(s)) return "en";
  return null;
}
