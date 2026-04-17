# ETH TX MANAGER v2.1 — Vercel Edition

## What This Is
A Next.js web app that replicates every feature of the desktop Python GUI — send ERC-20 tokens, manage pending transactions, cancel stuck nonces — all in a browser, deployable to Vercel in under 5 minutes.

**Your private key never leaves your machine in storage** — it lives in browser memory only, sent only to YOUR OWN Vercel API routes (which you control), and never logged anywhere.

---

## Setup on Vercel (Step-by-Step)

### 1. Get the code onto GitHub
- Go to https://github.com/new and create a **new private repository** (name it anything, e.g. `eth-tx-manager`)
- Upload all these project files into it (drag & drop into the GitHub UI, or use `git push`)

### 2. Deploy to Vercel
1. Go to https://vercel.com and sign in (free account works)
2. Click **"Add New Project"**
3. Click **"Import Git Repository"** and select your GitHub repo
4. Vercel will auto-detect it as a Next.js project — **no configuration needed**
5. Click **"Deploy"**
6. Wait ~60 seconds for the build to finish
7. Vercel gives you a URL like `https://your-project.vercel.app`

### 3. Use It
1. Open your Vercel URL in any browser
2. Go to the **// SETTINGS** tab
3. Paste your private key (64 hex chars, no `0x` prefix)
4. Set your gas multiplier (1.8 is balanced)
5. Click **▣ SAVE_AND_ARM**
6. Switch to **>> SEND_TOKENS** tab and fire away

---

## Local Development (optional)
```bash
npm install
npm run dev
# Open http://localhost:3000
```

---

## Security Notes
- Use a **private** GitHub repo — never public
- Your private key is held in browser memory only (not localStorage, not cookies, not any database)
- API routes run on YOUR Vercel instance — no third parties
- The only outbound connections from the server are RPC calls to public Ethereum nodes
- Consider adding Vercel password protection (available on Vercel's Hobby plan via `vercel.json`)

## Adding Vercel Password Protection (optional)
Add this to `vercel.json` in the project root:
```json
{
  "passwordProtection": {
    "deploymentType": "all"
  }
}
```
Then set a password in your Vercel project's Security settings.
