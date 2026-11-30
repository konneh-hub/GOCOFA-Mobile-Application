CREATE TABLE provinces (
  id SMALLSERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  sort_order SMALLINT NOT NULL UNIQUE
);

CREATE TABLE chiefdoms (
  id SMALLSERIAL PRIMARY KEY,
  province_id SMALLINT NOT NULL REFERENCES provinces(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  UNIQUE (province_id, name),
  UNIQUE (id, province_id)
);

CREATE TABLE farmers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  phone_number VARCHAR(12) NOT NULL,
  province_id SMALLINT NOT NULL REFERENCES provinces(id) ON DELETE RESTRICT,
  chiefdom_id SMALLINT NOT NULL,
  community VARCHAR(160) NOT NULL,
  profile_photo_url TEXT NOT NULL,
  profile_photo_public_id VARCHAR(255) NOT NULL,
  cooperative_name VARCHAR(160) NOT NULL,
  registered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT farmers_phone_format CHECK (phone_number ~ '^\+232[0-9]{8}$'),
  CONSTRAINT farmers_chiefdom_matches_province
    FOREIGN KEY (chiefdom_id, province_id)
    REFERENCES chiefdoms(id, province_id)
    ON DELETE RESTRICT
);

CREATE INDEX farmers_created_at_idx ON farmers(created_at DESC);
CREATE INDEX farmers_phone_number_idx ON farmers(phone_number);

INSERT INTO provinces (name, sort_order)
VALUES
  ('Eastern Province', 1),
  ('Northern Province', 2),
  ('North Western Province', 3),
  ('Southern Province', 4),
  ('Western Area', 5);

-- Chiefdom names: geoBoundaries SLE ADM3 (CC BY 4.0, 2016), mapped to provinces using district boundaries.
WITH chiefdom_seed (province_name, names) AS (
  VALUES
    ('Eastern Province', ARRAY[
      'Dama', 'Dea', 'Dodo', 'Fiama', 'Gaura', 'Gbane', 'Gbane Kandor', 'Gbense',
      'Gorama Kono', 'Gorama Mende', 'Jawie', 'Kamara', 'Kandu Leppiama', 'Kenema Town',
      'Kissi Kama', 'Kissi Teng', 'Kissi Tongi', 'Koidu Town', 'Kpeje Bongre', 'Kpeje West',
      'Langrama', 'Lei', 'Lower Bambara', 'Luawa', 'Mafindor', 'Malegohun', 'Malema',
      'Mandu', 'Niawa', 'Nimikoro', 'Nimiyama', 'Njaluahun', 'Nomo', 'Nongowa',
      'Penguia', 'Sandor', 'Simbaru', 'Small Bo', 'Soa', 'Tankoro', 'Toli', 'Tunkia',
      'Upper Bambara', 'Wandor', 'Yawei'
    ]::TEXT[]),
    ('Northern Province', ARRAY[
      'Biriwa', 'Bombali Sebora', 'Dembelia - Sink', 'Diang', 'Folosaba Dembel',
      'Gbanti Kamarank', 'Gbendembu Ngowa', 'Gbonkolenken', 'Kafe Simiria',
      'Kalansogoia', 'Kasunko', 'Kholifa Mabang', 'Kholifa Rowala', 'Kunike',
      'Kunike Barina', 'Libeisaygahun', 'Magbaimba Ndorh', 'Makari Gbanti', 'Makeni Town',
      'Malal Mara', 'Mongo', 'Neya', 'Nieni', 'Paki Masabong', 'Safroko Limba', 'Sambaya',
      'Sanda Loko', 'Sanda Tendaran', 'Sella Limba', 'Sengbe', 'Sulima', 'Tambakha', 'Tane',
      'Wara Wara Bafod', 'Wara Wara Yagal', 'Yoni'
    ]::TEXT[]),
    ('North Western Province', ARRAY[
      'Bramaia', 'Bureh Kasseh Ma', 'Buya Romende', 'Dibia', 'Gbinle Dixing',
      'Kaffu Bullom', 'Koya', 'Lokomasama', 'Maforki', 'Magbema', 'Mambolo',
      'Marampa', 'Masimera', 'Masungbala', 'Samu', 'Sanda Magbolont', 'TMS', 'Tonko Limba'
    ]::TEXT[]),
    ('Southern Province', ARRAY[
      'Badjia', 'Bagbo', 'Bagbwe(Bagbe)', 'Bagruwa', 'Barri', 'Bendu-Cha', 'Bo Town',
      'Boama', 'Bonthe Urban', 'Bum', 'Bumpe Ngao', 'Bumpeh', 'Dasse', 'Dema', 'Fakunya',
      'Galliness Perri', 'Gbo', 'Imperri', 'Jaiama Bongor', 'Jong', 'Kagboro', 'Kaiyamba',
      'Kakua', 'Kamajei', 'Komboya', 'Kongbora', 'Kori', 'Kowa', 'Kpaka', 'Kpanda Kemo',
      'Kwamebai Krim', 'Lower Banta', 'Lugbu', 'Makpele', 'Malen', 'Mono Sakrim',
      'Niawa Lenga', 'Nongoba Bullom', 'Panga Kabonde', 'Panga krim', 'Pejeh(Futa peje',
      'Ribbi', 'Selenga', 'Sittia', 'Sogbeni', 'Soro Gbema', 'Sowa', 'Tikonko', 'Timdale',
      'Upper Banta', 'Valunia', 'Wonde', 'Yakemu Kpukumu', 'Yawbeko'
    ]::TEXT[]),
    ('Western Area', ARRAY[
      'Central I', 'Central II', 'East I', 'East II', 'East III', 'Koya Rural',
      'Mountain Rural', 'Waterloo Rural', 'West I', 'West II', 'West III', 'York Rural'
    ]::TEXT[])
)
INSERT INTO chiefdoms (province_id, name)
SELECT provinces.id, names.name
FROM chiefdom_seed
JOIN provinces ON provinces.name = chiefdom_seed.province_name
CROSS JOIN LATERAL unnest(chiefdom_seed.names) AS names(name);
