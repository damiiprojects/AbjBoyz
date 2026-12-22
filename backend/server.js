const http = require("http");
const { WebSocketServer } = require("ws");
const { createClient } = require("@supabase/supabase-js");

const PORT = process.env.PORT || 10000;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const PROFILE_FIELDS = [
  "username",
  "gender",
  "outfit_name",
  "skin_tone_name",
  "hair_color_name",
];

function toProfile(row) {
  if (!row) return null;
  const p = { client_id: row.client_id };
  for (const f of PROFILE_FIELDS) p[f] = row[f];
  return p;
}

function isValidUsername(name) {
  return typeof name === "string" && name.length >= 3 && name.length <= 20;
}

function isValidProfileFields(msg) {
  return PROFILE_FIELDS.every((f) => typeof msg[f] === "string" && msg[f].length > 0);
}

// connections currently in the shared world: ws -> { client_id, profile, state, pendingInvite, roomId }
const world = new Map();

// invite_id -> { candidates: Set<ws>, responses: Map<ws,bool>, timer }
const inviteRounds = new Map();
// room_id -> { id, members: Set<ws>, skipVotes: Set<client_id>, started, timer }
const rooms = new Map();

function randomId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcast(obj, exceptWs) {
  for (const ws of world.keys()) {
    if (ws !== exceptWs) send(ws, obj);
  }
}

function normalizeBool(data) {
  // PostgREST can return a scalar function's result as a plain boolean, or
  // (depending on call method/version) wrapped in an array of rows/objects.
  // An empty array is truthy in JS, so unwrap before using it as a boolean.
  if (Array.isArray(data)) {
    if (data.length === 0) return false;
    const first = data[0];
    if (first !== null && typeof first === "object") {
      const vals = Object.values(first);
      return !!vals[0];
    }
    return !!first;
  }
  return !!data;
}

async function handleCheckUsername(ws, msg) {
  const username = msg.username || "";
  if (!isValidUsername(username)) {
    send(ws, { type: "username_result", username, available: false });
    return;
  }
  const { data, error } = await supabase.rpc("is_username_taken", { uname: username });
  if (error) {
    send(ws, { type: "error", for: "check_username", message: error.message });
    return;
  }
  send(ws, { type: "username_result", username, available: !normalizeBool(data) });
}

async function handleCreateAccount(ws, msg) {
  const client_id = msg.client_id;
  const username = msg.username;
  if (typeof client_id !== "string" || client_id.length < 8) {
    send(ws, { type: "error", for: "create_account", message: "Missing client_id." });
    return;
  }
  if (!isValidUsername(username)) {
    send(ws, { type: "error", for: "create_account", message: "Invalid username." });
    return;
  }
  if (!isValidProfileFields(msg)) {
    send(ws, { type: "error", for: "create_account", message: "Invalid character data." });
    return;
  }

  const row = { client_id, username };
  for (const f of PROFILE_FIELDS) if (f !== "username") row[f] = msg[f];

  const { data, error } = await supabase
    .from("players")
    .insert(row)
    .select()
    .single();

  if (error) {
    if (error.code === "23505" && (error.details || "").includes("client_id")) {
      const { data: existing } = await supabase
        .from("players")
        .select()
        .eq("client_id", client_id)
        .single();
      if (existing) {
        send(ws, { type: "account_created", profile: toProfile(existing) });
        return;
      }
    }
    if (error.code === "23505") {
      send(ws, { type: "error", for: "create_account", message: "Username already taken." });
    } else {
      send(ws, { type: "error", for: "create_account", message: error.message });
    }
    return;
  }

  send(ws, { type: "account_created", profile: toProfile(data) });
}

async function handleGetProfile(ws, msg) {
  const client_id = msg.client_id;
  if (typeof client_id !== "string" || client_id.length < 8) {
    send(ws, { type: "profile", profile: null });
    return;
  }
  const { data, error } = await supabase
    .from("players")
    .select("*")
    .eq("client_id", client_id)
    .maybeSingle();

  if (error) {
    send(ws, { type: "error", for: "get_profile", message: error.message });
    return;
  }
  send(ws, { type: "profile", profile: toProfile(data) });
}

