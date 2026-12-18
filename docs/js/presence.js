// Live player presence, via Supabase Realtime. Every connected browser joins
// the same channel and broadcasts its own position; Supabase relays that to
// everyone else over a websocket, so other players' dots appear/move/vanish
// live — no polling, no custom server needed.
//
// PASTE YOUR VALUES HERE — the anon/public key only (never the service_role
// key, which must stay server-side). Settings -> API in your Supabase project.
const SUPABASE_URL = 'https://arnljpkeziuqeuokuiuh.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_fk2PJDaZcWw8Z-x0EX-y4g_00xjb8C7';

let presenceChannel = null;

// Everyone spawns near the map center with a small, stable-per-player
// offset (hashed from their id) so multiple players don't sit exactly on
// top of each other. map.js reads window.abjSpawnPosition (if present,
// before it sets up the player) to start there; from then on real
// movement (via window.abjUpdateMyPosition) is the player's live position.
function spawnJitterFor(playerId) {
  const hash = String(playerId).split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const angle = (hash % 360) * (Math.PI / 180);
  const dist = 15 + (hash % 25); // meters from center
  return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist };
}

function initPresence(player) {
  if (SUPABASE_URL.startsWith('PASTE_')) {
    console.warn('Presence disabled: add your Supabase URL + anon key in js/presence.js');
    return;
  }
  if (typeof window.supabase === 'undefined') {
    console.error('Presence disabled: supabase-js failed to load');
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  presenceChannel = client.channel('abj-map', {
    config: { presence: { key: String(player.id) } },
  });

  const jitter = spawnJitterFor(player.id);
  window.abjSpawnPosition = { x: jitter.dx, z: jitter.dy };
  const label = player.godfather_label || player.godfather_path;

  presenceChannel
    .on('presence', { event: 'sync' }, () => {
      const state = presenceChannel.presenceState();
      const others = {};
      for (const [key, metas] of Object.entries(state)) {
        if (key === String(player.id)) continue; // skip self
        const meta = metas[0];
        others[key] = meta;
      }
      window.abjRemotePlayers = others;
      if (window.abjRequestRender) window.abjRequestRender(); // redraw now that other players changed
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await presenceChannel.track({ label, dx: jitter.dx, dy: jitter.dy });
      }
    });

  window.addEventListener('beforeunload', () => {
    if (presenceChannel) presenceChannel.untrack();
  });

  // Called by map.js (throttled) whenever the local player actually moves.
  window.abjUpdateMyPosition = (x, z) => {
    if (!presenceChannel) return;
    presenceChannel.track({ label, dx: x, dy: z });
  };
}

window.initPresence = initPresence;
