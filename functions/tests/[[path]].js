/*
 * FILE NOTE
 * What: Guard on purpose, like functions/functions/[[path]].js. The site is served from the repo root, so this makes
 * every URL under /tests/ answer "Not found". Careful: do not delete.
 */
export function onRequest() {
  return new Response('Not found', { status: 404 });
}
