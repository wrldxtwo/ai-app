/**
 * Reads social accounts through Windsor.ai, where the person has already signed in to them.
 * One key covers every account linked there, so more can be added without changing Homebase.
 */
const NETWORKS = {
  instagram: {
    name: "Instagram",
    site: /^https:\/\/(www\.)?instagram\.com\//,
    home: (handle) => `https://www.instagram.com/${encodeURIComponent(handle)}/`,
    profile: { account_name: "handle", followers_count: "followers", media_count: "posts" },
    post: { account_name: "handle", media_id: "id", timestamp: "at", media_caption: "text", media_permalink: "url", media_like_count: "likes", media_comments_count: "comments", media_views: "views" },
  },
  // Field names from windsor.ai/documentation/fields.
  youtube: {
    name: "YouTube",
    site: /^https:\/\/((www\.|m\.)?youtube\.com|youtu\.be)\//,
    profile: { account_name: "handle", subscriber_count: "followers", video_count: "posts" },
    post: { account_name: "handle", video: "id", published_at: "at", video_title: "text", videourl: "url", video_like_count: "likes", video_comment_count: "comments", video_view_count: "views" },
  },
  tiktok_organic: {
    name: "TikTok",
    site: /^https:\/\/(www\.|vm\.)?tiktok\.com\//,
    profile: { account_name: "handle", username: "user", total_followers_count: "followers", videos_count: "posts" },
    home: (_handle, user) => (user ? `https://www.tiktok.com/@${encodeURIComponent(user.replace(/^@/, ""))}` : null),
    post: { account_name: "handle", video_id: "id", video_create_datetime: "at", video_caption: "text", video_share_url: "url", video_likes: "likes", video_comments: "comments", video_views_count: "views" },
  },
};

async function query(key, network, fields, fetchFn) {
  const q = new URLSearchParams({ api_key: key, fields: fields.join(","), date_preset: "last_30dT" });
  let res;
  try {
    res = await fetchFn(`https://connectors.windsor.ai/${network}?${q}`, { signal: AbortSignal.timeout(120000) });
  } catch {
    throw new Error("Windsor.ai could not be reached. Try again later.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(body.data)) {
    // Error text can repeat the request, which holds the key, so only known problems are described.
    if (["user_error", "unauthorized"].includes(body.code)) throw Object.assign(new Error("Windsor.ai did not accept the key, or no social account is linked there."), { unlinked: true });
    throw new Error(`Windsor.ai could not read your accounts (error ${res.status}). Try again later.`);
  }
  return body.data;
}

const rename = (row, map) => Object.fromEntries(Object.entries(map).map(([from, to]) => [to, row[from] ?? null]));

export async function fetchSocial(key, fetchFn = fetch) {
  const accounts = [];
  let unlinked = null;
  for (const [id, net] of Object.entries(NETWORKS)) {
    let profiles;
    try {
      profiles = await query(key, id, Object.keys(net.profile), fetchFn);
    } catch (err) {
      if (!err.unlinked) throw err;
      unlinked = err; // a network that isn't linked is left out; the others still count
      continue;
    }
    const posts = (await query(key, id, Object.keys(net.post), fetchFn)).map((r) => rename(r, net.post));
    // Some networks send one row for each day, so only the first row with a number is used.
    const seen = new Set();
    for (const row of profiles) {
      const { user, ...p } = rename(row, net.profile);
      // A plan that has run out returns a filler row with no account in it.
      if (!p.handle || p.followers == null || seen.has(p.handle)) continue;
      seen.add(p.handle);
      accounts.push({
        network: net.name,
        ...p,
        followers: Number(p.followers),
        url: net.home?.(p.handle, user) ?? null,
        recent: posts
          .filter((x, i, all) => x.handle === p.handle && x.id && all.findIndex((y) => y.id === x.id) === i)
          .map((x) => ({ ...x, at: +new Date(x.at), url: net.site.test(x.url) ? x.url : null }))
          .sort((a, b) => b.at - a.at)
          .slice(0, 30),
      });
    }
  }
  if (!accounts.length && unlinked) throw unlinked;
  if (!accounts.length) throw new Error("Windsor.ai returned no accounts. Your plan there may have run out.");
  return accounts;
}
