import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { MAX_ADDRESSES } from '@shop/shared/schemas/account';
import { ApiError } from '../../lib/ApiError.js';
import { USER_STATUS, User } from './user.model.js';

/**
 * The only user shape returned to clients: no hash, counters, lock state or internal fields.
 * Staff also get their role (slug + name) and its current permissions, read from the database
 * by the caller; the SPA uses them to hide UI (the API enforces them on every request).
 * @param {object} user
 * @param {{ slug: string, name: string, permissions: string[] } | null} [role] staff only
 */
export const toPublicUser = (user, role = null) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone ?? null,
  accountType: user.accountType,
  emailVerified: Boolean(user.emailVerifiedAt),
  marketingOptIn: Boolean(user.marketingOptIn),
  createdAt: user.createdAt,
  ...(user.accountType === ACCOUNT_TYPES.STAFF && {
    role: role?.slug ?? null,
    roleName: role?.name ?? null,
    permissions: role ? [...role.permissions] : [],
  }),
});

export const toPublicAddress = (address) => ({
  id: address._id.toString(),
  fullName: address.fullName,
  phone: address.phone,
  line1: address.line1,
  line2: address.line2 ?? null,
  area: address.area ?? null,
  city: address.city,
  state: address.state,
  postalCode: address.postalCode ?? null,
  country: address.country,
  isDefault: Boolean(address.isDefault),
});

const userNotFound = () => ApiError.unauthorized(ERROR_CODES.INVALID_TOKEN, 'Please sign in again');

/** Every lookup is by the authenticated user's id: a customer can only ever reach their own data. */
async function loadOwnUser(userId) {
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw userNotFound();
  return user;
}

const addressNotFound = () => ApiError.notFound(ERROR_CODES.ADDRESS_NOT_FOUND, 'Address not found');

function findOwnAddress(user, addressId) {
  // .id() only searches this user's embedded addresses, so another customer's id is a 404.
  const address = user.addresses.id(addressId);
  if (!address) throw addressNotFound();
  return address;
}

function makeDefault(user, address) {
  for (const a of user.addresses) a.isDefault = a._id.equals(address._id);
}

/**
 * Checkout: the signed-in customer's account (name, email, phone, verification) and, when
 * `addressId` is given, that saved address. Another customer's address id is a 404.
 * Pass `session` to read inside a transaction.
 */
export async function getCheckoutCustomer(userId, addressId = null, { session = null } = {}) {
  const user = await User.findOne({ _id: userId, deletedAt: null }).session(session);
  if (!user) throw userNotFound();
  const address = addressId ? findOwnAddress(user, addressId).toObject() : null;
  return {
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    emailVerified: Boolean(user.emailVerifiedAt),
    addressCount: user.addresses.length,
    address,
  };
}

export async function getProfile(userId) {
  return toPublicUser(await loadOwnUser(userId));
}

/** `changes` is already restricted by profileUpdateBody to name, phone and marketingOptIn. */
export async function updateProfile(userId, changes) {
  const user = await loadOwnUser(userId);
  if (changes.name !== undefined) user.name = changes.name;
  if (changes.phone !== undefined) user.phone = changes.phone;
  if (changes.marketingOptIn !== undefined) user.marketingOptIn = changes.marketingOptIn;
  await user.save();
  return toPublicUser(user);
}

export async function listAddresses(userId) {
  const user = await loadOwnUser(userId);
  return user.addresses.map(toPublicAddress);
}

export async function addAddress(userId, { isDefault, ...fields }) {
  const user = await loadOwnUser(userId);
  if (user.addresses.length >= MAX_ADDRESSES) {
    throw new ApiError(
      409,
      ERROR_CODES.ADDRESS_LIMIT_REACHED,
      `You can save up to ${MAX_ADDRESSES} addresses`,
    );
  }
  user.addresses.push({ ...fields, isDefault: false });
  const address = user.addresses.at(-1);
  // The first address is always the default; later ones only when asked.
  if (isDefault || user.addresses.length === 1) makeDefault(user, address);
  await user.save();
  return toPublicAddress(address);
}

export async function updateAddress(userId, addressId, changes) {
  const user = await loadOwnUser(userId);
  const address = findOwnAddress(user, addressId);
  address.set(changes);
  await user.save();
  return toPublicAddress(address);
}

export async function deleteAddress(userId, addressId) {
  const user = await loadOwnUser(userId);
  const address = findOwnAddress(user, addressId);
  const wasDefault = address.isDefault;
  address.deleteOne();
  // Keep exactly one default while any address remains.
  if (wasDefault && user.addresses.length > 0) makeDefault(user, user.addresses[0]);
  await user.save();
}

export async function setDefaultAddress(userId, addressId) {
  const user = await loadOwnUser(userId);
  makeDefault(user, findOwnAddress(user, addressId));
  await user.save();
  return user.addresses.map(toPublicAddress);
}

// --- Staff accounts (Phase 2). Staff management itself lives in modules/staff. ---

/** Staff accounts (any status, not deleted) that hold `roleId`. */
export const countStaffWithRole = (roleId, { session } = {}) =>
  User.countDocuments(
    { accountType: ACCOUNT_TYPES.STAFF, role: roleId, deletedAt: null },
    { session },
  );

/** Number of non-deleted staff accounts per role id: `{ [roleId]: count }`. */
export async function countStaffByRole(roleIds) {
  const rows = await User.aggregate([
    { $match: { accountType: ACCOUNT_TYPES.STAFF, role: { $in: roleIds }, deletedAt: null } },
    { $group: { _id: '$role', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id.toString(), r.count]));
}

/** Whether an active, non-deleted staff account holds `roleId`. */
export const hasActiveStaffWithRole = async (roleId) =>
  Boolean(
    await User.exists({
      accountType: ACCOUNT_TYPES.STAFF,
      role: roleId,
      status: USER_STATUS.ACTIVE,
      deletedAt: null,
    }),
  );

/** `{ id, email, role }` of an active staff account holding `roleId`, or null. */
export async function findActiveStaffWithRole(roleId) {
  const user = await User.findOne(
    { accountType: ACCOUNT_TYPES.STAFF, role: roleId, status: USER_STATUS.ACTIVE, deletedAt: null },
    { email: 1 },
  )
    .sort({ createdAt: 1 })
    .lean();
  return user ? { id: user._id.toString(), email: user.email } : null;
}

/**
 * Creates an active customer whose email counts as verified. Only for the local development
 * seed (scripts/seedDevData.js), which cannot send verification emails; registration always
 * goes through the email link.
 */
export async function createVerifiedCustomerAccount({ name, email, passwordHash, addresses = [] }) {
  const user = await User.create({
    name,
    email,
    passwordHash,
    emailVerifiedAt: new Date(),
    acceptedTermsAt: new Date(),
    addresses,
  });
  return { id: user.id, email: user.email };
}

/** Whether any account (customer or staff, even soft-deleted) already uses this email. */
export const isEmailInUse = async (email) => Boolean(await User.exists({ email }));

/**
 * Creates an active, verified staff account. The caller has hashed the password with the
 * shared argon2id settings and checked the role exists.
 */
export async function createStaffAccount({ name, email, passwordHash, roleId }, { session } = {}) {
  const [user] = await User.create(
    [
      {
        name,
        email,
        passwordHash,
        accountType: ACCOUNT_TYPES.STAFF,
        role: roleId,
        emailVerifiedAt: new Date(),
      },
    ],
    { session: session ?? null },
  );
  return { id: user.id, email: user.email };
}
