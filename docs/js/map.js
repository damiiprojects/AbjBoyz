// Abj Boyz — multiplayer presence view. The 3D map/city model/player/camera
// was stripped out entirely; this just shows who's connected right now via
// Supabase Realtime presence (see js/presence.js), as a live-updating list.
const root = document.getElementById('scene-container');
root.style.cssText = 'display:flex;align-items:center;justify-content:center;'
  + 'min-height:100vh;background:#122A1E;color:#F3EAD3;font-family:system-ui,sans-serif;';

const panel = document.createElement('div');
panel.style.cssText = 'text-align:center;padding:24px;';
panel.innerHTML = `
  <h2 style="margin:0 0 4px;font-weight:600;letter-spacing:0.03em;">Who's around</h2>
  <p id="online-count" style="margin:0 0 18px;opacity:0.6;font-size:13px;">connecting…</p>
  <ul id="online-list" style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;"></ul>
`;
root.appendChild(panel);

const countEl = panel.querySelector('#online-count');
const listEl = panel.querySelector('#online-list');

function renderOnline() {
  const others = window.abjRemotePlayers || {};
  const labels = Object.values(others).map((m) => m.label).filter(Boolean);
  const total = labels.length + 1; // + yourself
  countEl.textContent = `${total} online`;
  listEl.innerHTML = '';
  const you = document.createElement('li');
  you.style.cssText = 'opacity:0.85;';
  you.textContent = 'You';
  listEl.appendChild(you);
  for (const label of labels) {
    const li = document.createElement('li');
    li.textContent = label;
    listEl.appendChild(li);
  }
}

window.abjRequestRender = renderOnline;
renderOnline();
setInterval(renderOnline, 2000);
