<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/workflow-builder/public/brand/tiphys-mark-dark.svg" />
  <img src="apps/workflow-builder/public/brand/tiphys-mark-light.svg" alt="Tiphys: connected workflow steps branch, converge, and run" width="80" height="80" />
</picture>

# Tiphys

Tiphys is an open source visual editor for Argo Workflows. Build a pipeline on the canvas or paste an existing YAML manifest. Rehearse a failure in your browser to see which steps can finish and which ones have to wait. When you submit a workflow, your Argo installation runs it.

Tiphys is a proof of concept. [Share feedback or a workflow example](https://github.com/thajj/tiphys/issues).

[Get started](#quickstart) · [Deploy on Kubernetes](docs/production.md) · [Compatibility](docs/production.md#recorded-live-compatibility-check) · [Contribute](CONTRIBUTING.md) · [CI](https://github.com/thajj/tiphys/actions/workflows/ci.yaml) · [Report a bug](https://github.com/thajj/tiphys/issues)

## Watch the walkthrough

[![Watch the Tiphys walkthrough](docs/media/tiphys-showcase-poster.png)](https://github.com/thajj/tiphys/raw/refs/heads/main/docs/media/tiphys-showcase.mp4)

[Watch the MP4](https://github.com/thajj/tiphys/raw/refs/heads/main/docs/media/tiphys-showcase.mp4) · [Download WebM](docs/media/tiphys-showcase.webm) · [Static screenshots](#workspace-tour)

The walkthrough shows how to build and connect three steps, import Argo's diamond example and rehearse a failure. Watch what happens to C and D when B fails. The recording uses sample services and submits no workloads. The AI screenshot uses a sample Gemini response.

## Workspace tour

### Rehearse a workflow in your browser

On the empty canvas, play the starter preview or drag the time slider. Click `validate` to simulate a failure. This blocks `publish` while `transform` finishes. The preview leaves the draft empty until you click **Try starter pipeline**.

Click **View timeline** to inspect the failure in **Rehearse**. You can also rehearse a workflow you built or imported. Tiphys keeps pending YAML edits when you switch between **Editor**, **Rehearse** and **Executions**. Apply those edits to include them in a rehearsal.

![Tiphys shows a simulated failure in validate, a completed transform step and a blocked publish step on the graph and timeline](docs/images/workflow-rehearsal.png)

Try these experiments on the starter pipeline.

1. Click **Reset**. Play the timeline or drag the time control. At 8 seconds, `validate` and `transform` start together. The pipeline finishes at 24 seconds.
2. Select `validate` and click **Try 4s**. The finish time stays at 24 seconds because `publish` still waits for `transform`. Shorten `transform` to 4 seconds too. The pipeline now finishes at 20 seconds.
3. Reset the scenario and choose **Try one at a time**. The estimate rises to 32 seconds. **Critical path** marks one sequence of steps that determines the finish time, including waits for a free slot.
4. Reset and choose **Try one at a time**. Select `validate` and click **Fail step**. With **Fail fast** on, `transform` never starts. Turn it off and `transform` finishes. In both cases, `publish` stays blocked because it needs `validate`.

Tiphys uses sample durations by step type and reads fixed suspension times. You can change the estimates and the limit on parallel steps. The timeline compares your scenario with the original schedule. If the workflow has a deadline, Tiphys shows how much time remains or how far the estimate exceeds it.

The rehearsal uses the dependencies on the canvas. Each step requires all its parents to succeed. Tiphys follows the [Argo DAG default](https://argo-workflows.readthedocs.io/en/latest/walk-through/dag/#fail-fast) and stops starting tasks after a failure. Running tasks finish. If the entrypoint sets `dag.failFast: false`, independent branches can start new tasks. Tiphys skips conditions, retries, loop expansion and cluster scheduling. For graphs with more than 500 steps, use the timeline to inspect steps. Leaving the rehearsal clears the scenario. Rehearsing never changes your manifest or submits a workflow.

### Build a workflow without writing YAML

1. Open **Library** in the upper left. Drag a **Container**, an **HTTP Request**, and a **Suspend** step onto the empty canvas. You can also click each step to add it.
2. Select a step to open the inspector. Name the container `prepare` and set its image to `busybox:1.37`. Keep the default `echo hello` command. Name the request `check-api` and set its address to `https://example.com`. Name the last step `approve` and leave the duration empty so it waits for approval.
3. Connect the output of `prepare` to the input of `check-api`. Connect `check-api` to `approve` the same way. Use **Arrange** in the lower left. Open **YAML** to inspect the generated manifest.

The upper right controls toggle the output panel and the inspector. Use the expand button beside a code field to edit it in the full window. Click **Save and close** or press **Command+S** or **Control+S** to apply the edit. **Cancel** or **Escape** discards the fullscreen edit for a step. In the workflow and template YAML editors, **Escape** returns to the inspector with your draft intact.

![The sample pipeline with the publish step selected and its container settings open](docs/images/workflow-builder.png)

*The sample pipeline in this screenshot comes from [hello-workflow.yaml](examples/hello-workflow.yaml).*

### Start from an official Argo YAML example

1. Open Argo's official [`dag-diamond.yaml`](https://github.com/argoproj/argo-workflows/blob/main/examples/dag-diamond.yaml) and click **Copy raw file**.
2. Click an empty area of the Tiphys canvas and paste with **Cmd+V** or **Ctrl+V**.
3. Choose **Open in New Tab** in the import dialog. Tiphys displays the four-step diamond: A branches into B and C, then both join at D. Your other draft stays open.
4. Select a node to change its settings, or open **YAML** to inspect and edit the manifest. Set the workflow namespace to match your Argo connection before submitting it.

![The sample pipeline branches into validate and transform beside the editable YAML manifest](docs/images/yaml-editor.png)

*Copy a working example, paste it, and continue in the visual editor.*

Tiphys serves Monaco, its language workers, and the Argo schema locally, with validation feedback before you apply YAML edits. Visual editing supports a subset of Argo. Imported YAML keeps the fields and constructs the graph does not model: Tiphys applies only your visual changes to the original manifest. If a change cannot be applied safely, such as renaming an imported step or rewiring a `depends` expression, Tiphys asks you to make it in the YAML editor instead. Editing a template that other steps also call gives the edited step its own copy, so the other callers are unchanged. Lines you did not change keep their exact text, including comments, formatting, and anchors; an edit to a value shared through an anchor or merge key changes only that one place. Argo performs the final validation.

### Draft with AI

Use **Ask AI** to draft a workflow, **Analyze with AI** for feedback on dependencies and configuration, or **Edit with AI** to change a node. Administrators enable the server-side Gemini integration; access follows editor permissions. Review generated changes before running them.

![Tiphys Ask AI panel beside the workflow graph, with a prompt to collect records, validate and transform them in parallel, and publish a summary](docs/images/ai-assistant.png)

*A prompt for a separate four-step pipeline, ready to generate a draft.*

## Quickstart

Use **Node.js 24** and the pnpm version in the `packageManager` field of `package.json`, the versions used by CI. `.nvmrc` selects Node 24.

```sh
git clone https://github.com/thajj/tiphys.git
cd tiphys
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). You can explore the editor without a cluster. To connect services, edit `.env.local` using [.env.example](.env.example) as a reference, then restart:

- **Argo:** set `ARGO_ENDPOINT`, `ARGO_NAMESPACE`, and `ARGO_TOKEN`.
- **Optional AI:** set `GEMINI_API_KEY` and `GEMINI_MODEL`. Choose an [available text model](https://ai.google.dev/gemini-api/docs/deprecations/) for your Google project. The same model handles generation, editing, and analysis; both bare IDs and `models/<ID>` names work.
- **Optional Argo UI links:** set `VITE_ARGO_UI_URL` to the public URL of your Argo UI.

Keep credentials in server-side variables. Values prefixed with `VITE_` go into the browser bundle and must not contain secrets.

**Development mode includes simulations.** Drafts and templates live in memory, and the gateway can return simulated successful runs when Argo is unreachable. A successful request here does not confirm cluster execution. Use the production gateway and [deployment checks](docs/production.md#deployment-checks) to test your cluster integration.

Start with the [hello workflow](examples/hello-workflow.yaml). It uses the `workflows` namespace; set its `metadata.namespace` to your `ARGO_NAMESPACE` before submitting it (`.env.example` defaults to `default`). Built-in patterns also need your own images, credentials, storage paths, and application commands.

## Runs, templates, and drafts

Click **Run** to submit a workflow. **Submitted** means Argo accepted the request. Open **View runs** or **Workflows** to check the phase and logs or to suspend and resume a run. If the development gateway cannot reach Argo, it labels the local run **Preview only**.

**Dry run** plays the local schedule in at most eight seconds. The log timestamps show estimated workflow time. Switching workflow tabs stops the simulation and clears its output. Tiphys does not save simulated states in your draft.

Use **Publish** to create a WorkflowTemplate and **Update** to save changes. Find and reuse stored templates in the **Templates** library. Argo stores these resources in the cluster, and updates include the current resource revision so it can reject conflicting changes.

Each open tab has its own Undo history. Use Command+Z or Control+Z on the canvas to restore an edit or a deleted step and its connections. Add Shift to redo. Press F2 on a workflow tab to rename it.

In production, Tiphys saves drafts on disk for each signed-in user. The editor keeps a browser copy while a save is pending. When you reload before a save finishes, Tiphys restores the pending edits if the server still has the previous version. If the server also changed and the local edit is newer, you can open the local copies in separate tabs.

## Deploy on Kubernetes

The [deployment guide](docs/production.md) covers image builds, Kubernetes manifests, OIDC, secrets, Argo RBAC, storage, verification, backups, and rollback.

The production image serves the compiled app through a Node.js gateway behind an OAuth2 Proxy sidecar. The proxy authenticates with your OIDC provider. The gateway enforces viewer/editor groups, namespace scope, and same-origin writes, keeps Argo credentials on the server, and reports failures from the real Argo API.

```sh
docker build -t tiphys:local .
kubectl kustomize deploy/kubernetes
```

`kubectl kustomize` renders the example manifests for inspection. Before applying them, replace the image, hostname, OIDC settings, ingress selectors, and storage configuration, and provision Secrets and TLS. Deploy the published release image or build from the root `Dockerfile`; `pnpm dev` and `vite preview` are development tools.

### Current boundaries

- **Trusted team, one namespace.** Workflows, templates, and logs are shared within the namespace; drafts are isolated per user. Editors can submit executable Kubernetes workloads, so runner RBAC and cluster admission policies remain essential.
- **One gateway replica.** Draft storage uses one filesystem writer with last-save-wins semantics. The deployment uses `Recreate`, which causes brief downtime during updates. Horizontal scaling requires shared persistence.

## Architecture

```text
Browser → TLS ingress → OIDC login proxy → Node.js gateway → Argo Server
                                               ├─ per-user drafts on a PVC
                                               └─ Gemini (optional)
```

The TypeScript workspace uses React, React Flow, Monaco, Vite, pnpm, and Turborepo:

- [`apps/workflow-builder`](apps/workflow-builder): standalone host, production and development gateways, and `mountWorkflowBuilder` / `unmountWorkflowBuilder` entry points.
- [`packages/workflow-editor`](packages/workflow-editor): graph and YAML editors, workflow operations, and runtime clients.
- [`packages/workflow-domain`](packages/workflow-domain): workflow types, parsing, generation, validation, layout, and simulation.
- [`packages/platform-sdk`](packages/platform-sdk): host integration contracts, feature flags, permissions, events, and telemetry.
- [`packages/ui-platform`](packages/ui-platform): shared theme and interface components.
- [`deploy`](deploy): Kubernetes manifests and an example Argo client role.

## Development and verification

After installing dependencies:

```sh
pnpm lint                           # TypeScript checks across the workspace
pnpm test                           # Unit and integration tests
pnpm build                          # Compiled browser application and Node.js gateway
pnpm exec playwright install chromium
pnpm e2e                            # Browser tests against the compiled production server
pnpm audit:check                     # Dependency audit policy
pnpm test:oidc                       # Real OAuth2 Proxy with an ephemeral test issuer
```

Browser tests need `openssl` on `PATH` and port 3000 available. On Linux, you may need `pnpm exec playwright install --with-deps chromium`. The OIDC check needs Docker running and access to the pinned proxy image. Tests use temporary credentials and upstream fixtures.

`pnpm check` runs the type-checks, tests, build, and browser suite. After a build, `pnpm start` runs the compiled gateway with the [production runtime configuration](docs/production.md); it does not load `.env.local`.

The [CI workflow](.github/workflows/ci.yaml) checks the workspace, browser behavior, the restricted production container, and OIDC login/header handling.

## Contributing and support

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the development and pull-request workflow, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Use [GitHub Issues](https://github.com/thajj/tiphys/issues) for bugs and feature proposals. Include reproduction steps, the commit, browser/runtime versions, and whether you used development or production mode. Remove tokens, personal information, and sensitive workflow content from shared logs and screenshots. See [SECURITY.md](SECURITY.md) for security reporting and support status.

## License

Licensed under the [Apache License 2.0](LICENSE). Third-party dependencies retain their own licenses; provenance for the vendored Argo schema is documented [alongside the schema](apps/workflow-builder/public/schemas/README.md).

## Trademarks

Tiphys is an independent project. It is not affiliated with, endorsed by, or sponsored by the Argo Project, the Cloud Native Computing Foundation, or The Linux Foundation. Argo is a trademark of The Linux Foundation. Gemini is a trademark of Google LLC.
