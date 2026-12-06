/**
 * How every matcher of operator names folds a name: case, marks and separators aside, and the
 * letters NFKD leaves composed written the way English text spells the name without them. NFKD
 * splits "é" into "e" and a mark, but "ł" is a letter of its own, so the wiki's "Mlynar" never met
 * the record's "Młynar" and CN's Stronghold Headhunting (Nov 8 - Dec 2, 2026) was published with
 * its lineup pending all the way through. test-name-fold.mjs holds every operator record to this
 * table: a name with a Latin letter it cannot fold to a-z fails there, not in a lineup.
 */
export const TRANSLIT = { ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', æ: 'ae', Æ: 'Ae', œ: 'oe', Œ: 'Oe', ð: 'd', Ð: 'D', þ: 'th', Þ: 'Th', ß: 'ss', đ: 'd', Đ: 'D', ı: 'i' };
const COMPOSED = new RegExp(`[${Object.keys(TRANSLIT).join('')}]`, 'g');

/** The name with each letter NFKD keeps composed written as English text writes it. */
export const transliterate = text => String(text ?? '').replace(COMPOSED, ch => TRANSLIT[ch]);

/** A name as a key: letters and digits only, lower case, marks dropped, ł -> l (TRANSLIT). */
export const foldName = value => transliterate(value).normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
