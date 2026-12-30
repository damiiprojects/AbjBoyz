"""
HOST INFERENCE SERVER
======================
A small, standalone web service that loads the trained "Host" scratch model
(the 57M-param model from the HumanAi training pipeline) ONCE at startup and
answers chat requests over plain HTTP. This is the piece the Godot web
export talks to -- it never needs the model's weights itself.

WHY A SEPARATE SERVER INSTEAD OF SHIPPING THE MODEL WITH THE GAME:
  - model.pt is ~220MB. Shipping that to every player on page load is not
    realistic for a web game.
  - The model is a hand-written PyTorch architecture (not something that
    runs in a browser via WASM without a lot of extra porting work).
  - Decoupling means: retrain the model, redeploy THIS server, and the game
    itself never needs to change or be rebuilt. That's the actual shape of
    "connect to the repo" -- you don't connect to GitHub at runtime, you
    connect to a small always-on service that keeps its model in RAM and
    happens to have been built FROM what's on GitHub.

WHERE THE WEIGHTS COME FROM: at startup, this pulls model.pt + tokenizer.zip
from the HumanAi repo's GitHub Releases. Training is ongoing and keeps
pushing new snapshot releases, so by default this always pulls whatever
release GitHub currently marks "Latest" (the /releases/latest endpoint) --
NOT a fixed tag. Every time you redeploy this service, it picks up whatever
is currently newest. Set MODEL_RELEASE_TAG only if you ever want to pin a
specific snapshot (e.g. for testing/rollback) instead of always-latest.

RUN LOCALLY:
    pip install -r requirements.txt
    uvicorn app:app --host 0.0.0.0 --port 8000

DEPLOY ON RENDER:
    New -> Web Service -> connect the repo -> Root Directory: inference_server
    Build command: pip install -r requirements.txt
    Start command: uvicorn app:app --host 0.0.0.0 --port $PORT
    The public HumanAi repo doesn't need a token for a plain read, so
    GITHUB_TOKEN can stay unset. Render gives a permanent HTTPS URL -- set
    that as HOST_AI_URL (plus /chat) in the Godot backend/game config.
"""

import os
import re
import shutil
import zipfile
from contextlib import asynccontextmanager

import requests
import sentencepiece as spm
import torch
import torch.nn as nn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ----------------------------------------------------------------------------
# Where the trained checkpoint lives
# ----------------------------------------------------------------------------
GITHUB_OWNER = "damiiprojects"
GITHUB_REPO = "HumanAi"
# Empty (the default) -> always pull whatever release GitHub currently marks
# "Latest". Training is ongoing, so this must never hardcode a fixed tag --
# a fixed tag would silently stop updating the moment training moves past
# it. Set this env var only to pin a specific snapshot on purpose.
GITHUB_RELEASE_TAG = os.environ.get("MODEL_RELEASE_TAG", "")
GITHUB_API = "https://api.github.com"
# Optional: set a GITHUB_TOKEN env var on Render if you ever hit the 60/hr
# unauthenticated rate limit (unlikely -- this only hits GitHub once per
# deploy/restart, not per chat request). Not required for a public repo.
GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN")

MODEL_DIR = os.environ.get("MODEL_DIR", "/tmp/_host_model")

# ----------------------------------------------------------------------------
# Model architecture -- must stay byte-for-byte identical to the training
# scripts' ScratchGPT, or a saved state_dict won't load correctly.
# ----------------------------------------------------------------------------
N_EMBD = 640
N_LAYER = 10
N_HEAD = 10
BLOCK_SIZE = 512
DROPOUT = 0.0  # inference only -- dropout is always off in eval() anyway, kept at 0 here for clarity


class CausalSelfAttention(nn.Module):
    def __init__(self, n_embd, n_head, block_size, dropout):
        super().__init__()
        self.n_head = n_head
        self.head_dim = n_embd // n_head
        self.dropout = dropout
        self.qkv = nn.Linear(n_embd, 3 * n_embd)
        self.proj = nn.Linear(n_embd, n_embd)
        self.resid_drop = nn.Dropout(dropout)

    def forward(self, x):
        B, T, C = x.shape
        qkv = self.qkv(x)
        q, k, v = qkv.split(C, dim=2)
        q = q.view(B, T, self.n_head, self.head_dim).transpose(1, 2)
        k = k.view(B, T, self.n_head, self.head_dim).transpose(1, 2)
        v = v.view(B, T, self.n_head, self.head_dim).transpose(1, 2)
        y = nn.functional.scaled_dot_product_attention(
            q, k, v, is_causal=True, dropout_p=self.dropout if self.training else 0.0,
        )
        y = y.transpose(1, 2).contiguous().view(B, T, C)
        return self.resid_drop(self.proj(y))


