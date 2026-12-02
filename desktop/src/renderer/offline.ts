// Offline screen (static/offline.html): shown when the WatchTogether server can't
// be reached. Retries by itself with a growing delay, right away when the network
// comes back, or when the user clicks Retry. Plain browser script: no imports.

interface OfflineState {
  /** "unreachable" = network / server down; "not-configured" = this build has no server address. */
  reason: "unreachable" | "not-configured";
  detail: string | null;
  version: string;
}

interface OfflineApi {
  getState(): Promise<OfflineState>;
  retry(): Promise<void>;
}

interface Window {
  watchTogetherOffline: OfflineApi;
}

{
  const api = window.watchTogetherOffline;
  const title = document.getElementById("title") as HTMLHeadingElement;
  const message = document.getElementById("message") as HTMLParagraphElement;
  const button = document.getElementById("retry-button") as HTMLButtonElement;
  const countdown = document.getElementById("countdown") as HTMLParagraphElement;
  const detail = document.getElementById("detail") as HTMLParagraphElement;
  const version = document.getElementById("version") as HTMLParagraphElement;

  /** Seconds before each automatic retry; the last value repeats. */
  const DELAYS = [3, 5, 10, 20, 30];
  const ATTEMPT_KEY = "wt.offline.attempt";
  let timer: ReturnType<typeof setInterval> | undefined;
  let retrying = false;

  const retry = () => {
    if (retrying) return;
    retrying = true;
    clearInterval(timer);
    document.body.classList.add("connecting");
    button.disabled = true;
    button.textContent = "Connecting…";
    countdown.textContent = "";
    sessionStorage.setItem(ATTEMPT_KEY, String(Number(sessionStorage.getItem(ATTEMPT_KEY) ?? "0") + 1));
    // On success the window navigates to the app; on failure this page is shown again.
    void api.retry();
  };

  const scheduleRetry = () => {
    const attempt = Number(sessionStorage.getItem(ATTEMPT_KEY) ?? "0");
    let left = DELAYS[Math.min(attempt, DELAYS.length - 1)];
    const tick = () => {
      countdown.textContent = `Trying again in ${left} s…`;
      if (left-- <= 0) retry();
    };
    tick();
    timer = setInterval(tick, 1000);
  };

  button.addEventListener("click", retry);
  window.addEventListener("online", retry);

  void api.getState().then((state) => {
    version.textContent = `Version ${state.version}`;
    if (state.detail) {
      detail.textContent = state.detail;
      detail.hidden = false;
    }
    if (state.reason === "not-configured") {
      document.body.classList.add("not-configured");
      title.textContent = "WatchTogether isn't set up yet";
      message.textContent =
        "This copy of the app doesn't know which server to use. Please install the latest version of WatchTogether.";
      button.hidden = true;
      return;
    }
    if (!navigator.onLine) {
      message.textContent = "You're offline. WatchTogether will reconnect as soon as your internet is back.";
      countdown.textContent = "Waiting for the network…";
      return; // the "online" event retries
    }
    scheduleRetry();
  });
}
