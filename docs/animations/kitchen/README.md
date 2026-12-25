# Meera's Dosa House

Kubernetes fundamentals told as one story, with cartoon characters standing in for the real parts.

Status: draft, waiting for review.

Open `index.html` in a browser. No build step and no server. Once on `main`, the website serves it at <https://network.learnk8s.in/animations/kitchen/>.

| Episode | Covers |
|---|---|
| 1. The night one kitchen was not enough | cluster, control plane, worker nodes and every component |
| 2. One order, many hands | `kubectl apply` to a Ready Pod |
| 3. The station | images, containers, Pods, sidecars, restarts, labels |
| 4. The standing order | Deployments, ReplicaSets, self-healing, rolling updates, rollback |

Episodes 5 to 13 are listed in `story.js` under `COMING` and are not written yet.

To add an episode, add an entry to `EPISODES` in `story.js`. The fields are described at the top of that file.

"Read aloud" uses the voice built into the browser, so it sounds different on each machine.

The commands shown were not run on a cluster for this story. No terminal output is shown. `dosa.yaml`, `<pod-name>` and `<new-image>` are placeholders.