class Block(nn.Module):
    def __init__(self, n_embd, n_head, block_size, dropout):
        super().__init__()
        self.ln1 = nn.LayerNorm(n_embd)
        self.attn = CausalSelfAttention(n_embd, n_head, block_size, dropout)
        self.ln2 = nn.LayerNorm(n_embd)
        self.mlp = nn.Sequential(
            nn.Linear(n_embd, 4 * n_embd), nn.GELU(), nn.Linear(4 * n_embd, n_embd), nn.Dropout(dropout),
        )

    def forward(self, x):
        x = x + self.attn(self.ln1(x))
        x = x + self.mlp(self.ln2(x))
        return x


class ScratchGPT(nn.Module):
    def __init__(self, vocab_size, n_embd, n_layer, n_head, block_size, dropout):
        super().__init__()
        self.block_size = block_size
        self.tok_emb = nn.Embedding(vocab_size, n_embd)
        self.pos_emb = nn.Embedding(block_size, n_embd)
        self.drop = nn.Dropout(dropout)
        self.blocks = nn.ModuleList([Block(n_embd, n_head, block_size, dropout) for _ in range(n_layer)])
        self.ln_f = nn.LayerNorm(n_embd)
        self.head = nn.Linear(n_embd, vocab_size, bias=False)
        self.head.weight = self.tok_emb.weight

    def forward(self, idx, targets=None):
        B, T = idx.shape
        pos = torch.arange(T, device=idx.device).unsqueeze(0)
        x = self.drop(self.tok_emb(idx) + self.pos_emb(pos))
        for blk in self.blocks:
            x = blk(x)
        x = self.ln_f(x)
        logits = self.head(x)
        return logits, None

    @torch.no_grad()
    def generate(self, idx, max_new_tokens, temperature=0.8, top_p=0.9, eos_id=None):
        self.eval()
        for _ in range(max_new_tokens):
            idx_cond = idx[:, -self.block_size:]
            logits, _ = self(idx_cond)
            logits = logits[:, -1, :] / temperature
            probs = torch.softmax(logits, dim=-1)
            sorted_probs, sorted_idx = torch.sort(probs, descending=True)
            cumsum = torch.cumsum(sorted_probs, dim=-1)
            cutoff = (cumsum > top_p).float().argmax(dim=-1, keepdim=True)
            mask = torch.arange(sorted_probs.size(-1), device=idx.device).unsqueeze(0) > cutoff
            sorted_probs = sorted_probs.masked_fill(mask, 0.0)
            sorted_probs = sorted_probs / sorted_probs.sum(dim=-1, keepdim=True)
            if not torch.isfinite(sorted_probs).all():
                raise RuntimeError("Model produced NaN/Inf probabilities -- the checkpoint is corrupted.")
            next_in_sorted = torch.multinomial(sorted_probs, 1)
            next_token = torch.gather(sorted_idx, 1, next_in_sorted)
            if eos_id is not None and next_token.item() == eos_id:
                break
            idx = torch.cat([idx, next_token], dim=1)
        return idx


# ----------------------------------------------------------------------------
# Pull the checkpoint from GitHub (same Release your training scripts push to)
# ----------------------------------------------------------------------------
def _gh_headers():
    h = {"Accept": "application/vnd.github+json"}
    if GITHUB_TOKEN:
        h["Authorization"] = f"token {GITHUB_TOKEN}"
    return h


def _release_url():
    if GITHUB_RELEASE_TAG:
        return f"{GITHUB_API}/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/tags/{GITHUB_RELEASE_TAG}"
    # No pinned tag -- always whatever GitHub currently marks "Latest".
    return f"{GITHUB_API}/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"


def download_checkpoint(dest_dir):
    r = requests.get(_release_url(), headers=_gh_headers(), timeout=30)
    r.raise_for_status()
    release = r.json()
    assets = {a["name"]: a["id"] for a in release.get("assets", [])}
    if "model.pt" not in assets:
        raise RuntimeError(
            f"No model.pt found on release '{release.get('tag_name', '?')}' -- has training pushed a checkpoint yet?"
        )
    os.makedirs(dest_dir, exist_ok=True)
    for fname in ("model.pt", "tokenizer.zip"):
        if fname not in assets:
            continue
        dl = requests.get(
            f"{GITHUB_API}/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/assets/{assets[fname]}",
            headers={**_gh_headers(), "Accept": "application/octet-stream"},
            stream=True, timeout=600,
        )
        dl.raise_for_status()
        with open(os.path.join(dest_dir, fname), "wb") as f:
            for chunk in dl.iter_content(chunk_size=1 << 20):
                f.write(chunk)
    tok_zip = os.path.join(dest_dir, "tokenizer.zip")
    if os.path.exists(tok_zip):
        with zipfile.ZipFile(tok_zip) as zf:
            zf.extractall(dest_dir)
    return release.get("tag_name", "?")


