/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/rooms.js
   Front page rooms: the Map Room (places named in the letters a
   reader has opened) and the Museum (objects that travel with an
   issue). Staff manage the objects in Staff Room > Front page.
   Museum objects live in the existing `artifacts` table: rows with
   no correspondent_id are catalogue entries for a whole issue.
   ========================================================= */
import { ApiError, getDb, nowIso, str, newId } from './util.js';

const OPEN_LETTERS = `a.correspondent_id = ?1 AND a.unlocked_at IS NOT NULL`;

export async function getMyMap(env, user) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT loc.location_id, loc.name, loc.type, loc.description,
            GROUP_CONCAT(DISTINCT i.issue_number) AS issues, MIN(a.created_at) AS first_seen
       FROM archives a
       JOIN letters l ON l.letter_id = a.letter_id
       JOIN locations loc ON loc.location_id = l.location_id
       LEFT JOIN issues i ON i.issue_id = l.issue_id
      WHERE ${OPEN_LETTERS} AND loc.status = 'ACTIVE'
      GROUP BY loc.location_id ORDER BY first_seen`
  ).bind(user.CORRESPONDENT_ID).all();
  return { success: true, places: results };
}

export async function getMyMuseum(env, user) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT t.artifact_id, t.name, t.type, t.description, t.image, i.issue_number, i.title AS issue_title
       FROM artifacts t JOIN issues i ON i.issue_id = t.issue_id
      WHERE t.status = 'ACTIVE' AND (t.correspondent_id IS NULL OR t.correspondent_id = '')
        AND t.issue_id IN (SELECT a.issue_id FROM archives a WHERE ${OPEN_LETTERS})
      ORDER BY i.issue_number DESC, t.name COLLATE NOCASE`
  ).bind(user.CORRESPONDENT_ID).all();
  return { success: true, items: results };
}

export async function adminListArtifacts(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT t.*, i.issue_number, i.title AS issue_title FROM artifacts t LEFT JOIN issues i ON i.issue_id = t.issue_id
      WHERE t.correspondent_id IS NULL OR t.correspondent_id = '' ORDER BY i.issue_number DESC, t.name COLLATE NOCASE`
  ).all();
  return { success: true, artifacts: results };
}

export async function adminSaveArtifact(env, input = {}) {
  const db = await getDb(env);
  const row = {
    artifact_id: str(input.artifact_id, 60) || newId('ART'),
    issue_id: str(input.issue_id, 60),
    name: str(input.name, 200),
    type: str(input.type, 60),
    description: str(input.description, 3000),
    image: str(input.image, 80),
    status: str(input.status, 20).toUpperCase() === 'HIDDEN' ? 'HIDDEN' : 'ACTIVE'
  };
  if (!row.name) throw new ApiError('The object needs a name.');
  if (!row.issue_id || !(await db.prepare('SELECT 1 AS ok FROM issues WHERE issue_id = ?1').bind(row.issue_id).first())) throw new ApiError('Choose the issue this object travels with.');
  if (row.image && !/^\/api\/image\?id=IMG-[A-Z0-9]+$/.test(row.image)) throw new ApiError('That picture address is not one of ours. Upload the picture again.');
  await db.prepare(
    `INSERT INTO artifacts (artifact_id, correspondent_id, issue_id, name, type, description, image, registered_at, status)
     VALUES (?1, '', ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT(artifact_id) DO UPDATE SET issue_id=?2, name=?3, type=?4, description=?5, image=?6, status=?8`
  ).bind(row.artifact_id, row.issue_id, row.name, row.type, row.description, row.image, nowIso(), row.status).run();
  return adminListArtifacts(env);
}

export async function adminDeleteArtifact(env, id) {
  const db = await getDb(env);
  await db.prepare("DELETE FROM artifacts WHERE artifact_id = ?1 AND (correspondent_id IS NULL OR correspondent_id = '')").bind(str(id, 60)).run();
  return adminListArtifacts(env);
}
