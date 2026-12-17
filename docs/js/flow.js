const API_BASE = 'https://abjboyz-2zcv.onrender.com/api';

// Mirrors backend/config/godfatherPaths.js weights — cosmetic flicker display only,
// the backend is the sole source of truth for the actual roll result.
const GODFATHER_DISPLAY = {
  male: [
    { key: 'area_boy',             label: "The Area Godfather's Runner", weight: 75 },
    { key: 'middle_class_maniac',  label: "The Middle Class Maniac", weight: 10 },
    { key: 'yahoo_protege',        label: "The Yahoo Kingpin's Protégé", weight: 8 },
    { key: 'nepo_musician',        label: "The Nepo Musician", weight: 5 },
    { key: 'senator_son',          label: "The Senator's Son", weight: 2 },
  ],
  female: [
    { key: 'lapo_nerd',            label: "The Lapo Nerd", weight: 75 },
    { key: 'the_secretary',        label: "The Secretary", weight: 10 },
    { key: 'yahoo_boy_gf',         label: "The Yahoo Boy's GF", weight: 8 },
    { key: 'sugar_daddies',        label: "Sugar Daddies", weight: 5 },
    { key: 'politician_daughter',  label: "The Politician's Daughter", weight: 2 },
  ],
};

const logoScreen = document.getElementById('logo-screen');
const genderScreen = document.getElementById('gender-screen');
const rollScreen = document.getElementById('roll-screen');
const reelViewport = document.getElementById('reel-viewport');
const reelTrack = document.getElementById('reel-track');
const rollChance = document.getElementById('roll-chance');
const gaugeFill = document.getElementById('gauge-fill');
const rerollBtn = document.getElementById('reroll-btn');
const continueBtn = document.getElementById('continue-btn');
const hud = document.getElementById('hud');
const flashOverlay = document.getElementById('flash-overlay');
const nameplateWrap = document.getElementById('nameplate-wrap');
const nameplate = document.getElementById('nameplate');
const tierLabel = document.getElementById('tier-label');
const particlesEl = document.getElementById('particles');

// Reserve the full spectacle for the rare pulls — common tier stays simple,
// per how actual gacha games handle this (otherwise every pull feels the same).
const RARITY_TIER = {
  // male
  area_boy: 'common',
  middle_class_maniac: 'common',
  yahoo_protege: 'common',
  nepo_musician: 'rare',
  senator_son: 'legendary',
  // female
  lapo_nerd: 'common',
  the_secretary: 'common',
  yahoo_boy_gf: 'common',
  sugar_daddies: 'rare',
  politician_daughter: 'legendary',
};
const TIER_COLOR = { common: '#8FA695', rare: '#9FB4C7', legendary: '#D4AF52' };
const TIER_TEXT = { common: 'COMMON', rare: 'RARE', legendary: 'LEGENDARY' };

let currentGender = null;
let currentRoll = null; // { path, label, starting_wallet, roll_token }
let rolling = false;

function showScreen(el) {
  [logoScreen, genderScreen, rollScreen].forEach(s => s.classList.add('hidden'));
  el.classList.remove('hidden');
}

// Mobile browsers can cancel the synthetic 'click' after a touch if the
// finger moves even slightly during the tap (treated as a scroll attempt).
// Listening to touchend directly, and guarding against double-fire with
// the follow-up click, is the robust fix. Module-scoped (not local to
// init()) so a failed attempt can re-arm itself for a retry tap.
let logoHandled = false;
function handleLogoActivate(e) {
  if (logoHandled) return;
  logoHandled = true;
  if (e.type === 'touchend') e.preventDefault(); // stop the trailing synthetic click
  proceedFromLogo();
}
function armLogoTap() {
  logoScreen.addEventListener('touchend', handleLogoActivate, { passive: false });
  logoScreen.addEventListener('click', handleLogoActivate);
}

function init() {
  showScreen(logoScreen);
  armLogoTap();
}

async function proceedFromLogo() {
  // Instant feedback the moment the tap registers — the backend can take
  // 10-30s to wake up from sleep on a free Render instance, and with no
  // visual response at all that looks exactly like "the tap didn't work."
  const tapHint = document.querySelector('#logo-screen .tap-hint');
  if (tapHint) tapHint.textContent = 'Linking you up…';

  const deviceId = getDeviceId();

  try {
    const res = await fetch(`${API_BASE}/auth/device-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: deviceId }),
    });
    const data = await res.json();

    if (res.ok && !data.is_new) {
      localStorage.setItem('abj_token', data.token);
      enterGame(data.player);
      return;
    }

    showScreen(genderScreen);
  } catch (err) {
    if (tapHint) tapHint.textContent = "Couldn't connect — tap to retry";
    logoHandled = false;
    armLogoTap();
  }
}

document.querySelectorAll('.gender-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    currentGender = btn.dataset.gender;
    // Character customization step goes here once the .glb file is in — skipped for now.
    showScreen(rollScreen);
    doRoll();
  });
});

async function doRoll() {
  if (rolling) return;
  rolling = true;
  rerollBtn.disabled = true;
  continueBtn.style.display = 'none';

  const res = await fetch(`${API_BASE}/auth/preview-roll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gender: currentGender }),
  });
  const data = await res.json();
  currentRoll = data;

  runRollAnimation(data);
}

