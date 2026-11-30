const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+232\d{8}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function parseAdminCreateUserInput(value) {
  const body = requireRecord(value);
  const input = parseSignupInput(body);
  if (!['user', 'agent', 'field_officer'].includes(body.role)) {
    throw new ValidationError('Role must be user, agent, or field_officer.');
  }
  return { ...input, role: body.role };
}

export function parseFarmerInput(value, cloudName) {
  const body = requireRecord(value);
  const fullName = typeof body.fullName === 'string'
    ? body.fullName.trim().replace(/\s+/g, ' ')
    : '';
  const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
  const community = typeof body.community === 'string' ? body.community.trim() : '';
  const cooperativeName = typeof body.cooperativeName === 'string'
    ? body.cooperativeName.trim()
    : '';
  const provinceId = body.provinceId;
  const chiefdomId = body.chiefdomId;
  const profilePhotoUrl = typeof body.profilePhotoUrl === 'string'
    ? body.profilePhotoUrl.trim()
    : '';
  const profilePhotoPublicId = typeof body.profilePhotoPublicId === 'string'
    ? body.profilePhotoPublicId.trim()
    : '';

  if (fullName.length === 0 || fullName.length > 120) {
    throw new ValidationError('Full name must be between 1 and 120 characters.');
  }
  if (!phonePattern.test(phoneNumber)) {
    throw new ValidationError('Enter a valid +232 phone number with 8 digits.');
  }
  if (!Number.isSafeInteger(provinceId) || provinceId < 1) {
    throw new ValidationError('Select a valid province.');
  }
  if (!Number.isSafeInteger(chiefdomId) || chiefdomId < 1) {
    throw new ValidationError('Select a valid chiefdom.');
  }
  if (community.length === 0 || community.length > 160) {
    throw new ValidationError('Community must be between 1 and 160 characters.');
  }
  if (cooperativeName.length === 0 || cooperativeName.length > 160) {
    throw new ValidationError('Cooperative must be between 1 and 160 characters.');
  }
  if (!cloudName || !/^[a-z0-9-]+$/i.test(cloudName)) {
    throw new ValidationError('Cloudinary image uploads are not configured on the server.');
  }

  let photoUrl;
  try {
    photoUrl = new URL(profilePhotoUrl);
  } catch {
    throw new ValidationError('Upload a valid profile photo.');
  }
  if (
    photoUrl.protocol !== 'https:' ||
    photoUrl.hostname !== 'res.cloudinary.com' ||
    !photoUrl.pathname.startsWith(`/${cloudName}/image/upload/`) ||
    profilePhotoPublicId.length === 0 ||
    profilePhotoPublicId.length > 255
  ) {
    throw new ValidationError('Upload a valid profile photo.');
  }

  return {
    fullName,
    phoneNumber,
    provinceId,
    chiefdomId,
    community,
    cooperativeName,
    profilePhotoUrl,
    profilePhotoPublicId,
  };
}

export function parseFarmerReviewInput(value) {
  const body = requireRecord(value);
  if (body.status === 'verified') {
    return { status: 'verified', rejectionReason: null };
  }
  if (body.status !== 'rejected') {
    throw new ValidationError('Status must be verified or rejected.');
  }

  const rejectionReason =
    typeof body.rejectionReason === 'string' ? body.rejectionReason.trim() : '';
  if (rejectionReason.length === 0 || rejectionReason.length > 1000) {
    throw new ValidationError('Provide a rejection reason between 1 and 1000 characters.');
  }
  return { status: 'rejected', rejectionReason };
}

export function isValidUuid(value) {
  return typeof value === 'string' && uuidPattern.test(value);
}

export function parseLoginInput(value) {
  const body = requireRecord(value);
  return {
    ...validateContact(body),
    password: validatePassword(body.password, false),
  };
}
