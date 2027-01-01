// The Talecast plugin. It passes key presses and dial turns to Talecast on this PC, and draws what Talecast says it is doing.
// It uses only what comes with Stream Deck: there is nothing to install.

const TALECAST = process.env.TALECAST ?? "127.0.0.1:7890";
const option = name => process.argv[process.argv.indexOf(name) + 1];

const deck = new WebSocket(`ws://127.0.0.1:${option("-port")}`);
const tell = (event, context, payload) => deck.send(JSON.stringify({ event, context, payload }));

const shown = new Map(); // every Talecast key and dial on a Stream Deck now: what it is, and what was last drawn on it
let link = null;
let connected = false;
let book = null, now = null, heard = 0; // what is playing, and when we were told
let cover = null;        // the cover of that book, ready to be drawn
let waiting = null;      // the key that asked to carry on with the last book

// ----------------------------------------------------------------- talecast

function connect() {
  link = new WebSocket(`ws://${TALECAST}/api/edge`);
  link.onopen = () => { connected = true; drawAll(); };
  link.onerror = () => {};
  link.onclose = () => {
    connected = false;
    book = now = cover = waiting = null;
    drawAll();
    // Only look for Talecast while one of its keys can be seen.
    setTimeout(function again() { shown.size ? connect() : setTimeout(again, 3000); }, 3000);
  };
  link.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.kind === "book") {
      const changed = book?.name !== message.name;
      book = message;
      if (changed) findCover();
    } else if (message.kind === "now") {
      now = message;
      heard = Date.now();
    } else if (message.kind === "gone" && now) {
      now = { ...now, time: timeNow(), playing: false };
      heard = Date.now();
    } else if (message.kind === "library") {
      return carryOn(message);
    } else return;
    drawAll();
  };
}

const ask = message => link.send(JSON.stringify(message));

/// Opens the book that was used last.
function carryOn({ books, places }) {
  const context = waiting;
  waiting = null;
  const last = books.filter(b => places[b.name] && places[b.name].read < 1 && !b.problem).sort((a, b) => places[b.name].when - places[a.name].when)[0];
  if (last) ask({ do: "open", name: last.name });
  else if (context) tell("showAlert", context);
}

/// Does something in the open book. If there is none, playing carries on with the last one.
function press(context, what, more) {
  if (!connected) return tell("showAlert", context);
  if (["louder", "mute"].includes(what)) return ask({ do: what, ...more });
  if (book && now) return ask({ do: what, name: book.name, ...more });
  if (what !== "play") return tell("showAlert", context);
  waiting = context;
  ask({ do: "library" });
}
const playOrPause = context => press(context, "play", { on: !now?.playing });

/// The next choice in a list of [value, name], going round at the end if `round` is set.
function another(list, value, by, round) {
  const at = list.findIndex(l => l[0] === value) + by;
  return list[round ? (at + list.length) % list.length : Math.max(0, Math.min(list.length - 1, at))]?.[0];
}

function changeSpeed(context, by, round) {
  if (connected && now && !now.speed) return tell("showAlert", context); // voices have only one speed
  const value = by ? now && another(book.speeds, now.speed, by, round) : "1";
  press(context, "speed", { value });
  if (now) now.speed = value; // so that quick turns add up
}

function changeChapter(context, by) {
  if (!connected || !now) return tell("showAlert", context);
  // Some chapters are not in the recording, so they are passed over.
  let number = now.chapter;
  for (let left = Math.abs(by); left > 0; left--) {
    let next = number + Math.sign(by);
    while (book.chapters[next] && !book.chapters[next][1]) next += Math.sign(by);
    if (!book.chapters[next]) break;
    number = next;
  }
  now.chapter = number;
  press(context, "chapter", { number });
}

// ----------------------------------------------------------------- keys and dials

let repeating = null;
const keyDown = {
  play: playOrPause,
  back: context => press(context, "by", { by: -15 }),
  forward: context => press(context, "by", { by: 30 }),
  previous: context => press(context, "skip", { by: -1 }),
  next: context => press(context, "skip", { by: 1 }),
  louder: context => hold(context, 5),
  quieter: context => hold(context, -5),
  mute: context => press(context, "mute"),
  speed: context => changeSpeed(context, 1, true),
  reader: context => {
    if (!now || book.readers.length < 2) return tell("showAlert", context);
    press(context, "reader", { value: another(book.readers, now.reader, 1, true) });
  },
};
/// Changes the volume, and carries on while the key is held.
function hold(context, by) {
  clearTimeout(repeating);
  press(context, "louder", { by });
  if (connected && shown.has(context)) repeating = setTimeout(function again() {
    if (!connected) return;
    press(context, "louder", { by });
    repeating = setTimeout(again, 150);
  }, 450);
}
const turn = {
  place: (context, by) => press(context, "by", { by: by * 10 }),
  chapters: changeChapter,
  "volume-dial": (context, by) => press(context, "louder", { by: by * 2 }),
  "speed-dial": (context, by) => changeSpeed(context, by, false),
};
const push = {
  place: playOrPause,
  chapters: playOrPause,
  "volume-dial": context => press(context, "mute"),
  "speed-dial": context => changeSpeed(context, 0),
};

