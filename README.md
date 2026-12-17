# Abj Boyz

> E no easy for Ezekiel, but Emeka must make am.

A browser-based connections-and-corruption life-sim. Accounts are tied to the device, not a username/password — on first visit you pick a gender, then get a live, weighted random roll for your Godfather path (Senator's Son, Nepo Musician, Car Dealer, Yahoo Protégé, Middle Class Maniac, Area Boy — worst path is most common, best is rare). Who you know determines what you're good at, what jobs you can pull, and how fast you can rise. Boss jobs are safer and reliable; freelance jobs pay full but risk EFCC evidence. Get too hot, get frozen, and you'll need bail — crowdfunded by other players or paid off with real money.

## Stack
- **Frontend:** vanilla JS, hand-coded canvas isometric renderer — served directly by the Render backend (GitHub Pages was unreliable, see below) at the root URL
- **Backend:** Node.js + Express — hosted on Render
- **Database:** Supabase (Postgres), accessed via the publishable/anon key

### Why some logic lives in Postgres functions (`schema.sql`)
The backend connects to Supabase with the publishable key over REST, which can't run a
multi-table JS transaction the way a direct DB connection could. So anything that touches
more than one table atomically (job attempts, EFCC fines, bail contributions) is a Postgres
function (`attempt_job`, `pay_efcc_fine`, `contribute_to_bail`) called via `supabase.rpc(...)`.
Run the full `schema.sql` in Supabase's SQL editor before first use — it creates both the
tables and these functions.

## Running locally

**Backend:**
```
cd backend
cp .env.example .env   # fill in your Supabase URL + publishable key, and a JWT secret
npm install
npm start
```

**Frontend:** lives in `docs/`. The Render backend (`server.js`) serves these files directly via `express.static` at its own root URL — the whole game is reachable at the Render service's URL with no separate static host needed. GitHub Pages was tried first but repeatedly got stuck in a broken build state, so that approach was dropped. Open `docs/index.html` directly to test locally, or serve it with any static server. Update `API_BASE` in `docs/js/flow.js` to point at your backend if it changes.

## Current status
- Device-ID login (no username/password) with live weighted Godfather roll ✅
- Core job-attempt engine (success chance, payouts, skill growth, EFCC evidence) — now via Postgres RPC for atomicity ✅
- Bail request + crowdfunded contribution system ✅
- EFCC fine-to-clear-evidence mechanic ✅
- Gender-split Godfather paths (male: Senator's Son/Nepo Musician/Yahoo Protégé/Middle Class Maniac/Area Boy; female: Politician's Daughter/Sugar Daddies/Yahoo Boy's GF/The Secretary/Lapo Nerd) ✅
- Real 3D map (Three.js, fixed 2:1 dimetric camera over a flat green plain) with pan/pinch-zoom ✅
- Road network for a simplified Abuja Central Area: three parallel dual-carriageway avenues (Independence Avenue, Constitution Avenue, Shehu Shagari Way) with planted medians, cross streets, and a roundabout — built from hand-made road/curve primitives at real highway-spec lane widths, not traced from map data ✅
- Live multiplayer presence via Supabase Realtime (other players show up on the map, no polling) ✅
- Still needed: account-freeze trigger on evidence threshold, reputation decay, buildings along the road network, character customization (.glb pending), frontend job-attempt UI
