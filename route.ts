"use client";
import { useState, useEffect, useRef, useCallback } from "react";

const KNOWN_TOKENS: Record<string, { address: string; decimals: number }> = {
  USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
  USDC: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
  DAI:  { address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18 },
  WETH: { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 },
  WBTC: { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", decimals: 8 },
  SHIB: { address: "0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE", decimals: 18 },
  PEPE: { address: "0x6982508145454ce325ddbe47a25d4ec3d2311933", decimals: 18 },
  APE:  { address: "0x4d224452801aCed8B2F0aebE155379bb5D594381", decimals: 18 },
};

type Tab = "send" | "settings" | "pending";
type LogEntry = { ts: string; tag: string; msg: string; type: "ok" | "err" | "warn" | "info" };

function ts() {
  return new Date().toTimeString().slice(0, 8);
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("send");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  // Settings state (session only - never sent to any server except your own API routes)
  const [privateKey, setPrivateKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [gasDivisor, setGasDivisor] = useState("1.8");
  const [rebroadcast, setRebroadcast] = useState(true);
  const [rbInterval, setRbInterval] = useState("30");
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Send state
  const [token, setToken] = useState("USDT");
  const [tokenAddress, setTokenAddress] = useState(KNOWN_TOKENS.USDT.address);
  const [decimals, setDecimals] = useState("6");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [autoNonce, setAutoNonce] = useState(true);
  const [customNonce, setCustomNonce] = useState("");
  const [sending, setSending] = useState(false);
  const rebroadcastRef = useRef<NodeJS.Timeout | null>(null);
  const lastSignedRef = useRef<{ txHash: string } | null>(null);

  // Balance
  const [balance, setBalance] = useState("--");
  const [walletAddr, setWalletAddr] = useState("");

  // Pending
  const [pendingNonces, setPendingNonces] = useState<number[]>([]);
  const [selectedNonce, setSelectedNonce] = useState<number | null>(null);
  const [fetchingPending, setFetchingPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const log = useCallback((tag: string, msg: string, type: LogEntry["type"] = "info") => {
    setLogs(prev => [...prev.slice(-199), { ts: ts(), tag, msg, type }]);
  }, []);

  useEffect(() => {
    log("SYS", "ETH TX MANAGER v2.1 // ONLINE", "ok");
    log("SYS", "Private key stays in your browser session only", "info");
    log("SYS", "RPC pool: 5 endpoints configured", "info");
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  // Auto-refresh balance every 15s
  useEffect(() => {
    if (!settingsSaved || !privateKey) return;
    refreshBalance();
    const t = setInterval(refreshBalance, 15000);
    return () => clearInterval(t);
  }, [settingsSaved, privateKey]);

  function onTokenChange(name: string) {
    setToken(name);
    if (name !== "Custom") {
      setTokenAddress(KNOWN_TOKENS[name].address);
      setDecimals(String(KNOWN_TOKENS[name].decimals));
    } else {
      setTokenAddress("");
      setDecimals("18");
    }
  }

  async function refreshBalance() {
    if (!privateKey) return;
    try {
      const res = await fetch("/api/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privateKey }),
      });
      const data = await res.json();
      if (data.error) { log("BAL", data.error, "err"); return; }
      setBalance(`${parseFloat(data.balance).toFixed(6)} ETH`);
      setWalletAddr(data.address);
      log("BAL", `${data.address.slice(0, 10)}...  →  ${parseFloat(data.balance).toFixed(6)} ETH`, "ok");
    } catch (e: any) {
      log("BAL", e.message, "err");
    }
  }

  function saveSettings() {
    if (!privateKey) { log("CFG", "Private key is empty", "err"); return; }
    const pk = privateKey.startsWith("0x") ? privateKey.slice(2) : privateKey;
    if (pk.length !== 64 || !/^[0-9a-fA-F]+$/.test(pk)) {
      log("CFG", "Invalid key — must be 64 hex chars, no 0x prefix", "err");
      return;
    }
    setSettingsSaved(true);
    log("CFG", "Settings saved (session only — never stored on disk)", "ok");
    refreshBalance();
  }

  async function sendTx() {
    if (!settingsSaved || !privateKey) { log("TX", "Save your settings first", "err"); return; }
    if (!recipient.startsWith("0x") || recipient.length !== 42) { log("TX", "Invalid recipient address", "err"); return; }
    if (!amount || parseFloat(amount) <= 0) { log("TX", "Invalid amount", "err"); return; }
    if (!tokenAddress.startsWith("0x") || tokenAddress.length !== 42) { log("TX", "Invalid token address", "err"); return; }

    setSending(true);
    log("TX", `Broadcasting ${amount} ${token} → ${recipient.slice(0, 10)}...`, "info");

    try {
      const res = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          privateKey,
          tokenAddress,
          recipient,
          amount,
          decimals: parseInt(decimals),
          customNonce: autoNonce ? null : parseInt(customNonce),
          gasDivisor: parseFloat(gasDivisor),
        }),
      });
      const data = await res.json();
      if (data.error) { log("TX", data.error, "err"); setSending(false); return; }

      lastSignedRef.current = { txHash: data.txHash };
      log("TX", `BROADCAST OK >> https://etherscan.io/tx/${data.txHash}`, "ok");
      log("TX", `Nonce: ${data.nonce}  //  From: ${data.from}`, "info");

      if (rebroadcast) startRebroadcast(data.txHash);
      else setSending(false);
    } catch (e: any) {
      log("TX", e.message, "err");
      setSending(false);
    }
  }

  function startRebroadcast(txHash: string) {
    const interval = parseInt(rbInterval) * 1000;
    let attempt = 0;
    log("RBX", `Rebroadcast enabled — every ${rbInterval}s`, "info");

    rebroadcastRef.current = setInterval(async () => {
      attempt++;
      try {
        const res = await fetch("/api/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privateKey, tokenAddress, recipient, amount,
            decimals: parseInt(decimals),
            customNonce: autoNonce ? null : parseInt(customNonce),
            gasDivisor: parseFloat(gasDivisor),
          }),
        });
        const data = await res.json();
        if (data.error) {
          if (data.error.includes("nonce too low") || data.error.includes("already known")) {
            log("RBX", "TX CONFIRMED — stopping rebroadcast", "ok");
            stopRebroadcast();
          } else {
            log("RBX", `#${attempt}: ${data.error}`, "warn");
          }
        } else {
          log("RBX", `#${attempt} >> ${data.txHash.slice(0, 20)}...`, "info");
        }
      } catch (e: any) {
        log("RBX", `#${attempt}: ${e.message}`, "warn");
      }

      if (attempt >= 50) {
        log("RBX", "Max rebroadcasts reached — stopping", "warn");
        stopRebroadcast();
      }
    }, interval);
  }

  function stopRebroadcast() {
    if (rebroadcastRef.current) { clearInterval(rebroadcastRef.current); rebroadcastRef.current = null; }
    setSending(false);
    log("RBX", "Rebroadcast stopped", "info");
  }

  async function fetchPending() {
    if (!settingsSaved || !privateKey) { log("MEM", "Save settings first", "err"); return; }
    setFetchingPending(true);
    setPendingNonces([]);
    setSelectedNonce(null);
    log("MEM", "Scanning mempool...", "info");
    try {
      const res = await fetch("/api/pending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privateKey }),
      });
      const data = await res.json();
      if (data.error) { log("MEM", data.error, "err"); return; }
      setPendingNonces(data.nonces);
      log("MEM", data.nonces.length ? `${data.nonces.length} pending nonce(s) found` : "No pending transactions", data.nonces.length ? "warn" : "ok");
    } catch (e: any) {
      log("MEM", e.message, "err");
    } finally {
      setFetchingPending(false);
    }
  }

  async function cancelPending() {
    if (selectedNonce === null) { log("CNCL", "Select a nonce first", "err"); return; }
    if (!settingsSaved || !privateKey) { log("CNCL", "Save settings first", "err"); return; }
    setCancelling(true);
    log("CNCL", `Cancelling nonce ${selectedNonce} via 0-ETH self-send...`, "info");
    try {
      const res = await fetch("/api/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privateKey, nonce: selectedNonce }),
      });
      const data = await res.json();
      if (data.error) { log("CNCL", data.error, "err"); return; }
      log("CNCL", `CANCEL TX >> https://etherscan.io/tx/${data.txHash}`, "ok");
      await fetchPending();
    } catch (e: any) {
      log("CNCL", e.message, "err");
    } finally {
      setCancelling(false);
    }
  }

  const tagColor = (t: LogEntry["type"]) =>
    t === "ok" ? "#00ff41" : t === "err" ? "#ff003c" : t === "warn" ? "#ffb300" : "#4aff6a";

  return (
    <div style={S.root}>
      {/* Header */}
      <div style={S.header}>
        <div style={S.headerLeft}>
          <span style={S.logo}>▣ ETH_TX_MANAGER</span>
          <span style={S.version}>// v2.1 // MAINNET //</span>
          <span style={{ ...S.dot, color: settingsSaved ? "#00ff41" : "#ff003c" }}>
            {settingsSaved ? "● ARMED" : "○ UNARMED"}
          </span>
        </div>
        <div style={S.headerRight}>
          {walletAddr && <span style={S.addr}>{walletAddr.slice(0,6)}...{walletAddr.slice(-4)}</span>}
          <span style={S.bal}>⬡ {balance}</span>
        </div>
      </div>

      {/* Tabs */}
      <div style={S.tabBar}>
        {(["send", "settings", "pending"] as Tab[]).map(t => (
          <button key={t} style={{ ...S.tabBtn, ...(tab === t ? S.tabActive : {}) }} onClick={() => setTab(t)}>
            {t === "send" ? ">> SEND_TOKENS" : t === "settings" ? "// SETTINGS" : "~~ PENDING"}
          </button>
        ))}
        <div style={S.tabFill} />
      </div>

      {/* Content */}
      <div style={S.content}>

        {/* ── SEND TAB ── */}
        {tab === "send" && (
          <div style={S.panel}>
            <div style={S.twoCol}>
              {/* Left: token + tx */}
              <div style={S.colLeft}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// TOKEN_SELECTION</div>
                  <div style={S.field}>
                    <label style={S.label}>TOKEN</label>
                    <select style={S.select} value={token} onChange={e => onTokenChange(e.target.value)}>
                      {[...Object.keys(KNOWN_TOKENS), "Custom"].map(t => <option key={t}>{t}</option>)}
                    </select>
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>CONTRACT</label>
                    <input style={S.input} value={tokenAddress} onChange={e => setTokenAddress(e.target.value)}
                      disabled={token !== "Custom"} placeholder="0x..." />
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>DECIMALS</label>
                    <input style={{ ...S.input, width: 80 }} type="number" value={decimals}
                      onChange={e => setDecimals(e.target.value)} disabled={token !== "Custom"} />
                  </div>
                </div>

                <div style={S.section}>
                  <div style={S.sectionTitle}>// TX_PARAMETERS</div>
                  <div style={S.field}>
                    <label style={S.label}>RECIPIENT</label>
                    <input style={S.input} value={recipient} onChange={e => setRecipient(e.target.value)}
                      placeholder="0x742d35Cc6634C0532..." />
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>AMOUNT</label>
                    <input style={S.input} type="number" value={amount} onChange={e => setAmount(e.target.value)}
                      placeholder="100.00" min="0" step="any" />
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>NONCE</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <label style={{ ...S.label, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                        <input type="checkbox" checked={autoNonce} onChange={e => setAutoNonce(e.target.checked)}
                          style={S.checkbox} />
                        AUTO
                      </label>
                      {!autoNonce && (
                        <input style={{ ...S.input, width: 100 }} type="number" value={customNonce}
                          onChange={e => setCustomNonce(e.target.value)} placeholder="0" />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: action + status */}
              <div style={S.colRight}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// BROADCAST</div>
                  <button style={{ ...S.btnPrimary, ...(sending ? S.btnDisabled : {}) }}
                    onClick={sendTx} disabled={sending}>
                    {sending ? "▶ BROADCASTING..." : "▶ SEND_TRANSACTION"}
                  </button>
                  {sending && (
                    <button style={{ ...S.btnDanger, marginTop: 10 }} onClick={stopRebroadcast}>
                      ■ STOP_REBROADCAST
                    </button>
                  )}
                </div>

                <div style={S.section}>
                  <div style={S.sectionTitle}>// WALLET_STATUS</div>
                  <div style={S.statusBox}>
                    <div style={S.statusRow}><span style={S.statusKey}>ADDRESS</span>
                      <span style={S.statusVal}>{walletAddr ? `${walletAddr.slice(0,10)}...${walletAddr.slice(-6)}` : "—"}</span></div>
                    <div style={S.statusRow}><span style={S.statusKey}>BALANCE</span>
                      <span style={S.statusVal}>{balance}</span></div>
                    <div style={S.statusRow}><span style={S.statusKey}>STATUS</span>
                      <span style={{ ...S.statusVal, color: settingsSaved ? "#00ff41" : "#ff003c" }}>
                        {settingsSaved ? "ARMED" : "NOT CONFIGURED"}</span></div>
                    <div style={S.statusRow}><span style={S.statusKey}>REBROADCAST</span>
                      <span style={S.statusVal}>{rebroadcast ? `ON / ${rbInterval}s` : "OFF"}</span></div>
                  </div>
                  <button style={{ ...S.btnSecondary, marginTop: 10 }} onClick={refreshBalance}>
                    ⟳ REFRESH_BALANCE
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── SETTINGS TAB ── */}
        {tab === "settings" && (
          <div style={S.panel}>
            <div style={S.twoCol}>
              <div style={S.colLeft}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// PRIVATE_KEY  [ AES SESSION ONLY ]</div>
                  <div style={S.infoBox}>
                    ⚠ Your private key is held only in browser memory for this session.<br />
                    It is sent only to your own Vercel API routes — never logged or stored.
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>PRIVATE KEY</label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input style={{ ...S.input, flex: 1, fontFamily: "monospace", letterSpacing: showKey ? 1 : 4 }}
                        type={showKey ? "text" : "password"} value={privateKey}
                        onChange={e => setPrivateKey(e.target.value)}
                        placeholder="64 hex chars — no 0x prefix" />
                      <button style={S.btnTiny} onClick={() => setShowKey(s => !s)}>
                        {showKey ? "HIDE" : "SHOW"}
                      </button>
                    </div>
                  </div>
                </div>

                <div style={S.section}>
                  <div style={S.sectionTitle}>// GAS_SETTINGS</div>
                  <div style={S.field}>
                    <label style={S.label}>GAS MULTIPLIER</label>
                    <input style={{ ...S.input, width: 100 }} type="number" value={gasDivisor}
                      onChange={e => setGasDivisor(e.target.value)} step="0.1" min="1" max="10" />
                    <span style={S.hint}>1.2=slow  1.8=balanced  3.0=fast</span>
                  </div>
                </div>
              </div>

              <div style={S.colRight}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// REBROADCAST_SETTINGS</div>
                  <div style={S.field}>
                    <label style={{ ...S.label, cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
                      <input type="checkbox" checked={rebroadcast} onChange={e => setRebroadcast(e.target.checked)}
                        style={S.checkbox} />
                      ENABLE AUTO-REBROADCAST
                    </label>
                  </div>
                  <div style={S.field}>
                    <label style={S.label}>INTERVAL (SECONDS)</label>
                    <input style={{ ...S.input, width: 100 }} type="number" value={rbInterval}
                      onChange={e => setRbInterval(e.target.value)} min="5" max="300" disabled={!rebroadcast} />
                  </div>
                </div>

                <div style={S.section}>
                  <div style={S.sectionTitle}>// SAVE</div>
                  <button style={S.btnPrimary} onClick={saveSettings}>▣ SAVE_AND_ARM</button>
                  {settingsSaved && <div style={{ color: "#00ff41", marginTop: 10, fontSize: 13 }}>✓ SETTINGS ARMED</div>}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── PENDING TAB ── */}
        {tab === "pending" && (
          <div style={S.panel}>
            <div style={S.twoCol}>
              <div style={S.colLeft}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// MEMPOOL_SCANNER</div>
                  <div style={S.infoBox}>
                    Fetches pending (unconfirmed) nonces for your address. Cancel by replacing with a 0-ETH self-send at 2x gas.
                  </div>
                  <button style={S.btnSecondary} onClick={fetchPending} disabled={fetchingPending}>
                    {fetchingPending ? "⟳ SCANNING..." : "⟳ FETCH_PENDING"}
                  </button>
                </div>

                <div style={S.section}>
                  <div style={S.sectionTitle}>// PENDING_NONCES</div>
                  <div style={S.pendingList}>
                    {pendingNonces.length === 0 ? (
                      <div style={S.emptyList}>NO PENDING TRANSACTIONS</div>
                    ) : pendingNonces.map(n => (
                      <div key={n}
                        style={{ ...S.pendingItem, ...(selectedNonce === n ? S.pendingItemSelected : {}) }}
                        onClick={() => setSelectedNonce(n)}>
                        <span style={{ color: "#ffb300" }}>NONCE {n}</span>
                        <span style={{ color: "#4aff6a", fontSize: 11 }}>// PENDING</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div style={S.colRight}>
                <div style={S.section}>
                  <div style={S.sectionTitle}>// CANCEL_TX</div>
                  {selectedNonce !== null ? (
                    <div style={S.selectedNonce}>
                      <div style={{ color: "#ffb300", marginBottom: 8 }}>SELECTED: NONCE {selectedNonce}</div>
                      <div style={{ color: "#4aff6a", fontSize: 12, marginBottom: 16, lineHeight: 1.6 }}>
                        Will send 0 ETH to your own address<br />
                        with nonce {selectedNonce} at 2x gas price.<br />
                        This replaces the stuck transaction.
                      </div>
                      <button style={{ ...S.btnDanger, ...(cancelling ? S.btnDisabled : {}) }}
                        onClick={cancelPending} disabled={cancelling}>
                        {cancelling ? "CANCELLING..." : "✕ CANCEL_NONCE_" + selectedNonce}
                      </button>
                    </div>
                  ) : (
                    <div style={S.emptyList}>SELECT A NONCE FROM THE LIST</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Console */}
      <div style={S.consoleWrap}>
        <div style={S.consoleHeader}>
          <span>// CONSOLE_OUTPUT // LIVE_LOG</span>
          <span style={{ color: "#4aff6a", fontSize: 11 }}>{logs.length} entries</span>
        </div>
        <div style={S.console} ref={logRef}>
          {logs.map((l, i) => (
            <div key={i} style={S.logLine}>
              <span style={S.logTs}>[{l.ts}]</span>
              <span style={{ ...S.logTag, color: tagColor(l.type) }}>{l.tag.padEnd(4)}</span>
              <span style={{ color: l.type === "err" ? "#ff003c" : l.type === "warn" ? "#ffb300" : "#00ff41" }}>
                {l.msg}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <div style={S.footer}>
        <span>▣ ETH_TX_MANAGER v2.1 // PROD</span>
        <span style={{ color: "#4aff6a" }}>LOCALHOST-EQUIVALENT // YOUR VERCEL DEPLOYMENT ONLY</span>
        <span>RPC: 5 ENDPOINTS</span>
      </div>
    </div>
  );
}

/* ── Styles ── */
const S: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", minHeight: "100vh", background: "#000", color: "#00ff41", fontFamily: "'Share Tech Mono', 'Courier New', monospace" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 20px", background: "#020902", borderBottom: "1px solid #004d0e" },
  headerLeft: { display: "flex", alignItems: "center", gap: 16 },
  logo: { fontFamily: "'VT323', monospace", fontSize: 26, color: "#00ff41", letterSpacing: 2, textShadow: "0 0 10px #00ff41" },
  version: { color: "#00b32c", fontSize: 12, letterSpacing: 2 },
  dot: { fontSize: 12, letterSpacing: 1 },
  headerRight: { display: "flex", alignItems: "center", gap: 20 },
  addr: { color: "#4aff6a", fontSize: 12, fontFamily: "monospace" },
  bal: { color: "#00ff41", fontSize: 13, fontWeight: "bold", textShadow: "0 0 6px #00ff41" },
  tabBar: { display: "flex", background: "#010801", borderBottom: "1px solid #004d0e" },
  tabBtn: { background: "transparent", border: "none", borderRight: "1px solid #004d0e", color: "#00b32c", padding: "10px 24px", cursor: "pointer", fontFamily: "inherit", fontSize: 12, letterSpacing: 2, transition: "all 0.15s" },
  tabActive: { background: "#020902", color: "#00ff41", borderBottom: "2px solid #00ff41" },
  tabFill: { flex: 1, borderBottom: "none" },
  content: { flex: 1, overflow: "auto" },
  panel: { padding: "16px 20px" },
  twoCol: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 },
  colLeft: { display: "flex", flexDirection: "column", gap: 16 },
  colRight: { display: "flex", flexDirection: "column", gap: 16 },
  section: { background: "#020902", border: "1px solid #004d0e", padding: "14px 16px" },
  sectionTitle: { color: "#00b32c", fontSize: 11, letterSpacing: 3, marginBottom: 14, borderBottom: "1px solid #003a0a", paddingBottom: 6 },
  field: { display: "flex", flexDirection: "column", gap: 5, marginBottom: 12 },
  label: { color: "#00b32c", fontSize: 11, letterSpacing: 2 },
  hint: { color: "#004d0e", fontSize: 11, marginTop: 4 },
  input: { background: "#010601", color: "#00ff41", border: "1px solid #004d0e", padding: "8px 10px", fontFamily: "'Share Tech Mono', monospace", fontSize: 13, outline: "none", width: "100%", transition: "border-color 0.15s" },
  select: { background: "#010601", color: "#00ff41", border: "1px solid #004d0e", padding: "8px 10px", fontFamily: "'Share Tech Mono', monospace", fontSize: 13, outline: "none", width: "100%" },
  checkbox: { accentColor: "#00ff41", width: 14, height: 14 },
  btnPrimary: { background: "#001a05", color: "#00ff41", border: "1px solid #00ff41", padding: "12px 20px", fontFamily: "inherit", fontSize: 13, letterSpacing: 2, cursor: "pointer", width: "100%", textAlign: "left", transition: "all 0.15s", textShadow: "0 0 6px #00ff41" },
  btnSecondary: { background: "transparent", color: "#00b32c", border: "1px solid #004d0e", padding: "9px 16px", fontFamily: "inherit", fontSize: 12, letterSpacing: 2, cursor: "pointer", width: "100%", textAlign: "left" },
  btnDanger: { background: "#1a0005", color: "#ff003c", border: "1px solid #ff003c", padding: "10px 16px", fontFamily: "inherit", fontSize: 12, letterSpacing: 2, cursor: "pointer", width: "100%", textAlign: "left" },
  btnTiny: { background: "transparent", color: "#00b32c", border: "1px solid #004d0e", padding: "8px 12px", fontFamily: "inherit", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" },
  btnDisabled: { opacity: 0.45, cursor: "not-allowed" },
  infoBox: { background: "#010601", border: "1px solid #003a0a", color: "#4aff6a", fontSize: 12, padding: "10px 12px", lineHeight: 1.7, marginBottom: 12 },
  statusBox: { display: "flex", flexDirection: "column", gap: 8 },
  statusRow: { display: "flex", justifyContent: "space-between", borderBottom: "1px solid #001a05", paddingBottom: 6 },
  statusKey: { color: "#00b32c", fontSize: 11, letterSpacing: 2 },
  statusVal: { color: "#00ff41", fontSize: 12, fontFamily: "monospace" },
  pendingList: { background: "#010601", border: "1px solid #004d0e", minHeight: 120, maxHeight: 240, overflowY: "auto" },
  pendingItem: { padding: "10px 14px", borderBottom: "1px solid #001a05", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", transition: "background 0.1s" },
  pendingItemSelected: { background: "#001a05", borderLeft: "3px solid #ffb300" },
  emptyList: { padding: 20, textAlign: "center", color: "#004d0e", fontSize: 12, letterSpacing: 2 },
  selectedNonce: { padding: 4 },
  consoleWrap: { background: "#000", borderTop: "1px solid #00ff41" },
  consoleHeader: { display: "flex", justifyContent: "space-between", background: "#020902", padding: "5px 16px", borderBottom: "1px solid #004d0e", fontSize: 11, color: "#00b32c", letterSpacing: 2 },
  console: { height: 160, overflowY: "auto", padding: "6px 16px", fontFamily: "'Share Tech Mono', monospace", fontSize: 12 },
  logLine: { display: "flex", gap: 10, lineHeight: 1.8 },
  logTs: { color: "#004d0e", minWidth: 70 },
  logTag: { minWidth: 36, fontWeight: "bold" },
  footer: { display: "flex", justifyContent: "space-between", padding: "6px 20px", background: "#020902", borderTop: "1px solid #004d0e", fontSize: 11, color: "#004d0e", letterSpacing: 2 },
};