# ----------------------------------------------------------------------------
# App state (loaded once at startup, reused by every request)
# ----------------------------------------------------------------------------
STATE = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.path.exists(MODEL_DIR):
        shutil.rmtree(MODEL_DIR)
    pin = GITHUB_RELEASE_TAG or "latest"
    print(f"Pulling checkpoint from github.com/{GITHUB_OWNER}/{GITHUB_REPO} release '{pin}' ...")
    tag_loaded = download_checkpoint(MODEL_DIR)
    print(f"Resolved to release '{tag_loaded}'.")

    tok_file = os.path.join(MODEL_DIR, "tokenizer", "spm.model")
    tokenizer = spm.SentencePieceProcessor(model_file=tok_file)
    eos_id = tokenizer.eos_id()
    vocab_size = tokenizer.get_piece_size()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = ScratchGPT(vocab_size, N_EMBD, N_LAYER, N_HEAD, BLOCK_SIZE, DROPOUT).to(device)
    state_dict = torch.load(os.path.join(MODEL_DIR, "model.pt"), map_location=device)
    model.load_state_dict(state_dict)
    model.eval()

    STATE["tokenizer"] = tokenizer
    STATE["model"] = model
    STATE["device"] = device
    STATE["eos_id"] = eos_id
    STATE["release"] = tag_loaded
    print(f"Model loaded on {device}. Ready.")
    yield
    STATE.clear()


app = FastAPI(lifespan=lifespan)

# Allow the Godot web export's page (GitHub Pages, itch.io, wherever it's
# hosted) to call this server from the browser, and allow the backend relay
# (server-side, no browser/CORS involved) to call it too. Lock allow_origins
# down to the exact game URL once it's fixed, instead of "*".
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)


# ----------------------------------------------------------------------------
# API contract
# ----------------------------------------------------------------------------
class Turn(BaseModel):
    speaker: str   # e.g. a bot's or a real player's in-game display name
    text: str


class ChatRequest(BaseModel):
    history: list[Turn]      # most recent turns, oldest first
    host_name: str = "Host"  # the bot's own username -- whose line to generate next
    # The bot's secret identity for this round of the imposter game (e.g.
    # "Nepo Baby" or "Not a Nepo Baby"), if it's currently playing one.
    # Empty outside a game. Used for both ordinary banter (in-character
    # replies) and for deciding who to vote for -- the caller asks that as
    # just another line appended to `history` (see backend/server.js's
    # decideBotVoteTarget), there's no separate voting endpoint; the model
    # always just continues the conversation, voting included.
    player_class: str = ""


class ChatResponse(BaseModel):
    reply: str


MAX_HISTORY_TURNS = 8        # keep the prompt well under BLOCK_SIZE (512 tokens)
MAX_NEW_TOKENS = 60
TEMPERATURE = 0.8
TOP_P = 0.9


def _build_prompt(history: list[Turn], host_name: str, player_class: str = "") -> str:
    recent = history[-MAX_HISTORY_TURNS:]
    lines = [f"{t.speaker}: {t.text.strip()}" for t in recent]
    if player_class:
        lines.append(f"({host_name} is secretly {player_class}, but hasn't told anyone.)")
    lines.append(f"{host_name}:")
    return "\n".join(lines) + " "


def _clean_reply(raw: str) -> str:
    # generate() can run to the token cap instead of hitting <eos> and start
    # inventing a NEW speaker turn after its real reply -- cut at the first
    # line break or "Name:" pattern so only the actual reply comes back.
    raw = raw.strip()
    cut = re.split(r"\n|(?:[A-Z][a-zA-Z]{1,20}:)", raw, maxsplit=1)[0]
    return cut.strip() or "..."


@app.get("/health")
def health():
    return {"status": "ok", "device": STATE.get("device"), "model_loaded": "model" in STATE, "release": STATE.get("release")}


@app.post("/chat", response_model=ChatResponse)
def chat(req: ChatRequest):
    tokenizer = STATE["tokenizer"]
    model = STATE["model"]
    device = STATE["device"]
    eos_id = STATE["eos_id"]

    prompt = _build_prompt(req.history, req.host_name, req.player_class)
    ids = tokenizer.encode(prompt)
    idx = torch.tensor([ids], dtype=torch.long, device=device)

    out_ids = model.generate(idx, max_new_tokens=MAX_NEW_TOKENS, temperature=TEMPERATURE, top_p=TOP_P, eos_id=eos_id)
    new_ids = out_ids[0][len(ids):].tolist()
    raw_reply = tokenizer.decode(new_ids)
    return ChatResponse(reply=_clean_reply(raw_reply))
