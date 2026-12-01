CREATE SEQUENCE inventory_receipt_number_seq;

ALTER TABLE inventory_receipts
  ADD COLUMN receipt_number VARCHAR(40);

UPDATE inventory_receipts
SET receipt_number = 'GOCOFA-REC-' || LPAD(nextval('inventory_receipt_number_seq')::TEXT, 8, '0')
WHERE receipt_number IS NULL;

ALTER TABLE inventory_receipts
  ALTER COLUMN receipt_number SET DEFAULT (
    'GOCOFA-REC-' || LPAD(nextval('inventory_receipt_number_seq')::TEXT, 8, '0')
  ),
  ALTER COLUMN receipt_number SET NOT NULL,
  ADD CONSTRAINT inventory_receipts_receipt_number_unique UNIQUE (receipt_number);

ALTER TABLE cocoa_purchases
  ADD COLUMN payment_method VARCHAR(20),
  ADD COLUMN payment_provider VARCHAR(20),
  ADD COLUMN payment_proof_secure_url TEXT,
  ADD COLUMN payment_proof_public_id VARCHAR(255),
  ADD CONSTRAINT cocoa_purchases_payment_method_check CHECK (
    payment_method IS NULL OR payment_method IN ('cash', 'mobile_money', 'bank')
  ),
  ADD CONSTRAINT cocoa_purchases_payment_provider_check CHECK (
    payment_provider IS NULL OR payment_provider IN ('africell', 'orange')
  ),
  ADD CONSTRAINT cocoa_purchases_payment_details_check CHECK (
    (
      payment_method IS NULL
      AND payment_provider IS NULL
      AND payment_proof_secure_url IS NULL
      AND payment_proof_public_id IS NULL
    )
    OR (
      payment_method = 'cash'
      AND payment_provider IS NULL
      AND payment_proof_secure_url IS NULL
      AND payment_proof_public_id IS NULL
    )
    OR (
      payment_method = 'mobile_money'
      AND payment_provider IS NOT NULL
      AND payment_provider IN ('africell', 'orange')
      AND payment_proof_secure_url IS NOT NULL
      AND payment_proof_public_id IS NOT NULL
    )
    OR (
      payment_method = 'bank'
      AND payment_provider IS NULL
      AND payment_proof_secure_url IS NOT NULL
      AND payment_proof_public_id IS NOT NULL
    )
  );
