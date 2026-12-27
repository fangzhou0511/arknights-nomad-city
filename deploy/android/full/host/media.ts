// Both the host and the browser guest load artwork directly from the APK.
// Do not prompt for an external ZIP or play optional recordings absent here.
declare const __MEDIA__: Record<string, unknown>;
const fetchAsset = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    location.href,
  );
  if (
    url.origin === location.origin &&
    (url.pathname === "/resource-packs/current.json" ||
      Object.hasOwn(__MEDIA__, url.pathname))
  )
    return Promise.resolve(
      new Response(JSON.stringify(__MEDIA__[url.pathname] ?? null), {
        headers: { "Content-Type": "application/json" },
      }),
    );
  return fetchAsset(input, init);
};
export {};
