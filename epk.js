/* epk.js - Interaktion und Animation des Electronic Press Kit.
   Prinzipien: Animation nur mit transform/opacity/clip, ease-out, kurze Dauern, sofortiges Feedback
   beim Druecken (CSS), jede Bewegung abschaltbar (prefers-reduced-motion). Keine Drittanbieter-Requests
   vor einer Handlung der Besucher*innen (Video laedt erst nach Klick). */
(function () {
  'use strict';

  var root = document.documentElement;

  /* ---------- Immer aktiv: Player, Tracking, Dock ---------- */
  function initPlayer() {
    var player = document.getElementById('player');
    if (!player) return;
    var btn = player.querySelector('.play');
    btn.addEventListener('click', function () {
      var iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(player.dataset.video) + '?autoplay=1&rel=0';
      iframe.title = player.dataset.title || 'Video';
      iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      iframe.setAttribute('allowfullscreen', '');
      player.appendChild(iframe);
      iframe.focus();
      if (typeof gtag === 'function') gtag('event', 'video_start', { video_title: player.dataset.title });
    });
  }

  function initTracking() {
    document.querySelectorAll('[data-dl]').forEach(function (a) {
      a.addEventListener('click', function () {
        if (typeof gtag === 'function') gtag('event', 'epk_click', { item: a.dataset.dl, link_url: a.href });
      });
    });
  }

  function initDock() {
    var dock = document.getElementById('dock');
    var bio = document.querySelector('.marquee');
    var book = document.getElementById('book');
    if (!dock || !bio || !book || !('IntersectionObserver' in window)) return;
    var past = false, atBook = false;
    function update() {
      var on = past && !atBook;
      dock.classList.toggle('on', on);
      dock.setAttribute('aria-hidden', on ? 'false' : 'true');
      dock.querySelector('a').tabIndex = on ? 0 : -1;
    }
    new IntersectionObserver(function (e) { var r = e[0]; past = r.isIntersecting || r.boundingClientRect.top < 0; update(); }).observe(bio);
    new IntersectionObserver(function (e) { atBook = e[0].isIntersecting; update(); }, { rootMargin: '0px 0px -12% 0px' }).observe(book);
  }

  /* ---------- Mini-Anfrage: drei winzige Schritte ---------- */
  function initQuick() {
    var form = document.getElementById("quick");
    if (!form) return;
    var API = "https://rickysachs-api.rickysachs.workers.dev/api/booking";
    var steps = [].slice.call(form.querySelectorAll(".q-step"));
    var bar = form.querySelector(".q-bar i");
    var count = document.getElementById("q-count");
    var recap = document.getElementById("q-recap");
    var errBox = document.getElementById("q-error");
    var done = document.getElementById("q-done");
    var whenInput = document.getElementById("q-when");
    var mailInput = document.getElementById("q-mail");
    var sendBtn = form.querySelector(".q-send");
    var state = { type: "", when: "" };
    var current = 0;
    var animate = window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* Sicherheitspruefung erst bei der ersten Beruehrung des Formulars laden */
    var tsRequested = false;
    function loadTurnstile() {
      if (tsRequested) return;
      tsRequested = true;
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true; s.defer = true;
      document.body.appendChild(s);
    }
    form.addEventListener("pointerdown", loadTurnstile, { once: true });
    form.addEventListener("focusin", loadTurnstile, { once: true });

    function track(name, extra) { if (typeof gtag === "function") gtag("event", name, extra || {}); }
    function showError(html) { errBox.innerHTML = html; errBox.hidden = false; }
    function clearError() { errBox.hidden = true; errBox.textContent = ""; }

    function go(n) {
      if (n === current) return;
      var dir = n > current ? 1 : -1;
      var from = steps[current], to = steps[n];
      current = n;
      clearError();
      bar.style.transform = "scaleX(" + (n + 1) / 3 * (n === 0 ? 0.34 / (1 / 3) : 1) + ")";
      count.textContent = "Schritt " + (n + 1) + " von 3 · ca. " + (n === 2 ? 10 : n === 1 ? 20 : 30) + " Sekunden";
      if (n === 2) recap.textContent = [state.type, state.when].filter(Boolean).join(" · ");
      var focusTarget = n === 1 ? whenInput : n === 2 ? mailInput : to.querySelector(".chip");
      var reveal = function () {
        from.hidden = true; to.hidden = false;
        if (animate) gsap.fromTo(to, { autoAlpha: 0, x: 26 * dir }, { autoAlpha: 1, x: 0, duration: 0.4, ease: "power3.out", clearProps: "transform" });
        if (focusTarget) setTimeout(function () { focusTarget.focus({ preventScroll: true }); }, animate ? 90 : 0);
      };
      if (animate) gsap.to(from, { autoAlpha: 0, x: -20 * dir, duration: 0.2, ease: "power2.in", onComplete: function () { gsap.set(from, { clearProps: "all" }); reveal(); } });
      else reveal();
      track("epk_quick_step", { step: n + 1 });
    }

    /* Schritt 1: ein Tipp, dann geht es von selbst weiter */
    form.querySelectorAll(".chip[data-type]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        form.querySelectorAll(".chip[data-type]").forEach(function (c) { c.setAttribute("aria-pressed", c === chip ? "true" : "false"); });
        state.type = chip.dataset.type;
        var reactions = { "Festival / Stadtfest": "Festival, stark!", "Firmenveranstaltung": "Eine Firmenfeier, gern!", "Hochzeit / Privatfeier": "Eine Feier, wie schön!", "Konzert / Club / Pub": "Konzert, perfekt!", "Noch offen": "Kein Problem, das klären wir gemeinsam." };
        document.getElementById("q-react").textContent = reactions[state.type] || "";
        if (animate) gsap.fromTo(chip, { scale: 0.94 }, { scale: 1, duration: 0.45, ease: "back.out(2.4)", clearProps: "transform" });
        setTimeout(function () { go(1); }, animate ? 260 : 0);
      });
    });

    /* Schritt 2: eine Zeile, ueberspringbar */
    function nextFromWhen() { state.when = whenInput.value.trim(); go(2); }
    form.querySelector("[data-next]").addEventListener("click", nextFromWhen);
    form.querySelector("[data-skip]").addEventListener("click", function () { whenInput.value = ""; state.when = ""; go(2); });
    whenInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); nextFromWhen(); } });
    form.querySelectorAll(".chip[data-when]").forEach(function (c) {
      c.addEventListener("click", function () {
        var v = whenInput.value.trim();
        whenInput.value = c.dataset.when + (v && v.indexOf(c.dataset.when) < 0 && !/\d{4}/.test(v) ? " " + v : "");
        whenInput.focus();
        var l = whenInput.value.length; whenInput.setSelectionRange(l, l);
      });
    });
    /* Senden-Knopf wird "bereit", sobald die E-Mail plausibel ist */
    mailInput.addEventListener("input", function () {
      sendBtn.classList.toggle("ready", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailInput.value.trim()));
    });
    function burst() {
      if (!animate) return;
      var host = done, n = 22;
      for (var i = 0; i < n; i++) {
        var s = document.createElement("i");
        s.className = "q-spark";
        s.style.background = i % 3 ? "#B8893A" : (i % 2 ? "#E3B964" : "#0E0B09");
        host.appendChild(s);
        gsap.fromTo(s, { x: 0, y: 0, scale: 0, rotation: 0, autoAlpha: 1 }, {
          x: gsap.utils.random(-150, 150), y: gsap.utils.random(-130, 40), rotation: gsap.utils.random(-220, 220),
          scale: gsap.utils.random(0.6, 1.3), duration: gsap.utils.random(0.8, 1.3), ease: "power3.out",
          onComplete: function (el) { return function () { gsap.to(el, { autoAlpha: 0, y: "+=60", duration: 0.5, onComplete: function () { el.remove(); } }); }; }(s)
        });
      }
    }
    form.querySelector("[data-back]").addEventListener("click", function () { go(1); });

    /* Schritt 3: nur die E-Mail ist Pflicht */
    function getToken(timeout) {
      return new Promise(function (resolve) {
        var t0 = Date.now();
        (function poll() {
          var f = form.querySelector("[name=\"cf-turnstile-response\"]");
          if (f && f.value) return resolve(f.value);
          if (Date.now() - t0 > timeout) return resolve("");
          setTimeout(poll, 200);
        })();
      });
    }
    function mailFallback() {
      var body = "Anlass: " + (state.type || "-") + "\nWann/Wo: " + (state.when || "-") + "\n";
      return "Das hat leider nicht geklappt. Schreiben Sie uns einfach direkt: <a href=\"mailto:booking@rickysachs.com?subject=" + encodeURIComponent("Booking-Anfrage") + "&body=" + encodeURIComponent(body) + "\">booking@rickysachs.com</a>";
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      clearError();
      var email = mailInput.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError("Bitte geben Sie eine gültige E-Mail-Adresse an, damit Ricky antworten kann."); mailInput.focus(); return; }
      sendBtn.disabled = true; sendBtn.textContent = "Wird gesendet ...";
      loadTurnstile();
      getToken(9000).then(function (token) {
        if (!token) throw new Error("token");
        return fetch(API, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: state.type, datum: state.when, email: email, msg: "Schnellanfrage über das EPK (3 Schritte).", turnstileToken: token }),
        });
      }).then(function (r) { return r.json(); }).then(function (data) {
        if (!data.ok) throw new Error(data.error || "error");
        track("epk_quick_submit", { event_type: state.type });
        form.hidden = true; done.hidden = false;
        if (animate) {
          gsap.fromTo(done, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: "power3.out", clearProps: "transform" });
          gsap.fromTo(".q-check circle", { strokeDashoffset: 150 }, { strokeDashoffset: 0, duration: 0.7, ease: "power2.out" });
          gsap.fromTo(".q-check path", { strokeDashoffset: 60 }, { strokeDashoffset: 0, duration: 0.45, delay: 0.35, ease: "power2.out" });
        }
        done.focus({ preventScroll: true });
        burst();
      }).catch(function () {
        sendBtn.disabled = false; sendBtn.textContent = "Angebot anfragen";
        showError(mailFallback());
        if (window.turnstile) { try { window.turnstile.reset(); } catch (x) {} }
      });
    });

    /* Anker "Kurz anfragen": nach dem Scrollen direkt in den ersten Schritt */
    document.querySelectorAll("a[href=\"#book\"]").forEach(function (a) {
      a.addEventListener("click", function () {
        setTimeout(function () { var c = form.querySelector(".chip"); if (c && !form.hidden) c.focus({ preventScroll: true }); }, 700);
      });
    });
  }

  initPlayer();
  initTracking();
  initDock();
  initQuick();

  /* ---------- Animation (nur mit GSAP) ---------- */
  if (!window.gsap || !window.ScrollTrigger) { root.classList.remove('js'); return; }
  window.__epkReady = true;

  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: 'power3.out' });

  var mm = gsap.matchMedia();

  mm.add('(prefers-reduced-motion: reduce)', function () {
    /* Alles sofort sichtbar, ohne Bewegung */
    root.classList.remove('js');
  });

  mm.add('(prefers-reduced-motion: no-preference)', function () {
    var reveal = function (els, vars) {
      return gsap.fromTo(els, { autoAlpha: 0, y: vars.y || 28 }, {
        autoAlpha: 1, y: 0, duration: vars.duration || 0.9, stagger: vars.stagger || 0, ease: vars.ease || 'power3.out', overwrite: true, clearProps: 'transform',
      });
    };

    /* 1. Intro: Logo enthuellen, Zeile, Video */
    var intro = gsap.timeline({ defaults: { ease: 'power4.out' } });
    intro
      .fromTo('.logo', { autoAlpha: 0, clipPath: 'inset(0 100% 0 0)', y: 14 }, { autoAlpha: 1, clipPath: 'inset(0 0% 0 0)', y: 0, duration: 1.15, ease: 'power3.inOut' })
      .fromTo('.stage', { autoAlpha: 0, y: 56 }, { autoAlpha: 1, y: 0, duration: 1.1 }, '-=0.55');

    /* 3. Fortschrittslinie */
    gsap.fromTo('.progress span', { scaleX: 0 }, { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } });

    /* 6. Allgemeine Einblendungen (Batch: gleichzeitig sichtbare Elemente staffeln) */
    ScrollTrigger.batch('[data-r="up"]', {
      start: 'top 90%', once: true,
      onEnter: function (els) { reveal(els, { stagger: 0.09 }); },
    });
    ScrollTrigger.batch('[data-r="card"]', {
      start: 'top 90%', once: true,
      onEnter: function (els) { reveal(els, { y: 64, duration: 1.05, stagger: 0.12 }); },
    });
    ScrollTrigger.batch('[data-r="row"]', {
      start: 'top 92%', once: true,
      onEnter: function (els) {
        gsap.fromTo(els, { autoAlpha: 0, x: 18 }, { autoAlpha: 1, x: 0, duration: 0.8, stagger: 0.08, overwrite: true, clearProps: 'transform' });
        els.forEach(function (row, i) {
          gsap.fromTo(row.querySelector('.hl'), { scaleX: 0 }, { scaleX: 1, duration: 1.1, delay: i * 0.08, ease: 'power4.inOut' });
        });
      },
    });

    /* 7. Live-Stationen: ruhiger Dauerlauf */
    var track = document.querySelector('.marquee-track');
    if (track) {
      gsap.to(track, { xPercent: -50, duration: 40, ease: 'none', repeat: -1 });
    }

    /* 8. Anfrage-Panel */
    var panel = document.querySelector('[data-r="panel"]');
    if (panel) {
      gsap.set(panel, { visibility: 'visible' });
      var ptl = gsap.timeline({ scrollTrigger: { trigger: panel, start: 'top 80%', once: true }, defaults: { ease: 'power4.out' } });
      ptl.fromTo(panel, { autoAlpha: 0, y: 70, scale: 0.955 }, { autoAlpha: 1, y: 0, scale: 1, duration: 1.1 })
        .fromTo(panel.querySelectorAll('h2, .lede, .q-meta, .q-step:not([hidden]), .assure li, .mail'), { autoAlpha: 0, y: 22 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.08 }, '-=0.65');
    }

    /* Layout nach Fonts/Bildern neu vermessen */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { ScrollTrigger.refresh(); });
    window.addEventListener('load', function () { ScrollTrigger.refresh(); });
  });
})();
