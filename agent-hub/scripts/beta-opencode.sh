#!/usr/bin/env bash
# Dedicated G2 beta service. Run on the private bridge host with root access.
# This never mounts a repository, an existing agent profile, or a Docker socket.
set -euo pipefail
umask 077
name=ci-g2-private-opencode
network=ci-g2-private
image=ghcr.io/anomalyco/opencode@sha256:74533198ef795e10c1c9ba5379cf3df6c4ca7368574560c5cddfb0d926803f7e
access=/run/ci-g2-opencode-access
model=/run/ci-g2-opencode-model
[[ $(id -u) == 0 ]] || { echo 'Root is required for private token files.' >&2; exit 1; }

private_files() {
  for file in "$access" "$model"; do
    [[ ! -L $file && $(stat -c '%u:%a:%s' "$file") == 0:600:65 ]]
    grep -Eq '^[0-9a-f]{64}$' "$file"
  done
  ! cmp -s "$access" "$model"
}

owned() {
  [[ $(docker inspect --format '{{index .Config.Labels "ci.g2.beta"}}' "$name") == isolated-opencode ]]
}

case "${1:-}" in
  credentials)
    [[ ! -e $access && ! -e $model ]]
    set -C
    openssl rand -hex 32 > "$access"
    openssl rand -hex 32 > "$model"
    private_files
    ;;
  start)
    private_files
    [[ $(docker network inspect --format '{{.Internal}}' "$network") == true ]]
    [[ -z $(docker ps -aq --filter "name=^/${name}$") ]]
    docker run -d --name "$name" --hostname "$name" --label ci.g2.beta=isolated-opencode \
      --network "$network" --dns 127.0.0.1 --restart=no --log-driver=none \
      --user 65534:65534 --read-only --workdir /empty --cap-drop=ALL \
      --security-opt=no-new-privileges --pids-limit 256 --cpus 2 --memory 1g --memory-swap 1g \
      --tmpfs /tmp:rw,nodev,nosuid,noexec,size=256m,mode=0700,uid=65534,gid=65534 \
      --env HOME=/tmp/home --env OPENCODE_DISABLE_AUTOUPDATE=true \
      --env OPENCODE_DISABLE_MODELS_FETCH=true --env OPENCODE_DISABLE_CLAUDE_CODE=true \
      --env OPENCODE_DISABLE_DEFAULT_PLUGINS=true --entrypoint /bin/sh "$image" -ec '
        umask 077
        mkdir -p "$HOME/.config/opencode"
        mkfifo /tmp/input
        {
          IFS= read -r OPENCODE_SERVER_PASSWORD
          IFS= read -r G2_AGENT_KEY
          cat > "$HOME/.config/opencode/opencode.json"
        } < /tmp/input
        rm /tmp/input
        export OPENCODE_SERVER_PASSWORD G2_AGENT_KEY
        exec opencode serve --hostname 0.0.0.0 --port 4096
      '
    # Only the running process receives secrets. Neither Docker inspect nor
    # the config file, workspace or command line contains either value.
    {
      cat "$access" "$model"
      cat <<'CONFIG'
{
  "model": "owner/qwen4:35b-a3b",
  "permissions": [{"action":"*","resource":"*","effect":"deny"}],
  "providers": {
    "owner": {
      "name": "Hub",
      "env": ["G2_AGENT_KEY"],
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {"baseURL":"http://ci-g2-private-relay:8740/api/inference/pool/v1"},
      "models": {"qwen4:35b-a3b":{"name":"qwen4:35b-a3b"}}
    }
  },
  "agents": {
    "build":{"disabled":true},"plan":{"disabled":true},"general":{"disabled":true},
    "explore":{"disabled":true},"compaction":{"disabled":true},"title":{"disabled":true},
    "summary":{"disabled":true},
    "g2":{
      "description":"G2",
      "mode":"primary",
      "model":"owner/qwen4:35b-a3b",
      "system":"Give a concise answer for glasses. Use only the conversation. You have no workspace, tools or web access.",
      "steps":1,
      "permissions":[{"action":"*","resource":"*","effect":"deny"}]
    }
  }
}
CONFIG
    } | timeout 15 docker exec -i "$name" /bin/sh -ec 'while ! test -p /tmp/input; do sleep 0.1; done; cat > /tmp/input'
    ;;
  smoke)
    private_files
    owned
    [[ $(docker network inspect --format '{{.Internal}}' "$network") == true ]]
    [[ $(docker inspect --format '{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}} {{len .Mounts}} {{len .NetworkSettings.Networks}} {{len .HostConfig.PortBindings}} {{.Config.User}} {{.Config.Image}}' "$name") == "$network true 0 1 0 65534:65534 $image" ]]
    docker exec "$name" /bin/sh -ec 'test -z "$(ls -A /empty)" && ! grep -Eq "^[^[:space:]]+[[:space:]]+00000000[[:space:]]" /proc/net/route'
    docker exec -i ci-g2-private-beta node --input-type=module -e '
      import {readFileSync} from "node:fs";
      import {setTimeout as delay} from "node:timers/promises";
      import {randomUUID} from "node:crypto";
      import {OpenCodeAdapter} from "./dist/adapters/opencode.js";
      import {discoverOpenCodeAgents} from "./dist/targets.js";
      const password=readFileSync(0,"utf8").trim();
      const serverUrl="http://ci-g2-private-opencode:4096";
      const model="opencode/g2";
      for (let n=0;n<45;n++) {
        const visible=await discoverOpenCodeAgents({opencodeServerUrl:serverUrl,opencodePassword:password});
        if (visible.length===1 && visible[0].model===model) break;
        if (n===44) throw Error("Private agent is unavailable");
        await delay(1000);
      }
      const response=await fetch(serverUrl+"/api/agent", {
        headers:{Authorization:"Basic "+Buffer.from("opencode:"+password).toString("base64")},
        redirect:"error", signal:AbortSignal.timeout(5000)
      });
      const {data}=await response.json();
      const agent=data[0];
      const rules=agent?.permissions??[];
      const deny=rules.findLastIndex(x=>x.action==="*" && x.resource==="*" && x.effect==="deny");
      if(data.length!==1 || agent.id!=="g2" || agent.mode!=="primary" || agent.steps!==1 ||
         agent.model?.id!=="qwen4:35b-a3b" || agent.model?.providerID!=="owner" ||
         deny<0 || rules.slice(deny).some(x=>x.effect!=="deny")) {
        throw Error("Unexpected OpenCode capabilities");
      }
      console.log("Verified one restricted G2 primary, pinned model and deny-all permissions");
      const adapter=new OpenCodeAdapter({serverUrl,password});
      const sessionId=randomUUID();
      let reply="";
      for await(const event of adapter.run({ model,messages:[{
        role:"user",content:"What is six plus seven? Reply only with the digits."
      }] },{sessionId,signal:AbortSignal.timeout(90000)})){
        if(event.type==="text")reply+=event.delta;
      }
      await adapter.dispose(sessionId);
      if(!/\b13\b/.test(reply))throw Error("G2 OpenCode smoke failed");
      console.log("OpenCode via G2 adapter returned the expected arithmetic answer");
    ' < "$access"
    ;;
  stop)
    owned
    docker stop -t 8 "$name"
    docker rm "$name"
    ;;
  retire)
    [[ -z $(docker ps -aq --filter "name=^/${name}$") ]]
    private_files
    rm "$access" "$model"
    ;;
  *) echo 'Usage: beta-opencode.sh credentials|start|smoke|stop|retire' >&2; exit 2 ;;
esac
