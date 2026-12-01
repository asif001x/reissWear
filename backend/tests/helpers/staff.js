import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { env } from '../../src/config/env.js';
import { hashToken, randomToken, signAccessToken } from '../../src/lib/tokens.js';
import { Session } from '../../src/modules/auth/session.model.js';
import { Role } from '../../src/modules/roles/role.model.js';
import { User } from '../../src/modules/users/user.model.js';
import { hashPassword } from '../../src/lib/password.js';
import { ORIGIN, PASSWORD } from './testClient.js';

let counter = 0;

/**
 * TEST FIXTURE: an account with a real argon2 password, for tests that sign in through the
 * real login endpoints. `roleSlug` is required for working staff; omit it for a role-less
 * (invalid) staff account. Inserted directly so invalid states can be built too.
 * @param {{ accountType?: 'staff' | 'customer', email: string, roleSlug?: string,
 *   status?: string, password?: string }} options
 */
export async function accountWithPassword({
  accountType = ACCOUNT_TYPES.STAFF,
  email,
  roleSlug,
  status = 'active',
  password = PASSWORD,
}) {
  const role = roleSlug ? await Role.findOne({ slug: roleSlug }) : null;
  if (roleSlug && !role) throw new Error(`Test role "${roleSlug}" does not exist (seed first)`);
  const { insertedId } = await User.collection.insertOne({
    name: 'Grace Hopper',
    email,
    passwordHash: await hashPassword(password),
    accountType,
    role: accountType === ACCOUNT_TYPES.STAFF ? (role?._id ?? null) : null,
    status,
    emailVerifiedAt: new Date(),
    failedLoginAttempts: 0,
    lockUntil: null,
    lastLoginAt: null,
    addresses: [],
    deletedAt: status === 'deleted' ? new Date() : null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return insertedId;
}

/**
 * TEST FIXTURE: a signed-in account without going through a login endpoint (fast; the login
 * endpoints have their own tests). It creates a real user and a real `sessions` document and signs a
 * real access token with the app's key, so `authenticate` treats it exactly like a login
 * cookie: the session must be live and the user active, and staff roles are read from the
 * database on every request.
 *
 * @param {import('express').Express} app
 * @param {{ accountType?: 'staff' | 'customer', roleSlug?: string, roleId?: unknown,
 *   status?: string }} options `roleSlug` looks up a seeded or created role by slug
 */
export async function signedInAccount(app, { accountType = ACCOUNT_TYPES.STAFF, ...options } = {}) {
  counter += 1;
  let roleId = options.roleId ?? null;
  if (options.roleSlug) {
    const role = await Role.findOne({ slug: options.roleSlug });
    if (!role) throw new Error(`Test role "${options.roleSlug}" does not exist (seed first)`);
    roleId = role._id;
  }
  const isStaff = accountType === ACCOUNT_TYPES.STAFF;
  // Inserted directly so tests can also build invalid states (e.g. staff whose role is gone).
  const { insertedId } = await User.collection.insertOne({
    name: `Test ${accountType} ${counter}`,
    email: `${accountType}-${counter}-${randomUUID().slice(0, 8)}@example.com`,
    passwordHash: 'not-used-by-these-tests',
    accountType,
    role: isStaff ? roleId : null,
    status: options.status ?? 'active',
    emailVerifiedAt: new Date(),
    failedLoginAttempts: 0,
    lockUntil: null,
    addresses: [],
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const session = await Session.create({
    user: insertedId,
    tokenHash: hashToken(randomToken()),
    familyId: randomUUID(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const accessToken = await signAccessToken({
    userId: insertedId.toString(),
    sessionId: session.id,
    accountType,
  });
  const cookie = `${env.ACCESS_COOKIE_NAME}=${accessToken}`;
  const withCookie = (req) => req.set('Cookie', cookie);
  const write = (req) => withCookie(req).set('Origin', ORIGIN);
  return {
    userId: insertedId,
    sessionId: session._id,
    get: (path) => withCookie(request(app).get(path)),
    post: (path, body) => write(request(app).post(path)).send(body ?? {}),
    patch: (path, body) => write(request(app).patch(path)).send(body ?? {}),
    delete: (path) => write(request(app).delete(path)),
    /** multipart/form-data with one file (`file`) and optional text fields. */
    upload: (path, buffer, { filename = 'photo.png', field = 'file', fields = {} } = {}) => {
      let req = write(request(app).post(path));
      for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
      return buffer === null ? req.field('nothing', '') : req.attach(field, buffer, filename);
    },
  };
}