deck.onopen = () => deck.send(JSON.stringify({ event: option("-registerEvent"), uuid: option("-pluginUUID") }));
deck.onclose = () => process.exit();
deck.onmessage = ({ data }) => {
  const { event, action, context, payload } = JSON.parse(data);
  const id = action?.split(".").pop();
  const run = {
    willAppear: () => {
      shown.set(context, { id, drawn: {} });
      if (!link) connect();
      draw(context);
    },
    willDisappear: () => { shown.delete(context); clearTimeout(repeating); },
    keyDown: () => keyDown[id]?.(context),
    keyUp: () => clearTimeout(repeating),
    dialRotate: () => turn[id]?.(context, payload.ticks),
    dialDown: () => push[id]?.(context),
    touchTap: () => (id === "volume-dial" ? push[id] : playOrPause)(context),
  }[event];
  run?.();
};

// ----------------------------------------------------------------- drawing

const LINES = {
  back: "M12 4a8.500 8.500 0 1 1-8 5.600M12 1.200L8.900 4 12 6.800",
  forward: "M12 4a8.500 8.500 0 1 0 8 5.600M12 1.200L15.100 4 12 6.800",
  speaker: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z",
  low: "M15.500 9a4.200 4.200 0 0 1 0 6", high: "M18 6.500a8 8 0 0 1 0 11", off: "M16 9.500l5 5M21 9.500l-5 5", plus: "M18.500 9v6M15.500 12h6", minus: "M15.500 12h6",
  headphones: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5.500a1.500 1.500 0 0 1-1.500-1.500zM20 14h-3v6h1.500a1.500 1.500 0 0 0 1.500-1.500z",
  microphone: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21",
  book: "M12 6.500C10 5 7 4.500 3.500 4.500v14c3.500 0 6.500.5 8.500 2 2-1.500 5-2 8.500-2v-14C17 4.500 14 5 12 6.500zM12 6.500v14",
};
const SHAPES = {
  play: "M6 4.200v15.600a1.200 1.200 0 0 0 1.850 1l12-7.800a1.200 1.200 0 0 0 0-2l-12-7.800A1.200 1.200 0 0 0 6 4.200z",
  pause: "M5.900 3h2.600a1.400 1.400 0 0 1 1.400 1.400v15.200a1.400 1.400 0 0 1-1.400 1.400H5.900a1.400 1.400 0 0 1-1.400-1.400V4.400A1.400 1.400 0 0 1 5.900 3zM15.500 3h2.600a1.400 1.400 0 0 1 1.400 1.400v15.200a1.400 1.400 0 0 1-1.400 1.400h-2.600a1.400 1.400 0 0 1-1.400-1.400V4.400A1.400 1.400 0 0 1 15.500 3z",
  previous: "M20 5.200v13.600a1 1 0 0 1-1.600.8L9 12.800a1 1 0 0 1 0-1.600l9.400-6.800a1 1 0 0 1 1.600.8zM4 4.500h2.600v15H4z",
  next: "M4 5.200v13.600a1 1 0 0 0 1.600.8l9.400-6.800a1 1 0 0 0 0-1.600L5.600 4.400a1 1 0 0 0-1.600.8zM17.400 4.500H20v15h-2.600z",
};
const escape = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const svg = (inside, size = 144) => "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 144 144">${inside}</svg>`).toString("base64");
/// An icon, by its middle and its size. Icons are grey until Talecast is open.
function icon(names, x, y, size, color = connected ? "#ffffff" : "#6b6464") {
  const place = `translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`;
  return names.split(" ").map(name => SHAPES[name]
    ? `<path transform="${place}" fill="${color}" d="${SHAPES[name]}"/>`
    : `<path transform="${place}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${LINES[name]}"/>`).join("");
}
const words = (text, y, size, color = connected ? "#ffffff" : "#6b6464") =>
  `<text x="72" y="${y}" font-family="Segoe UI" font-size="${size}" font-weight="600" text-anchor="middle" fill="${color}">${escape(text)}</text>`;
const back = '<rect width="144" height="144" fill="#1a1213"/>';
const speaker = () => "speaker " + (!now || !now.muted && now.volume >= 50 ? "low high" : now.muted || !now.volume ? "off" : "low");
const accent = () => {
  // The dials want a plain colour, but Talecast gives its colours as a hue.
  const [hue, , light] = (now?.accent.match(/[\d.]+/g) ?? [42, 100, 65]).map(Number);
  const part = n => {
    const k = (n + hue / 30) % 12, a = Math.min(light, 100 - light) / 100;
    return Math.round(255 * (light / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return "#" + part(0) + part(8) + part(4);
};

/// Fetches the cover, and works out how to fill a square with it.
async function findCover() {
  cover = null;
  if (!book.cover) return;
  const { name } = book;
  try {
    const response = await fetch(`http://${TALECAST}/cover?name=${encodeURIComponent(name)}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (!response.ok || book?.name !== name) return;
    const [width, height] = sizeOf(data);
    const scale = 144 / Math.min(width, height);
    const [w, h] = [width * scale, height * scale];
    cover = `<image x="${(144 - w) / 2}" y="${(144 - h) / 2}" width="${w}" height="${h}" preserveAspectRatio="none" xlink:href="data:image/${data[0] === 0x89 ? "png" : "jpeg"};base64,${data.toString("base64")}"/>`;
    drawAll();
  } catch { /* the keys work without it */ }
}
function sizeOf(data) {
  if (data[0] === 0x89) return [data.readUInt32BE(16), data.readUInt32BE(20)];
  for (let at = 2; at < data.length - 9; at += 2 + data.readUInt16BE(at + 2)) {
    const kind = data[at + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
  }
  return [1, 1];
}

const timeNow = () => now ? Math.min(now.end, now.time + (now.playing ? Math.min(1.5, (Date.now() - heard) / 1000) * (now.speed || 1) : 0)) : 0;
function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  if (!parts[0]) parts.shift();
  return parts.map((p, i) => i ? String(p).padStart(2, "0") : p).join(":");
}
const reader = () => book?.readers.find(r => r[0] === now?.reader)?.[1] ?? "";

