import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseFarmerInput,
  parseFarmerReviewInput,
  parseCocoaPurchaseInput,
  parseFarmInput,
  parseLoginInput,
  parseMarketplaceOrderReviewInput,
  parseMarketplaceCartQuantityInput,
  parseMarketplaceThemeInput,
  parsePasswordChangeInput,
  parseProductInput,
  parseSignupInput,
  parseUserProfileInput,
  parseUserProfilePhotoInput,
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

test('user profile changes preserve the registered contact method and require its password', () => {
  assert.deepEqual(parseUserProfileInput({
    fullName: '  Ada   Lovelace ',
    email: ' ADA@EXAMPLE.COM ',
    currentPassword: 'correct horse battery',
  }), {
    fullName: 'Ada Lovelace',
    contact: {
      email: 'ada@example.com',
      phone: null,
    },
    currentPassword: 'correct horse battery',
  });
  assert.throws(
    () => parseUserProfileInput({ fullName: 'Ada', phone: '+23276123456' }),
    /current password/,
  );
  assert.throws(
    () => parseUserProfileInput({
      fullName: 'Ada',
      email: 'ada@example.com',
      phone: '+23276123456',
      currentPassword: 'correct horse battery',
    }),
    /only the contact method/,
  );
});

test('password changes validate current and new password values', () => {
  assert.deepEqual(
    parsePasswordChangeInput({
      currentPassword: 'current password',
      newPassword: 'a different password',
    }),
    {
      currentPassword: 'current password',
      newPassword: 'a different password',
    },
  );
  assert.throws(
    () => parsePasswordChangeInput({
      currentPassword: 'same password',
      newPassword: 'same password',
    }),
    /different from your current password/,
  );
});

test('Marketplace cart quantities and theme preferences are validated', () => {
  assert.deepEqual(parseMarketplaceCartQuantityInput({ quantityKg: '3.500' }), {
    quantityKg: '3.500',
  });
  assert.throws(
    () => parseMarketplaceCartQuantityInput({ quantityKg: '0' }),
    /positive number/,
  );
  assert.deepEqual(parseMarketplaceThemeInput({ theme: 'dark' }), { theme: 'dark' });
  assert.throws(
    () => parseMarketplaceThemeInput({ theme: 'system' }),
    /dark or light/,
  );
});

