// An enemy's handbook prose as its record prints it: the description and the ability lines of
// one enemy_handbook_table row. build-enemy-records.mjs writes the English records with these,
// and sync-official-enemy-text.mjs renders the JP, KR and CN rows with the same two functions,
// so a client's text is compared and written in the very form the English record has.
import { asList } from '../stage-pipeline/lib/level.mjs';
import { text } from '../stage-pipeline/lib/text.mjs';

/** The description, or null: '-' is the handbook's placeholder for none, as it is for no index. */
export function handbookDescription(entry) {
  const description = text(entry?.description);
  return description === '-' ? null : description;
}

/** The ability lines with their format ('normal', 'title', 'silence'); a line with no text is left out. */
export function handbookAbilities(entry) {
  return asList(entry?.abilityList)
    .map((a) => ({ text: text(a?.text), format: String(a?.textFormat || 'NORMAL').toLowerCase() }))
    .filter((a) => a.text);
}
