// Serves a generated 60 s 8 kHz mono WAV at <base>/__t.wav so the player UI can be drawn without any real link
// (Playwright's Chromium has no H.264/AAC; audio/wav plays). Non-local hosts are aborted (offline-like).
function wav(sec) {
  const rate = 8000, n = rate * sec, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  b.fill(128, 44);
  return b;
}
const BODY = wav(60);
export default async function mock(ctx) {
  await ctx.route(/__t\.wav/, (rt) => {
    const r = rt.request().headers().range, m = r && /bytes=(\d+)-(\d*)/.exec(r), size = BODY.length;
    if (m) { const s = +m[1], e = m[2] ? Math.min(+m[2], size - 1) : size - 1; return rt.fulfill({status: 206, headers: {'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${s}-${e}/${size}`}, body: BODY.subarray(s, e + 1)}); }
    return rt.fulfill({status: 200, headers: {'content-type': 'audio/wav', 'accept-ranges': 'bytes'}, body: BODY});
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (rt) => rt.abort());
}
