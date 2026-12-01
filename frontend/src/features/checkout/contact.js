import { findDistrict } from '@shop/shared/constants/bdLocations';
import { addressBody } from '@shop/shared/schemas/account';

// The simple checkout form's details (name, mobile, address, district, upazila/thana) and their
// conversion to the API's address. Messages in Bangla, like the form.

export const EMPTY_CONTACT = { fullName: '', phone: '', line1: '', district: '', upazila: '' };

/** Bangladesh mobile numbers: 01XXXXXXXXX, optionally with +88 / 88, spaces or dashes. */
const isBdMobile = (value) => /^(?:\+?88)?01[3-9]\d{8}$/.test(value.replace(/[\s-]/g, ''));

/** Problems with the typed details, in Bangla (empty: complete). */
export function contactErrors(contact) {
  const errors = {};
  if (!contact.fullName.trim()) errors.fullName = 'আপনার নাম লিখুন';
  else if (contact.fullName.trim().length > 100) errors.fullName = 'নাম ১০০ অক্ষরের মধ্যে লিখুন';
  if (!contact.phone.trim()) errors.phone = 'আপনার মোবাইল নাম্বার লিখুন';
  else if (!isBdMobile(contact.phone.trim()))
    errors.phone = 'সঠিক মোবাইল নাম্বার লিখুন (যেমন 01712345678)';
  if (!contact.line1.trim()) errors.line1 = 'আপনার ঠিকানা লিখুন';
  else if (contact.line1.trim().length > 200) errors.line1 = 'ঠিকানা ২০০ অক্ষরের মধ্যে লিখুন';
  if (!contact.district) errors.district = 'জেলা বেছে নিন';
  if (!contact.upazila) errors.upazila = 'উপজেলা / থানা বেছে নিন';
  return errors;
}

/**
 * The typed details as the API's address (`city` = district, `state` = division, `area` =
 * upazila or thana, country Bangladesh), or undefined while something is missing or invalid.
 */
export function toAddress(contact) {
  if (Object.keys(contactErrors(contact)).length) return undefined;
  const district = findDistrict(contact.district);
  const address = {
    fullName: contact.fullName.trim(),
    phone: contact.phone.trim(),
    line1: contact.line1.trim(),
    area: contact.upazila,
    city: district.name,
    state: district.division,
    country: 'BD',
  };
  return addressBody.safeParse(address).success ? address : undefined;
}
