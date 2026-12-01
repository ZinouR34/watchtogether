// Connect screen (static/connect.html). Plain browser script: no imports.

interface ConnectApi {
  getState(): Promise<{ recent: string[]; error: string | null; version: string }>;
  open(input: string): Promise<{ ok: true } | { ok: false; error: string }>;
  forget(origin: string): Promise<string[]>;
}

interface Window {
  watchTogetherConnect: ConnectApi;
}

{
  const api = window.watchTogetherConnect;
  const form = document.getElementById("connect-form") as HTMLFormElement;
  const input = document.getElementById("server-input") as HTMLInputElement;
  const button = document.getElementById("connect-button") as HTMLButtonElement;
  const errorBox = document.getElementById("error") as HTMLParagraphElement;
  const recentBox = document.getElementById("recent") as HTMLDivElement;
  const recentList = document.getElementById("recent-list") as HTMLUListElement;
  const version = document.getElementById("version") as HTMLParagraphElement;

  const showError = (message: string | null) => {
    errorBox.textContent = message ?? "";
    errorBox.hidden = !message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
  };

  const connect = async (value: string) => {
    showError(null);
    button.disabled = true;
    button.textContent = "Connecting…";
    try {
      const result = await api.open(value);
      if (!result.ok) {
        showError(result.error);
        input.focus();
      }
    } finally {
      // On success the window navigates away; on failure re-enable the form.
      button.disabled = false;
      button.textContent = "Connect";
    }
  };

  const renderRecent = (servers: string[]) => {
    recentList.replaceChildren(
      ...servers.map((origin) => {
        const item = document.createElement("li");
        const open = document.createElement("button");
        open.type = "button";
        open.className = "open";
        open.textContent = origin.replace(/^https?:\/\//, "");
        open.title = origin;
        open.addEventListener("click", () => void connect(origin));
        const forget = document.createElement("button");
        forget.type = "button";
        forget.className = "forget";
        forget.textContent = "×";
        forget.setAttribute("aria-label", `Forget ${origin}`);
        forget.addEventListener("click", async () => renderRecent(await api.forget(origin)));
        item.append(open, forget);
        return item;
      }),
    );
    recentBox.hidden = servers.length === 0;
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void connect(input.value);
  });

  void api.getState().then((state) => {
    renderRecent(state.recent);
    showError(state.error);
    version.textContent = `Version ${state.version}`;
  });
}
