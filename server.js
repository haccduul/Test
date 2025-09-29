const express = require("express");
const app = express();

app.use(express.json({ limit: "256kb" }));

// Simple auth (set AUTH_TOKEN on Render dashboard)
const AUTH_TOKEN = process.env.AUTH_TOKEN || "";

function toMs(s) {
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Invalid datetime: ${s}`);
  return t;
}

function overlaps(start, end, blk) {
  // [start,end) overlaps [blk.s, blk.e) iff start < blk.e && end > blk.s
  return (start < blk.e) && (end > blk.s);
}

app.post("/suggest", (req, res) => {
  try {
    if (AUTH_TOKEN && req.get("X-Auth-Token") !== AUTH_TOKEN) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const {
      windowStart, windowEnd, now, requested,
      durationMinutes, slotStepMinutes, busy,
      bufferMinutes = 0, maxResults = 2
    } = req.body || {};

    if (!windowStart || !windowEnd || !now || !requested)
      return res.status(400).json({ error: "Missing required datetime fields" });

    if (!Number.isFinite(durationMinutes) || !Number.isFinite(slotStepMinutes))
      return res.status(400).json({ error: "durationMinutes and slotStepMinutes must be numbers" });

    if (!Array.isArray(busy))
      return res.status(400).json({ error: "busy must be an array" });

    const ws = toMs(windowStart);
    const we = toMs(windowEnd);
    const tNow = toMs(now);
    const tReq = toMs(requested);

    if (we <= ws) return res.status(400).json({ error: "windowEnd must be after windowStart" });

    const durMs = durationMinutes * 60 * 1000;
    const stepMs = slotStepMinutes * 60 * 1000;
    const bufMs = (bufferMinutes || 0) * 60 * 1000;

    const busyMs = busy.map(b => {
      const s = toMs(b.start) - bufMs;
      const e = toMs(b.end) + bufMs;
      if (e <= s) throw new Error("Each busy.end must be after busy.start");
      return { s, e };
    });

    // Generate candidates
    const candidates = [];
    for (let t = ws; t + durMs <= we; t += stepMs) {
      if (t < tNow) continue;
      const tEnd = t + durMs;
      const conflict = busyMs.some(b => overlaps(t, tEnd, b));
      if (!conflict) candidates.push(t);
    }

    // Sort by proximity to requested
    candidates.sort((a, b) => Math.abs(a - tReq) - Math.abs(b - tReq));

    const fmt = x => x == null ? null : new Date(x).toISOString();

    const response = {
      option_1: fmt(candidates[0]),
      option_2: fmt(candidates[1]),
      candidates: candidates.map(fmt).slice(0, 50) // trim very long lists
    };

    res.json(response);
  } catch (e) {
    res.status(400).json({ error: e.message || String(e) });
  }
});

app.get("/healthz", (_req, res) => res.send("ok"));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`slot-suggest listening on :${PORT}`));
