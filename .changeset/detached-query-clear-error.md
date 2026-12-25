---
'convex-svelte': patch
---

Fix `convexLoad` and `createDetachedQuery` results still reporting an earlier `error` after the query has recovered. A new value now clears it, as in `useQuery`.
