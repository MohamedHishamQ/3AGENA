-- Phase I: Remove hard-coded demo delivery zones so the owner defines
-- their own areas (delivery zones are empty by default now).
DELETE FROM delivery_zones
WHERE id IN ('zone_maadi', 'zone_mokattam', 'zone_tagamoa', 'zone_nasr_city');
