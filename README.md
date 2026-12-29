# mechflow

Mechflow is a systems modelling and analysis tool for game designers. You
describe a game economy or a map of interacting mechanics in a YAML file, and
mechflow shows it as a live graph. It finds feedback loops, bottlenecks and
missing interactions, simulates the economy, and searches for the strategies
and combinations that break your balance.

The economy side is based on Machinations, Joris Dormans' visual language for
game economies. mechflow's pools, sources, drains, converters, gates and
registers, and its step-by-step simulation, follow Machinations and its formal
subset, Micro-Machinations. See [Acknowledgements](#acknowledgements).

It runs as a local web app, and also as an [MCP](https://modelcontextprotocol.io)
server, so an AI agent can build and analyse the same models you edit in the
browser. Both work on plain YAML files in one folder, and changes from either
side show up in the other within about a second.

![mechflow playing an economy: the treasury runs dry while its chart draws, then a finding named "treasury starves for 17 steps" is picked and the graph highlights that pool](docs/images/demo.gif)

## What it does

- **Two kinds of model in one format.** Economy graphs (pools, sources,
  drains, converters, gates) and mechanic maps (mechanics and entities that
  read and write shared properties) live side by side.
- **Static analysis.** Feedback loops, bottlenecks, multipliers, infinite
  loops, coupling between subsystems, an interaction matrix, and _ghost
  edges_: pairs of mechanics that touch the same properties but have no
  interaction yet, so you decide whether they should.
- **Simulation.** Step, play or batch-run an economy with an explicit seed.
  Monte Carlo runs flag inflation, starvation, snowballing, cascading
  failure, high variance and streaks. The semantics are written down in
  [docs/simulation-semantics.md](docs/simulation-semantics.md).
- **Search and stress tests.** Boundary sweeps, dominant combinations, a
  subsystem that makes the others obsolete, a greedy player that hunts for
  exploits, and the size of the viable strategy space. See
  [docs/search-design.md](docs/search-design.md).
- **Agent access.** The MCP server exposes reading, writing, patching,
  analysis, simulation and search as tools. See [docs/mcp.md](docs/mcp.md).

![A mechanic map in mechflow: fire, water, ice, electricity and wood linked by property reads and writes, with dashed ghost edges between mechanics that share properties but have no interaction](docs/images/mechanic-map.png)

## Quick start

With [Node](https://nodejs.org) 22 or later, one command starts mechflow:

```bash
npx https://github.com/Yalton/mechflow/releases/download/v0.1.0/mechflow-0.1.0.tgz
```

Open <http://localhost:3000>. mechflow works on the `models` folder where you
ran the command, and creates it with example models if there is none.

Linux and Windows are supported: every change is built, tested and started on
both. macOS should work but is not tested.

### From source

You also need git and [pnpm](https://pnpm.io). If you do not have pnpm yet,
`npm install -g pnpm@9` installs it.

```bash
git clone https://github.com/Yalton/mechflow.git
cd mechflow
pnpm install
pnpm -r build
node packages/server/dist/bin.js --models models
```

Open <http://localhost:3000> and pick a model from `models/examples/`.

### Options

Both ways of starting mechflow take these:

- `--models <dir>` sets the folder of YAML models (default `./models`).
- `--port <n>` sets the port (default 3000).
- `--host <address>` sets the address to listen on (default `127.0.0.1`).
- `--allow-host <name>` lets a browser open mechflow under another host name,
  for example behind a reverse proxy. Repeat it for more names. `localhost`
  and plain IP addresses always work.

The server listens on 127.0.0.1 only and has no authentication, so it is
meant for your own machine. It answers only its own web page and programs that
are not web pages, such as scripts and the MCP server.

### With Docker

```bash
docker compose up --build
```

This mounts `./models` into the container, so browser saves land in your
files. The port is published on 127.0.0.1 only. The container writes with user
id 1000. If `id -u` prints another number, tell Docker your ids before you start it:

```bash
printf 'UID=%s\nGID=%s\n' "$(id -u)" "$(id -g)" >> .env
```

## A model in brief

Save this as `models/campfire.yaml` and it appears in the app:

```yaml
version: 1
name: Campfire
properties:
  - id: temperature
    kind: number
  - id: flammable
    kind: tag
subsystems: []
nodes:
  - id: fire
    name: Fire
    kind: mechanic
    reads: []
    writes: [temperature]
  - id: wood
    name: Wood
    kind: entity
    has: [flammable]
edges:
  - id: fire_to_wood
    kind: interaction
    from: fire
    to: wood
    label: ignites
```

The full field reference is in [docs/mcp.md](docs/mcp.md#model-format-quick-reference),
and `models/examples/` has a model for each analysis.

## Using it with an agent

Register the MCP server with your client. For Claude Code, without a checkout:

```bash
claude mcp add mechflow -- npx --yes https://github.com/Yalton/mechflow/releases/download/v0.1.0/mechflow-0.1.0.tgz mcp --models /path/to/models
```

Or from a checkout you have built:

```bash
claude mcp add mechflow -- node /path/to/mechflow/packages/mcp/dist/bin.js --models /path/to/mechflow/models
```

[docs/mcp.md](docs/mcp.md) covers other clients, every tool, and a worked
example of an agent building a mechanic map and resolving its ghost edges.

## Packages

- [`packages/core`](packages/core): model format, formula parser, analysis,
  simulation and search. No UI and no IO beyond YAML parse and serialize.
- [`packages/files`](packages/files): model file IO shared by the server and
  the MCP server (content hashes, compare-and-swap writes).
- [`packages/mcp`](packages/mcp): the stdio MCP server.
- [`packages/server`](packages/server): the local server that serves the web
  app, reads and writes model files, and pushes changes to open tabs.
- [`packages/web`](packages/web): the Vite, React and React Flow browser app.

## Development

```bash
pnpm -r build
pnpm -r typecheck
pnpm -r lint
pnpm -r test
```

For live reload while changing `packages/web`, run the server as above, then
in a second terminal:

```bash
pnpm --filter @mechflow/web dev
```

and open <http://localhost:4173>. The dev server forwards `/api` and `/ws` to
`http://127.0.0.1:3000`; set `MECHFLOW_SERVER_URL` to use another address.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Acknowledgements

mechflow's economy model and simulation are based on Machinations, created by
Joris Dormans, and on Micro-Machinations, its formalised subset by Paul Klint
and Riemer van Rozen:

- J. Dormans, _Engineering Emergence: Applied Theory for Game Design_, PhD
  thesis, University of Amsterdam, 2012.
- E. Adams and J. Dormans, _Game Mechanics: Advanced Game Design_, New Riders, 2012.
- P. Klint and R. van Rozen, _Micro-Machinations: A DSL for Game Economies_,
  SLE 2013 (<https://ir.cwi.nl/pub/21923>).
- R. van Rozen and J. Dormans, _Adapting Game Mechanics with
  Micro-Machinations_, FDG 2014.

mechflow is an independent project. It is not affiliated with or endorsed by
Machinations.io or the authors above. Where its simulation departs from
Micro-Machinations, [docs/simulation-semantics.md](docs/simulation-semantics.md)
marks and explains each departure.

## License

[MIT](LICENSE)
