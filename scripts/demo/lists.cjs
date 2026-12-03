// The GitHub lists of `npm run demo`, as the API answers them: more rows than a screen holds, in every state the badges
// tell apart. Newest first.
const PEOPLE = ["alice", "bob", "carol", "dan", "erin"];
const URL = "https://github.com/acme/web";
const at = (i) => new Date(Date.UTC(2026, 10, 28, 18) - i * 19 * 3_600_000).toISOString();
const turn = (values, i) => values[i % values.length];
// Every seventh item is a bot's, the way GitHub marks one. The people are made up, so they have no avatar: initials stand in.
const user = (i) => (i % 7 === 3 ? { login: "dependabot[bot]", type: "Bot" } : { login: turn(PEOPLE, i * 2 + (i % 3)) });

const BUGS = [
  "Crash when the match ends during a reconnect", "Leaderboard shows yesterday's scores", "Sound keeps playing after leaving the lobby",
  "Invite link expires too early", "Frame drops on the map screen", "Password reset email arrives twice", "Add a colour-blind palette",
  "Shop prices ignore the player's currency", "Chat loses messages on slow networks", "Friends list is empty after an update",
  "Support gamepads in the menus", "Wrong season countdown across time zones", "Replay export fails over 10 minutes",
  "Tutorial can be skipped by pressing back", "Dark mode flashes white at startup", "Matchmaking waits forever in small regions",
  "Show the ping in the lobby", "Achievements unlock twice", "Settings are lost when signing out", "Translate the patch notes",
  "Avatar upload rejects valid PNG files", "Spectators can see hidden units", "Notification badge never clears",
  "Memory grows during long sessions", "Offer a smaller download on mobile", "Search finds no player with an accent in the name",
  "Rank is not updated after a draw", "Buttons overlap on small screens",
];
const CHANGES = [
  "fix: keep the match open while a player reconnects", "feat: add a colour-blind palette", "fix: read the leaderboard from today",
  "perf: draw the map in one pass", "chore: update the engine to 5.4", "feat: gamepad navigation in the menus",
  "fix: send one password reset email", "refactor: split the matchmaking queue", "feat: show the ping in the lobby",
  "fix: count the season down in the player's time zone", "docs: describe the replay format", "test: cover the draw result",
  "fix: stop lobby sounds when leaving", "feat: translate the patch notes", "perf: release textures between matches",
  "fix: accept every valid PNG avatar", "ci: cache the asset build", "feat: smaller download on mobile",
  "fix: hide units from spectators", "chore: remove the old shop screen", "fix: keep settings across sign out",
  "feat: search players with accents", "fix: unlock each achievement once", "build: sign the desktop installers",
  "fix: clear the notification badge", "feat: price items in the player's currency", "style: align the lobby buttons",
  "fix: retry chat messages on slow networks",
];
const RUN_STATES = ["in_progress", "success", "success", "failure", "success", "queued", "success", "cancelled", "success", "skipped", "success", "timed_out"];
const NOTES = ["Season 3", "Replay export", "Gamepad menus", "Faster maps", "Lobby fixes", "Colour-blind palette", "Smaller download", "Patch notes in French"];

const item = (title, i) => ({ title, user: user(i), html_url: URL, updated_at: at(i) });

module.exports = {
  "/issues": () => BUGS.map((title, i) => ({ ...item(title, i), number: 479 - i * 3, state: turn(["open", "open", "closed", "open", "closed"], i) })),
  "/pulls": () =>
    CHANGES.map((title, i) => {
      const state = turn(["open", "draft", "merged", "merged", "open", "closed", "merged"], i);
      return { ...item(title, i), number: 480 - i * 3, state: state === "open" || state === "draft" ? "open" : "closed", draft: state === "draft", merged_at: state === "merged" ? at(i) : null };
    }),
  "/actions/runs": () => ({
    workflow_runs: CHANGES.map((title, i) => {
      const state = turn(RUN_STATES, i);
      const running = state === "in_progress" || state === "queued";
      return { name: turn(["CI", "CI", "Deploy", "Nightly build"], i), display_title: title, status: running ? state : "completed", conclusion: running ? null : state, actor: user(i), html_url: URL, updated_at: at(i) };
    }),
  }),
  "/releases": () =>
    Array.from({ length: 24 }, (_, i) => {
      const version = 31 - i; // 3.1 down to 0.8
      const tag = `v${Math.floor(version / 10)}.${version % 10}.0${i === 1 ? "-rc.1" : ""}`;
      return { tag_name: tag, name: turn(NOTES, i), draft: i === 0, prerelease: i === 1 || i === 9, author: user(i), html_url: URL, published_at: i === 0 ? null : at(i * 4), created_at: at(i * 4) };
    }),
};
