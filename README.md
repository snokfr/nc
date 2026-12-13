# Jarvis Jr

A small AI chat for questions, code and school work. It runs on GitHub Pages,
and one free Cloudflare Worker holds the AI key and the saved chats.

- Live page: https://snokfr.github.io/nc/
- No signup. Nobody pastes a key.
- Chats save under a private sync code, so a phone and a laptop share them.
- Free AI: Groq.

What the page does:

- Streams answers with code blocks, colours and a copy button.
- Keeps chats in a sidebar with search, rename and delete.
- Regenerates an answer with one click.
- Deletes every chat under your sync code with one button.
- Shares a chat as a read-only link. The link dies when you delete the chat.
- Has a light and a dark theme, and works on a phone.

## How it is built

| Part | What it does | Cost |
| --- | --- | --- |
| GitHub Pages | serves `index.html` and `assets/` | free, public repo |
| Cloudflare Worker (`proxy/worker.js`) | keeps the AI key, streams answers, stores chats | free, 100,000 requests/day |
| Cloudflare KV | one record per chat, one index per sync code | free, 1,000 writes/day |
| Groq | the model | free, 30 requests/min, 1,000/day |

The page is plain HTML, CSS and JavaScript. There is no build step, so a push to
`main` is the deploy.

## Setup (about 10 minutes)

The page already works before these steps, but it saves only in the browser and
shows a note that the AI is not connected.

### 1. Get a free Groq key

1. Open https://console.groq.com/keys and sign in.
2. Click **Create API Key**, name it `nc`, and copy the key (`gsk_…`).

### 2. Make the Worker

1. Open https://dash.cloudflare.com and make a free account.
2. Go to **Workers & Pages** → **Create application** → **Create Worker**.
3. Name it `nc` and deploy the starter.
4. Click **Edit code**, remove the starter code, and paste all of `proxy/worker.js`.
5. Click **Deploy**.

### 3. Add the two secrets

In the Worker: **Settings** → **Variables and Secrets** → **Add**.

| Name | Type | Value |
| --- | --- | --- |
| `GROQ_API_KEY` | Secret | your `gsk_…` key |
| `NC_PEPPER` | Secret | any long random text, for example 40 random letters |

Click **Deploy** after the two entries.

### 4. Make the chat store

1. In the Cloudflare dashboard open **Storage & Databases** → **KV** → **Create instance**.
2. Name it `nc-chats` and create it.
3. Go back to your Worker: **Settings** → **Bindings** → **Add** → **KV Namespace**.
4. Variable name: `CHATS`. Choose the `nc-chats` namespace.
5. Click **Deploy**.

### 5. Connect the page

1. Open the Worker address, for example `https://nc.your-name.workers.dev/api/health`.
   It should answer `{"ok":true,"ai":true,"storage":true,…}`.
2. Put that address in `assets/config.js`:

```js
window.NC_CONFIG = {
  workerUrl: "https://nc.your-name.workers.dev",
  modelLabel: "groq · gpt-oss-120b"
};
```

3. Commit and push. Pages republishes in about a minute.

### 6. Allow the page address (only if you rename the repo)

The Worker allows `https://snokfr.github.io` by default. For any other address,
add a Worker variable `ORIGINS` with a comma separated list.

## Local preview

```sh
python -m http.server 5500
# open http://127.0.0.1:5500/?demo=1  → sample answers, no Worker needed
```

`127.0.0.1` and `localhost` are always allowed by the Worker, so real answers
work locally too once `workerUrl` is set.

## Limits you should know

- Groq free is **1,000 requests a day** for the whole page, not per visitor. Each sent message is one request.
- KV free is **1,000 writes a day** and 100,000 reads a day. One turn is about four writes, so roughly 250 turns a day on the free plan.
- A Worker hides the key from visitors. It does not stop someone from using your
  free quota through your page. The Worker has a best-effort limit of 12 requests
  per minute per address and a 2048-token answer cap.
- Chats are stored as plain text on Cloudflare. Do not paste secrets into a chat.
- A share link is public to anyone who has it. A copy is saved when you make the link, so later messages do not show in it. Delete the chat and the link stops working.
- The sync code is the whole key to your chats. Anyone with it can read them.

## Files

```
index.html            page shell: sidebar, chat, composer, panels
assets/app.css        all styling, two themes, phone layout
assets/app.js         chat state, streaming, share, theme, rename and delete
assets/api.js         Worker calls, sync code, local fallback
assets/markdown.js    safe markdown and code highlighting
assets/config.js      the one line you edit: the Worker address
proxy/worker.js       the Cloudflare Worker
```

## Licenses and the admin page

The page asks for a license key before it opens. A key is 4 numbers. The first
person who uses a key picks a 4-number PIN, and the key asks for that PIN after
that. A key that is paused, deleted or unknown does not open the site.

- Admin page: https://snokfr.github.io/nc/a
- Admin PIN: `2001` by default. Change it with the Worker variable `ADMIN_PIN`.
- The admin can make a key, name it, rename it, pause it, reset its PIN and delete it.
- The server checks the license too: `/api/chat` and `/api/chats` answer 401 without a valid session.
- A session lasts 30 days in that browser.
- The key screen has a 50 second timer. If nothing is typed, the tab goes to `about:blank`.
- Shared links still open for people who have no key. That is the point of a share link.

Be honest about the strength: a 4-digit key has only 10,000 values, so it is a
light lock, not a vault. The Worker limits tries per address, but a patient
person can still guess. Keep private chats out of the page.

## Text only, for now

The page sends text only. The free model `openai/gpt-oss-120b` does not read images.
Groq has a free vision model, `qwen/qwen3.8-27b`, that takes up to three images per
request, and each image counts as about 2,048 tokens against the free 8,000 tokens
per minute. Adding images means a model switch, an upload button and a size limit.

## Change the model

Set a Worker variable `MODEL` to another Groq model name. `openai/gpt-oss-120b`
is the fastest free model that is good at code.
