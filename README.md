# HGCM'26 Check-in Desk

Live check-in desk for HGCM'26 (20–23 December 2026). Rooms only (no syndicate groups).

- Front end: `public/index.html` (no build step).
- API: `netlify/functions/api.mjs` (Netlify Function), data in Netlify Blobs store `hgcm26`.
- Access: every API call needs the team passcode, set as the `CHECKIN_PASSCODE` environment variable in Netlify.

## Lists (Setup page, paste from Excel with the header row)
- Rooms: `room, beds, type (Male|Female|Couple), priority (yes/no)`
- Participants: `id, name, phone, gender, age, category, spouse_id, needs`

## Room allocation rules
1. People moved by hand, or already checked in, keep their room.
2. Couples (linked by `spouse_id`) share a Couple room.
3. People with special needs go first, into priority rooms.
4. Everyone else, ordered by category then age, fills Male / Female rooms in room-number order.
5. People left without a bed are reported.
