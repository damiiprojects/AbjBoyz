# Host inference server

A small FastAPI service that loads the trained "Host" model once and serves
chat replies over HTTP. The game's backend relay (`backend/server.js`) calls
this server so AI bots can talk in the Messages app -- the Godot client
itself never calls this directly, and never downloads or runs the model.

## Why this shape

- `model.pt` is ~220MB -- too big to ship to players or load per-request.
- The model is a hand-rolled PyTorch architecture, so it needs this server's
  own `ScratchGPT` class (copied from the training notebook) to reconstruct
  it before the weights will load.
- Training is ongoing (Kaggle), pushing a new GitHub Release per checkpoint
  to `damiiprojects/HumanAi`. This server always pulls whatever release
  GitHub currently marks **Latest** at startup -- never a fixed tag -- so a
  redeploy always picks up the newest trained model with no code changes.

## Deploy on Render

1. Push this repo (this `inference_server/` folder) to GitHub.
2. Render: New -> Web Service -> connect the repo -> Root Directory:
   `inference_server`.
3. Build command: `pip install -r requirements.txt`
4. Start command: `uvicorn app:app --host 0.0.0.0 --port $PORT`
5. Leave `GITHUB_TOKEN` unset -- the HumanAi repo is public. Deploy.
6. Test: `curl https://<your-render-url>/health` ->
   `{"status":"ok","device":"cpu","model_loaded":true,"release":"snapshot-stage5-step..."}`
7. On Render, set `HOST_AI_URL` on the **backend relay** service
   (`backend/server.js`, the AbjBoyz relay) to
   `https://<your-render-url>/chat` -- that's the one env var that wires
   bot chat on. Without it, AI bots still fill empty seats, vote, etc. --
   they just never speak.

To pick up new training progress later: trigger a redeploy on Render
(manual deploy button, or push any commit) -- it re-pulls whatever is
currently "Latest" on GitHub. Nothing else needs to change.

### Pinning a specific snapshot (optional)

Set `MODEL_RELEASE_TAG` to a specific release tag (e.g.
`snapshot-stage5-step18600`) to pin/rollback instead of always-latest.
Leave it unset for normal use.

## API

`POST /chat`

```json
{
  "history": [
    {"speaker": "Dami", "text": "wya"},
    {"speaker": "Host", "text": "otw, 5 mins"},
    {"speaker": "Dami", "text": "i just failed my test"}
  ],
  "host_name": "Host"
}
```

Response: `{"reply": "omg sorry, which paper was it"}`

`GET /health` -> `{"status": "ok", "device": "cpu", "model_loaded": true, "release": "..."}`

### Cold starts

Render's free tier spins a service down after inactivity (~30-60s to wake
back up). If that matters, either use a paid "always on" instance, or have
`backend/server.js` fire a throwaway `GET /health` on its own startup so
the inference server is already warm before the first bot needs to speak.
