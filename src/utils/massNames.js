import { MASS_KEYWORDS } from './Constants.js';

export function isMassMeshName(name) {
    return /^mass(?:[\s_-]*\d+)?(?=$|[\s_-])/i.test(String(name).trim());
}

export function getMassLabelNumber(name) {
    const text = String(name).trim();
    if (/hat/i.test(text) || !MASS_KEYWORDS.some(keyword => text.toLowerCase().includes(keyword))) return null;
    // Prefer the lesion ID over sizes, locations and classification numbers in the suffix.
    const numberedLesion = text.match(/(?:^|[\s_-])(?:mass|tumor|cancer|cyst)[\s_-]*(\d+)(?=$|[\s_-])/i);
    return numberedLesion?.[1] ?? text.match(/.+?_?(\d+)$/)?.[1] ?? null;
}
