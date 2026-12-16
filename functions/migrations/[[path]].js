/* The site is served from the repo root, so hide the API source
   files from visitors. (The code is public on GitHub anyway.) */
export function onRequest() {
  return new Response('Not found', { status: 404 });
}
