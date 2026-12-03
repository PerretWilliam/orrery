// Preloaded into the e2e instance server (NODE_OPTIONS=--require): answers api.github.com from a fixture, so the real
// GitHub adapter, discovery and permission checks run end to end without the network. Anything else goes out as usual.
const { readFileSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

const realFetch = globalThis.fetch;
const API = "https://api.github.com";

// `npm run demo` serves its own file instead of the journeys' one.
const HUB_YML = process.env.FAKE_HUB_YML ? readFileSync(process.env.FAKE_HUB_YML, "utf8") : `version: 1
project:
  name: Starfall
sources:
  # A source that is down: the host never resolves.
  gone: { url: "https://gone.invalid/data.json" }
pages:
  - id: overview
    title: Overview
    widgets: []
  - id: ops
    title: Operations
    widgets: []
  # Ten GitHub widgets, for the performance journey (e2e/instance.spec.ts).
  - id: perf
    title: Performance
    widgets:
      - { type: github.issues, title: P1, state: open }
      - { type: github.issues, title: P2, state: closed }
      - { type: github.issues, title: P3, state: all }
      - { type: github.pull_requests, title: P4, state: open }
      - { type: github.pull_requests, title: P5, state: closed }
      - { type: github.pull_requests, title: P6, state: all }
      - { type: github.workflow_runs, title: P7 }
      - { type: github.workflow_runs, title: P8, branch: main }
      - { type: github.releases, title: P9 }
      - { type: github.releases, title: P10, limit: 5 }
  - id: down
    title: Down
    widgets:
      - { type: kpi, title: Gone, source: gone, label: Users, path: total }
      - { type: github.releases, title: Still here }
`;
const ETAG = '"hub-v1"';
// The second repository, whose file is invalid.
const BROKEN_YML = readFileSync(join(__dirname, "broken.hub.yml"), "utf8");
// Who GitHub says is a collaborator of the repositories, and with which role. Everybody else is a stranger.
const COLLABORATORS = { alice: process.env.FAKE_HUB_ROLE ?? "write" };
// With no allowlist, the members of the organization are who may use the hub: bob may, and sees no repository.
const MEMBERS = ["alice", "bob"];

const ITEM_URL = "https://github.com/acme/web/x";
const ten = (make) => Array.from({ length: 10 }, (_, i) => make(i + 1));
const stamp = "2026-01-01T00:00:00Z";
const LISTS = {
  "/issues": () =>
    ten((n) => ({
      number: n,
      title: `Issue ${n}`,
      state: "open",
      user: { login: "alice" },
      html_url: ITEM_URL,
      updated_at: stamp,
    })),
  "/pulls": () =>
    ten((n) => ({
      number: n,
      title: `Pull ${n}`,
      state: "open",
      draft: false,
      merged_at: null,
      user: { login: "alice" },
      html_url: ITEM_URL,
      updated_at: stamp,
    })),
  "/actions/runs": () => ({
    workflow_runs: ten((n) => ({
      name: "CI",
      display_title: `Run ${n}`,
      status: "completed",
      conclusion: "success",
      actor: { login: "alice" },
      html_url: ITEM_URL,
      updated_at: stamp,
    })),
  }),
  "/releases": () =>
    ten((n) => ({
      tag_name: `v0.${n}.0`,
      name: `Release ${n}`,
      draft: false,
      prerelease: false,
      author: { login: "alice" },
      html_url: ITEM_URL,
      published_at: stamp,
      created_at: stamp,
    })),
};

// `npm run demo` brings longer and more varied lists.
const lists = process.env.FAKE_LISTS ? process.getBuiltinModule("node:module").createRequire(__filename)(process.env.FAKE_LISTS) : LISTS;

const repository = (id, name) => ({
  id,
  name,
  owner: { login: "acme" },
  default_branch: "main",
  private: true,
  archived: false,
});
const file = (text, etag, headers) =>
  headers.get("if-none-match") === etag
    ? empty(304)
    : json({ type: "file", sha: "abc123", encoding: "base64", content: Buffer.from(text).toString("base64") }, 200, { etag });

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const empty = (status) => new Response(null, { status });

// Writes on acme/web, kept in memory for the life of the process. They need a user token (ghu_), as on GitHub
// through the hub: an installation token (ghs_) is refused with a 403, so the fake catches a write made as the App.
const HTML = "https://github.com/acme/web";
const issues = new Map(
  ten((n) => [n, { number: n, title: `Issue ${n}`, body: null, state: "open", labels: [], assignees: [], milestone: null, updated_at: stamp, html_url: `${HTML}/issues/${n}` }]),
);
const milestones = new Map();
const labels = new Map([["bug", { name: "bug", color: "d73a4a", description: "Something isn't working" }]]);
let commentId = 0;
const at = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
const issueOut = (i) => ({ ...i, assignees: i.assignees.map((login) => ({ login })), labels: i.labels.map((name) => ({ name })), milestone: i.milestone === null ? null : { number: i.milestone } });

function write(method, path, body) {
  const W = "/repos/acme/web";
  if (method === "POST" && path === `${W}/issues`) {
    if (!body.title) return json({ message: "Validation Failed" }, 422);
    const number = issues.size + 1;
    const issue = { number, title: body.title, body: body.body ?? null, state: "open", labels: body.labels ?? [], assignees: body.assignees ?? [], milestone: body.milestone ?? null, updated_at: at(), html_url: `${HTML}/issues/${number}` };
    issues.set(number, issue);
    return json(issueOut(issue), 201);
  }
  const issue = new RegExp(`^${W}/issues/(\\d+)(/comments)?$`).exec(path);
  if (issue && issues.has(Number(issue[1]))) {
    const found = issues.get(Number(issue[1]));
    if (method === "GET" && !issue[2]) return json(issueOut(found));
    if (method === "PATCH" && !issue[2]) {
      Object.assign(found, body, { updated_at: at() });
      return json(issueOut(found));
    }
    if (method === "POST" && issue[2]) {
      found.updated_at = at();
      return json({ id: ++commentId, body: body.body, html_url: `${found.html_url}#issuecomment-${commentId}`, created_at: at() }, 201);
    }
  }
  if (method === "POST" && path === `${W}/milestones`) {
    const number = milestones.size + 1;
    const milestone = { number, title: body.title, description: body.description ?? null, state: body.state ?? "open", due_on: body.due_on ?? null, updated_at: at(), html_url: `${HTML}/milestone/${number}` };
    milestones.set(number, milestone);
    return json(milestone, 201);
  }
  const milestone = new RegExp(`^${W}/milestones/(\\d+)$`).exec(path);
  if (milestone && milestones.has(Number(milestone[1]))) {
    const found = milestones.get(Number(milestone[1]));
    if (method === "PATCH") Object.assign(found, body, { updated_at: at() });
    return json(found);
  }
  if (method === "GET" && path.startsWith(`${W}/labels?`)) return json([...labels.values()]);
  const label = new RegExp(`^${W}/labels/([^/]+)$`).exec(path);
  if (method === "GET" && label) {
    const found = labels.get(decodeURIComponent(label[1]));
    return found ? json(found) : json({ message: "Not Found" }, 404);
  }
  if (method === "POST" && path === `${W}/labels`) {
    if (labels.has(body.name)) return json({ message: "Validation Failed" }, 422);
    const made = { name: body.name, color: body.color, description: body.description ?? null };
    labels.set(made.name, made);
    return json(made, 201);
  }
  return undefined;
}

const WRITE = { metadata: "read", contents: "read", issues: "write", pull_requests: "write", actions: "read", members: "read" };

function answer(method, path, headers, body) {
  const asUser = (headers.get("authorization") ?? "").startsWith("Bearer ghu_");
  const written = asUser ? write(method, path, body) : undefined;
  if (written) return written;
  if (!asUser && method !== "GET" && path.startsWith("/repos/")) return json({ message: "Resource not accessible by integration" }, 403);
  if (method === "GET" && path === "/app")
    return json({ slug: "orrery-e2e", owner: { login: "acme", type: "Organization" }, permissions: WRITE });
  if (method === "GET" && path.startsWith("/app/installations?")) {
    return json([
      {
        id: 7,
        account: { login: "acme", type: "Organization" },
        suspended_at: null,
        permissions: WRITE,
      },
    ]);
  }
  if (method === "POST" && path === "/app/installations/7/access_tokens")
    return json({ token: "ghs_e2e", expires_at: "2099-01-01T00:00:00Z" }, 201);
  if (method === "GET" && path.startsWith("/installation/repositories?")) {
    return json({ repositories: [repository(1, "web"), repository(2, "zeta")] });
  }
  if (method === "GET" && /^\/repos\/acme\/(web|zeta)\/installation$/.test(path))
    return json({ id: 7 });
  if (method === "GET" && path === "/repos/acme/web/contents/.hub.yml")
    return file(HUB_YML, ETAG, headers);
  if (method === "GET" && path === "/repos/acme/zeta/contents/.hub.yml")
    return file(BROKEN_YML, '"broken-v1"', headers);
  const list =
    /^\/repos\/acme\/web(\/issues|\/pulls|\/actions\/runs|\/releases)\?/.exec(
      path,
    );
  if (method === "GET" && list)
    return json(lists[list[1]](), 200, { etag: `"list-${list[1]}"` });
  const member = /^\/orgs\/acme\/members\/([^/]+)$/.exec(path);
  if (method === "GET" && member)
    return empty(MEMBERS.includes(member[1]) ? 204 : 404);
  const collaborator =
    /^\/repos\/acme\/(?:web|zeta)\/collaborators\/([^/]+)(\/permission)?$/.exec(path);
  if (method === "GET" && collaborator) {
    const role = COLLABORATORS[collaborator[1]];
    if (!collaborator[2]) return empty(role ? 204 : 404);
    return role ? json({ role_name: role }) : empty(404);
  }
  return empty(404);
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  if (!request.url.startsWith(`${API}/`)) return realFetch(input, init);
  const path = request.url.slice(API.length);
  const text = await request.text();
  const response = answer(request.method, path, request.headers, text ? JSON.parse(text) : {});
  console.log(`[fake-github] ${request.method} ${path} -> ${response.status}`);
  return response;
};
