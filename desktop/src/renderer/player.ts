// Theater player (static/player.html): plays a local movie file chosen by the host.
// The window is captured directly by the app, so whatever plays here is what viewers see.

{
  const params = new URLSearchParams(location.search);
  const src = params.get("src") ?? "";
  const title = params.get("title") ?? "Movie";
  const video = document.getElementById("video") as HTMLVideoElement;
  const titleBar = document.getElementById("title") as HTMLDivElement;
  const errorBox = document.getElementById("error") as HTMLDivElement;

  document.title = `${title} — WatchTogether Theater`;
  titleBar.textContent = title;

  if (src.startsWith("file:")) {
    video.src = src;
  } else {
    errorBox.textContent = "No movie selected.";
    errorBox.hidden = false;
  }

  video.addEventListener("error", () => {
    const code = video.error?.code;
    errorBox.textContent =
      code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
        ? "This file's format isn't supported. MP4 (H.264/AAC), WebM and most MKV files work; files with AC-3 or DTS sound play without audio or not at all."
        : "The movie could not be played.";
    errorBox.hidden = false;
  });

  // Show the title and cursor while the mouse moves; hide them during playback.
  let idleTimer = 0;
  const wake = () => {
    document.body.classList.add("active");
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      if (!video.paused) document.body.classList.remove("active");
    }, 2500);
  };
  for (const type of ["mousemove", "mousedown", "keydown"]) window.addEventListener(type, wake);
  video.addEventListener("pause", wake);
  wake();

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  };
  video.addEventListener("dblclick", (event) => {
    event.preventDefault();
    toggleFullscreen();
  });

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const seek = (delta: number) => {
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta));
    };
    switch (event.key) {
      case " ":
      case "k":
        if (video.paused) void video.play();
        else video.pause();
        break;
      case "f":
        toggleFullscreen();
        break;
      case "ArrowLeft":
        seek(-5);
        break;
      case "ArrowRight":
        seek(5);
        break;
      case "j":
        seek(-10);
        break;
      case "l":
        seek(10);
        break;
      case "ArrowUp":
        video.volume = Math.min(1, video.volume + 0.1);
        break;
      case "ArrowDown":
        video.volume = Math.max(0, video.volume - 0.1);
        break;
      case "m":
        video.muted = !video.muted;
        break;
      default:
        return;
    }
    event.preventDefault();
  });
}
