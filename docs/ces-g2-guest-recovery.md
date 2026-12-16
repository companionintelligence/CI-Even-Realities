# CES G2 staging guest recovery

Use this guide for the isolated G2 demo guest only. Keep the guest inventory, hostnames, network addresses, identities, login links and credentials outside the repo. Run checks from the approved guest shell. Do not expose a host port, relax Hub login or grant anonymous access to an API path to get around a failure.

## What should survive

The 0.5.6 owner beta uses the existing Marketplace app with a staging-only
User Config override. The Bridge service image is
`local/ci-glasses-bridge:ces-f0e9963a10e1090a` on linux/amd64 and
`pull_policy` is `never`. The local image ID is
`sha256:765572ce0b4ef47e9b0c2e6062e62ec0c35e1b7114248b05150040c5e6e6ccba`.
Preserve this image on the guest. An image prune or migration can make a
restart fail. Restarting the Bridge clears its in-memory conversations.

For an authorized rollback, compare the current per-app settings with
the saved deployment record first. The intermediate image
`ces-1737fac64a6af4ca` prunes idle entries on access only. To restore the
official image, if only those two fields changed, restore
the previous User Config (enabled, empty Compose and environment overrides)
and restart only the Glasses Bridge. Preserve any subsequent edits. Check
the Marketplace image digest, owner access, private speech binding and a
signed-in Companion request. The previous Bridge lacks target discovery
and resumable history. Leave the catalog, tunnel and other apps unchanged.

On 16 December 2026 the guest had Docker enabled at boot. The Hub, edge proxy, tunnel, official Glasses Bridge, speech service and local model server were running with `unless-stopped`. The Ollama models use a named volume and the Speaches cache uses a persistent bind mount. The tunnel alias was present in both the running container and the saved Compose configuration. The speech service had a separate attachment to the Bridge network.

These checks cover services once the guest starts. They do not establish hypervisor autostart. No reboot, upgrade, reinstall or restore was performed to prove recovery. A deliberately stopped container stays stopped. Allow time for the speech model to load after the containers start.

| Change | What can break | First check |
| --- | --- | --- |
| Guest reboot | Docker startup, stopped service or unavailable model data | Service status and model checks below |
| Hub update | Regenerated tunnel alias points at the host gateway while the API listens only on loopback | Compare both alias checks against the fixed private edge address |
| Bridge or Speaches reinstall | A replacement network drops the speech attachment, or a replacement app loses its speech settings | Check network membership and the authenticated model list |
| Package reinstall or upgrade | Saved settings override defaults, or the WebView origin changes | Compare the installed settings, observed origin and Portal response headers |

## Read-only guest checks

Use Bash with tracing off. Set the following **non-secret** shell variables from the approved deployment inventory in the same shell. Do not paste the values into a report.

- `GUEST` is the expected guest hostname. `HUB`, `PROXY`, `TUNNEL`, `BRIDGE`, `SPEECH` and `MODEL` are the Docker container names.
- `EDGE_NET` is the private network shared by the Hub and tunnel. `BRIDGE_NET` is the official app's dedicated network. `SPEECH_ORIGIN` is the trusted internal speech origin with no trailing slash or credentials.
- `HUB_ORIGIN`, `BRIDGE_ORIGIN` and `PORTAL_ORIGIN` are the verified HTTPS origins without paths or trailing slashes. `WEBVIEW_ORIGIN` must come from the installed Even app, including its actual port.

Each block runs in its own subshell. A failed check exits that block. Investigate the failing condition before continuing. Raw Docker and Compose output can contain secrets. Keep the filters in place.

```bash
(
  set -euo pipefail
  test "$(hostname)" = "${GUEST:?}"
  systemctl is-enabled --quiet docker
  for service in "$HUB" "$PROXY" "$TUNNEL" "$BRIDGE" "$SPEECH" "$MODEL"; do
    docker inspect --type container "$service" | jq -e '
      .[0] | .State.Running and (.HostConfig.RestartPolicy.Name == "unless-stopped")
      and ((.State.Health.Status // "healthy") == "healthy")' >/dev/null
  done
  echo 'Services running with restart policies'
  docker inspect "$MODEL" | jq -e '.[0].Mounts | any(.Type == "volume")' >/dev/null
  docker inspect "$SPEECH" | jq -e '.[0].Mounts | any(.Type == "bind")' >/dev/null
  docker exec "$MODEL" ollama list | awk '$1 ~ /^ci-companion(:latest)?$/ {ok=1} END {exit !ok}'
  echo 'Persistent mounts and chat model present'
  docker inspect "$BRIDGE" "$SPEECH" | jq -e --arg net "$BRIDGE_NET" '
    length == 2 and all(.[]; .NetworkSettings.Networks | has($net))' >/dev/null
  echo 'Bridge and speech share the private app network'
)
```

Check the tunnel without showing its configuration. The Compose command below uses the Hub's standard internal Compose mount. An upgraded Hub may change the layout. Check its current deployment instructions if the command no longer matches.

