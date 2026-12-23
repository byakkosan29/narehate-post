/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/cms.js
   Content management for the Staff Room: characters,
   locations, notices, letters and issues (list, edit,
   delete) plus a read-only list of correspondents.

   Every function here is only reachable through the ADMIN
   block of functions/api/[[path]].js, which checks the
   ADMIN_TOKEN secret first. All queries are parameterised.
   Nothing that has already reached a reader's My Mail or
   a paper dispatch can be deleted: unpublish or archive it.
   ========================================================= */

import { ApiError, getDb, newId, nowIso, str } from './util.js';

const STATUS = {
  character: ['ACTIVE', 'INACTIVE'],
  location: ['ACTIVE', 'INACTIVE'],
  notice: ['ACTIVE', 'ARCHIVED']
};

async function count(db, sql, ...binds) {
  const row = await db.prepare(sql).bind(...binds).first();
  return (row && row.n) || 0;
}

/* ---------------- characters ---------------- */
export async function adminListCharacters(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM letters l WHERE l.character_id = c.character_id) AS letters
       FROM characters c ORDER BY c.name COLLATE NOCASE`
  ).all();
  return { success: true, characters: results };
}

export async function adminSaveCharacter(env, input = {}) {
  const db = await getDb(env);
  const row = {
    character_id: str(input.character_id, 60) || newId('CHR'),
    name: str(input.name, 120),
    role: str(input.role, 120),
    description: str(input.description, 2000),
    status: str(input.status, 20).toUpperCase() || 'ACTIVE'
  };
  if (!row.name) throw new ApiError('A character needs a name.');
  if (!STATUS.character.includes(row.status)) throw new ApiError('Unknown status.');
  await db.prepare(
    `INSERT INTO characters (character_id, name, role, description, status, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(character_id) DO UPDATE SET name=?2, role=?3, description=?4, status=?5`
  ).bind(row.character_id, row.name, row.role, row.description, row.status, nowIso()).run();
  return { success: true, character: row };
}

export async function adminDeleteCharacter(env, id) {
  const db = await getDb(env);
  id = str(id, 60);
  const used = await count(db, 'SELECT COUNT(*) AS n FROM letters WHERE character_id = ?1', id);
  if (used) throw new ApiError('This character writes ' + used + ' letter' + (used === 1 ? '' : 's') + '. Set them to INACTIVE instead of deleting.', 409);
  await db.prepare('DELETE FROM characters WHERE character_id = ?1').bind(id).run();
  return adminListCharacters(env);
}

/* ---------------- locations ---------------- */
export async function adminListLocations(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT x.*, (SELECT COUNT(*) FROM letters l WHERE l.location_id = x.location_id) AS letters
       FROM locations x ORDER BY x.name COLLATE NOCASE`
  ).all();
  return { success: true, locations: results };
}

export async function adminSaveLocation(env, input = {}) {
  const db = await getDb(env);
  const row = {
    location_id: str(input.location_id, 60) || newId('LOC'),
    name: str(input.name, 120),
    type: str(input.type, 80),
    description: str(input.description, 2000),
    status: str(input.status, 20).toUpperCase() || 'ACTIVE'
  };
  if (!row.name) throw new ApiError('A location needs a name.');
  if (!STATUS.location.includes(row.status)) throw new ApiError('Unknown status.');
  await db.prepare(
    `INSERT INTO locations (location_id, name, type, description, status, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(location_id) DO UPDATE SET name=?2, type=?3, description=?4, status=?5`
  ).bind(row.location_id, row.name, row.type, row.description, row.status, nowIso()).run();
  return { success: true, location: row };
}

export async function adminDeleteLocation(env, id) {
  const db = await getDb(env);
  id = str(id, 60);
  const used = await count(db, 'SELECT COUNT(*) AS n FROM letters WHERE location_id = ?1', id);
  if (used) throw new ApiError('This place is used by ' + used + ' letter' + (used === 1 ? '' : 's') + '. Set it to INACTIVE instead of deleting.', 409);
  await db.prepare('DELETE FROM locations WHERE location_id = ?1').bind(id).run();
  return adminListLocations(env);
}

/* ---------------- notices ---------------- */
export async function adminListNotices(env) {
  const db = await getDb(env);
  const { results } = await db.prepare('SELECT * FROM notices ORDER BY published_at DESC LIMIT 200').all();
  return { success: true, notices: results };
}

export async function adminDeleteNotice(env, id) {
  const db = await getDb(env);
  await db.prepare('DELETE FROM notices WHERE notice_id = ?1').bind(str(id, 60)).run();
  return adminListNotices(env);
}

/* ---------------- letters and issues ---------------- */
export async function adminDeleteLetter(env, id) {
  const db = await getDb(env);
  id = str(id, 60);
  const delivered = await count(db, 'SELECT COUNT(*) AS n FROM archives WHERE letter_id = ?1', id);
  if (delivered) {
    throw new ApiError('This letter is already in ' + delivered + ' reader' + (delivered === 1 ? "'s" : "s'") + ' My Mail and cannot be deleted. Set it to DRAFT to stop showing it in new issues.', 409);
  }
  await db.prepare('DELETE FROM letters WHERE letter_id = ?1').bind(id).run();
  return { success: true };
}

export async function adminDeleteIssue(env, id) {
  const db = await getDb(env);
  id = str(id, 60);
  const delivered = await count(db, 'SELECT COUNT(*) AS n FROM archives WHERE issue_id = ?1', id);
  const parcels = await count(db, 'SELECT COUNT(*) AS n FROM dispatches WHERE issue_id = ?1', id);
  if (delivered || parcels) {
    throw new ApiError('This issue has already been prepared for readers and cannot be deleted. Set its status to ARCHIVED instead.', 409);
  }
  await db.batch([
    db.prepare('DELETE FROM letters WHERE issue_id = ?1').bind(id),
    db.prepare('DELETE FROM issues WHERE issue_id = ?1').bind(id)
  ]);
  return { success: true };
}

/* ---------------- correspondents (read only) ---------------- */
export async function adminListUsers(env, search) {
  const db = await getDb(env);
  const q = '%' + str(search, 60).replace(/[%_]/g, '') + '%';
  const { results } = await db.prepare(
    `SELECT u.correspondent_id, u.name, u.username, u.email, u.status, u.joined_at, u.last_login,
            s.status AS subscription_status, s.delivery AS subscription_delivery
       FROM users u
       LEFT JOIN subscriptions s ON s.subscription_id = (
              SELECT subscription_id FROM subscriptions WHERE correspondent_id = u.correspondent_id
               ORDER BY created_at DESC LIMIT 1)
      WHERE (?1 = '%%' OR u.name LIKE ?1 OR u.username LIKE ?1 OR u.email LIKE ?1)
      ORDER BY u.joined_at DESC LIMIT 300`
  ).bind(q).all();
  return { success: true, users: results };
}
