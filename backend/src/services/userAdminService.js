'use strict';

/**
 * User administration.
 *
 *  - Jury and student accounts are registered here with their CATS username;
 *    CATS passwords are never entered or stored. Admin accounts get a local
 *    password with `npm run set-admin-password`.
 *  - Accounts are deactivated, never deleted, so history stays intact.
 *  - An administrator cannot deactivate or demote their own account, which
 *    prevents locking the system out by mistake.
 *  - A role cannot change while the user is part of a project, because
 *    assignments and memberships depend on the role.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const HttpError = require('../utils/HttpError');

const COLUMNS = 'user_id, cats_username, name, email, role, is_active, created_at';

async function list({ role, q, active } = {}) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM users
      WHERE ($1::text IS NULL OR role = $1)
        AND ($2::boolean IS NULL OR is_active = $2)
        AND ($3::text IS NULL OR cats_username ILIKE '%' || $3 || '%' OR name ILIKE '%' || $3 || '%')
      ORDER BY role, name
      LIMIT 500`,
    [role ?? null, active ?? null, q ?? null]
  );
  return rows;
}

function conflictMessage(err) {
  if (err.code !== '23505') return null;
  return err.constraint === 'users_email_key'
    ? 'This e-mail address is already used'
    : 'This username is already registered';
}

async function create(data, adminId) {
  return db.withActor(adminId, async (client) => {
    let user;
    try {
      ({
        rows: [user],
      } = await client.query(
        `INSERT INTO users (cats_username, name, email, role)
         VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
        [data.cats_username, data.name, data.email ?? null, data.role]
      ));
    } catch (err) {
      const message = conflictMessage(err);
      if (message) throw new HttpError(409, message);
      throw err;
    }
    await auditRepository.insert(
      {
        actorUserId: adminId,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: user.user_id,
        newValue: { username: user.cats_username, name: user.name, role: user.role },
      },
      client
    );
    return user;
  });
}

async function update(userId, changes, adminId) {
  return db.withActor(adminId, async (client) => {
    const {
      rows: [before],
    } = await client.query(`SELECT ${COLUMNS} FROM users WHERE user_id = $1 FOR UPDATE`, [userId]);
    if (!before) throw new HttpError(404, 'User not found');

    if (
      userId === adminId &&
      (changes.is_active === false || (changes.role && changes.role !== before.role))
    ) {
      throw new HttpError(409, 'You cannot deactivate or change the role of your own account');
    }
    if (changes.role && changes.role !== before.role) {
      const { rows } = await client.query(
        `SELECT EXISTS (SELECT 1 FROM jury_assignments WHERE jury_id = $1)
             OR EXISTS (SELECT 1 FROM project_members WHERE student_id = $1)
             OR EXISTS (SELECT 1 FROM projects WHERE advisor_id = $1) AS busy`,
        [userId]
      );
      if (rows[0].busy) {
        throw new HttpError(409, 'Remove the user from their projects before changing the role');
      }
      if (changes.role !== 'Admin') {
        // A local password is only allowed for Admin accounts.
        await client.query('UPDATE users SET password_hash = NULL WHERE user_id = $1', [userId]);
      }
    }

    let after;
    try {
      ({
        rows: [after],
      } = await client.query(
        `UPDATE users
            SET name = COALESCE($2, name),
                email = CASE WHEN $3::boolean THEN $4 ELSE email END,
                role = COALESCE($5, role),
                is_active = COALESCE($6, is_active)
          WHERE user_id = $1
          RETURNING ${COLUMNS}`,
        [
          userId,
          changes.name ?? null,
          'email' in changes,
          changes.email ?? null,
          changes.role ?? null,
          changes.is_active ?? null,
        ]
      ));
    } catch (err) {
      const message = conflictMessage(err);
      if (message) throw new HttpError(409, message);
      throw err;
    }

    const pick = (u) => ({ name: u.name, email: u.email, role: u.role, is_active: u.is_active });
    await auditRepository.insert(
      {
        actorUserId: adminId,
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: userId,
        oldValue: pick(before),
        newValue: pick(after),
      },
      client
    );
    return after;
  });
}

module.exports = { list, create, update };