test('farmer registration normalizes names and validates its required profile fields', () => {
  assert.deepEqual(
    parseFarmerInput({
      fullName: '  Ada   Lovelace ',
      phoneNumber: '+23276123456',
      provinceId: 1,
      chiefdomId: 7,
      district: '  Kono District ',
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
      district: 'Kono District',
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
    district: 'Kono District',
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
    () => parseFarmerInput({ ...validInput, district: ' ' }, 'test-cloud'),
    /District must be between 1 and 100 characters/,
  );
  assert.throws(
    () => parseFarmerInput({ ...validInput, profilePhotoUrl: 'https://example.com/photo.jpg' }, 'test-cloud'),
    /valid profile photo/,
  );
});

test('product submissions require valid availability, quantity, price, and Cloudinary photo data', () => {
  const photo = {
    secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/products/cocoa.jpg',
    publicId: 'products/cocoa',
  };
  assert.deepEqual(parseProductInput({
    name: '  Grade A   Cocoa ',
    sourceReceiptId: null,
    quantityKg: '15.125',
    pricePerKg: '8.50',
    available: true,
    photo,
  }, 'test-cloud'), {
    name: 'Grade A Cocoa',
    sourceReceiptId: null,
    quantityKg: '15.125',
    pricePerKg: '8.50',
    available: true,
    photo,
  });

  test('Marketplace order reviews accept confirmation or require a rejection reason', () => {
    assert.deepEqual(parseMarketplaceOrderReviewInput({ status: 'confirmed' }), {
      status: 'confirmed',
      rejectionReason: null,
    });
    assert.deepEqual(
      parseMarketplaceOrderReviewInput({
        status: 'rejected',
        rejectionReason: '  Insufficient stock  ',
      }),
      { status: 'rejected', rejectionReason: 'Insufficient stock' },
    );
    assert.throws(
      () => parseMarketplaceOrderReviewInput({ status: 'rejected' }),
      /Provide a rejection reason/,
    );
    assert.throws(
      () => parseMarketplaceOrderReviewInput({ status: 'pending' }),
      /Status must be confirmed or rejected/,
    );
  });
  assert.throws(
    () => parseProductInput({
      name: 'Cocoa',
      quantityKg: '15',
      pricePerKg: '8',
      available: true,
      photo: null,
    }, 'test-cloud'),
    /valid product photo/,
  );
  assert.throws(
    () => parseProductInput({
      name: 'Cocoa',
      quantityKg: '0',
      pricePerKg: '8',
      available: true,
      photo,
    }, 'test-cloud'),
    /Quantity in kilograms/,
  );
});

test('farmer review accepts verification and requires a bounded rejection reason', () => {
  assert.deepEqual(parseFarmerReviewInput({ status: 'verified' }), {
    status: 'verified',
    rejectionReason: null,
  });

  test('cocoa purchase input allows optional GPS and validates it when supplied', () => {
    const validInput = {
      farmerId: '00000000-0000-4000-8000-000000000099',
      farmId: '00000000-0000-4000-8000-000000000098',
      costPerKg: '12.50',
      quantityKg: '40.125',
      latitude: 8.4657,
      longitude: -13.2317,
      locationCapturedAt: new Date().toISOString(),
      paymentMethod: 'mobile_money',
      paymentProvider: 'africell',
      paymentProof: {
        secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/cocoa-purchases/africell-proof.jpg',
        publicId: 'cocoa-purchases/africell-proof',
      },
      photos: [{
        secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/cocoa-purchases/cocoa.jpg',
        publicId: 'cocoa-purchases/cocoa',
      }],
    };

    assert.deepEqual(parseCocoaPurchaseInput(validInput, 'test-cloud'), {
      ...validInput,
      locationCapturedAt: new Date(validInput.locationCapturedAt).toISOString(),
    });
    const { latitude, longitude, locationCapturedAt, ...withoutGps } = validInput;
    assert.deepEqual(parseCocoaPurchaseInput(withoutGps, 'test-cloud'), {
      ...withoutGps,
      latitude: null,
      longitude: null,
      locationCapturedAt: null,
    });
    assert.throws(
      () => parseCocoaPurchaseInput({ ...withoutGps, latitude }, 'test-cloud'),
      /complete and valid GPS location/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({ ...validInput, costPerKg: '0' }, 'test-cloud'),
      /Cost per kilogram/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({ ...validInput, quantityKg: '-1' }, 'test-cloud'),
      /Quantity in kilograms/,
    );
    assert.deepEqual(
      parseCocoaPurchaseInput({
        ...validInput,
        paymentMethod: 'bank',
        paymentProvider: null,
      }, 'test-cloud').paymentMethod,
      'bank',
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        paymentProof: null,
      }, 'test-cloud'),
      /Upload payment proof/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        paymentMethod: 'cash',
        paymentProvider: 'africell',
      }, 'test-cloud'),
      /Cash payments/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        paymentMethod: 'mobile_money',
        paymentProvider: null,
      }, 'test-cloud'),
      /Select Africell Money/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        paymentMethod: 'bank',
        paymentProvider: null,
        paymentProof: null,
      }, 'test-cloud'),
      /Upload payment proof/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({ ...validInput, latitude: 91 }, 'test-cloud'),
      /complete and valid GPS/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        locationCapturedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      }, 'test-cloud'),
      /fresh GPS/,
    );
    assert.throws(
      () => parseCocoaPurchaseInput({
        ...validInput,
        photos: [{ ...validInput.photos[0], secureUrl: 'https://example.com/photo.jpg' }],
      }, 'test-cloud'),
      /valid cocoa purchase photos/,
    );
  });

  test('farm registration calculates the enclosed area from validated GPS points', () => {
    const farm = parseFarmInput({
      farmerId: '00000000-0000-4000-8000-000000000099',
      latitude: 0.0005,
      longitude: 0.0005,
      boundary: [
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 0.001 },
        { latitude: 0.001, longitude: 0.001 },
        { latitude: 0.001, longitude: 0 },
      ],
      areaHectares: 999999,
      photos: [{
        secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farms/farm.jpg',
        publicId: 'farms/farm',
      }],
    }, 'test-cloud');

    assert.ok(farm.areaHectares > 0 && farm.areaHectares < 2);
    assert.equal(farm.latitude, 0.0005);
    assert.equal(farm.longitude, 0.0005);
    assert.equal(farm.boundary.length, 4);
    assert.deepEqual(farm.photos, [{
      secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farms/farm.jpg',
      publicId: 'farms/farm',
    }]);
  });

  test('farm registration rejects invalid or duplicate boundary points and foreign photo URLs', () => {
    const validInput = {
      farmerId: '00000000-0000-4000-8000-000000000099',
      latitude: 0.0005,
      longitude: 0.0005,
      boundary: [
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 0.001 },
        { latitude: 0.001, longitude: 0 },
      ],
      photos: [{
        secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farm.jpg',
        publicId: 'farm',
      }],
    };
    assert.throws(
      () => parseFarmInput({ ...validInput, boundary: [validInput.boundary[0], validInput.boundary[0], validInput.boundary[0]] }, 'test-cloud'),
      /distinct points/,
    );
    assert.throws(
      () => parseFarmInput({ ...validInput, latitude: 91 }, 'test-cloud'),
      /farm GPS location/,
    );
    assert.throws(
      () => parseFarmInput({ ...validInput, latitude: undefined }, 'test-cloud'),
      /farm GPS location/,
    );
    assert.throws(
      () => parseFarmInput({
        ...validInput,
        boundary: [{ latitude: 91, longitude: 0 }, ...validInput.boundary.slice(1)],
      }, 'test-cloud'),
      /invalid GPS coordinate/,
    );
    assert.throws(
      () => parseFarmInput({
        ...validInput,
        photos: [{ ...validInput.photos[0], secureUrl: 'https://example.com/farm.jpg' }],
      }, 'test-cloud'),
      /valid farm photos/,
    );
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
