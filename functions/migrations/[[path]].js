/*
 * FILE NOTE
 * What: Guard on purpose. The site is served from the repo root, so this makes every URL under /migrations/ answer "Not found",
 * hiding the database schema from visitors. functions/functions/[[path]].js does the same for /functions/.
 * Careful: do NOT delete these two files. Without them the API source and the database schema would download as plain files.
 */
/* The site is served from the repo root, so hide the API source
   files from visitors. (The code is public on GitHub anyway.) */
export function onRequest() {
  return new Response('Not found', { status: 404 });
}