async function handleJoin(ws, msg) {
  const client_id = msg.client_id;
  if (typeof client_id !== "string" || client_id.length < 8) {
    send(ws, { type: "error", for: "join", message: "Missing client_id." });
    return;
  }
  const { data, error } = await supabase
    .from("players")
    .select("*")
    .eq("client_id", client_id)
    .maybeSingle();

  if (error || !data) {
    send(ws, { type: "error", for: "join", message: "No account found for this device." });
    return;
  }

  const profile = toProfile(data);
  const spawn =
    data.last_x != null && data.last_y != null && data.last_z != null
      ? { x: data.last_x, y: data.last_y, z: data.last_z, ry: data.last_ry || 0 }
      : null;
  const state = spawn
    ? { x: spawn.x, y: spawn.y, z: spawn.z, ry: spawn.ry, anim: "Idle" }
    : { x: 0, y: 0, z: 0, ry: 0, anim: "Idle" };
  world.set(ws, { client_id, profile, state, pendingInvite: null, roomId: null });

  const roster = [];
  for (const [otherWs, info] of world.entries()) {
    if (otherWs === ws) continue;
    roster.push({ client_id: info.client_id, profile: info.profile, ...info.state });
  }
  send(ws, { type: "roster", players: roster, spawn });

  broadcast({ type: "player_joined", client_id, profile, ...state }, ws);
}

function handleState(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  const x = Number(msg.x) || 0;
  const y = Number(msg.y) || 0;
  const z = Number(msg.z) || 0;
  const ry = Number(msg.ry) || 0;
  const anim = typeof msg.anim === "string" ? msg.anim : "Idle";
  info.state = { x, y, z, ry, anim };
  broadcast({ type: "player_state", client_id: info.client_id, x, y, z, ry, anim }, ws);
}

const LOCAL_CHAT_RADIUS = 20;

function handleChat(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  const text = typeof msg.text === "string" ? msg.text.trim().slice(0, 200) : "";
  if (!text) return;

  const to = typeof msg.to === "string" ? msg.to.trim() : "";
  if (to) {
    let targetWs = null;
    for (const [otherWs, otherInfo] of world.entries()) {
      if (otherInfo.profile.username.toLowerCase() === to.toLowerCase()) {
        targetWs = otherWs;
        break;
      }
    }
    if (!targetWs) {
      send(ws, { type: "chat_error", message: `${to} is not online.` });
      return;
    }
    const payload = {
      type: "chat",
      scope: "dm",
      client_id: info.client_id,
      username: info.profile.username,
      to,
      text,
    };
    send(targetWs, payload);
    send(ws, payload);
    return;
  }

  const sx = info.state.x;
  const sz = info.state.z;
  for (const [otherWs, otherInfo] of world.entries()) {
    const dx = otherInfo.state.x - sx;
    const dz = otherInfo.state.z - sz;
    if (dx * dx + dz * dz <= LOCAL_CHAT_RADIUS * LOCAL_CHAT_RADIUS) {
      send(otherWs, {
        type: "chat",
        scope: "local",
        client_id: info.client_id,
        username: info.profile.username,
        text,
      });
    }
  }
}

// ---------- gamemaster: invite -> accept -> waiting room ----------

const INVITE_RESPONSE_WINDOW = 15000;
const ROOM_DURATION = 180;
const ROOM_CLOSE_GRACE = 4000;
const INVITE_ROUND_MIN_DELAY = 3000;
const INVITE_ROUND_MAX_DELAY = 8000;

let roomSeq = 0;
function nextRoomOrigin() {
  roomSeq += 1;
  return { x: roomSeq * 60, y: 0, z: -3000 };
}

function broadcastRoom(room, obj) {
  for (const ws of room.members) send(ws, obj);
}

function tryStartInviteRound() {
  const eligible = [];
  for (const [ws, info] of world.entries()) {
    if (!info.pendingInvite && !info.roomId) eligible.push(ws);
  }
  if (eligible.length < 2) return;

  for (let i = eligible.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }

  // Sweep the whole eligible pool into as many separate, concurrent
  // invite rounds (separate games) as it divides into.
  let offset = 0;
  while (eligible.length - offset >= 2) {
    const remaining = eligible.length - offset;
    const poolSize = Math.min(7, remaining);
    const count = 2 + Math.floor(Math.random() * (poolSize - 1));
    startInviteRound(eligible.slice(offset, offset + count));
    offset += count;
  }
}

function startInviteRound(chosen) {
  const inviteId = randomId();
  const round = { candidates: new Set(chosen), responses: new Map() };
  round.timer = setTimeout(() => resolveInviteRound(inviteId), INVITE_RESPONSE_WINDOW);
  inviteRounds.set(inviteId, round);

  for (const ws of chosen) {
    const info = world.get(ws);
    info.pendingInvite = inviteId;
    send(ws, { type: "game_invite", invite_id: inviteId, expires_in: INVITE_RESPONSE_WINDOW / 1000 });
  }
}

function handleInviteResponse(ws, msg) {
  const round = inviteRounds.get(msg.invite_id);
  if (!round || !round.candidates.has(ws) || round.responses.has(ws)) return;
  round.responses.set(ws, !!msg.accept);
  if (round.responses.size === round.candidates.size) {
    clearTimeout(round.timer);
    resolveInviteRound(msg.invite_id);
  }
}

