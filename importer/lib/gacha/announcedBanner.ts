import type { HeadhuntingBanner } from './headhuntingBanners';

/** A CN single-focus notice can specify the entire model before the client assigns a pool ID.
 * Keep the catalogue pending. Only the event, forecast and simulator use this read-only view. */
export function announcedFeaturedBanner(banner: HeadhuntingBanner): HeadhuntingBanner {
  const { announcedLineup: lineup, announcedOperators, announcedRates: rates } = banner;
  if (banner.lineupSource !== 'pending' || banner.globalLineupPending || banner.pull_type !== 'featured'
      || banner.globalPoolId || banner.global_window?.timingSource || !banner.cn_window?.timingSource
      || !lineup || !announcedOperators || lineup.six.length !== 1 || !lineup.five.length || lineup.rateUpSix.length
      || rates?.six !== .5 || rates.five !== .5 || rates.focusedAfter !== 150
      || (lineup.four?.length && !announcedFourShare(banner))) return banner;

  const featured = announcedOperators.filter(op => op.acquisition === 'featured');
  if (new Set(featured.map(op => op.cnName)).size !== featured.length) return banner;
  const matches = (rarity: number, names: string[]) => names.flatMap(name =>
    featured.filter(op => op.cnName === name && op.rarity === rarity).map(op => op.name));
  const six_stars = matches(6, lineup.six);
  const five_stars = matches(5, lineup.five);
  const four_stars = matches(4, lineup.four ?? []);
  const all = [...six_stars, ...five_stars, ...four_stars];
  if (six_stars.length !== 1 || five_stars.length !== lineup.five.length || four_stars.length !== (lineup.four?.length ?? 0)
      || featured.length !== all.length || new Set(all).size !== all.length || all.some(name => !name.trim())) return banner;
  return { ...banner, lineupSource: 'announcement', six_stars, five_stars, four_stars };
}

export function announcedFourShare(banner: HeadhuntingBanner) {
  const share = banner.announcedRates?.four;
  return banner.pull_type === 'featured' && typeof share === 'number' && share > 0 && share <= 1 ? share : undefined;
}
