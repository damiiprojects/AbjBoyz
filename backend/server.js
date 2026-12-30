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
// group_id -> { id, code, members: Set<ws> }
const groups = new Map();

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
  world.set(ws, { client_id, profile, state, pendingInvite: null, roomId: null, groupId: null });

  const roster = [];
  for (const [otherWs, info] of world.entries()) {
    // Bots only ever exist inside a room's own members/game state -- they
    // have no real position in the open world, so never offer one to a
    // newly-joining client as a remote player to spawn.
    if (otherWs === ws || info.isBot) continue;
    roster.push({ client_id: info.client_id, profile: info.profile, ...info.state });
  }
  send(ws, { type: "roster", players: roster, spawn });
  send(ws, { type: "next_game_countdown", at: nextInviteRoundAt });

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

  // An eliminated player becomes a silent spectator for the rest of their
  // game (can watch, can't speak/message/influence) -- block it here, the
  // one place all outgoing chat (local or DM) passes through.
  if (info.roomId) {
    const room = rooms.get(info.roomId);
    if (room && room.game && room.game.phase !== "ended" && !room.game.alive.has(info.client_id)) {
      send(ws, { type: "chat_error", message: "You're eliminated -- spectating silently." });
      return;
    }
  }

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

    const targetInfo = world.get(targetWs);
    const dmRoom = targetInfo && targetInfo.roomId ? rooms.get(targetInfo.roomId) : (info.roomId ? rooms.get(info.roomId) : null);
    if (dmRoom) {
      pushRoomChatHistory(dmRoom, info.profile.username, text);
      if (!info.isBot && targetInfo && targetInfo.isBot) {
        maybeTriggerBotChat(dmRoom, targetInfo.profile.username, info.profile.username);
      }
    }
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

  if (info.roomId) {
    const room = rooms.get(info.roomId);
    if (room) {
      pushRoomChatHistory(room, info.profile.username, text);
      if (!info.isBot) maybeTriggerBotChat(room, null);
    }
  }
}

// ---------- gamemaster: invite -> accept -> waiting room ----------

const INVITE_RESPONSE_WINDOW = 15000;
const ROOM_DURATION = 180;
// How often ungrouped players get swept into a random game invite, shown to
// everyone as a "NEXT GAME IN" countdown instead of the old
// every-few-seconds invite spam. Players who've formed a group (see the
// group_* handlers below) sit out this sweep entirely -- they start their
// own game whenever they want via start_group_game.
const NEXT_GAME_INTERVAL = 60000;
let nextInviteRoundAt = Date.now() + NEXT_GAME_INTERVAL;

// ---------- imposter game ----------
//
// A generic round/vote/imposter engine: every player gets a private fictional
// character card; a minority share one secret shared identity (the
// "imposters", who know each other) that the rest must deduce through
// discussion and elimination votes. Rounds 1-3 always happen; after round 3
// and again after round 4, survivors vote whether to keep going, and round 5
// (if reached) is forced final with no vote after. Content (MAJORITY_IDENTITY /
// MINORITY_IDENTITY) is a separate, swappable dataset from the engine itself,
// so a different themed game can reuse all of this by swapping just that.

const GM_INTRO_DURATION = 12;
const IDENTITY_SELECT_DURATION = 25;
const DISCUSSION_DURATION = 300;
const VOTING_DURATION = 60;
const TIEBREAK_DEFENSE_DURATION = 30;
const TIEBREAK_VOTE_DURATION = 45;
const CONTINUATION_VOTE_DURATION = 30;
const FINAL_ROUND = 5;
const CONTINUATION_ROUNDS = new Set([3, 4]);
const GAME_OVER_CLOSE_GRACE = 20000;

// The card is the game's actual premise, not flavor -- every player's
// private identity IS the trait being guessed, so the majority all get the
// literal same card as each other, and so do the "imposters" (the minority
// hiding the opposite trait). GAME_THEMES is the full roster of "Guess
// the/who's ___" games; initGame picks one at random per room, so the
// engine itself never needs to know which theme is in play.
function makeIdentityPair(majorityName, minorityName) {
  return {
    majority: {
      name: majorityName,
      bio: "This is your real identity. Answer questions honestly -- you have nothing to hide.",
    },
    minority: {
      name: minorityName,
      bio: "This is your real identity, and it's the one the group is hunting for. Blend in with the majority, and don't get caught.",
    },
  };
}

const GAME_THEMES = [
  { title: "Guess the Virgin", ...makeIdentityPair("Virgin", "Non-Virgin") },
  { title: "Guess who's a Nepo Baby", ...makeIdentityPair("Not a Nepo Baby", "Nepo Baby") },
  { title: "Guess who's a Lapo Baby", ...makeIdentityPair("Not a Lapo Baby", "Lapo Baby") },
  { title: "Guess who's Single", ...makeIdentityPair("Taken", "Single") },
  { title: "Guess who's Dating", ...makeIdentityPair("Not Dating", "Dating") },
  { title: "Guess the Introvert", ...makeIdentityPair("Extrovert", "Introvert") },
  { title: "Guess the Extrovert", ...makeIdentityPair("Introvert", "Extrovert") },
  { title: "Guess who has Siblings", ...makeIdentityPair("Only Child", "Has Siblings") },
  { title: "Guess who's an Older Sibling", ...makeIdentityPair("Younger Sibling", "Older Sibling") },
];

// A player-written game (see the phone's "Make Your Own" flow): they pick one
// of 3 phrasings and fill in the blank themselves. There's no hand-crafted
// opposite for an arbitrary word, so the majority side is just "Not <word>" --
// a little plainer than the curated roster's bios, but it's their own game.
function themeFromCustomSpec(spec) {
  const word = String(spec && spec.word ? spec.word : "").trim().slice(0, 30) || "Mystery";
  const titleByTemplate = {
    guess_the: `Guess the ${word}`,
    guess_whos: `Guess who's ${word}`,
    guess_whos_the: `Guess who's the ${word}`,
  };
  const title = titleByTemplate[spec && spec.template] || titleByTemplate.guess_the;
  return { title, ...makeIdentityPair(`Not ${word}`, word) };
}

