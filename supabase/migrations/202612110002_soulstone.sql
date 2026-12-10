begin;
insert into public.partner_properties (
  id, kind, name, location, description, sleeping, amenities, house_rules, photos, meal_rate
) values (
  'soulstone-villa', 'villa', 'Soulstone Villa', 'Karjat, Maharashtra',
  'A private pool villa in Karjat for getaways with family and friends.',
  '3 AC bedrooms · 4 bathrooms · Up to 10 guests',
  array[
    'Private swimming pool · A pool reserved for your group.',
    'Air conditioning · All 3 bedrooms and the living room are air-conditioned.',
    '4 bathrooms · Each bathroom has a geyser.',
    'Private garden and terrace · Outdoor spaces for your group to enjoy.',
    'Indoor and outdoor games · Table tennis, cricket, badminton, basketball, carrom, chess and Ludo.',
    'Fully equipped kitchen · Fridge, microwave, gas stove, water purifier and utensils.',
    'Wi-Fi and entertainment · Wi-Fi, Android TV and a music system.',
    '2 dedicated caretakers · On-site support during your stay.',
    'Free private parking · Parking is available at the villa.'
  ],
  array['Check-in at 1:00 PM', 'Check-out at 11:00 AM the next day'],
  array[
    '/villas/soulstone/vaulted-bedroom.webp',
    '/villas/soulstone/villa-and-pool.webp',
    '/villas/soulstone/bedroom-and-hills.webp',
    '/villas/soulstone/living-room.webp',
    '/villas/soulstone/terrace-at-dusk.webp',
    '/villas/soulstone/pool-hill-view.webp',
    '/villas/soulstone/terrace-table-tennis.webp',
    '/villas/soulstone/dining-room.webp',
    '/villas/soulstone/garden-gazebo.webp',
    '/villas/soulstone/green-bedroom.webp',
    '/villas/soulstone/pool-at-dusk.webp',
    '/villas/soulstone/bedroom-window.webp',
    '/villas/soulstone/kitchen.webp',
    '/villas/soulstone/covered-terrace.webp',
    '/villas/soulstone/garden-view.webp',
    '/villas/soulstone/bedroom-seating.webp',
    '/villas/soulstone/bedroom-armchair.webp',
    '/villas/soulstone/terrace-swing.webp',
    '/villas/soulstone/living-room-sofas.webp',
    '/villas/soulstone/living-room-tv.webp',
    '/villas/soulstone/living-room-armchair.webp',
    '/villas/soulstone/tv-and-music-system.webp',
    '/villas/soulstone/reading-corner.webp',
    '/villas/soulstone/garden-at-dusk.webp',
    '/villas/soulstone/pool-at-night.webp'
  ],
  1200
);
insert into public.partner_rooms (property_id,name,units,capacity,nightly_rate,weekday_rates)
values ('soulstone-villa','Whole villa',1,10,15000,'{"0":18000,"5":18000,"6":25000}');
insert into public.partner_nights (room_id,night,rate,meal_included)
select r.id, h.night, h.rate, h.meal_included
from public.partner_rooms r cross join (values
  (date '2026-12-25',25000,false), (date '2026-12-26',25000,false), (date '2026-12-31',70000,true)
) h(night,rate,meal_included)
where r.property_id = 'soulstone-villa';
commit;
