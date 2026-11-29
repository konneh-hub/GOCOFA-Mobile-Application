const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+232\d{8}$/;

export class ValidationError extends Error {}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value) {
  if (!isRecord(value)) {
    throw new ValidationError('Request body must be a JSON object.');
  }
  return value;
}

function validateContact(body) {
  const emailValue = body.email;
  const phoneValue = body.phone;

  if (
    (emailValue !== undefined && typeof emailValue !== 'string') ||
    (phoneValue !== undefined && typeof phoneValue !== 'string')
  ) {
    throw new ValidationError('Provide a valid email address or phone number.');
  }

  const email = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : '';
  const phone = typeof phoneValue === 'string' ? phoneValue.trim() : '';
  const hasEmail = email.length > 0;
  const hasPhone = phone.length > 0;

  if (hasEmail === hasPhone) {
    throw new ValidationError('Provide exactly one email address or phone number.');
  }
  if (hasEmail && (email.length > 254 || !emailPattern.test(email))) {
    throw new ValidationError('Enter a valid email address.');
  }
  if (hasPhone && !phonePattern.test(phone)) {
    throw new ValidationError('Enter a valid +232 phone number with 8 digits.');
  }

  return { email: hasEmail ? email : null, phone: hasPhone ? phone : null };
}

function validatePassword(password, requireMinimumLength) {
  if (typeof password !== 'string') {
    throw new ValidationError('Password is required.');
  }

  const byteLength = Buffer.byteLength(password, 'utf8');
  if (byteLength === 0 || (requireMinimumLength && byteLength < 8)) {
    throw new ValidationError(
      requireMinimumLength
        ? 'Password must be at least 8 bytes long.'
        : 'Password is required.',
    );
  }
  if (byteLength > 72) {
    throw new ValidationError('Password cannot exceed 72 bytes.');
  }

  return password;
}

export function parseSignupInput(value) {
  const body = requireRecord(value);
  if (typeof body.fullName !== 'string') {
    throw new ValidationError('Full name is required.');
  }

  const fullName = body.fullName.trim().replace(/\s+/g, ' ');
  if (fullName.length === 0 || fullName.length > 120) {
    throw new ValidationError('Full name must be between 1 and 120 characters.');
  }

  return {
    fullName,
    ...validateContact(body),
    password: validatePassword(body.password, true),
  };
}

export function parseLoginInput(value) {
  const body = requireRecord(value);
  return {
    ...validateContact(body),
    password: validatePassword(body.password, false),
  };
}
