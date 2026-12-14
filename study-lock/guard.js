// Study Lock on every other website: during a study session the page is covered until the timer ends.
// Outside a session it does nothing.
(() => {
  if (window.top !== window) return;
  const S = globalThis.StudyLock;
  const screen = globalThis.StudyLockScreen;

  let covered = false;
  let stoppedLoading = false;

  document.addEventListener(
    'play',
    (e) => {
      if (covered && e.target instanceof HTMLMediaElement) e.target.pause();
    },
    true,
  );

  async function check() {
    const state = await S.load();
    if (state.session) {
      if (!covered && document.readyState === 'loading') {
        window.stop(); // the page never finishes loading, so nothing on it runs or plays
        stoppedLoading = true;
      }
      covered = true;
      for (const m of document.querySelectorAll('video, audio')) m.pause();
      screen.show('guard', { ...state, host: location.hostname.replace(/^www\./, ''), onEnd: check });
    } else if (covered) {
      covered = false;
      if (stoppedLoading) location.reload();
      else screen.hide();
    }
  }

  S.onChange(check);
  check();
})();