const pictures = {
  play: () => back + (cover ? cover + '<rect width="144" height="144" fill="#000000" fill-opacity="0.35"/>' : "") + icon(now?.playing ? "pause" : "play", 72, 72, 72),
  back: () => back + icon("back", 72, 70, 100) + words("15", 86, 30),
  forward: () => back + icon("forward", 72, 70, 100) + words("30", 86, 30),
  previous: () => back + icon("previous", 72, 72, 72),
  next: () => back + icon("next", 72, 72, 72),
  louder: () => back + icon("speaker plus", 72, 72, 92),
  quieter: () => back + icon("speaker minus", 72, 72, 92),
  mute: () => back + icon(speaker(), 72, 58, 80) + (now ? words(now.muted ? "Muted" : now.volume + "%", 128, 26) : ""),
  speed: () => back + words(now?.speed ? now.speed + "x" : "1x", 80, 48, now && !now.speed ? "#6b6464" : undefined) + words("Speed", 118, 22, "#a39a9a"),
  reader: () => {
    const [first, ...rest] = (reader() || "Reader").split(" ");
    return back + icon(now?.reader ? "microphone" : "headphones", 72, 48, 62) + words(first.slice(0, 11), rest.length ? 104 : 114, 24) + words(rest.join(" ").slice(0, 11), 130, 24);
  },
};
const strips = {
  place: () => {
    const length = now ? Math.max(1, now.end - now.start) : 1, gone = now ? timeNow() - now.start : 0;
    return {
      icon: svg(cover ?? back + icon("book", 72, 72, 90)), name: book?.title ?? "Talecast",
      chapter: now ? chapterName() : connected ? "Press to play" : "Not open", left: now ? "\u2212" + clock((length - gone) / (now.speed || 1)) : "",
      bar: { value: Math.round(gone / length * 100), bar_fill_c: accent() },
    };
  },
  chapters: () => ({ label: now ? `Chapter ${now.chapter + 1} of ${book.chapters.length}` : "Chapters", value: now ? chapterName() : connected ? "No book open" : "Not open" }),
  "volume-dial": () => ({
    icon: svg(icon(speaker(), 72, 72, 130)), value: now ? now.muted ? "Muted" : now.volume + "%" : "",
    bar: { value: now && !now.muted ? now.volume : 0, bar_fill_c: accent() },
  }),
  "speed-dial": () => ({ label: "Speed", value: now ? now.speed ? now.speed + "x" : "Not for voices" : connected ? "No book open" : "Not open" }),
};
const chapterName = () => book?.chapters[now.chapter]?.[0] ?? "";

/// Draws a key or dial, sending only what is different from last time.
function draw(context) {
  const one = shown.get(context);
  const changed = {};
  const parts = strips[one.id] ? strips[one.id]() : { image: svg(pictures[one.id]()) };
  for (const [name, part] of Object.entries(parts)) {
    const mark = JSON.stringify(part);
    if (one.drawn[name] !== mark) changed[name] = part;
    one.drawn[name] = mark;
  }
  if (!Object.keys(changed).length) return;
  if (strips[one.id]) tell("setFeedback", context, changed);
  else tell("setImage", context, { ...changed, target: 0 });
}
function drawAll() { for (const context of shown.keys()) draw(context); }
setInterval(() => { if (now?.playing) drawAll(); }, 1000);
