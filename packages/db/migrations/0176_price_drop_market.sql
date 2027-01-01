-- kind: schema
-- 0176: price_drop may carry drops measured against an authorised source's market history
-- (docs/decisions/0402). Widens a CHECK only; older code keeps working.
ALTER TABLE price_drop DROP CONSTRAINT IF EXISTS price_drop_method_check;
ALTER TABLE price_drop ADD CONSTRAINT price_drop_method_check
    CHECK (method IN ('previous', 'median', 'market'));
