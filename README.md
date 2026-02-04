# Red-Green-Light

Play Red Light / Green Light with your webcam, backed by a fast local motion detector and an optional AI referee for borderline calls.

## What this is

- A small React game that watches your movement with frame differencing.
- A lightweight Node server that can ask Ollama (Qwen3-VL) for a second opinion.
- A demo of real-time camera analysis without shipping video to the cloud.

## Quick start

### 1) Install dependencies

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2) Start Ollama (optional but recommended)

```bash
ollama run qwen3-vl:8b
ollama run qwen3-vl:235b-cloud
```

You can swap models with:

```bash
# PowerShell
$env:OLLAMA_MODEL="qwen3-vl:235b-cloud"

# bash/zsh
export OLLAMA_MODEL=qwen3-vl:235b-cloud
```

### 3) Run both app and server

```bash
npm run dev
```

Then open <http://localhost:5173>

## How it works

1. The client draws each webcam frame into a canvas.
2. A motion score is computed by sampling pixel luminance deltas.
3. During RED, consecutive spikes eliminate the player.
4. On elimination, a freeze frame is captured and sent to the judge API.
5. The server calls Ollama and returns strict JSON with the verdict.

## Key files

- `client/src/game/useGameLoop.js` - main game loop and phase logic
- `client/src/vision/motion.js` - motion scoring math
- `client/src/api/judge.js` - client call to the judge API
- `server/src/index.js` - HTTP endpoints and input validation
- `server/src/ollama/qwenJudge.js` - Ollama prompt + response parsing

## Controls and tips

- Click Calibrate while you are still to set a sane threshold.
- Use the Sensitivity slider to tune how strict RED is.
- The AI judge is for borderline cases, not for every frame.

## Ports

- Client: <http://localhost:5173>
- Server: <http://localhost:8080>
- Ollama: <http://localhost:11434>

## Troubleshooting

- No camera feed: allow camera permissions in your browser.
- Judge errors: make sure Ollama is running and the model is pulled.
- Slow or laggy: reduce background activity, or lower camera resolution.
- Server errors: check `server/src/index.js` logs.

## Security and privacy

All video stays on your machine. The server is local and the judge calls a local Ollama daemon.

## Scripts

- `npm run dev` - run client and server together
- `npm --prefix client run dev` - client only
- `npm --prefix server run dev` - server only

---

Have fun, stay still on RED, and do not blink on GREEN.
