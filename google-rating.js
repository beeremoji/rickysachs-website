/* Google-Bewertung: EINE Stelle fuer alle Seiten (Hero, /links, Booking).
   Bei neuer Bewertung nur hier "value" und "count" anpassen.
   Kein Aufruf bei Google: reiner Text mit Link zum Profil (laedt erst beim Klick). */
(function () {
  var R = { value: 5.0, count: 2, url: "https://share.google/tCR9W28mK7pzrKEQ8" };
  var lang = (document.documentElement.lang || "de").slice(0, 2);
  var T = {
    de: { dec: ",", one: "Bewertung bei Google", many: "Bewertungen bei Google", aria: "Google-Bewertung: %v von 5 Sternen, %c %l" },
    en: { dec: ".", one: "review on Google", many: "reviews on Google", aria: "Google rating: %v out of 5 stars, %c %l" },
    fr: { dec: ",", one: "avis sur Google", many: "avis sur Google", aria: "Note Google : %v sur 5 etoiles, %c %l" },
    es: { dec: ",", one: "resena en Google", many: "resenas en Google", aria: "Valoracion en Google: %v de 5 estrellas, %c %l" },
  };
  var t = T[lang] || T.de;
  if (lang === "es") { t.one = "reseña en Google"; t.many = "reseñas en Google"; t.aria = "Valoración en Google: %v de 5 estrellas, %c %l"; }
  if (lang === "fr") { t.aria = "Note Google : %v sur 5 étoiles, %c %l"; }
  var value = R.value.toFixed(1).replace(".", t.dec);
  var label = R.count === 1 ? t.one : t.many;
  var nodes = document.querySelectorAll("[data-google-rating]");
  for (var i = 0; i < nodes.length; i++) {
    var a = nodes[i];
    a.href = R.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("aria-label", t.aria.replace("%v", value).replace("%c", R.count).replace("%l", label));
    a.innerHTML = '<span class="g-stars" aria-hidden="true">★★★★★</span><span class="g-text" aria-hidden="true">' + value + " · " + R.count + " " + label + '</span><span class="g-text-short" aria-hidden="true">' + value + " (" + R.count + ")</span>";
    a.hidden = false;
  }
})();