```bash
(
  set -euo pipefail
  test "$(hostname)" = "${GUEST:?}"
  edge=$(docker inspect "$HUB" | jq -er --arg n "$EDGE_NET" '
    .[0].NetworkSettings.Networks[$n].IPAddress | select(length > 0)')
  docker inspect "$TUNNEL" | jq -e --arg ip "$edge" --arg n "$EDGE_NET" '
    .[0] | (.NetworkSettings.Networks | has($n))
    and (.HostConfig.ExtraHosts | index("host.docker.internal:" + $ip) != null)' >/dev/null
  echo 'Live tunnel alias matches the private Hub address'
  docker exec "$HUB" docker compose --project-name ci-hub --env-file /data/.env \
    -f /data/docker-compose.yml --profile cloudflare config --format json 2>/dev/null |
    jq -e --arg ip "$edge" '
      (.services["ci-hub"].networks | any(.ipv4_address == $ip))
      and (.services.cloudflared.extra_hosts | index("host.docker.internal=" + $ip) != null)' >/dev/null
  echo 'Saved Compose alias and fixed Hub address agree'
)
```

Check the Bridge's existing speech binding. This reads only the model list and refuses redirects. The speech credential stays inside the running Bridge.

```bash
(
  set -euo pipefail
  test "$(hostname)" = "${GUEST:?}"
  docker exec -i "$BRIDGE" node - "$SPEECH_ORIGIN" <<'JS'
(async () => {
  const { STT_URL: url, STT_API_KEY: key } = process.env
  if (!url || url !== process.argv[2] || !key) throw Error()
  const reply = await fetch(url + '/v1/models', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + key }
  })
  if (!reply.ok) throw Error()
  const body = await reply.json()
  if (!body.data?.some(model => model.id === 'Systran/faster-whisper-tiny')) throw Error()
  console.log('Private speech model available')
})().catch(() => {
  console.error('Check private speech binding, network and model')
  process.exitCode = 1
})
JS
)
```

## HTTPS and phone checks

These requests carry no cookies or bearer. Expect Hub health `200`, anonymous Bridge `401` or `403`, and chat preflight `204`. Both preflights must allow the exact WebView origin. Check the response headers even when the status is successful. A Portal response that permits only its own origin will fail in the phone WebView.

```bash
(
  set -euo pipefail
  test "$(hostname)" = "${GUEST:?}"
  probe=(curl -q --silent --show-error --max-time 10 --proto '=https' -o /dev/null)
  "${probe[@]}" -w 'Hub health %{http_code}\n' "$HUB_ORIGIN/api/health/live"
  "${probe[@]}" -w 'Anonymous Bridge %{http_code}\n' "$BRIDGE_ORIGIN/v1/capabilities"
  for url in "$BRIDGE_ORIGIN/v1/chat/completions" "$PORTAL_ORIGIN/api/auth/oauth2/token"; do
    "${probe[@]}" -D - -X OPTIONS -H "Origin: $WEBVIEW_ORIGIN" \
      -H 'Access-Control-Request-Method: POST' \
      -H 'Access-Control-Request-Headers: authorization,content-type' "$url" |
      awk -v o="$WEBVIEW_ORIGIN" '
        /^HTTP\// {print "Preflight status", $2}
        tolower($1) == "access-control-allow-origin:" {sub(/\r$/, "", $2); matchOrigin=($2==o)}
        END {print "WebView origin", matchOrigin ? "allowed" : "mismatch"}'
  done
)
```

## Recovery decisions

1. **A service is down.** Verify its persistent data is mounted and confirm why it stopped before starting the affected service. Preserve the model volume and speech cache. A missing app or missing data needs the approved restoration procedure. Do not re-pair the Hub as a first step.
2. **Hub returns 502 after an update.** If the private Hub is healthy and the alias has reverted, back up the current guest Compose file privately. Change only the tunnel service's `host.docker.internal` mapping to the verified fixed Hub address on the shared edge network. Validate the saved configuration before recreating only the tunnel sidecar in a maintenance window. Expect a brief HTTPS interruption. If it fails, restore only that mapping from the fresh backup and recreate the sidecar again. Avoid overwriting a new Hub release with the old Compose file.
3. **Chat works but speech fails.** Confirm the official Bridge network and the authenticated private Speaches container. If that attachment alone is missing, the targeted repair on the guest is `docker network connect "$BRIDGE_NET" "$SPEECH"`. No restart is required. If necessary, restore the existing private speech URL and credential through protected app settings. Repeat the model check. Remove an unintended new attachment with `docker network disconnect "$BRIDGE_NET" "$SPEECH"` only if this recovery added it.
4. **Sign-in or chat fails.** Confirm that the installed beta still selects staging Portal sign-in, the exact Bridge HTTPS origin without a trailing slash, Chat Completions, `local-llm` and model `ci-companion`. On 0.5.4 the Ollama preset may select an unavailable model. Build 0.5.5 fixes that preset for this guest. The demo speech model is `Systran/faster-whisper-tiny`. Check the actual WebView origin against Portal's allowed callback and CORS rules. Check the package network whitelist and content security policy against the Portal and Bridge destinations. A denied request without CORS headers can appear as a network error. Reauthenticate with the paired owner after correcting the origin. Never use a device credential or a static key as the phone login.

After a repair, confirm registration is publicly ready, the official image matches the approved Marketplace pin, and both edge routes enforce owner-only authentication. Verify that the staging Portal owner, Hub's sole active owner link and Bridge subject still match without printing them. Follow the [package network checks](g2-network-origin.md#safe-internal-ces-path) for the actual build. Finish with signed-in chat, a short spoken question, a readable answer on the lenses and a second turn after lock and unlock. Track those device results separately from the guest checks.
