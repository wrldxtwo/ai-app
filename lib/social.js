/**
 * Reads social accounts through Windsor.ai, where the person has already signed in to them.
 * One key covers every account linked there, so more can be added without changing Homebase.
 */
const NETWORKS = {
  instagram: {
    name: "Instagram",
    profile: { account_name: "handle", followers_count: "followers", media_count: "posts" },
    post: { account_name: "handle", media_id: "id", timestamp: "at", media_caption: "text", media_permalink: "url", media_like_count: "likes", media_comments_count: "comments", media_views: "views" },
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
    if (["user_error", "unauthorized"].includes(body.code)) throw new Error("Windsor.ai did not accept the key, or no social account is linked there.");
    throw new Error(`Windsor.ai could not read your accounts (error ${res.status}). Try again later.`);
  }
  return body.data;
}

const rename = (row, map) => Object.fromEntries(Object.entries(map).map(([from, to]) => [to, row[from] ?? null]));

export async function fetchSocial(key, fetchFn = fetch) {
  const accounts = [];
  for (const [id, net] of Object.entries(NETWORKS)) {
    const profiles = await query(key, id, Object.keys(net.profile), fetchFn);
    const posts = (await query(key, id, Object.keys(net.post), fetchFn)).map((r) => rename(r, net.post));
    for (const row of profiles) {
      const p = rename(row, net.profile);
      // A plan that has run out returns a filler row with no account in it.
      if (!p.handle || p.followers == null) continue;
      accounts.push({
        network: net.name,
        ...p,
        followers: Number(p.followers),
        recent: posts
          .filter((x) => x.handle === p.handle && x.id)
          .map((x) => ({ ...x, at: +new Date(x.at), url: /^https:\/\/(www\.)?instagram\.com\//.test(x.url) ? x.url : null }))
          .sort((a, b) => b.at - a.at)
          .slice(0, 30),
      });
    }
  }
  if (!accounts.length) throw new Error("Windsor.ai returned no accounts. Your plan there may have run out.");
  return accounts;
}
