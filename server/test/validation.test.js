import assert from 'node:assert/strict';
import test from 'node:test';

import {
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
