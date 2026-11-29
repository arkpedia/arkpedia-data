/** Store labels may prefix the outfit's own name with its operator. */
export function outfitRewardName(name) {
  return name.split(' / ').at(-1).trim();
}