// Resolves a theme the room's creator already picked -- a built-in title
// string, or a custom {custom:true, template, word} spec -- into the full
// {title, majority, minority} object. null (no pick, "Surprise Me") stays
// null here on purpose: the random pick itself happens at game start (see
// beginIdentitySelect), not at room creation, so it's still a surprise.
function resolveNamedTheme(themeSpec) {
  if (!themeSpec) return null;
  if (typeof themeSpec === "object" && themeSpec.custom) return themeFromCustomSpec(themeSpec);
  return GAME_THEMES.find((t) => t.title === themeSpec) || null;
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function usernameFor(room, clientId) {
  for (const ws of room.members) {
    const info = world.get(ws);
    if (info && info.client_id === clientId) return info.profile.username;
  }
  const eliminated = room.game && room.game.eliminated.find((e) => e.client_id === clientId);
  return eliminated ? eliminated.username : "?";
}

function wsForClientId(room, clientId) {
  for (const ws of room.members) {
    const info = world.get(ws);
    if (info && info.client_id === clientId) return ws;
  }
  return null;
}

function tallyToObj(tally) {
  const obj = {};
  for (const [id, count] of tally.entries()) obj[id] = count;
  return obj;
}

// Counts votes cast for each candidate in `eligibleTargets` (a Set/Array of
// client_ids a vote may legally point at); returns the tally plus every
// candidate tied for the most votes (empty if nobody received any).
function tallyVotes(votes, eligibleTargets) {
  const eligible = eligibleTargets instanceof Set ? eligibleTargets : new Set(eligibleTargets);
  const tally = new Map();
  for (const id of eligible) tally.set(id, 0);
  for (const target of votes.values()) {
    if (target && tally.has(target)) tally.set(target, tally.get(target) + 1);
  }
  let max = 0;
  for (const count of tally.values()) max = Math.max(max, count);
  const top = max > 0 ? [...tally.entries()].filter(([, c]) => c === max).map(([id]) => id) : [];
  return { tally, topCandidates: top };
}

// Scales with room size instead of hardcoding the illustrative 7-player,
// 2-imposter example: roughly the same ~2/7 ratio, clamped to at least one
// imposter and at least two non-imposters where the room is big enough for it.
function imposterCountFor(n) {
  const scaled = Math.round((n * 2) / 7);
  return Math.min(Math.max(1, scaled), Math.max(1, n - 2));
}

// ---------- AI bots: fill empty seats so a game never feels dead ----------
//
// Every game targets TARGET_SEATS total members; whatever real players
// don't fill, bots take -- added the moment the room actually starts (see
// fillRoomWithBots, called from startRoom), not at lobby creation, so the
// waiting room still only ever shows real joiners while it waits.
//
// A bot is a client_id/profile/state entry in `world` exactly like a real
// connection, just keyed by a fake "ws" whose send() silently no-ops --
// every existing room/game/chat function (usernameFor, initGame, vote
// tallying, handleChat's broadcast loop...) already works purely off
// `world` + `room.members`, so a bot needs no special-casing there to be
// treated as a normal member. The one place that DOES need a bot-specific
// skip is handleJoin's roster snapshot (a bot has no real position in the
// open world, so it must never be offered to a real client as a remote
// player to spawn).
const TARGET_SEATS = 8;

// The Host chat model's inference server (see inference_server/README.md) --
// set HOST_AI_URL to its deployed /chat endpoint. Left unset, bots simply
// never speak (everything else -- seat-filling, voting -- still works).
const HOST_AI_URL = process.env.HOST_AI_URL || "";
const HOST_AI_TIMEOUT_MS = 12000;

const BOT_USERNAME_POOL = [
  "Tobi", "Chiamaka", "Kenechukwu", "Ngozi", "Dapo", "Amarachi", "Seyi",
  "Chidinma", "Yemi", "Ifeoma", "Kelechi", "Zainab", "Emeka", "Funke",
  "Tunde", "Adaeze", "Bisola", "Obinna", "Rotimi", "Chinelo", "Segun",
  "Nneka", "Wale", "Temi", "Uche", "Bolanle", "Chibuzor", "Aisha",
];

function pickBotUsername() {
  const taken = new Set([...world.values()].map((info) => info.profile.username.toLowerCase()));
  const pool = shuffleInPlace([...BOT_USERNAME_POOL]);
  for (const name of pool) {
    if (!taken.has(name.toLowerCase())) return name;
  }
  return "Guest" + Math.floor(Math.random() * 9000 + 1000);
}

function createBotMember(origin) {
  const client_id = "bot_" + randomId();
  const username = pickBotUsername();
  const fakeWs = { readyState: 1, OPEN: 1, isBot: true, send: () => {} };
  world.set(fakeWs, {
    client_id,
    profile: { client_id, username },
    state: { x: origin.x, y: origin.y, z: origin.z, ry: 0, anim: "Idle" },
    pendingInvite: null,
    roomId: null,
    groupId: null,
    isBot: true,
  });
  return fakeWs;
}

function botMembersOf(room) {
  return [...room.members]
    .map((ws) => ({ ws, info: world.get(ws) }))
    .filter((m) => m.info && m.info.isBot);
}

// Pads room.members up to TARGET_SEATS with bots, then tells everyone
// already there via the same room_member_joined broadcast a late human
// joiner gets (see handleJoinGame) -- that only updates the roster
// label/list, it never re-seats anyone already seated.
function fillRoomWithBots(room) {
  const needed = TARGET_SEATS - room.members.size;
  if (needed <= 0) return;
  for (let i = 0; i < needed; i++) {
    const botWs = createBotMember(room.origin);
    const info = world.get(botWs);
    info.roomId = room.id;
    room.members.add(botWs);
  }
  const memberList = [...room.members].map((ws) => {
    const info = world.get(ws);
    return { client_id: info.client_id, username: info.profile.username, is_bot: !!info.isBot };
  });
  broadcastRoom(room, { type: "room_member_joined", room_id: room.id, members: memberList });
}

async function askHostAI(history, hostName, playerClass) {
  if (!HOST_AI_URL) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOST_AI_TIMEOUT_MS);
  try {
    const res = await fetch(HOST_AI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history, host_name: hostName, player_class: playerClass || "" }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const reply = typeof data.reply === "string" ? data.reply.trim() : "";
    return reply || null;
  } catch (e) {
    console.error("Host AI call failed:", e.message || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The bot's secret identity for the game currently running in `room`, if
// any ("Nepo Baby", "Not a Nepo Baby", ...) -- given to the AI as context
// for both in-character banter and vote decisions. Empty before roles are
// assigned (e.g. during identity select itself).
function botPlayerClass(room, bot) {
  const role = room.game && room.game.roles ? room.game.roles.get(bot.info.client_id) : null;
  return role ? role.name : "";
}

const BOT_CHAT_HISTORY_MAX = 10;
const BOT_REPLY_CHANCE = 0.65;

function pushRoomChatHistory(room, speaker, text) {
  if (!room.chatHistory) room.chatHistory = [];
  room.chatHistory.push({ speaker, text });
  while (room.chatHistory.length > BOT_CHAT_HISTORY_MAX) room.chatHistory.shift();
}

// Called right after a real player's chat message has already been
// broadcast/sent -- never for a bot's own message, so bots can't cascade
// into replying to each other. toBotUsername is set when the message was a
// direct /w to that bot (it always replies, privately back to
// replyToUsername); otherwise it's room-wide banter, which each bot only
// sometimes jumps into (and replies to with a normal local broadcast).
function maybeTriggerBotChat(room, toBotUsername, replyToUsername) {
  if (!room || !room.game || room.game.phase === "ended") return;
  const bots = botMembersOf(room).filter((b) => room.game.alive.has(b.info.client_id));
  if (bots.length === 0) return;

  let responders;
  if (toBotUsername) {
    const target = bots.find((b) => b.info.profile.username.toLowerCase() === toBotUsername.toLowerCase());
    responders = target ? [target] : [];
  } else {
    responders = bots.filter(() => Math.random() < BOT_REPLY_CHANCE / bots.length);
  }

  for (const bot of responders) {
    const delay = 1200 + Math.random() * 3000;
    setTimeout(async () => {
      if (!rooms.has(room.id) || !room.members.has(bot.ws)) return;
      if (room.game && room.game.phase === "ended") return;
      const reply = await askHostAI(room.chatHistory || [], bot.info.profile.username, botPlayerClass(room, bot));
      if (!reply) return;
      if (!rooms.has(room.id) || !room.members.has(bot.ws)) return;
      handleChat(bot.ws, toBotUsername ? { text: reply, to: replyToUsername } : { text: reply });
    }, delay);
  }
}

// Asks the AI who it suspects, by appending one more line to the room's
// chat history (the model has no separate "voting mode" -- it always just
// continues the conversation) and matching its free-text reply against the
// candidates' usernames. Falls back to a random eligible target only if
// the AI is unreachable or its reply doesn't clearly name any candidate --
// a safety net so a round can never hang or crash, not the normal path.
async function decideBotVoteTarget(room, bot, targetIds) {
  const candidateUsernames = targetIds.map((id) => usernameFor(room, id));
  const askHistory = [
    ...(room.chatHistory || []),
    { speaker: "Host", text: `Quick -- who do you suspect: ${candidateUsernames.join(", ")}?` },
  ];
  const reply = await askHostAI(askHistory, bot.info.profile.username, botPlayerClass(room, bot));
  if (reply) {
    const lower = reply.toLowerCase();
    const idx = candidateUsernames.findIndex((name) => lower.includes(name.toLowerCase()));
    if (idx !== -1) return targetIds[idx];
  }
  return targetIds[Math.floor(Math.random() * targetIds.length)];
}

function scheduleBotIdentityChoices(room) {
  for (const bot of botMembersOf(room)) {
    const delay = 1000 + Math.random() * Math.max(1000, IDENTITY_SELECT_DURATION * 1000 - 3000);
    setTimeout(() => {
      if (!rooms.has(room.id) || !room.pendingTheme) return;
      const choice = Math.random() < 0.3 ? "minority" : "majority";
      handleChooseIdentity(bot.ws, { room_id: room.id, choice });
    }, delay);
  }
}

function scheduleBotVotes(room) {
  const g = room.game;
  for (const bot of botMembersOf(room).filter((b) => g.alive.has(b.info.client_id))) {
    const delay = 3000 + Math.random() * Math.max(1000, VOTING_DURATION * 1000 - 6000);
    setTimeout(async () => {
      if (!rooms.has(room.id) || g.phase !== "voting" || !g.alive.has(bot.info.client_id)) return;
      const targets = [...g.alive].filter((id) => id !== bot.info.client_id);
      if (targets.length === 0) return;
      const target = await decideBotVoteTarget(room, bot, targets);
      if (!rooms.has(room.id) || g.phase !== "voting" || !g.alive.has(bot.info.client_id)) return;
      handleCastVote(bot.ws, { target_client_id: target });
    }, delay);
  }
}

function scheduleBotTiebreakVotes(room) {
  const g = room.game;
  for (const bot of botMembersOf(room).filter((b) => g.alive.has(b.info.client_id))) {
    const delay = 2000 + Math.random() * Math.max(1000, TIEBREAK_VOTE_DURATION * 1000 - 4000);
    setTimeout(async () => {
      if (!rooms.has(room.id) || g.phase !== "tiebreak_voting" || !g.alive.has(bot.info.client_id)) return;
      const pool = g.tiebreakCandidates.filter((id) => id !== bot.info.client_id);
      const targets = pool.length > 0 ? pool : g.tiebreakCandidates;
      const target = await decideBotVoteTarget(room, bot, targets);
      if (!rooms.has(room.id) || g.phase !== "tiebreak_voting" || !g.alive.has(bot.info.client_id)) return;
      handleCastVote(bot.ws, { target_client_id: target });
    }, delay);
  }
}

function scheduleBotContinuationVotes(room) {
  const g = room.game;
  for (const bot of botMembersOf(room).filter((b) => g.alive.has(b.info.client_id))) {
    const delay = 1500 + Math.random() * Math.max(1000, CONTINUATION_VOTE_DURATION * 1000 - 3000);
    setTimeout(() => {
      if (!rooms.has(room.id) || g.phase !== "continuation_vote" || !g.alive.has(bot.info.client_id)) return;
      handleContinuationVote(bot.ws, { yes: Math.random() < 0.7 });
    }, delay);
  }
}

// Players pick their own identity before this runs (see beginIdentitySelect /
// handleChooseIdentity) instead of the server assigning it at random;
// `identityChoices` is the client_id -> "majority"|"minority" map that
// produced. Anyone who never chose (left mid-select, or sat out the timer)
// defaults to the majority, the safe side.
function initGame(room, theme, identityChoices) {
  const memberInfos = [...room.members].map((ws) => world.get(ws)).filter(Boolean);
  const ids = memberInfos.map((info) => info.client_id);

  let imposterInfos = memberInfos.filter((info) => identityChoices.get(info.client_id) === "minority");
  if (imposterInfos.length === 0) {
    // Nobody opted into the hunted identity -- the game needs at least one,
    // so pick a single player at random rather than running with none.
    imposterInfos = [shuffleInPlace([...memberInfos])[0]];
  }
  const imposterIds = new Set(imposterInfos.map((i) => i.client_id));
  const nonImposterInfos = memberInfos.filter((info) => !imposterIds.has(info.client_id));

  const roles = new Map();
  for (const info of nonImposterInfos) {
    roles.set(info.client_id, { name: theme.majority.name, bio: theme.majority.bio, is_imposter: false });
  }
  for (const info of imposterInfos) {
    roles.set(info.client_id, { name: theme.minority.name, bio: theme.minority.bio, is_imposter: true });
  }

  room.game = {
    phase: "intro",
    theme: theme.title,
    round: 0,
    alive: new Set(ids),
    eliminated: [],
    imposters: imposterIds,
    roles,
    votes: new Map(),
    continuationVotes: new Map(),
    tiebreakCandidates: [],
    voteHistory: [],
    phaseTimer: null,
  };

  const imposterRoster = imposterInfos.map((i) => ({ client_id: i.client_id, username: i.profile.username }));
  for (const info of memberInfos) {
    const ws = wsForClientId(room, info.client_id);
    if (!ws) continue;
    const role = roles.get(info.client_id);
    const payload = {
      type: "game_role",
      room_id: room.id,
      character: { name: role.name, bio: role.bio },
      is_imposter: role.is_imposter,
    };
    if (role.is_imposter) {
      payload.fellow_imposters = imposterRoster.filter((r) => r.client_id !== info.client_id);
    }
    send(ws, payload);
  }
}

// Runs right after startRoom, before any card is dealt: the room's theme is
// resolved here (a pre-picked one immediately, "Surprise Me" randomized now
// so it's still a surprise until the game actually starts) and every member
// is asked to pick which of its two identities they want, instead of the
// server assigning it at random. The minority side is capped at
// imposterCountFor(n) so it stays a minority; see handleChooseIdentity.
function beginIdentitySelect(room) {
  const theme = room.themeObj || GAME_THEMES[Math.floor(Math.random() * GAME_THEMES.length)];
  room.theme = theme.title;
  room.pendingTheme = theme;
  room.identityChoices = new Map();
  room.identityCap = imposterCountFor(room.members.size);
  const endsAt = Date.now() + IDENTITY_SELECT_DURATION * 1000;
  broadcastRoom(room, {
    type: "identity_select",
    room_id: room.id,
    theme: theme.title,
    majority_name: theme.majority.name,
    minority_name: theme.minority.name,
    minority_cap: room.identityCap,
    ends_at: endsAt,
  });
  room.identityTimer = setTimeout(() => resolveIdentitySelect(room.id), IDENTITY_SELECT_DURATION * 1000);
  scheduleBotIdentityChoices(room);
}

function handleChooseIdentity(ws, msg) {
  const info = world.get(ws);
  if (!info || !info.roomId || info.roomId !== msg.room_id) return;
  const room = rooms.get(info.roomId);
  if (!room || !room.pendingTheme) return;

  const choice = msg.choice === "minority" ? "minority" : "majority";
  if (choice === "minority" && room.identityChoices.get(info.client_id) !== "minority") {
    const minorityCount = [...room.identityChoices.values()].filter((c) => c === "minority").length;
    if (minorityCount >= room.identityCap) {
      send(ws, { type: "identity_full", choice: "minority" });
      return;
    }
  }
  room.identityChoices.set(info.client_id, choice);

  const minorityCount = [...room.identityChoices.values()].filter((c) => c === "minority").length;
  broadcastRoom(room, {
    type: "identity_update",
    room_id: room.id,
    minority_count: minorityCount,
    minority_cap: room.identityCap,
  });

  if (room.identityChoices.size >= room.members.size) {
    clearTimeout(room.identityTimer);
    resolveIdentitySelect(room.id);
  }
}

function resolveIdentitySelect(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.pendingTheme) return;
  const theme = room.pendingTheme;
  const choices = room.identityChoices;
  room.pendingTheme = null;
  room.identityTimer = null;
  initGame(room, theme, choices);
  beginIntro(room);
  if (room.public) broadcastGameList();
}

// A short "Game Master" beat between role assignment and round 1 -- players
// already have their character card by this point, this just explains the
// rules (player/imposter counts, round structure) before the clock starts.
function beginIntro(room) {
  const g = room.game;
  g.phase = "intro";
  const introEndsAt = Date.now() + GM_INTRO_DURATION * 1000;
  broadcastRoom(room, {
    type: "game_intro",
    room_id: room.id,
    theme: g.theme,
    player_count: g.alive.size,
    imposter_count: g.imposters.size,
    rounds_max: FINAL_ROUND,
    discussion_sec: DISCUSSION_DURATION,
    intro_ends_at: introEndsAt,
  });
  g.phaseTimer = setTimeout(() => beginRound(room, 1), GM_INTRO_DURATION * 1000);
}

function beginRound(room, roundNum) {
  const g = room.game;
  g.phase = "discussion";
  g.round = roundNum;
  g.votes = new Map();
  const discussionEndsAt = Date.now() + DISCUSSION_DURATION * 1000;
  broadcastRoom(room, {
    type: "round_start",
    room_id: room.id,
    round: roundNum,
    alive: [...g.alive],
    discussion_ends_at: discussionEndsAt,
  });
  g.phaseTimer = setTimeout(() => beginVoting(room), DISCUSSION_DURATION * 1000);
}

function beginVoting(room) {
  const g = room.game;
  g.phase = "voting";
  const votingEndsAt = Date.now() + VOTING_DURATION * 1000;
  broadcastRoom(room, { type: "voting_start", room_id: room.id, round: g.round, voting_ends_at: votingEndsAt });
  g.phaseTimer = setTimeout(() => resolveVoting(room), VOTING_DURATION * 1000);
  scheduleBotVotes(room);
}

function resolveVoting(room) {
  const g = room.game;
  const { tally, topCandidates } = tallyVotes(g.votes, g.alive);
  if (topCandidates.length === 0) {
    g.voteHistory.push({ round: g.round, tally: tallyToObj(tally), eliminated_client_id: null, tie: false });
    broadcastRoom(room, {
      type: "round_result",
      room_id: room.id,
      round: g.round,
      eliminated_client_id: null,
      eliminated_username: null,
      tally: tallyToObj(tally),
    });
    afterElimination(room);
    return;
  }
  if (topCandidates.length > 1) {
    beginTiebreak(room, topCandidates);
    return;
  }
  eliminate(room, topCandidates[0], tally, false);
}

function beginTiebreak(room, tiedIds) {
  const g = room.game;
  g.phase = "tiebreak_defense";
  g.tiebreakCandidates = tiedIds;
  g.votes = new Map();
  const defenseEndsAt = Date.now() + TIEBREAK_DEFENSE_DURATION * 1000;
  broadcastRoom(room, {
    type: "tiebreak_start",
    room_id: room.id,
    round: g.round,
    candidates: tiedIds.map((id) => ({ client_id: id, username: usernameFor(room, id) })),
    defense_ends_at: defenseEndsAt,
  });
  g.phaseTimer = setTimeout(() => beginTiebreakVoting(room), TIEBREAK_DEFENSE_DURATION * 1000);
}

function beginTiebreakVoting(room) {
  const g = room.game;
  g.phase = "tiebreak_voting";
  const votingEndsAt = Date.now() + TIEBREAK_VOTE_DURATION * 1000;
  broadcastRoom(room, { type: "tiebreak_voting_start", room_id: room.id, round: g.round, voting_ends_at: votingEndsAt });
  g.phaseTimer = setTimeout(() => resolveTiebreakVoting(room), TIEBREAK_VOTE_DURATION * 1000);
  scheduleBotTiebreakVotes(room);
}

function resolveTiebreakVoting(room) {
  const g = room.game;
  const { tally, topCandidates } = tallyVotes(g.votes, g.tiebreakCandidates);
  // Nobody voted, or the revote tied again: pick randomly among the tied
  // candidates rather than looping the defense/revote cycle forever -- the
  // spec doesn't cover a repeated tie, and a game that can stall is worse
  // than one that resolves it arbitrarily in that rare case.
  const pick =
    topCandidates.length === 1
      ? topCandidates[0]
      : (topCandidates.length > 0 ? topCandidates : g.tiebreakCandidates)[
          Math.floor(Math.random() * (topCandidates.length > 0 ? topCandidates.length : g.tiebreakCandidates.length))
        ];
  eliminate(room, pick, tally, true);
}

function eliminate(room, clientId, tally, wasTie) {
  const g = room.game;
  g.alive.delete(clientId);
  const username = usernameFor(room, clientId);
  g.eliminated.push({ client_id: clientId, username, round: g.round });
  g.voteHistory.push({ round: g.round, tally: tallyToObj(tally), eliminated_client_id: clientId, tie: wasTie });
  broadcastRoom(room, {
    type: "round_result",
    room_id: room.id,
    round: g.round,
    eliminated_client_id: clientId,
    eliminated_username: username,
    tally: tallyToObj(tally),
  });
  afterElimination(room);
}

// Ends the game the moment its outcome is already decided (every imposter
// caught, or no non-imposter left to catch them) instead of grinding through
// remaining rounds/continuation votes the spec never needed to address
// because the illustrative 7-player example assumes it plays out normally.
function checkEarlyEnd(room) {
  const g = room.game;
  const aliveImposters = [...g.alive].filter((id) => g.imposters.has(id));
  const aliveNonImposters = [...g.alive].filter((id) => !g.imposters.has(id));
  return aliveImposters.length === 0 || aliveNonImposters.length === 0;
}

function afterElimination(room) {
  const g = room.game;
  if (checkEarlyEnd(room)) {
    endGame(room);
    return;
  }
  if (g.round >= FINAL_ROUND) {
    endGame(room);
    return;
  }
  if (CONTINUATION_ROUNDS.has(g.round)) {
    beginContinuationVote(room);
    return;
  }
  beginRound(room, g.round + 1);
}

function beginContinuationVote(room) {
  const g = room.game;
  g.phase = "continuation_vote";
  g.continuationVotes = new Map();
  const endsAt = Date.now() + CONTINUATION_VOTE_DURATION * 1000;
  broadcastRoom(room, { type: "continuation_vote_start", room_id: room.id, after_round: g.round, ends_at: endsAt });
  g.phaseTimer = setTimeout(() => resolveContinuationVote(room), CONTINUATION_VOTE_DURATION * 1000);
  scheduleBotContinuationVotes(room);
}

function resolveContinuationVote(room) {
  const g = room.game;
  let yes = 0;
  let no = 0;
  for (const v of g.continuationVotes.values()) {
    if (v) yes++;
    else no++;
  }
  // A non-majority (including an exact tie) ends the game rather than
  // continuing, since "the majority votes YES" is the spec's stated bar.
  const willContinue = yes > no;
  broadcastRoom(room, { type: "continuation_result", room_id: room.id, after_round: g.round, continue: willContinue, yes, no });
  if (!willContinue) {
    endGame(room);
    return;
  }
  beginRound(room, g.round + 1);
}

function endGame(room) {
  const g = room.game;
  g.phase = "ended";
  const winner = [...g.alive].some((id) => g.imposters.has(id)) ? "imposters" : "non_imposters";
  const imposterRoster = [...g.imposters].map((id) => ({ client_id: id, username: usernameFor(room, id) }));
  const characters = {};
  for (const [id, role] of g.roles.entries()) {
    characters[id] = { client_id: id, username: usernameFor(room, id), name: role.name, bio: role.bio, is_imposter: role.is_imposter };
  }
  broadcastRoom(room, {
    type: "game_over",
    room_id: room.id,
    winner,
    imposters: imposterRoster,
    eliminated_order: g.eliminated,
    vote_history: g.voteHistory,
    characters,
  });
  clearTimeout(room.timer);
  setTimeout(() => closeRoom(room.id), GAME_OVER_CLOSE_GRACE);
}

function handleCastVote(ws, msg) {
  const info = world.get(ws);
  if (!info || !info.roomId) return;
  const room = rooms.get(info.roomId);
  if (!room || !room.game) return;
  const g = room.game;
  if (!g.alive.has(info.client_id)) return; // eliminated players are spectators
  const target = typeof msg.target_client_id === "string" ? msg.target_client_id : "";
  if (target === info.client_id) return; // no self-votes

  if (g.phase === "voting") {
    if (target && !g.alive.has(target)) return;
  } else if (g.phase === "tiebreak_voting") {
    if (target && !g.tiebreakCandidates.includes(target)) return;
  } else {
    return;
  }

  g.votes.set(info.client_id, target || null);
  if (g.votes.size >= g.alive.size) {
    clearTimeout(g.phaseTimer);
    if (g.phase === "voting") resolveVoting(room);
    else resolveTiebreakVoting(room);
  }
}

function handleContinuationVote(ws, msg) {
  const info = world.get(ws);
  if (!info || !info.roomId) return;
  const room = rooms.get(info.roomId);
  if (!room || !room.game || room.game.phase !== "continuation_vote") return;
  const g = room.game;
  if (!g.alive.has(info.client_id)) return;
  g.continuationVotes.set(info.client_id, !!msg.yes);
  if (g.continuationVotes.size >= g.alive.size) {
    clearTimeout(g.phaseTimer);
    resolveContinuationVote(room);
  }
}

let roomSeq = 0;
function nextRoomOrigin() {
  roomSeq += 1;
  return { x: roomSeq * 60, y: 0, z: -3000 };
}

function broadcastRoom(room, obj, exceptWs) {
  for (const ws of room.members) {
    if (ws !== exceptWs) send(ws, obj);
  }
  // Spectators (see handleSpectateGame) get everything a member would --
  // that's the whole point of watching -- just never a message only a member
  // can act on (vote buttons, the role card), since those are sent directly
  // to individual member sockets, not broadcast through here.
  for (const ws of room.spectators) {
    if (ws !== exceptWs) send(ws, obj);
  }
}

function tryStartInviteRound() {
  const eligible = [];
  for (const [ws, info] of world.entries()) {
    if (!info.pendingInvite && !info.roomId && !info.groupId) eligible.push(ws);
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
    const poolSize = Math.min(TARGET_SEATS, remaining);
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

function createRoom(memberWs, opts = {}) {
  const roomId = randomId();
  const origin = nextRoomOrigin();
  const startsAt = Date.now() + ROOM_DURATION * 1000;
  // Whoever created the room picked this up front (see handleCreateGame /
  // handleStartGroupGame); themeObj stays null when there was no single
  // picker (the anonymous matchmaking sweep) or they chose "Surprise Me" --
  // beginIdentitySelect randomizes it once the game actually starts instead.
  const themeObj = resolveNamedTheme(opts.theme);
  const room = {
    id: roomId,
    members: new Set(memberWs),
    spectators: new Set(),
    skipVotes: new Set(),
    started: false,
    public: !!opts.public,
    themeObj,
    theme: themeObj ? themeObj.title : null,
    origin,
    startsAt,
    chatHistory: [],
  };

  const memberList = memberWs.map((ws) => {
    const info = world.get(ws);
    info.roomId = roomId;
    return { client_id: info.client_id, username: info.profile.username, is_bot: !!info.isBot };
  });

  room.timer = setTimeout(() => startRoom(roomId), ROOM_DURATION * 1000);
  rooms.set(roomId, room);

  for (const ws of memberWs) {
    send(ws, { type: "room_joined", room_id: roomId, members: memberList, duration_sec: ROOM_DURATION, origin });
  }
  if (room.public) broadcastGameList();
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
  if (room.members.size < 1) {
    // Everyone left before the room ever started -- dissolve it instead of
    // starting an all-bot game nobody's there to play.
    broadcastRoom(room, { type: "room_closed", room_id: roomId, reason: "Not enough players joined." });
    for (const ws of room.members) {
      const info = world.get(ws);
      if (info) info.roomId = null;
    }
    rooms.delete(roomId);
    if (room.public) broadcastGameList();
    return;
  }
  // Whatever real players didn't fill, AI bots do -- see fillRoomWithBots.
  fillRoomWithBots(room);
  room.started = true;
  broadcastRoom(room, { type: "room_started", room_id: roomId });
  beginIdentitySelect(room);
  if (room.public) broadcastGameList();
}

function closeRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.identityTimer) clearTimeout(room.identityTimer);
  rooms.delete(roomId);
  for (const ws of room.members) {
    const info = world.get(ws);
    if (!info) continue;
    if (info.isBot) world.delete(ws);
    else info.roomId = null;
  }
  for (const ws of room.spectators) {
    const info = world.get(ws);
    if (info) info.roomId = null;
  }
}

function scheduleNextInviteRound() {
  setTimeout(() => {
    tryStartInviteRound();
    nextInviteRoundAt = Date.now() + NEXT_GAME_INTERVAL;
    broadcast({ type: "next_game_countdown", at: nextInviteRoundAt });
    scheduleNextInviteRound();
  }, Math.max(0, nextInviteRoundAt - Date.now()));
}

// ---------- groups: player-formed squads that can start their own game ----------
//
// A group sits outside the random invite sweep (see tryStartInviteRound)
// entirely. Anyone can create one (gets a short shareable code), friends
// join with that code, and any member can trigger start_group_game to pull
// every currently-free group member straight into a room -- no invite/accept
// round needed since joining the group already is the opt-in.

function genGroupCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = "";
    for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while ([...groups.values()].some((g) => g.code === code));
  return code;
}

function sendGroupUpdate(group) {
  const memberList = [...group.members]
    .map((memberWs) => {
      const memberInfo = world.get(memberWs);
      return memberInfo ? { client_id: memberInfo.client_id, username: memberInfo.profile.username } : null;
    })
    .filter(Boolean);
  for (const memberWs of group.members) {
    send(memberWs, { type: "group_update", group_id: group.id, code: group.code, members: memberList });
  }
}

function removeFromGroup(ws, info) {
  const group = groups.get(info.groupId);
  info.groupId = null;
  if (!group) return;
  group.members.delete(ws);
  if (group.members.size === 0) {
    groups.delete(group.id);
  } else {
    sendGroupUpdate(group);
  }
}

function handleCreateGroup(ws) {
  const info = world.get(ws);
  if (!info) return;
  if (info.groupId && groups.has(info.groupId)) {
    sendGroupUpdate(groups.get(info.groupId));
    return;
  }
  const groupId = randomId();
  const group = { id: groupId, code: genGroupCode(), members: new Set([ws]) };
  groups.set(groupId, group);
  info.groupId = groupId;
  sendGroupUpdate(group);
}

function handleJoinGroup(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  if (info.groupId) {
    send(ws, { type: "group_error", message: "Leave your current group first." });
    return;
  }
  const code = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
  if (!code) return;
  let target = null;
  for (const group of groups.values()) {
    if (group.code === code) {
      target = group;
      break;
    }
  }
  if (!target) {
    send(ws, { type: "group_error", message: "No group with that code." });
    return;
  }
  target.members.add(ws);
  info.groupId = target.id;
  sendGroupUpdate(target);
}

function handleLeaveGroup(ws) {
  const info = world.get(ws);
  if (!info || !info.groupId) return;
  removeFromGroup(ws, info);
  send(ws, { type: "group_update", group_id: null, code: null, members: [] });
}

function handleStartGroupGame(ws, msg) {
  const info = world.get(ws);
  if (!info || !info.groupId) return;
  const group = groups.get(info.groupId);
  if (!group) return;
  const ready = [...group.members].filter((memberWs) => {
    const memberInfo = world.get(memberWs);
    return memberInfo && !memberInfo.roomId && !memberInfo.pendingInvite;
  });
  if (ready.length < 2) {
    send(ws, { type: "group_error", message: "Need at least 2 group members free to play." });
    return;
  }
  createRoom(ready, { theme: msg.theme });
}

// ---------- public games: open lobbies anyone can browse and join ----------
//
// Distinct from the random invite sweep (matchmaking picks who plays) and
// from squads (friends-only, via a share code): a public game is a waiting
// room anyone free can see listed in the Games phone app and hop into before
// it fills up or starts, same as "browse games created by other players".

const PUBLIC_GAME_MAX = TARGET_SEATS;

function publicGameList() {
  const list = [];
  for (const room of rooms.values()) {
    if (!room.public || room.started) continue;
    const members = [...room.members].map((ws) => world.get(ws)).filter(Boolean);
    if (members.length === 0) continue;
    list.push({
      room_id: room.id,
      host: members[0].profile.username,
      theme: room.theme || "Surprise Me",
      members: members.map((info) => info.profile.username),
      count: members.length,
      max: PUBLIC_GAME_MAX,
    });
  }
  return list;
}

function broadcastGameList() {
  broadcast({ type: "game_list", games: publicGameList() });
}

function handleCreateGame(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  if (info.roomId || info.pendingInvite) {
    send(ws, { type: "public_game_error", message: "Finish up where you are first." });
    return;
  }
  createRoom([ws], { public: true, theme: msg.theme });
}

function handleListThemes(ws) {
  send(ws, { type: "theme_list", themes: GAME_THEMES.map((t) => t.title) });
}

function handleListGames(ws) {
  send(ws, { type: "game_list", games: publicGameList() });
}

function handleJoinGame(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  if (info.roomId || info.pendingInvite) {
    send(ws, { type: "public_game_error", message: "Finish up where you are first." });
    return;
  }
  const room = rooms.get(msg.room_id);
  if (!room || !room.public || room.started || room.members.size >= PUBLIC_GAME_MAX) {
    send(ws, { type: "public_game_error", message: "That game is no longer open." });
    return;
  }
  room.members.add(ws);
  info.roomId = room.id;
  const memberList = [...room.members].map((memberWs) => {
    const memberInfo = world.get(memberWs);
    return { client_id: memberInfo.client_id, username: memberInfo.profile.username, is_bot: !!memberInfo.isBot };
  });
  const remainingSec = Math.max(0, (room.startsAt - Date.now()) / 1000);
  send(ws, { type: "room_joined", room_id: room.id, members: memberList, duration_sec: remainingSec, origin: room.origin });
  broadcastRoom(room, { type: "room_member_joined", room_id: room.id, members: memberList }, ws);
  broadcastGameList();
}

// ---------- twitch: spectating an already-running game ----------
//
// Read-only: a spectator gets added to room.spectators (not room.members),
// so every bit of game logic that only ever looks at room.members / the
// game's own alive set (vote tallying, win conditions, usernameFor, ...)
// simply never sees them -- no separate "ignore spectators" checks needed
// anywhere else. They receive the same round/vote/reveal broadcasts a
// player gets (see broadcastRoom) so they can watch it unfold.

function watchableGameList() {
  const list = [];
  for (const room of rooms.values()) {
    if (!room.started || !room.game || room.game.phase === "ended") continue;
    const members = [...room.members].map((ws) => world.get(ws)).filter(Boolean);
    list.push({
      room_id: room.id,
      theme: room.game.theme,
      players: members.map((info) => info.profile.username),
      round: room.game.round,
      phase: room.game.phase,
    });
  }
  return list;
}

function handleListWatchable(ws) {
  send(ws, { type: "watchable_list", games: watchableGameList() });
}

function handleSpectateGame(ws, msg) {
  const info = world.get(ws);
  if (!info) return;
  if (info.roomId || info.pendingInvite) {
    send(ws, { type: "public_game_error", message: "Finish up where you are first." });
    return;
  }
  const room = rooms.get(msg.room_id);
  if (!room || !room.started || !room.game || room.game.phase === "ended") {
    send(ws, { type: "public_game_error", message: "That game isn't running anymore." });
    return;
  }
  info.roomId = room.id;
  room.spectators.add(ws);
  const members = [...room.members].map((memberWs) => world.get(memberWs)).filter(Boolean);
  send(ws, {
    type: "spectate_started",
    room_id: room.id,
    theme: room.game.theme,
    players: members.map((memberInfo) => memberInfo.profile.username),
    round: room.game.round,
  });
}

function handleStopSpectating(ws) {
  const info = world.get(ws);
  if (!info || !info.roomId) return;
  const room = rooms.get(info.roomId);
  if (room) room.spectators.delete(ws);
  info.roomId = null;
}

async function persistPosition(info) {
  // Room coordinates (each room gets its own far-off, throwaway origin --
  // see nextRoomOrigin) are meaningless once the room closes, so never save
  // one as the player's last position: it would otherwise strand them in
  // empty space next time they join, with no room left there to be in.
  // Leaving last_x/y/z untouched keeps the last known main_map spot (or
  // null, for someone who's never left a room yet), and join() falls back
  // to a main_map spawn point whenever there's no saved position to use.
  if (info.roomId) return;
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

  if (info.groupId) {
    removeFromGroup(ws, info);
  }

  if (info.roomId) {
    const room = rooms.get(info.roomId);
    if (room) {
      room.members.delete(ws);
      room.spectators.delete(ws);
      if (room.identityChoices) room.identityChoices.delete(info.client_id);
      if (room.members.size < 1 && !room.started) {
        clearTimeout(room.timer);
        broadcastRoom(room, { type: "room_closed", room_id: info.roomId, reason: "Not enough players left." });
        for (const memberWs of room.members) {
          const memberInfo = world.get(memberWs);
          if (memberInfo) memberInfo.roomId = null;
        }
        rooms.delete(info.roomId);
        if (room.public) broadcastGameList();
      } else {
        if (room.public) broadcastGameList();
        if (room.pendingTheme && room.identityChoices.size >= room.members.size) {
          clearTimeout(room.identityTimer);
          resolveIdentitySelect(room.id);
        } else if (room.game && room.game.phase !== "ended") {
          handleMidGameDeparture(room, info.client_id);
        }
      }
    }
  }
}

// A disconnect mid-game is treated like any other drop from "alive" -- the
// departing player simply stops being able to affect the outcome, the same
// as if they'd gone silent. Re-checks the win condition immediately (their
// leaving can decide it on its own) and, if the current vote was waiting on
// them, resolves it now instead of running out the clock.
function handleMidGameDeparture(room, clientId) {
  const g = room.game;
  g.alive.delete(clientId);
  g.votes.delete(clientId);
  g.continuationVotes.delete(clientId);

  if (checkEarlyEnd(room)) {
    clearTimeout(g.phaseTimer);
    endGame(room);
    return;
  }
  if ((g.phase === "voting" || g.phase === "tiebreak_voting") && g.votes.size >= g.alive.size) {
    clearTimeout(g.phaseTimer);
    if (g.phase === "voting") resolveVoting(room);
    else resolveTiebreakVoting(room);
  } else if (g.phase === "continuation_vote" && g.continuationVotes.size >= g.alive.size) {
    clearTimeout(g.phaseTimer);
    resolveContinuationVote(room);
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
  choose_identity: handleChooseIdentity,
  cast_vote: handleCastVote,
  continuation_vote: handleContinuationVote,
  create_group: handleCreateGroup,
  join_group: handleJoinGroup,
  leave_group: handleLeaveGroup,
  start_group_game: handleStartGroupGame,
  create_game: handleCreateGame,
  list_games: handleListGames,
  join_game: handleJoinGame,
  list_themes: handleListThemes,
  list_watchable: handleListWatchable,
  spectate_game: handleSpectateGame,
  stop_spectating: handleStopSpectating,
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
  // Render's free tier spins the inference server down when idle -- fire a
  // throwaway warm-up ping on our own startup so it's already awake well
  // before the first bot actually needs to speak.
  if (HOST_AI_URL) {
    const healthUrl = HOST_AI_URL.replace(/\/chat\/?$/, "/health");
    fetch(healthUrl).catch(() => {});
  }
});
