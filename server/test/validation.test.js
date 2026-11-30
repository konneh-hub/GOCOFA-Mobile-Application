import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseFarmerInput,
  parseFarmerReviewInput,
  parseLoginInput,
  parseSignupInput,
  ValidationError,
} from '../src/validation.js';

test('signup normalizes email and full name', () => {
  assert.deepEqual(
    parseSignupInput({
      fullName: '  Ada   Lovelace ',
      email: ' ADA@EXAMPLE.COM ',
      password: 'correct horse battery',
    }),
    {
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: null,
      password: 'correct horse battery',
    },
  );
});

test('signup accepts an E.164 Sierra Leone phone number', () => {
  const input = parseSignupInput({
    fullName: 'Ada Lovelace',
    phone: '+23276123456',
    password: 'correct horse battery',
  });

  assert.equal(input.phone, '+23276123456');
  assert.equal(input.email, null);
});

test('login requires exactly one contact method', () => {
  assert.throws(
    () => parseLoginInput({ email: 'ada@example.com', phone: '+23276123456', password: 'secret' }),
    ValidationError,
  );
  assert.throws(
    () => parseLoginInput({ password: 'secret' }),
    ValidationError,
  );
});

test('signup rejects short passwords and invalid phone numbers', () => {
  assert.throws(
    () => parseSignupInput({ fullName: 'Ada', email: 'ada@example.com', password: 'short' }),
    /at least 8 bytes/,
  );
  assert.throws(
    () => parseSignupInput({ fullName: 'Ada', phone: '+232123', password: 'long enough' }),
    /valid \+232 phone number/,
  );
});

test('farmer registration normalizes names and validates its required profile fields', () => {
  assert.deepEqual(
    parseFarmerInput({
      fullName: '  Ada   Lovelace ',
      phoneNumber: '+23276123456',
      provinceId: 1,
      chiefdomId: 7,
      community: '  Kono ',
      profilePhotoUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farmer.jpg',
      profilePhotoPublicId: 'farmer',
      cooperativeName: '  Cocoa Co-op ',
    }, 'test-cloud'),
    {
      fullName: 'Ada Lovelace',
      phoneNumber: '+23276123456',
      provinceId: 1,
      chiefdomId: 7,
      community: 'Kono',
      profilePhotoUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farmer.jpg',
      profilePhotoPublicId: 'farmer',
      cooperativeName: 'Cocoa Co-op',
    },
  );
});

test('farmer registration rejects invalid phone, chiefdom ids, and external photo URLs', () => {
  const validInput = {
    fullName: 'Ada Lovelace',
    phoneNumber: '+23276123456',
    provinceId: 1,
    chiefdomId: 7,
    community: 'Kono',
    profilePhotoUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farmer.jpg',
    profilePhotoPublicId: 'farmer',
    cooperativeName: 'Cocoa Co-op',
  };
  assert.throws(
    () => parseFarmerInput({ ...validInput, phoneNumber: '076123456' }, 'test-cloud'),
    /valid \+232 phone number/,
  );
  assert.throws(
    () => parseFarmerInput({ ...validInput, chiefdomId: '7' }, 'test-cloud'),
    /valid chiefdom/,
  );
  assert.throws(
    () => parseFarmerInput({ ...validInput, profilePhotoUrl: 'https://example.com/photo.jpg' }, 'test-cloud'),
    /valid profile photo/,
  );
});

test('farmer review accepts verification and requires a bounded rejection reason', () => {
  assert.deepEqual(parseFarmerReviewInput({ status: 'verified' }), {
    status: 'verified',
    rejectionReason: null,
  });
  assert.deepEqual(
    parseFarmerReviewInput({ status: 'rejected', rejectionReason: '  Check the location.  ' }),
    { status: 'rejected', rejectionReason: 'Check the location.' },
  );
  assert.throws(
    () => parseFarmerReviewInput({ status: 'pending' }),
    /verified or rejected/,
  );
  assert.throws(
    () => parseFarmerReviewInput({ status: 'rejected', rejectionReason: '  ' }),
    /rejection reason/,
  );
  assert.throws(
    () => parseFarmerReviewInput({ status: 'rejected', rejectionReason: 'x'.repeat(1001) }),
    /rejection reason/,
  );
});
