import { sendSuccess } from '../../lib/response.js';
import * as users from './users.service.js';

// Every call passes req.user.id: the service only ever touches the signed-in customer's data.

export async function getProfile(req, res) {
  sendSuccess(res, { user: await users.getProfile(req.user.id) });
}

export async function updateProfile(req, res) {
  sendSuccess(
    res,
    { user: await users.updateProfile(req.user.id, req.body) },
    {
      message: 'Profile updated',
    },
  );
}

export async function listAddresses(req, res) {
  sendSuccess(res, { addresses: await users.listAddresses(req.user.id) });
}

export async function addAddress(req, res) {
  sendSuccess(
    res,
    { address: await users.addAddress(req.user.id, req.body) },
    {
      status: 201,
      message: 'Address added',
    },
  );
}

export async function updateAddress(req, res) {
  const address = await users.updateAddress(req.user.id, req.params.addressId, req.body);
  sendSuccess(res, { address }, { message: 'Address updated' });
}

export async function deleteAddress(req, res) {
  await users.deleteAddress(req.user.id, req.params.addressId);
  res.status(204).end();
}

export async function setDefaultAddress(req, res) {
  const addresses = await users.setDefaultAddress(req.user.id, req.params.addressId);
  sendSuccess(res, { addresses }, { message: 'Default address updated' });
}
