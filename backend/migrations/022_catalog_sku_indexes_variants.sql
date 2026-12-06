-- Catalog engineering: SKUs, anti-dup guards, list indexes, full EU size variants.
-- Additive only — does not delete products or reset stock.

ALTER TABLE shoes_products
  ADD COLUMN IF NOT EXISTS sku TEXT;

-- Stable demo SKUs derived from existing product ids (no fabricated brand style codes).
UPDATE shoes_products
SET sku = 'SHOES-' || lpad(id::text, 4, '0')
WHERE sku IS NULL OR btrim(sku) = '';

CREATE UNIQUE INDEX IF NOT EXISTS shoes_products_sku_uidx
  ON shoes_products (sku)
  WHERE sku IS NOT NULL;

-- Disambiguate known duplicate display names using existing colorway / slug data only.
UPDATE shoes_products
SET name = 'Nike SB Dunk Low Pro Black/Grey'
WHERE id = 61 AND name = 'Nike SB Dunk Low Pro';

UPDATE shoes_products
SET name = 'Nike SB Dunk Low Pro Black/White'
WHERE id = 69 AND name = 'Nike SB Dunk Low Pro';

UPDATE shoes_products
SET name = 'Adidas Samba OG Black'
WHERE id = 66 AND name = 'Adidas Samba OG';

UPDATE shoes_products
SET name = 'Vans Authentic True White'
WHERE id = 28 AND name = 'Vans Authentic' AND lower(color) = 'true white';

UPDATE shoes_products
SET name = 'Vans Authentic Black'
WHERE id = 62 AND name = 'Vans Authentic' AND lower(color) = 'black';

-- Prevent future duplicate brand+name+colorway rows (existing catalog is unique after renames).
CREATE UNIQUE INDEX IF NOT EXISTS shoes_products_brand_name_color_uidx
  ON shoes_products (lower(brand), lower(name), lower(color));

CREATE INDEX IF NOT EXISTS shoes_products_brand_idx ON shoes_products (lower(brand));
CREATE INDEX IF NOT EXISTS shoes_products_category_idx ON shoes_products (lower(category));
CREATE INDEX IF NOT EXISTS shoes_products_gender_idx ON shoes_products (lower(gender));
CREATE INDEX IF NOT EXISTS shoes_products_price_idx ON shoes_products (price);
CREATE INDEX IF NOT EXISTS shoes_products_stock_idx ON shoes_products (stock) WHERE stock > 0;
CREATE INDEX IF NOT EXISTS shoes_products_created_idx ON shoes_products (created_at DESC NULLS LAST);

-- Ensure EU 36–46 variant rows exist for the primary colorway without changing existing stock.
INSERT INTO shoes_variants (product_id, size, color, stock)
SELECT p.id, s.size, p.color, 0
FROM shoes_products p
CROSS JOIN (VALUES (36),(37),(38),(39),(40),(41),(42),(43),(44),(45),(46)) AS s(size)
WHERE NOT EXISTS (
  SELECT 1 FROM shoes_variants v
  WHERE v.product_id = p.id AND v.size = s.size AND lower(v.color) = lower(p.color)
)
ON CONFLICT (product_id, size, color) DO NOTHING;

-- Optional size-level SKU for inventory tools (derived; does not invent Nike SKUs).
ALTER TABLE shoes_variants
  ADD COLUMN IF NOT EXISTS sku TEXT;

UPDATE shoes_variants v
SET sku = 'SHOES-' || lpad(v.product_id::text, 4, '0')
          || '-EU' || v.size::text
          || '-' || regexp_replace(lower(coalesce(v.color, 'na')), '[^a-z0-9]+', '-', 'g')
WHERE v.sku IS NULL OR btrim(v.sku) = '';

CREATE UNIQUE INDEX IF NOT EXISTS shoes_variants_sku_uidx
  ON shoes_variants (sku)
  WHERE sku IS NOT NULL;

CREATE INDEX IF NOT EXISTS shoes_variants_size_stock_idx
  ON shoes_variants (size, stock)
  WHERE stock > 0;

-- Reject empty / invalid catalog rows going forward (existing seed data already valid).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shoes_products_name_nonempty'
  ) THEN
    ALTER TABLE shoes_products
      ADD CONSTRAINT shoes_products_name_nonempty CHECK (length(btrim(name)) > 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shoes_products_brand_nonempty'
  ) THEN
    ALTER TABLE shoes_products
      ADD CONSTRAINT shoes_products_brand_nonempty CHECK (length(btrim(brand)) > 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shoes_products_price_positive'
  ) THEN
    ALTER TABLE shoes_products
      ADD CONSTRAINT shoes_products_price_positive CHECK (price > 0);
  END IF;
END $$;
