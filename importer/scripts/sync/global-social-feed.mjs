import { fetchRegionalSocialPosts } from './regional-social-feed.mjs';

export function fetchGlobalSocialPosts(options) {
  return fetchRegionalSocialPosts('en', options);
}
