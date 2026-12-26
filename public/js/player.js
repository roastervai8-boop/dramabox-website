// HLS attach helper + subtitle cue lookup, shared by watch.js and foryou.js.
export function attachHls(video, url, { onError, onReady } = {}) {
  const Hls = window.Hls;
  let recoveredNet = false;
  let recoveredMedia = false;
  if (Hls && Hls.isSupported()) {
    const hls = new Hls({
      maxBufferLength: 24,
      maxMaxBufferLength: 50,
      capLevelToPlayerSize: true,
      backBufferLength: 20,
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data || !data.fatal) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !recoveredNet) { recoveredNet = true; hls.startLoad(); return; }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) { recoveredMedia = true; hls.recoverMediaError(); return; }
      try { hls.destroy(); } catch {}
      if (onError) onError(data);
    });
    hls.on(Hls.Events.MANIFEST_PARSED, () => { if (onReady) onReady(); });
    hls.loadSource(url);
    hls.attachMedia(video);
    return { destroy() { try { hls.destroy(); } catch {} } };
  }
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    const onErr = () => { if (onError) onError({ type: 'native' }); };
    video.addEventListener('error', onErr);
    video.src = url;
    return {
      destroy() {
        video.removeEventListener('error', onErr);
      },
    };
  }
  if (onError) onError({ type: 'unsupported' });
  return { destroy() {} };
}

/** Binary-search cue lookup: cues [{start, end, text}] -> (t) => cue|null */
export function makeCueFinder(cues) {
  const list = (cues || [])
    .filter((c) => c && Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && c.text)
    .map((c) => ({ start: Number(c.start), end: Number(c.end), text: String(c.text) }))
    .sort((a, b) => a.start - b.start);
  return (t) => {
    let lo = 0;
    let hi = list.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = list[mid];
      if (t < c.start) hi = mid - 1;
      else if (t > c.end) lo = mid + 1;
      else return c;
    }
    return null;
  };
}

/** Try to play with sound; if the browser blocks unmuted autoplay fall back to muted. */
export async function playWithSoundFallback(video) {
  video.muted = false;
  try {
    await video.play();
    return { muted: false };
  } catch (err) {
    try {
      video.muted = true;
      await video.play();
      return { muted: true };
    } catch (err2) {
      return { muted: true, blocked: true };
    }
  }
}
