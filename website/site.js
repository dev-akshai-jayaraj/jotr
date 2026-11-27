/* Jotr site behaviour. Kept in a file (not inline) so the CSP can forbid inline scripts. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  $("#yr").textContent = new Date().getFullYear();

  /* A reload should open at the hero, not jump to the old scroll spot
     (which lands mid-heading while the intro is still animating).
     Links with a #hash still go to their section. */
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (!location.hash) scrollTo({ top: 0, left: 0, behavior: "instant" });

  /* nav shadow */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("scrolled", scrollY > 10);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- hero: notes burst out from the centre ---------- */
  const board = $("#board"),
    copy = $("#heroCopy");
  const visibleNotes = () =>
    $$(".note", board).filter(
      (n) => getComputedStyle(n).display !== "none",
    );

  function burst() {
    const notes = visibleNotes();
    if (reduce) {
      notes.forEach((n) => n.classList.remove("intro"));
      $("#dragHint").classList.add("show");
      return;
    }
    const b = board.getBoundingClientRect();
    const cx = b.width / 2,
      cy = Math.min(b.height * 0.42, 380);
    copy.animate(
      [
        { opacity: 0, transform: "translateY(30px) scale(.97)" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 900,
        delay: 650,
        easing: "cubic-bezier(.22,1,.36,1)",
        fill: "backwards",
      },
    );
    notes.forEach((n, i) => {
      const r = n.getBoundingClientRect();
      const dx = cx - (r.left - b.left + r.width / 2);
      const dy = cy - (r.top - b.top + r.height / 2);
      const end = getComputedStyle(n).transform;
      const tilt = (i % 2 ? 1 : -1) * (3 + i * 2);
      n.classList.remove("intro");
      n.animate(
        [
          {
            transform: `translate(${dx}px, ${dy + 40}px) rotate(0deg) scale(.5)`,
            opacity: 0,
          },
          {
            transform: `translate(${dx}px, ${dy}px) rotate(${tilt}deg) scale(.82)`,
            opacity: 1,
            offset: 0.28,
          },
          { transform: end, opacity: 1 },
        ],
        {
          duration: 1300,
          delay: 120 + i * 85,
          easing: "cubic-bezier(.34,1.3,.5,1)",
          fill: "backwards",
        },
      );
    });
    setTimeout(() => $("#dragHint").classList.add("show"), 2100);
  }
  // Start the intro once the hero's fonts have actually loaded
  // (fonts.ready alone can resolve before they're even requested),
  // or after 1.2s so a slow connection never leaves a blank hero.
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    requestAnimationFrame(() => {
      burst(); // queues the animations first...
      document.documentElement.classList.add("ready"); // ...then unhides, in the same frame
    });
  };
  if (document.fonts && document.fonts.load) {
    Promise.all(
      [
        '400 1em "Instrument Serif"',
        'italic 400 1em "Instrument Serif"',
        "500 1em Caveat",
        "400 1em Inter",
        "600 1em Inter",
      ].map((f) => document.fonts.load(f)),
    ).then(start, start);
    setTimeout(start, 1200);
  } else {
    addEventListener("load", start);
  }

  /* ---------- draggable notes ---------- */
  let z = 10;
  function makeDraggable(n) {
    let sx,
      sy,
      ox,
      oy,
      id = null;
    n.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.pointerType === "touch") return;
      n.getAnimations().forEach((a) => a.finish());
      id = e.pointerId;
      n.setPointerCapture(id);
      sx = e.clientX;
      sy = e.clientY;
      ox = parseFloat(n.style.getPropertyValue("--dx")) || 0;
      oy = parseFloat(n.style.getPropertyValue("--dy")) || 0;
      n.style.zIndex = ++z;
      n.classList.add("dragging");
      $("#dragHint").classList.remove("show");
    });
    n.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id) return;
      n.style.setProperty("--dx", ox + e.clientX - sx + "px");
      n.style.setProperty("--dy", oy + e.clientY - sy + "px");
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      n.classList.remove("dragging");
    };
    n.addEventListener("pointerup", end);
    n.addEventListener("pointercancel", end);
  }
  $$(".note", board).forEach(makeDraggable);

  /* ---------- scroll reveals ---------- */
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }),
    { threshold: 0.18, rootMargin: "0px 0px -40px 0px" },
  );
  $$(".reveal, #tapes").forEach((el) => io.observe(el));

  /* ---------- capture demo (Alt + X) ---------- */
  const TAGS = [
    ["Work", "#3B82F6"],
    ["Personal", "#22C55E"],
    ["Important", "#F59E0B"],
    ["Ideas", "#A855F7"],
    ["Urgent", "#EF4444"],
  ];
  const scrim = $("#scrim"),
    text = $("#capText"),
    warn = $("#capWarn"),
    tagsEl = $("#capTags");
  tagsEl.innerHTML = TAGS.map(
    ([t, c], i) =>
      `<button class="ctag" style="--c:${c}" aria-pressed="false" data-i="${i}"><i></i>${t}</button>`,
  ).join("");
  tagsEl.addEventListener("click", (e) => {
    const b = e.target.closest(".ctag");
    if (b) toggleTag(b);
  });
  const toggleTag = (b) =>
    b.setAttribute(
      "aria-pressed",
      b.getAttribute("aria-pressed") !== "true",
    );
  let lastFocus = null;
  const setInert = (on) =>
    ["header.nav", "main", "footer"].forEach((s) => {
      const el = $(s);
      if (on) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    });

  function pressKeys() {
    ["#kAlt", "#kX"].forEach((s) => {
      const k = $(s);
      k.classList.add("down");
      setTimeout(() => k.classList.remove("down"), 160);
    });
  }
  function openCap() {
    if (scrim.classList.contains("open")) return closeCap();
    lastFocus = document.activeElement;
    pressKeys();
    scrim.classList.add("open");
    scrim.setAttribute("aria-hidden", "false");
    setInert(true);
    setTimeout(() => text.focus(), 60);
  }
  function closeCap(force) {
    if (!force && text.value.trim()) {
      warn.classList.add("show");
      return;
    }
    warn.classList.remove("show");
    scrim.classList.remove("open");
    scrim.setAttribute("aria-hidden", "true");
    setInert(false);
    lastFocus &&
      lastFocus.focus &&
      lastFocus.focus({ preventScroll: true });
  }
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove("show"), 3200);
  }
  function save() {
    const v = text.value.trim();
    if (!v) {
      text.focus();
      return;
    }
    const chosen = $$('.ctag[aria-pressed="true"]', tagsEl).map(
      (b) => TAGS[b.dataset.i],
    );
    const color = chosen[0] ? chosen[0][1] : "#d38fdb";
    const label = chosen.length
      ? chosen.map((t) => t[0]).join(" · ")
      : "Untagged";
    const time = new Date().toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    text.value = "";
    $$(".ctag", tagsEl).forEach((b) =>
      b.setAttribute("aria-pressed", "false"),
    );
    closeCap(true);
    addNote(v, color, `${label} · ${time}`);
  }
  function addNote(content, color, meta) {
    const n = document.createElement("div");
    n.className = "note";
    const b = board.getBoundingClientRect();
    const w = Math.min(230, b.width * 0.44);
    const x = 16 + Math.random() * Math.max(0, b.width - w - 32);
    const y = Math.max(20, Math.random() * Math.min(b.height - 220, 560));
    const r = (Math.random() * 12 - 6).toFixed(1);
    n.style.cssText = `--x:${x}px;--y:${y}px;--r:${r}deg;--w:${w}px;--fs:24px;z-index:${++z}`;
    const tape = document.createElement("div");
    tape.className = "tape";
    tape.style.background = color;
    const small = document.createElement("small");
    small.textContent = meta;
    n.append(tape, document.createTextNode(content), small);
    board.appendChild(n);
    makeDraggable(n);
    const goTop = () => {
      if (!reduce)
        n.animate(
          [
            {
              transform: `translateY(-60px) rotate(${r * -2}deg) scale(1.3)`,
              opacity: 0,
            },
            { transform: `rotate(${r}deg)`, opacity: 1 },
          ],
          { duration: 700, easing: "cubic-bezier(.34,1.5,.5,1)" },
        );
    };
    if (scrollY > b.height * 0.5) {
      scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      setTimeout(goTop, 500);
    } else goTop();
    toast("Saved to the board. The real Jotr saves it to your PC.");
  }

  $("#tryBtn").addEventListener("click", openCap);
  $("#capClose").addEventListener("click", () => closeCap());
  $("#capSave").addEventListener("click", save);
  scrim.addEventListener("mousedown", (e) => {
    if (e.target === scrim) closeCap();
  });
  warn.addEventListener("click", (e) => {
    const a = e.target.dataset.act;
    if (!a) return;
    if (a === "save") save();
    else if (a === "discard") {
      text.value = "";
      closeCap(true);
    } else {
      warn.classList.remove("show");
      text.focus();
    }
  });
  addEventListener("keydown", (e) => {
    const open = scrim.classList.contains("open");
    if (
      e.altKey &&
      !e.ctrlKey &&
      (e.code === "KeyX" || e.key.toLowerCase() === "x")
    ) {
      e.preventDefault();
      openCap();
      return;
    }
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeCap();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    } else if (e.altKey && /^Digit[1-5]$/.test(e.code)) {
      e.preventDefault();
      toggleTag($$(".ctag", tagsEl)[+e.code.slice(5) - 1]);
    } else if (e.key === "Tab") {
      const f = $$("button, textarea", scrim).filter(
        (el) => el.offsetParent !== null,
      );
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
  });

  /* badge glow follows the cursor */
  const badge = $("#pfBadge");
  badge.addEventListener("pointermove", (e) => {
    const r = badge.getBoundingClientRect();
    badge.style.setProperty("--mx", e.clientX - r.left + "px");
    badge.style.setProperty("--my", e.clientY - r.top + "px");
  });
})();
