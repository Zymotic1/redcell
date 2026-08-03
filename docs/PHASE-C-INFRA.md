# Phase C — Deep Capability & Infrastructure

> The clean split: **software** (adapters, governance, generators, UI — all built, typechecked,
> tested here) vs **running infrastructure** (a Linux host + daemons you provision). The software
> boundary is complete, so bringing each daemon online is a config‑and‑run step, not a rewrite.

## C1 — Live post‑exploitation sessions (Metasploit / Sliver)

**What's built (software):** the session brokers (`apps/control-plane/src/sessions/brokers.ts`)
speak to out‑of‑process C2 daemons over their APIs; the governance (`@redcell/sessions`) allowlists
+ scope‑checks + audits every operator command; the operator console UI is done. GPL Sliver is
isolated behind gRPC and never linked into the core.

**What you provide (deploy):** two containers, reachable from the control plane:
```bash
# Metasploit RPC — Kali already ships msf; or a dedicated container:
docker run -d --name redcell-msf --network <engine-net> \
  metasploitframework/metasploit-framework \
  ./msfrpcd -P <rpc-password> -S -a 0.0.0.0 -p 55553
# Sliver server (gRPC):
docker run -d --name redcell-sliver --network <engine-net> \
  ghcr.io/bishopfox/sliver -daemon
```
Then set in `.env`: `MSF_RPC_URL`, `MSF_RPC_PASSWORD`, `SLIVER_GRPC_URL` (+ mTLS cert). With those
unset, the brokers return a clean **"backend not provisioned"** state — never a fabricated shell.
The local bounded broker (read‑only nmap NSE) works today with no daemon.

**Returned shells** require an OS‑level exploit against a genuinely vulnerable service (e.g. the lab
SMB on `10.88.12.226:32768‑32770`) — the web app yields web compromise, not an OS shell.

## C2 — Credentials vault (authenticated scans) — ✅ BUILT

`credentials` table (migration 0009) + AES‑256‑GCM at rest (`secrets/vault.ts`) + gateway
endpoints + the Scope‑tab "Credentials for authenticated scans" UI. The plaintext secret **never**
touches the DB or the browser (masked on read), and is decrypted only server‑side when injected into
a governed run. The vault key comes from `CREDS_ENCRYPTION_KEY` (falls back to the service‑role key
in dev) — swap this module for **KMS / OpenBao / HashiCorp Vault** with no schema change.

## C3 — Egress cage — ✅ GENERATOR BUILT, runtime you provide

**What's built (software):** `@redcell/policy` `buildEgressAllowlist(scope)` + `renderNftables()`
turn an engagement's scope into a **default‑drop nftables ruleset** that permits only in‑scope
CIDRs (out‑of‑scope hosts are dropped at L3; the DB host is never in the allowlist — tested).

**What gVisor is for (your earlier question):** running offensive tools safely.
1. **Host isolation** — gVisor (`runsc`) is a user‑space kernel that intercepts the container's
   syscalls instead of passing them to the host kernel; a buggy/malicious tool can't break out.
2. Paired with the nftables allowlist, scope becomes a **physical** network boundary, not just a
   software check.

**Recommendation for your Ubuntu production:**
- **Always:** apply the generated nftables allowlist to the engine sandbox netns
  (`--cap-drop ALL`, no host net, seccomp, read‑only rootfs). This alone makes out‑of‑scope egress
  impossible and needs no special runtime.
- **Recommended:** gVisor runtime for host‑isolation defense‑in‑depth —
  ```bash
  # Ubuntu:
  ( set -e; ARCH=$(uname -m); URL=https://storage.googleapis.com/gvisor/releases/release/latest/${ARCH}
    wget -q ${URL}/runsc ${URL}/containerd-shim-runsc-v1; chmod +x runsc containerd-shim-runsc-v1
    sudo mv runsc containerd-shim-runsc-v1 /usr/local/bin/ )
  sudo runsc install            # registers the runtime with Docker
  sudo systemctl restart docker
  # then run engine containers with:  --runtime=runsc
  ```
- **Alternatives:** Kata Containers / Firecracker microVMs (VM‑grade isolation, needs KVM) for
  hostile multi‑tenant; Firejail/bubblewrap (lighter, weaker).

**What to give me to finish C3 end‑to‑end:** a Linux (Ubuntu) host running the engine with either
gVisor installed (per above) or just the netns+nftables setup — then the control plane applies the
generated ruleset per run and the cage is live.

## C5 — Connectors (reach customer networks) — software wired

`@redcell/connectivity` (outbound‑only WireGuard reverse‑tunnel descriptor + cloud‑grant validation)
is wired to the `connections` table + a Settings → Connections panel + an enrollment endpoint. The
appliance descriptor / enrollment token is generated here; standing up the actual WireGuard tunnel
in the customer network is the ops step (the descriptor tells the operator exactly what to run).

## Summary of what you provide
| Item | You provide | Status of our software |
|---|---|---|
| C1 live shells | `redcell-msf` + `redcell-sliver` containers + env URLs | brokers + governance + UI ✅ |
| C2 vault | (optional) KMS/Vault; env key works today | fully built ✅ |
| C3 cage | Ubuntu host + gVisor (or netns+nftables) | allowlist/nftables generator ✅ |
| C5 connectors | run the connector appliance in the customer net | descriptor + governance + UI ✅ |