function resolveInviteRound(inviteId) {
  const round = inviteRounds.get(inviteId);
  if (!round) return;
  inviteRounds.delete(inviteId);

  const accepted = [];
  for (const ws of round.candidates) {
    const info = world.get(ws);
    if (info) info.pendingInvite = null;
    if (round.responses.get(ws)) accepted.push(ws);
  }
  if (accepted.length >= 2) createRoom(accepted);
}

function createRoom(memberWs) {
  const roomId = randomId();
  const origin = nextRoomOrigin();
  const room = { id: roomId, members: new Set(memberWs), skipVotes: new Set(), started: false };

  const memberList = memberWs.map((ws) => {
    const info = world.get(ws);
    info.roomId = roomId;
    return { client_id: info.client_id, username: info.profile.username };
  });

  room.timer = setTimeout(() => startRoom(roomId), ROOM_DURATION * 1000);
  rooms.set(roomId, room);

  for (const ws of memberWs) {
    send(ws, { type: "room_joined", room_id: roomId, members: memberList, duration_sec: ROOM_DURATION, origin });
  }
}

function handleVoteSkip(ws, msg) {
  const info = world.get(ws);
  if (!info || !info.roomId || info.roomId !== msg.room_id) return;
  const room = rooms.get(info.roomId);
  if (!room || room.started) return;

  room.skipVotes.add(info.client_id);
  const total = room.members.size;
  const needed = Math.floor(total / 2) + 1;
  broadcastRoom(room, { type: "room_vote_update", room_id: room.id, votes: room.skipVotes.size, needed, total });
  if (room.skipVotes.size >= needed) {
    clearTimeout(room.timer);
    startRoom(room.id);
  }
}

function startRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room || room.started) return;
  room.started = true;
  broadcastRoom(room, { type: "room_started", room_id: roomId });
  setTimeout(() => closeRoom(roomId), ROOM_CLOSE_GRACE);
}

function closeRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  rooms.delete(roomId);
  for (const ws of room.members) {
    const info = world.get(ws);
    if (info) info.roomId = null;
  }
}

function scheduleNextInviteRound() {
  const delay = INVITE_ROUND_MIN_DELAY + Math.random() * (INVITE_ROUND_MAX_DELAY - INVITE_ROUND_MIN_DELAY);
  setTimeout(() => {
    tryStartInviteRound();
    scheduleNextInviteRound();
  }, delay);
}

async function persistPosition(info) {
  const { x, y, z, ry } = info.state;
  try {
    await supabase
      .from("players")
      .update({ last_x: x, last_y: y, last_z: z, last_ry: ry })
      .eq("client_id", info.client_id);
  } catch (e) {
    console.error("Failed to persist last position for", info.client_id, e);
  }
}

async function handleLeave(ws) {
  const info = world.get(ws);
  if (!info) return;
  world.delete(ws);
  broadcast({ type: "player_left", client_id: info.client_id });
  await persistPosition(info);

  if (info.pendingInvite) {
    const round = inviteRounds.get(info.pendingInvite);
    if (round) {
      round.candidates.delete(ws);
      round.responses.delete(ws);
      if (round.candidates.size > 0 && round.responses.size === round.candidates.size) {
        clearTimeout(round.timer);
        resolveInviteRound(info.pendingInvite);
      }
    }
  }

  if (info.roomId) {
    const room = rooms.get(info.roomId);
    if (room) {
      room.members.delete(ws);
      if (room.members.size < 2 && !room.started) {
        clearTimeout(room.timer);
        broadcastRoom(room, { type: "room_closed", room_id: info.roomId, reason: "Not enough players left." });
        for (const memberWs of room.members) {
          const memberInfo = world.get(memberWs);
          if (memberInfo) memberInfo.roomId = null;
        }
        rooms.delete(info.roomId);
      }
    }
  }
}

const POSITION_AUTOSAVE_INTERVAL = 5000;

setInterval(() => {
  for (const info of world.values()) {
    persistPosition(info);
  }
}, POSITION_AUTOSAVE_INTERVAL);

const handlers = {
  check_username: handleCheckUsername,
  create_account: handleCreateAccount,
  get_profile: handleGetProfile,
  join: handleJoin,
  state: handleState,
  chat: handleChat,
  invite_response: handleInviteResponse,
  vote_skip: handleVoteSkip,
};

const httpServer = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("AbjBoyz relay server is running.\n");
});

const wss = new WebSocketServer({ server: httpServer });

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }
    const handler = handlers[msg.type];
    if (handler) {
      Promise.resolve(handler(ws, msg)).catch((e) => {
        send(ws, { type: "error", for: msg.type, message: String(e) });
      });
    }
  });

  ws.on("close", () => handleLeave(ws));
  ws.on("error", () => handleLeave(ws));
});

httpServer.listen(PORT, () => {
  console.log(`AbjBoyz relay server listening on ${PORT}`);
  scheduleNextInviteRound();
});