function runRollAnimation(result) {
  const displayList = GODFATHER_DISPLAY[currentGender];
  const matchedEntry = displayList.find(g => g.key === result.path) || { label: result.label, weight: '?' };

  // Reset visual state so repeated rerolls replay the animation cleanly
  nameplate.classList.remove('revealing');
  nameplateWrap.classList.remove('tier-common', 'tier-rare', 'tier-legendary', 'shake');
  flashOverlay.classList.remove('tier-rare', 'tier-legendary', 'firing');
  particlesEl.innerHTML = '';
  gaugeFill.style.width = '0%';
  rollChance.textContent = '';
  tierLabel.textContent = '';
  void nameplate.offsetWidth; // force reflow so the removed class can be re-added

  // Build the strip: a run of random filler cards, then the real result last.
  // This is one continuous slide, not discrete swaps — the browser's own
  // cubic-bezier easing gives the natural slot-reel "whizzes by, then settles".
  const FILLER_COUNT = 22;
  const sequence = [];
  for (let i = 0; i < FILLER_COUNT; i++) sequence.push(weightedRandomDisplay());
  sequence.push(matchedEntry);

  // Each card gets an explicit pixel width equal to the viewport —
  // the track itself has no intrinsic width (it's absolutely positioned
  // and sized by its content), so a percentage width on the cards would
  // resolve against the track's own shrink-to-fit size, not the viewport.
  const cardWidth = reelViewport.clientWidth;

  reelTrack.style.transition = 'none';
  reelTrack.style.transform = 'translateX(0)';
  reelTrack.innerHTML = '';
  sequence.forEach(entry => {
    const card = document.createElement('div');
    card.className = 'reel-card';
    card.style.width = `${cardWidth}px`;
    const label = document.createElement('div');
    label.className = 'reel-card-label';
    label.textContent = entry.label;
    card.appendChild(label);
    reelTrack.appendChild(card);
  });

  // Force a reflow so the instant reset above is committed before we
  // measure and animate — otherwise the browser can coalesce it with
  // the transition that follows and the reel never visibly moves.
  void reelTrack.offsetWidth;

  const travelDistance = cardWidth * (sequence.length - 1);

  requestAnimationFrame(() => {
    reelTrack.style.transition = 'transform 3.2s cubic-bezier(0.1, 0.7, 0.15, 1)';
    reelTrack.style.transform = `translateX(-${travelDistance}px)`;
  });

  const onLanded = () => {
    reelTrack.removeEventListener('transitionend', onLanded);
    rollChance.textContent = `${matchedEntry.weight}% chance — you got put on.`;
    gaugeFill.style.width = `${matchedEntry.weight}%`;
    continueBtn.style.display = 'inline-block';
    rerollBtn.disabled = false;
    rolling = false;
    landReveal(result.path);
  };
  reelTrack.addEventListener('transitionend', onLanded);
}

function landReveal(path) {
  const tier = RARITY_TIER[path] || 'common';
  const color = TIER_COLOR[tier];

  rollScreen.style.setProperty('--tier-color', color);
  tierLabel.textContent = TIER_TEXT[tier];
  nameplateWrap.classList.add(`tier-${tier}`);
  nameplate.classList.add('revealing');

  if (tier !== 'common') {
    flashOverlay.classList.add(`tier-${tier}`, 'firing');
  }

  if (tier === 'legendary') {
    nameplateWrap.classList.add('shake');
    spawnParticles(16);
  }
}

function spawnParticles(count) {
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const distance = 60 + Math.random() * 50;
    p.style.setProperty('--px', `${Math.cos(angle) * distance}px`);
    p.style.setProperty('--py', `${Math.sin(angle) * distance}px`);
    p.style.animationDelay = `${Math.random() * 0.15}s`;
    particlesEl.appendChild(p);
  }
  setTimeout(() => { particlesEl.innerHTML = ''; }, 1200);
}

function weightedRandomDisplay() {
  const list = GODFATHER_DISPLAY[currentGender];
  const total = list.reduce((s, g) => s + g.weight, 0);
  let roll = Math.random() * total;
  for (const g of list) {
    if (roll < g.weight) return g;
    roll -= g.weight;
  }
  return list[list.length - 1];
}

rerollBtn.addEventListener('click', () => {
  if (rolling) return;
  doRoll();
});

continueBtn.addEventListener('click', async () => {
  if (!currentRoll || !currentGender) return;
  continueBtn.disabled = true;
  rerollBtn.disabled = true;

  const res = await fetch(`${API_BASE}/auth/device-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_id: getDeviceId(),
      gender: currentGender,
      chosen_path: currentRoll.path,
      roll_token: currentRoll.roll_token,
    }),
  });
  const data = await res.json();

  if (!res.ok) {
    alert(`Error: ${data.error}`);
    continueBtn.disabled = false;
    rerollBtn.disabled = false;
    return;
  }

  localStorage.setItem('abj_token', data.token);
  enterGame(data.player);
});

function enterGame(player) {
  [logoScreen, genderScreen, rollScreen].forEach(s => s.classList.add('hidden'));
  hud.style.display = 'block';
  hud.innerHTML = `${player.godfather_label || player.godfather_path} &nbsp;|&nbsp; <span class="hud-gold">₦${Number(player.wallet_balance).toLocaleString()}</span>`;
  const attribution = document.getElementById('map-attribution');
  if (attribution) attribution.style.display = 'block';
  const mapToggleBtn = document.getElementById('map-toggle-btn');
  if (mapToggleBtn) mapToggleBtn.style.display = 'block';

  if (window.initPresence) window.initPresence(player);
}

init();
